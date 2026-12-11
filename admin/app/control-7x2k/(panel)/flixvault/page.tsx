import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str } from '@/lib/action';
import { Submit } from '@/components/ui';
import { count, dateTime } from '@/lib/format';
import { APP_NAME } from '@/lib/site';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { AudienceBadge, Badge, Empty, FilterBar, FilterField, PageHeader, RowCard, RowField, SegmentTabs, Stat, Table } from '@/components/admin';
import { Note } from '@/components/report';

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

function FollowersForm({ id, shown, back, phone }: { id: string; shown: number; back: string; phone?: boolean }) {
  return (
    <form action={setFollowers} className={phone ? 'flex gap-2' : 'flex justify-end gap-1'}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
      <input name="followers" inputMode="numeric" pattern="[0-9, ]{1,13}" defaultValue={shown} className={phone ? 'input min-w-0 flex-1 tabular-nums' : 'input w-28 text-right'} aria-label="Followers shown" required />
      <Submit className="btn-ghost">Set</Submit>
    </form>
  );
}

function HideForm({ type, id, hidden, back, phone }: { type: 'channel' | 'post'; id: string; hidden: boolean; back: string; phone?: boolean }) {
  return (
    <form action={setHidden}>
      <input type="hidden" name="type" value={type} /><input type="hidden" name="id" value={id} />
      <input type="hidden" name="hidden" value={hidden ? '0' : '1'} /><input type="hidden" name="back" value={back} />
      <Submit className={`${hidden ? 'btn-success' : 'btn-danger'}${phone ? ' w-full' : ''}`} confirm={hidden ? undefined : `Hide this ${type} in the ${APP_NAME} app? Flixvault is not changed.`}>{hidden ? 'Show' : 'Hide'}</Submit>
    </form>
  );
}

const audienceBadge = (a: string) => <AudienceBadge audience={a} />;
const hiddenBadge = <Badge tone="red" className="mt-1">Hidden in {APP_NAME}</Badge>;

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
    body = (
      <Table className="min-w-[900px]" cards={rows?.length ? rows.map((c) => {
        const s = byId.get(c.id);
        return (
          <RowCard key={c.id}
            title={<span className="flex items-center gap-2">
              {c.icon_url
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={c.icon_url} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" />
                : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent/10 text-sm font-bold text-accent">{String(c.name).charAt(0).toUpperCase()}</span>}
              <span className="min-w-0">{c.name}{c.category && <span className="block text-xs font-normal text-muted">{c.category}</span>}</span></span>}
            aside={s?.reports ? <Badge tone="amber">{s.reports} report{s.reports === 1 ? '' : 's'}</Badge> : undefined}
            badges={<>{audienceBadge(c.audience)}{c.hidden && <Badge tone="red">Hidden in {APP_NAME}</Badge>}</>}
            actions={<div className="space-y-3">
              <div><p className="mb-1 text-xs text-muted">Followers shown in {APP_NAME}{c.followers_offset ? ` (${c.followers_offset > 0 ? '+' : ''}${count(c.followers_offset)} added)` : ''}</p>
                <FollowersForm id={c.id} shown={Number(c.members_count ?? 0) + Number(c.followers_offset ?? 0)} back={back} phone /></div>
              <HideForm type="channel" id={c.id} hidden={c.hidden} back={back} phone /></div>}>
            <RowField label="Flixvault followers"><span className="tabular-nums">{count(c.members_count)}</span></RowField>
            <RowField label={`${APP_NAME} follows`}><span className="tabular-nums">{count(s?.follows)}</span></RowField>
            <RowField label="Blocked by"><span className="tabular-nums">{count(s?.blocks)}</span></RowField>
          </RowCard>
        );
      }) : <Empty icon="▦" title={term ? 'No channels match' : 'No Flixvault channels copied yet'}>{term ? 'Try another name.' : 'They appear here after the next copy (every 10 minutes).'}</Empty>}>
        <thead><tr><th>Channel</th><th>Category</th><th>Audience</th><th className="text-right">Flixvault followers</th><th className="text-right">Followers shown in {APP_NAME}</th><th className="text-right">{APP_NAME} follows</th><th className="text-right">Blocked by</th><th className="text-right">Reports</th><th /></tr></thead>
        <tbody>
          {(rows ?? []).map((c) => {
            const s = byId.get(c.id);
            return (
              <tr key={c.id}>
                <td>
                  <div className="flex items-center gap-2 font-medium text-ink">
                    {c.icon_url
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={c.icon_url} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" />
                      : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent/10 text-sm font-bold text-accent">{String(c.name).charAt(0).toUpperCase()}</span>}
                    {c.name}
                  </div>
                  {c.hidden && hiddenBadge}
                </td>
                <td>{c.category ?? '—'}</td><td>{audienceBadge(c.audience)}</td>
                <td className="text-right tabular-nums">{count(c.members_count)}</td>
                <td className="text-right tabular-nums"><FollowersForm id={c.id} shown={Number(c.members_count ?? 0) + Number(c.followers_offset ?? 0)} back={back} />
                  {!!c.followers_offset && <span className="text-xs text-muted">{c.followers_offset > 0 ? '+' : ''}{count(c.followers_offset)} added</span>}</td>
                <td className="text-right tabular-nums">{count(s?.follows)}</td>
                <td className="text-right tabular-nums">{count(s?.blocks)}</td>
                <td className="text-right tabular-nums">{s?.reports ? <Badge tone="amber">{s.reports}</Badge> : 0}</td>
                <td><HideForm type="channel" id={c.id} hidden={c.hidden} back={back} /></td>
              </tr>
            );
          })}
          {!rows?.length && <tr><td colSpan={9}><Empty plain icon="▦" title={term ? 'No channels match' : 'No Flixvault channels copied yet'}>{term ? 'Try another name.' : 'They appear here after the next copy (every 10 minutes).'}</Empty></td></tr>}
        </tbody>
      </Table>
    );
  } else if (tab === 'posts') {
    let q = sb.from('flixvault_posts').select('id,title,audience,published_at,view_count,hidden,flixvault_channels(name),flixvault_items(thumb_url,is_premium,position)')
      .order('published_at', { ascending: false }).limit(300);
    if (term) q = q.ilike('title', `%${term}%`);
    const { data: rows, error } = await q;
    problem ??= error?.message ?? null;
    body = (
      <Table className="min-w-[760px]" cards={rows?.length ? rows.map((p) => {
        const items = (p.flixvault_items ?? []) as { thumb_url: string | null; is_premium: boolean; position: number }[];
        const thumb = [...items].sort((a, b) => a.position - b.position).find((i) => i.thumb_url)?.thumb_url;
        return (
          <RowCard key={p.id}
            title={<span className="flex items-start gap-3">
              <span className="grid h-12 w-20 shrink-0 place-items-center overflow-hidden rounded-md bg-slate-100 text-[10px] font-normal text-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" /> : 'No image'}
              </span>
              <span className="min-w-0">{p.title}<span className="block text-xs font-normal text-muted">{nameOf(p.flixvault_channels as Named)}</span></span></span>}
            badges={<>{audienceBadge(p.audience)}{items.some((i) => i.is_premium) ? <Badge tone="amber">Premium</Badge> : <Badge>Free</Badge>}{p.hidden && <Badge tone="red">Hidden in {APP_NAME}</Badge>}</>}
            actions={<HideForm type="post" id={p.id} hidden={p.hidden} back={back} phone />}>
            <RowField label="Flixvault views"><span className="tabular-nums">{count(p.view_count)}</span></RowField>
            <RowField label="Published"><span className="text-xs">{dateTime(p.published_at)}</span></RowField>
          </RowCard>
        );
      }) : <Empty icon="▶" title="No Flixvault posts match">{term ? 'Try another title.' : 'They appear here after the next copy (every 10 minutes).'}</Empty>}>
        <thead><tr><th /><th>Title</th><th>Channel</th><th>Audience</th><th>Premium</th><th className="text-right">Flixvault views</th><th>Published</th><th /></tr></thead>
        <tbody>
          {(rows ?? []).map((p) => {
            const items = (p.flixvault_items ?? []) as { thumb_url: string | null; is_premium: boolean; position: number }[];
            const thumb = [...items].sort((a, b) => a.position - b.position).find((i) => i.thumb_url)?.thumb_url;
            return (
              <tr key={p.id}>
                <td className="w-20">
                  <div className="grid h-12 w-20 place-items-center overflow-hidden rounded-md bg-slate-100 text-[10px] text-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" /> : 'No image'}
                  </div>
                </td>
                <td><span className="font-medium text-ink">{p.title}</span>{p.hidden && <div>{hiddenBadge}</div>}</td>
                <td>{nameOf(p.flixvault_channels as Named)}</td><td>{audienceBadge(p.audience)}</td>
                <td>{items.some((i) => i.is_premium) ? <Badge tone="amber">Premium</Badge> : <span className="text-muted">Free</span>}</td>
                <td className="text-right tabular-nums">{count(p.view_count)}</td>
                <td className="whitespace-nowrap text-xs text-muted">{dateTime(p.published_at)}</td>
                <td><HideForm type="post" id={p.id} hidden={p.hidden} back={back} /></td>
              </tr>
            );
          })}
          {!rows?.length && <tr><td colSpan={8}><Empty plain icon="▶" title="No Flixvault posts match">{term ? 'Try another title.' : 'They appear here after the next copy (every 10 minutes).'}</Empty></td></tr>}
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
        <p className="mb-3 text-sm text-muted"><b className="text-ink">{count(rows.length)}</b> reports · {count(rows.length - channelReports)} about videos · {count(channelReports)} about whole channels</p>
        <Table className="min-w-[820px]" cards={rows.length ? rows.map((r) => {
          const p = r.post_id ? postById.get(r.post_id) : undefined;
          const c = !r.post_id && r.channel_id ? chanById.get(r.channel_id) : undefined;
          return (
            <RowCard key={r.id}
              title={r.post_id ? (p ? p.title : <span className="font-normal text-muted">Video no longer on Flixvault</span>) : <Badge tone="purple">Whole channel</Badge>}
              sub={r.post_id ? nameOf(p?.flixvault_channels as Named) : (c?.name ?? 'No longer on Flixvault')}
              aside={<Badge tone="amber">{r.reason}</Badge>}
              badges={(p?.hidden || c?.hidden) ? <Badge tone="red">Hidden in {APP_NAME}</Badge> : undefined}
              actions={p ? <HideForm type="post" id={p.id} hidden={p.hidden} back={back} phone /> : c ? <HideForm type="channel" id={c.id} hidden={c.hidden} back={back} phone /> : undefined}>
              {r.details && <div className="whitespace-pre-wrap break-words rounded-lg bg-bg px-3 py-2 text-xs text-slate-700">{r.details}</div>}
              <RowField label="When"><span className="text-xs">{dateTime(r.created_at)}</span></RowField>
            </RowCard>
          );
        }) : <Empty icon="✓" title="No reports">Nobody using {APP_NAME} has reported a Flixvault video or channel.</Empty>}>
          <thead><tr><th>Reported</th><th>Channel</th><th>Reason</th><th>Details</th><th>When</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => {
              const p = r.post_id ? postById.get(r.post_id) : undefined;
              const c = !r.post_id && r.channel_id ? chanById.get(r.channel_id) : undefined;
              return (
                <tr key={r.id}>
                  <td>
                    {r.post_id
                      ? (p ? <span className="font-medium">{p.title}</span> : <span className="text-muted">Video no longer on Flixvault</span>)
                      : <Badge tone="purple">Whole channel</Badge>}
                    {(p?.hidden || c?.hidden) && <div>{hiddenBadge}</div>}
                  </td>
                  <td>{r.post_id ? nameOf(p?.flixvault_channels as Named) : (c?.name ?? <span className="text-muted">No longer on Flixvault</span>)}</td>
                  <td><Badge tone="amber">{r.reason}</Badge></td>
                  <td className="max-w-xs whitespace-pre-wrap break-words text-xs">{r.details || <span className="text-muted">—</span>}</td>
                  <td className="whitespace-nowrap text-xs text-muted">{dateTime(r.created_at)}</td>
                  <td>{p ? <HideForm type="post" id={p.id} hidden={p.hidden} back={back} /> : c ? <HideForm type="channel" id={c.id} hidden={c.hidden} back={back} /> : null}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={6}><Empty plain icon="✓" title="No reports">Nobody using {APP_NAME} has reported a Flixvault video or channel.</Empty></td></tr>}
          </tbody>
        </Table>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Flixvault content" subtitle={`Channels and videos copied from Flixvault every 10 minutes, with the same ads and organic rules. Hiding something here only hides it in ${APP_NAME}.`} />
      {problem && <Note>Could not load Flixvault data: {problem}</Note>}
      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Channels copied" value={count(sync?.channels)} icon="▦" tone="accent" />
        <Stat label="Posts copied" value={count(sync?.posts)} icon="▶" tone="purple" />
        <Stat label="Last copy" value={sync?.last_ok ? dateTime(sync.last_ok) : 'Not yet'} icon="⟳" tone="green" small />
        <Stat label="Reports (7 days)" value={count(sync?.reports_7d)} icon="⚑" tone="amber" href={`${BASE}?tab=reports`} />
      </div>
      {sync?.error && <Note>Last copy attempt had a problem: {sync.error}. {APP_NAME} keeps showing the previous copy.</Note>}
      {sync && <p className="mb-5 text-xs text-muted">Hidden in {APP_NAME}: <b className="text-ink">{count(sync.hidden_channels)}</b> channels · <b className="text-ink">{count(sync.hidden_posts)}</b> posts · <b className="text-ink">{count(sync.follows)}</b> follows in {APP_NAME} · last attempt {dateTime(sync.last_run)}</p>}
      <SegmentTabs label="Sections" items={TABS.map(([k, l]) => ({ href: `${BASE}?tab=${k}`, label: l, active: k === tab, count: k === 'reports' ? sync?.reports_7d : undefined }))} />
      {tab !== 'reports' && (
        <FilterBar reset={`${BASE}?tab=${tab}`} apply="Search">
          <input type="hidden" name="tab" value={tab} />
          <FilterField label="Search" grow><input name="q" defaultValue={term} className="input" placeholder={tab === 'channels' ? 'Channel name' : 'Post title'} /></FilterField>
        </FilterBar>
      )}
      {body}
    </>
  );
}
