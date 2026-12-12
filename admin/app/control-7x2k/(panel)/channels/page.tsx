import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { Submit } from '@/components/ui';
import { AudienceBadge, Badge, Count, Empty, FilterBar, FilterField, PageHeader, RowCard, RowField, SegmentTabs, StatusBadge, Table } from '@/components/admin';
import { DateFields, DatePresets, urlWith } from '@/components/report';
import { count, dateTime } from '@/lib/format';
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
const REQ_STATUSES = [['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All requests']] as const;

function Icon({ src, size }: { src?: string; size: 'sm' | 'lg' }) {
  const cls = size === 'lg' ? 'h-12 w-12 rounded-full' : 'h-9 w-9 rounded-lg';
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" loading="lazy" className={`${cls} shrink-0 object-cover`} /> : <div className={`${cls} shrink-0 bg-slate-100`} />;
}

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
  const reqStatus = REQ_STATUSES.some(([k]) => k === sp.status) ? sp.status! : 'pending';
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
    rows = rows.filter((c) => c.created_by && (reqStatus === 'all' || c.review_status === reqStatus));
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
      <PageHeader title="Channels" subtitle="Channels hold folders and posts. Users can ask for their own channel; you approve or reject it here."
        action={<Link href={`${BASE}/new`} className="btn-primary">+ New channel</Link>} />

      {owner && (
        <SegmentTabs items={[
          { href: BASE, label: 'Channels', active: view === 'channels' },
          { href: `${BASE}?view=requests`, label: 'Requests', count: pendingCount, active: view === 'requests' },
        ]} />
      )}

      <DatePresets className="mb-3" from={from} to={to} href={(f, t) => urlWith(BASE, keep, { from: f, to: t })} />
      <FilterBar reset={view === 'requests' ? `${BASE}?view=requests` : BASE}>
        {view === 'requests' && <input type="hidden" name="view" value="requests" />}
        <FilterField label="Search" grow><input name="q" className="input" defaultValue={sp.q ?? ''} placeholder="Channel name" /></FilterField>
        {view === 'channels' ? (
          <>
            <FilterField label="Who sees it">
              <select name="audience" className="input w-44" defaultValue={sp.audience ?? ''}>
                <option value="">Any audience</option>{AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></FilterField>
            <FilterField label="Status">
              <select name="status" className="input w-36" defaultValue={sp.status ?? ''}>
                <option value="">Any</option><option value="published">Published</option><option value="active">Active</option>
                <option value="draft">Draft</option><option value="hidden">Hidden</option><option value="rejected">Rejected</option></select></FilterField>
            <FilterField label="Created by">
              <select name="by" className="input w-36" defaultValue={sp.by ?? ''}>
                <option value="">Anyone</option><option value="admin">Admin panel</option><option value="users">App users</option></select></FilterField>
            <FilterField label="Sort by">
              <select name="sort" className="input w-36" defaultValue={sort}>{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></FilterField>
          </>
        ) : (
          <FilterField label="Status">
            <select name="status" className="input w-36" defaultValue={reqStatus}>{REQ_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></FilterField>
        )}
        <DateFields from={from} to={to} />
      </FilterBar>

      <Count n={rows.length} one={view === 'requests' ? 'request' : 'channel'}> · {rangeLabel(from, to)}
        {view === 'requests' && reqStatus === 'all' && <> · {decided.approved} approved · {decided.rejected} rejected · {decided.pending} waiting</>}</Count>

      {view === 'requests' ? (
        !rows.length ? <Empty icon="✓" title="No channel requests here">When app users ask for their own channel, the request shows up here.</Empty> : (
          <div className="space-y-3">
            {rows.map((c) => {
              const cr = c.created_by ? creators.get(c.created_by) : undefined;
              const pending = c.review_status === 'pending';
              return (
                <form key={c.id} action={reviewChannel}
                  className={`flex flex-wrap items-center gap-4 rounded-2xl border p-4 shadow-sm sm:p-5 ${pending ? 'border-amber-200 bg-amber-50/60' : 'border-line bg-white'}`}>
                  <input type="hidden" name="id" value={c.id} /><input type="hidden" name="back" value={back} />
                  <Icon src={icons.get(c.id)} size="lg" />
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="font-semibold text-ink">{pending ? c.name : <Link href={`${BASE}/${c.id}`} className="hover:text-accent">{c.name}</Link>}</p>
                    {c.description && <p className="line-clamp-3 text-sm text-slate-600">{c.description}</p>}
                    <p className="mt-1 text-xs text-muted">by {cr?.email ?? 'unknown creator'} · {cr?.source === 'ads' ? 'ads user' : 'organic user'} · requested {dateTime(c.created_at)}</p>
                  </div>
                  {pending ? (
                    <div className="flex flex-wrap items-center gap-2 max-md:w-full">
                      <label className="sr-only" htmlFor={`aud-${c.id}`}>Audience for {c.name}</label>
                      <select id={`aud-${c.id}`} name="audience" className="input w-auto max-md:w-full" defaultValue="all">{AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                      <Submit name="decision" value="approve" className="btn-success max-md:flex-1">Approve</Submit>
                      <Submit name="decision" value="reject" className="btn-danger max-md:flex-1" confirm={`Reject “${c.name}”?`}>Reject</Submit>
                    </div>
                  ) : c.review_status === 'approved'
                    ? <div className="flex items-center gap-2"><Badge tone="green">Approved</Badge><AudienceBadge audience={c.audience} /></div>
                    : <Badge tone="red">Rejected</Badge>}
                </form>
              );
            })}
          </div>
        )
      ) : !rows.length ? <Empty icon="▦" title="No channels match" action={<Link href={`${BASE}/new`} className="btn-primary">+ New channel</Link>}>Change the filters, or create a channel.</Empty> : (
        <Table className="min-w-[760px]" cards={rows.map((c) => (
          <Link key={c.id} href={`${BASE}/${c.id}`} className={`block ${c.hidden ? 'opacity-60' : ''}`}>
            <RowCard title={<span className="flex items-center gap-3"><Icon src={icons.get(c.id)} size="sm" /><span className="min-w-0">{c.name}
              {c.category && <span className="block text-xs font-normal text-muted">{c.category}</span>}</span></span>}
              aside={c.review_status === 'rejected' ? <Badge tone="red">Rejected</Badge> : c.hidden ? <Badge tone="red">Hidden</Badge> : <StatusBadge status={c.status} />}
              badges={<AudienceBadge audience={c.audience} />}>
              <RowField label="Members"><span className="tabular-nums">{count(c.members_count)}</span></RowField>
              {hasCounts && <RowField label="Folders · posts"><span className="tabular-nums">{count(nFolders(c) ?? 0)} · {count(nPosts(c) ?? 0)}</span></RowField>}
              <RowField label="Created by"><span className="text-xs">{c.created_by ? 'App user' : 'Admin panel'}</span></RowField>
              <RowField label="Created"><span className="text-xs">{dateTime(c.created_at)}</span></RowField>
            </RowCard>
          </Link>
        ))}>
          <thead><tr><th>Channel</th><th>Created by</th><th>Audience</th><th>Status</th><th className="text-right">Members</th>{hasCounts && <><th className="text-right">Folders</th><th className="text-right">Posts</th></>}<th>Created</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={`hover:bg-slate-50 ${c.hidden ? 'opacity-60' : ''}`}>
                <td>
                  <Link href={`${BASE}/${c.id}`} className="flex items-center gap-3 font-medium text-ink hover:text-accent">
                    <Icon src={icons.get(c.id)} size="sm" />
                    <span>{c.name}{c.category && <span className="block text-xs font-normal text-muted">{c.category}</span>}</span>
                  </Link>
                </td>
                <td className="whitespace-nowrap text-xs text-muted">{c.created_by ? 'App user' : 'Admin panel'}</td>
                <td><AudienceBadge audience={c.audience} /></td>
                <td>{c.review_status === 'rejected' ? <Badge tone="red">Rejected</Badge> : c.hidden ? <Badge tone="red">Hidden</Badge> : <StatusBadge status={c.status} />}</td>
                <td className="text-right tabular-nums">{count(c.members_count)}</td>
                {hasCounts && <><td className="text-right tabular-nums">{count(nFolders(c) ?? 0)}</td><td className="text-right tabular-nums">{count(nPosts(c) ?? 0)}</td></>}
                <td className="whitespace-nowrap text-xs text-muted">{dateTime(c.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
