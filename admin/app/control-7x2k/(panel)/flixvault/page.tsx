import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str } from '@/lib/action';
import { Submit } from '@/components/ui';
import { count } from '@/lib/format';
import { APP_NAME } from '@/lib/site';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { AudienceBadge, Badge, btn, Empty, Input, Note, PageHeader, SegmentTabs, Stat, Table, Td, Th, formatDate } from '@/components/fv';

// SkyKeep only (Flixvault has no such page): the channels and posts copied from Flixvault, drawn with Flixvault's
// admin components (tables, tabs, tiles) like every other page.

const BASE = '/control-7x2k/flixvault';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABS = [['channels', 'Channels'], ['posts', 'Posts'], ['reports', 'Reports']] as const;

type Sync = { last_run: string | null; last_ok: string | null; channels: number | null; posts: number | null; error: string | null;
  hidden_channels: number; hidden_posts: number; follows: number; reports_7d: number };
type Named = { name?: string } | { name?: string }[] | null | undefined;
const nameOf = (c: Named) => (Array.isArray(c) ? c[0]?.name : c?.name) ?? '—';

/** Hide or show a copied Flixvault channel/post in this app only. Flixvault itself is never changed. */
async function setHidden(f: FormData) {
  'use server';
  await requireAdmin();
  const type = str(f, 'type'), id = str(f, 'id'), hidden = str(f, 'hidden') === '1';
  const back = str(f, 'back').startsWith(BASE) ? str(f, 'back') : BASE;
  await run(back, hidden ? `Hidden in the ${APP_NAME} app` : `Visible in the ${APP_NAME} app again`, async () => {
    if (!UUID.test(id) || !['channel', 'post'].includes(type)) return { error: { message: 'Choose a valid channel or post.' } };
    const sb = await supabaseServer();
    const { data, error } = await sb.from(type === 'channel' ? 'flixvault_channels' : 'flixvault_posts').update({ hidden }).eq('id', id).select('id');
    return { error: error ?? (!data?.length ? { message: 'Not found.' } : null) };
  });
}

/**
 * Follower number SkyKeep shows for a copied channel (Flixvault's setFollowers). Real follows still add or remove one
 * on top of it. Flixvault itself is never changed.
 */
async function setFollowers(f: FormData) {
  'use server';
  await requireAdmin();
  const id = str(f, 'id');
  const raw = str(f, 'followers').replace(/[\s,]/g, '');
  const back = str(f, 'back').startsWith(BASE) ? str(f, 'back') : BASE;
  await run(back, `Followers set to ${Number(raw).toLocaleString('en-IN')} in the ${APP_NAME} app`, async () => {
    if (!UUID.test(id)) return { error: { message: 'Choose a valid channel.' } };
    if (!/^\d{1,10}$/.test(raw)) return { error: { message: 'Type the number of followers, for example 15000.' } };
    const sb = await supabaseServer();
    const args = { p_channel_id: id, p_shown: Number(raw) };
    let r = await sb.rpc('admin_flixvault_set_followers', args);
    if (isMissing(r.error)) r = await sb.rpc('admin_set_followers', args);
    return isMissing(r.error) ? { error: { message: MISSING_NOTE } } : r;
  });
}

function FollowersForm({ id, shown, back }: { id: string; shown: number; back: string }) {
  return (
    <form action={setFollowers} className="flex justify-end gap-1 max-md:justify-start">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
      <Input name="followers" inputMode="numeric" pattern="[0-9, ]{1,13}" defaultValue={shown} className="w-28! text-right tabular-nums" aria-label="Followers shown" required />
      <Submit className={btn('secondary')}>Set</Submit>
    </form>
  );
}

function HideForm({ type, id, hidden, back }: { type: 'channel' | 'post'; id: string; hidden: boolean; back: string }) {
  return (
    <form action={setHidden}>
      <input type="hidden" name="type" value={type} /><input type="hidden" name="id" value={id} />
      <input type="hidden" name="hidden" value={hidden ? '0' : '1'} /><input type="hidden" name="back" value={back} />
      <Submit className={btn(hidden ? 'success' : 'danger')} confirm={hidden ? undefined : `Hide this ${type} in the ${APP_NAME} app? Flixvault is not changed.`}>{hidden ? 'Show' : 'Hide'}</Submit>
    </form>
  );
}

const audienceBadge = (a: string) => <AudienceBadge audience={a} />;
const hiddenBadge = <span className="mt-1 inline-block"><Badge tone="red">Hidden in {APP_NAME}</Badge></span>;

export default async function Flixvault({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : 'channels';
  const term = (sp.q ?? '').replace(/[%_,()]/g, ' ').trim();
  const back = `${BASE}?tab=${tab}${term ? `&q=${encodeURIComponent(term)}` : ''}`;
  const sb = await supabaseServer();

  const { data: syncData, error: syncError } = await sb.rpc('admin_flixvault_sync');
  const sync = (syncData ?? null) as Sync | null;
  let problem = syncError?.message ?? null;
  let body: React.ReactNode;

  if (tab === 'channels') {
    let q = sb.from('flixvault_channels').select('*').order('members_count', { ascending: false }).limit(300);
    if (term) q = q.ilike('name', `%${term}%`);
    const [{ data: rows, error }, { data: stats }] = await Promise.all([q, sb.rpc('admin_flixvault_channel_stats')]);
    problem ??= error?.message ?? null;
    const byId = new Map(((stats ?? []) as { channel_id: string; follows: number; blocks: number; reports: number }[]).map((s) => [s.channel_id, s]));
    body = !rows?.length ? <Empty icon="▦">{term ? 'No channels match. Try another name.' : 'No Flixvault channels copied yet. They appear here after the next copy (every 10 minutes).'}</Empty> : (
      <Table>
        <thead><tr><Th>Channel</Th><Th>Category</Th><Th>Audience</Th><Th className="text-right">Flixvault followers</Th><Th className="text-right">Followers shown in {APP_NAME}</Th>
          <Th className="text-right">{APP_NAME} follows</Th><Th className="text-right">Blocked by</Th><Th className="text-right">Reports</Th><Th /></tr></thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((c) => {
            const s = byId.get(c.id);
            return (
              <tr key={c.id}>
                <Td main>
                  <div className="flex items-center gap-2 font-medium text-gray-900">
                    {c.icon_url
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={c.icon_url} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" />
                      : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-sm font-bold text-brand-700">{String(c.name).charAt(0).toUpperCase()}</span>}
                    {c.name}
                  </div>
                  {c.hidden && hiddenBadge}
                </Td>
                <Td label="Category">{c.category ?? '—'}</Td>
                <Td side>{audienceBadge(c.audience)}</Td>
                <Td className="text-right tabular-nums" label="Flixvault followers">{count(c.members_count)}</Td>
                <Td className="text-right tabular-nums" label="Shown in app">
                  <FollowersForm id={c.id} shown={Number(c.members_count ?? 0) + Number(c.followers_offset ?? 0)} back={back} />
                  {!!c.followers_offset && <span className="text-xs text-gray-500">{c.followers_offset > 0 ? '+' : ''}{count(c.followers_offset)} added</span>}
                </Td>
                <Td className="text-right tabular-nums" label={`${APP_NAME} follows`}>{count(s?.follows)}</Td>
                <Td className="text-right tabular-nums" label="Blocked by">{count(s?.blocks)}</Td>
                <Td className="text-right tabular-nums" label="Reports">{s?.reports ? <Badge tone="amber">{s.reports}</Badge> : 0}</Td>
                <Td actions><HideForm type="channel" id={c.id} hidden={c.hidden} back={back} /></Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    );
  } else if (tab === 'posts') {
    let q = sb.from('flixvault_posts').select('id,title,audience,published_at,view_count,hidden,flixvault_channels(name),flixvault_items(thumb_url,is_premium,position)')
      .order('published_at', { ascending: false }).limit(300);
    if (term) q = q.ilike('title', `%${term}%`);
    const { data: rows, error } = await q;
    problem ??= error?.message ?? null;
    body = !rows?.length ? <Empty icon="▶">{term ? 'No Flixvault posts match. Try another title.' : 'No Flixvault posts yet. They appear here after the next copy (every 10 minutes).'}</Empty> : (
      <Table>
        <thead><tr><Th /><Th>Title</Th><Th>Channel</Th><Th>Audience</Th><Th>Premium</Th><Th className="text-right">Flixvault views</Th><Th>Published</Th><Th /></tr></thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((p) => {
            const items = (p.flixvault_items ?? []) as { thumb_url: string | null; is_premium: boolean; position: number }[];
            const thumb = [...items].sort((a, b) => a.position - b.position).find((i) => i.thumb_url)?.thumb_url;
            return (
              <tr key={p.id}>
                <Td className="w-20">
                  <div className="grid h-12 w-20 place-items-center overflow-hidden rounded-md bg-gray-100 text-[10px] text-gray-500">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" /> : 'No image'}
                  </div>
                </Td>
                <Td main><span className="font-medium text-gray-900">{p.title}</span>{p.hidden && <div>{hiddenBadge}</div>}</Td>
                <Td label="Channel">{nameOf(p.flixvault_channels as Named)}</Td>
                <Td side>{audienceBadge(p.audience)}</Td>
                <Td label="Premium">{items.some((i) => i.is_premium) ? <Badge tone="amber">👑 Premium</Badge> : <span className="text-gray-500">Free</span>}</Td>
                <Td className="text-right tabular-nums" label="Flixvault views">{count(p.view_count)}</Td>
                <Td className="whitespace-nowrap text-xs text-gray-600" label="Published">{formatDate(p.published_at)}</Td>
                <Td actions><HideForm type="post" id={p.id} hidden={p.hidden} back={back} /></Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    );
  } else {
    // A report is about a post, or (newer apps) about a whole channel, with optional details text.
    type Report = { id: number; post_id: string | null; channel_id?: string | null; reason: string; details?: string | null; created_at: string };
    const { data, error } = await sb.from('flixvault_reports').select('*').order('created_at', { ascending: false }).limit(300);
    problem ??= error?.message ?? null;
    const rows = (data ?? []) as Report[];
    const postIds = [...new Set(rows.map((r) => r.post_id).filter((x): x is string => !!x))];
    const chanIds = [...new Set(rows.map((r) => r.channel_id).filter((x): x is string => !!x))];
    const [{ data: posts }, { data: chans }] = await Promise.all([
      postIds.length ? sb.from('flixvault_posts').select('id,title,hidden,flixvault_channels(name)').in('id', postIds)
        : Promise.resolve({ data: [] as { id: string; title: string; hidden: boolean; flixvault_channels: unknown }[] }),
      chanIds.length ? sb.from('flixvault_channels').select('id,name,hidden').in('id', chanIds)
        : Promise.resolve({ data: [] as { id: string; name: string; hidden: boolean }[] }),
    ]);
    const postById = new Map((posts ?? []).map((p) => [p.id, p]));
    const chanById = new Map((chans ?? []).map((c) => [c.id, c]));
    const channelReports = rows.filter((r) => !r.post_id && r.channel_id).length;
    body = (
      <>
        <p className="mb-3 text-sm text-gray-500"><b className="text-gray-800">{count(rows.length)}</b> reports · {count(rows.length - channelReports)} about videos · {count(channelReports)} about whole channels</p>
        {!rows.length ? <Empty icon="✓">No reports. Nobody using {APP_NAME} has reported a Flixvault video or channel.</Empty> : (
          <Table>
            <thead><tr><Th>Reported</Th><Th>Channel</Th><Th>Reason</Th><Th>Details</Th><Th>When</Th><Th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => {
                const p = r.post_id ? postById.get(r.post_id) : undefined;
                const c = !r.post_id && r.channel_id ? chanById.get(r.channel_id) : undefined;
                return (
                  <tr key={r.id}>
                    <Td main>
                      {r.post_id
                        ? (p ? <span className="font-medium">{p.title}</span> : <span className="text-gray-500">Video no longer on Flixvault</span>)
                        : <Badge tone="purple">Whole channel</Badge>}
                      {(p?.hidden || c?.hidden) && <div>{hiddenBadge}</div>}
                    </Td>
                    <Td label="Channel">{r.post_id ? nameOf(p?.flixvault_channels as Named) : (c?.name ?? <span className="text-gray-500">No longer on Flixvault</span>)}</Td>
                    <Td side><Badge tone="amber">{r.reason}</Badge></Td>
                    <Td className="max-w-xs whitespace-pre-wrap break-words text-xs" label="Details">{r.details || '—'}</Td>
                    <Td className="whitespace-nowrap text-xs text-gray-600" label="When">{formatDate(r.created_at)}</Td>
                    <Td actions>{p ? <HideForm type="post" id={p.id} hidden={p.hidden} back={back} /> : c ? <HideForm type="channel" id={c.id} hidden={c.hidden} back={back} /> : null}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader title="Flixvault content" subtitle={`Channels and videos copied from Flixvault every 10 minutes, with the same ads and organic rules. Hiding something here only hides it in ${APP_NAME}.`} />
      {problem && <Note>Could not load Flixvault data: {problem}</Note>}
      <div className="mb-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Channels copied" value={count(sync?.channels)} icon="▦" tone="brand" />
        <Stat label="Posts copied" value={count(sync?.posts)} icon="▶" tone="purple" />
        <Stat label="Last copy" value={<span className="text-base">{sync?.last_ok ? formatDate(sync.last_ok) : 'Not yet'}</span>} icon="⟳" tone="green" />
        <Stat label="Reports (7 days)" value={count(sync?.reports_7d)} icon="⚑" tone="amber" href={`${BASE}?tab=reports`} />
      </div>
      {sync?.error && <Note>Last copy attempt had a problem: {sync.error}. {APP_NAME} keeps showing the previous copy.</Note>}
      {sync && <p className="mb-5 text-xs text-gray-500">Hidden in {APP_NAME}: <b className="text-gray-800">{count(sync.hidden_channels)}</b> channels · <b className="text-gray-800">{count(sync.hidden_posts)}</b> posts · <b className="text-gray-800">{count(sync.follows)}</b> follows in {APP_NAME} · last attempt {formatDate(sync.last_run)}</p>}
      <SegmentTabs className="mb-4" items={TABS.map(([k, l]) => ({ href: `${BASE}?tab=${k}`, label: k === 'reports' && sync?.reports_7d ? `${l} (${sync.reports_7d})` : l, active: k === tab }))} />
      {tab !== 'reports' && (
        <form className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
          <input type="hidden" name="tab" value={tab} />
          <label className="flex min-w-44 flex-1 flex-col gap-1 text-xs font-medium text-gray-600">
            Search
            <Input name="q" defaultValue={term} placeholder={tab === 'channels' ? 'Channel name' : 'Post title'} />
          </label>
          <div className="flex items-center gap-3">
            <button type="submit" className={btn()}>Search</button>
            <a href={`${BASE}?tab=${tab}`} className="text-sm font-medium text-gray-500 hover:text-gray-800 max-md:inline-flex max-md:min-h-10 max-md:items-center max-md:px-2">Reset</a>
          </div>
        </form>
      )}
      {body}
    </>
  );
}
