import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { Submit } from '@/components/ui';
import { urlWith } from '@/components/report';
import { AudienceBadge, Badge, btn, DatePresets, Empty, Input, LinkButton, PageHeader, SegmentTabs, Select, StatusBadge, Table, Td, Th, formatDate } from '@/components/fv';
import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { reviewChannel } from './actions';
import { AUDIENCES } from './form';

const BASE = '/control-7x2k/channels';
type Channel = {
  id: string; name: string; description: string | null; category: string | null; tags: string[]; icon_url: string | null;
  audience: string; status: string; review_status: string; created_by: string | null; members_count: number; hidden: boolean; created_at: string;
  channel_folders?: { count: number }[]; posts?: { count: number }[];
};
type SP = { edit?: string; view?: string; q?: string; audience?: string; status?: string; by?: string; sort?: string; from?: string; to?: string };

const SORTS = [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['name', 'Name A–Z'], ['members', 'Most members'], ['posts', 'Most posts']] as const;
const label = 'flex flex-col gap-1 text-xs font-medium text-gray-600';
const REQ_STATUSES = [['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All requests']] as const;

export default async function Channels({ searchParams }: { searchParams: Promise<SP> }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  // Old ?edit= links open the channel's own page now.
  if (sp.edit) redirect(sp.edit === 'new' ? `${BASE}/new` : `${BASE}/${encodeURIComponent(sp.edit)}`);
  const owner = me.role === 'owner';
  const view = owner && sp.view === 'requests' ? 'requests' : 'channels';
  const from = isDate(sp.from) ? sp.from : undefined;
  const to = isDate(sp.to) ? sp.to : undefined;
  const term = (sp.q ?? '').trim().toLowerCase();
  const reqStatus = REQ_STATUSES.some(([k]) => k === sp.status) ? sp.status! : 'all';
  const sort = SORTS.some(([k]) => k === sp.sort) ? sp.sort! : 'newest';
  const keep = { view: view === 'requests' ? 'requests' : undefined, q: sp.q, audience: sp.audience, status: sp.status, by: sp.by, sort: sp.sort, from, to };
  const sb = await supabaseServer();

  // Folders and posts per channel (Flixvault's columns); the plain list if the counts cannot be read.
  const list = async (cols: string) => {
    let q = sb.from('channels').select(cols).order('created_at', { ascending: false }).limit(500);
    if (me.role === 'content') {
      const { data: acc } = await sb.from('admin_channel_access').select('channel_id').eq('user_id', me.userId);
      q = q.in('id', (acc ?? []).map((a) => a.channel_id));
    }
    return q;
  };
  let res = await list('*, channel_folders(count), posts(count)');
  if (res.error) res = await list('*');
  const channels = (res.data ?? []) as unknown as Channel[];
  const nFolders = (c: Channel) => c.channel_folders?.[0]?.count;
  const nPosts = (c: Channel) => c.posts?.[0]?.count;
  const hasCounts = channels.some((c) => nPosts(c) != null);
  const pendingCount = owner ? channels.filter((c) => c.review_status === 'pending').length : 0;

  // Filters run on the loaded list (same query as before).
  const lo = dayStart(from), hi = dayEnd(to);
  const t = (c: Channel) => Date.parse(c.created_at);
  let rows = channels.filter((c) => (!term || c.name.toLowerCase().includes(term))
    && (!lo || t(c) >= Date.parse(lo)) && (!hi || t(c) < Date.parse(hi)));
  if (view === 'requests') {
    // A request whose creator was deleted (created_by is null) still waits here, or nobody could clear it.
    rows = rows.filter((c) => (c.created_by || c.review_status === 'pending') && (reqStatus === 'all' || c.review_status === reqStatus));
  } else {
    rows = rows.filter((c) => c.review_status !== 'pending'
      && (!sp.audience || c.audience === sp.audience)
      && (!sp.status || (sp.status === 'hidden' ? c.hidden : sp.status === 'rejected' ? c.review_status === 'rejected' : c.status === sp.status && !c.hidden))
      && (!sp.by || (sp.by === 'admin' ? !c.created_by : !!c.created_by)));
    if (sort === 'oldest') rows.reverse();
    if (sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'members') rows.sort((a, b) => b.members_count - a.members_count);
    if (sort === 'posts') rows.sort((a, b) => (nPosts(b) ?? 0) - (nPosts(a) ?? 0));
  }
  const decided = { approved: rows.filter((c) => c.review_status === 'approved').length, rejected: rows.filter((c) => c.review_status === 'rejected').length,
    pending: rows.filter((c) => c.review_status === 'pending').length };

  // signed icon URLs + creator info for requests
  const icons = new Map<string, string>();
  const withIcons = rows.filter((c) => c.icon_url);
  if (withIcons.length) {
    const { data } = await sb.storage.from('channel-icons').createSignedUrls(withIcons.map((c) => c.icon_url!), 3600);
    data?.forEach((d, i) => d.signedUrl && icons.set(withIcons[i].id, d.signedUrl));
  }
  const creators = new Map<string, { email: string | null; source: string }>();
  if (view === 'requests') {
    for (const c of rows.slice(0, 60)) {
      if (!c.created_by || creators.has(c.created_by)) continue;
      const { data: u } = await sb.rpc('admin_users', { p_search: c.created_by, p_limit: 1 });
      creators.set(c.created_by, { email: u?.[0]?.email ?? null, source: u?.[0]?.source ?? 'organic' });
    }
  }
  const back = urlWith(BASE, keep);

  return (
    <>
      <PageHeader title="Channels" subtitle="Channels hold folders and posts. Their posts also appear in Explore."
        action={<LinkButton href={`${BASE}/new`}>New channel</LinkButton>} />

      {owner && (
        <SegmentTabs className="mb-4" items={[
          { href: BASE, label: 'Channels', active: view === 'channels' },
          { href: `${BASE}?view=requests&status=pending`, label: `Requests${pendingCount ? ` (${pendingCount} waiting)` : ''}`, active: view === 'requests' },
        ]} />
      )}

      <DatePresets className="mb-3" from={from} to={to} href={(f, t) => urlWith(BASE, keep, { from: f, to: t })} />

      <form className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
        {view === 'requests' && <input type="hidden" name="view" value="requests" />}
        <label className={`${label} min-w-44 flex-1`}>
          Search
          <Input name="q" defaultValue={sp.q ?? ''} placeholder="Channel name" />
        </label>
        {view === 'channels' ? (
          <>
            <label className={label}>
              Who sees it
              <Select name="audience" defaultValue={sp.audience ?? ''} className="w-44">
                <option value="">Any audience</option>
                {AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </label>
            <label className={label}>
              Status
              <Select name="status" defaultValue={sp.status ?? ''} className="w-36">
                <option value="">Any</option><option value="published">Published</option><option value="hidden">Hidden</option>
                <option value="draft">Draft</option><option value="rejected">Rejected</option>
              </Select>
            </label>
            <label className={label}>
              Created by
              <Select name="by" defaultValue={sp.by ?? ''} className="w-36">
                <option value="">Anyone</option><option value="admin">Admin panel</option><option value="users">App users</option>
              </Select>
            </label>
            <label className={label}>
              Sort by
              <Select name="sort" defaultValue={sort} className="w-36">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
            </label>
          </>
        ) : (
          <label className={label}>
            Status
            <Select name="status" defaultValue={reqStatus} className="w-36">{REQ_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          </label>
        )}
        <label className={label}>
          From
          <Input type="date" name="from" defaultValue={from ?? ''} className="w-40" />
        </label>
        <label className={label}>
          To
          <Input type="date" name="to" defaultValue={to ?? ''} className="w-40" />
        </label>
        <div className="flex items-center gap-3">
          <button type="submit" className={btn()}>Apply</button>
          <Link href={view === 'requests' ? `${BASE}?view=requests` : BASE}
            className="text-sm font-medium text-gray-500 hover:text-gray-800 max-md:inline-flex max-md:min-h-10 max-md:items-center max-md:px-2">Reset</Link>
        </div>
      </form>

      <p className="mb-3 text-sm text-gray-500">
        <b className="text-gray-800">{rows.length}</b> {view === 'requests' ? 'request' : 'channel'}{rows.length === 1 ? '' : 's'} · {rangeLabel(from, to)}
        {view === 'requests' && reqStatus === 'all' && <> · {decided.approved} approved · {decided.rejected} rejected · {decided.pending} waiting</>}
      </p>

      {view === 'requests' ? (
        rows.length === 0 ? <Empty icon="✓">No channel requests here.</Empty> : (
          <div className="space-y-3">
            {rows.map((c) => {
              const cr = c.created_by ? creators.get(c.created_by) : undefined;
              const pending = c.review_status === 'pending';
              const icon = icons.get(c.id);
              return (
                <div key={c.id} className={`flex flex-wrap items-center gap-4 rounded-xl border p-4 ${pending ? 'border-amber-200 bg-amber-50/60' : 'border-gray-200 bg-white'}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {icon ? <img src={icon} alt="" loading="lazy" decoding="async" className="h-12 w-12 rounded-full object-cover" /> : <div className="h-12 w-12 rounded-full bg-gray-200" />}
                  <div className="min-w-[200px] flex-1">
                    <p className="font-medium">{pending ? c.name : <Link href={`${BASE}/${c.id}`} className="hover:text-brand-700">{c.name}</Link>}</p>
                    {c.description && <p className="text-sm text-gray-600">{c.description}</p>}
                    <p className="mt-1 text-xs text-gray-500">
                      by {!c.created_by ? 'Deleted user' : <>{cr?.email ?? 'no email'} · {cr?.source === 'ads' ? 'ads user' : 'organic user'}</>} · requested {formatDate(c.created_at)}
                    </p>
                  </div>
                  {pending ? (
                    <form action={reviewChannel} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="back" value={back} />
                      <Select name="audience" defaultValue="all" aria-label={`Audience for ${c.name}`} className="w-auto!">
                        {AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </Select>
                      <Submit name="decision" value="approve" className={btn('success')}>Approve</Submit>
                      <Submit name="decision" value="reject" className={btn('danger')} confirm={`Reject “${c.name}”?`}>Reject</Submit>
                    </form>
                  ) : c.review_status === 'approved' ? (
                    <div className="flex items-center gap-2"><Badge tone="green">Approved</Badge><AudienceBadge audience={c.audience} /></div>
                  ) : <Badge tone="red">Rejected</Badge>}
                </div>
              );
            })}
          </div>
        )
      ) : rows.length === 0 ? <Empty>No channels match. Change the filters or create a channel.</Empty> : (
        <Table>
          <thead>
            <tr>
              <Th>Channel</Th><Th>Created by</Th><Th>Audience</Th><Th>Status</Th><Th className="text-right">Members</Th>
              {hasCounts && <Th className="text-right">Folders</Th>}{hasCounts && <Th className="text-right">Posts</Th>}<Th>Created</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((c) => (
              <tr key={c.id} className="hover:bg-gray-50">
                <Td main>
                  <Link href={`${BASE}/${c.id}`} className="font-medium text-gray-900 hover:text-brand-700">{c.name}</Link>
                  {c.category && <p className="text-xs text-gray-500">{c.category}</p>}
                </Td>
                <Td label="Created by">{c.created_by ? <span className="text-xs text-gray-500">App user</span> : <span className="text-xs text-gray-500">Admin panel</span>}</Td>
                <Td label="Audience"><AudienceBadge audience={c.audience} /></Td>
                <Td side>{c.review_status === 'rejected' ? <Badge tone="red">Rejected</Badge> : c.hidden ? <Badge tone="red">Hidden</Badge> : <StatusBadge status={c.status} />}</Td>
                <Td className="text-right tabular-nums" label="Members">{c.members_count}</Td>
                {hasCounts && <Td className="text-right tabular-nums" label="Folders">{nFolders(c) ?? 0}</Td>}
                {hasCounts && <Td className="text-right tabular-nums" label="Posts">{nPosts(c) ?? 0}</Td>}
                <Td className="whitespace-nowrap text-xs text-gray-600" label="Created">{formatDate(c.created_at)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
