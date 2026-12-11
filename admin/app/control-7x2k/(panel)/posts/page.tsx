import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { AudienceBadge, Badge, Count, Empty, FilterBar, FilterField, PageHeader, RowCard, RowField, StatusBadge, Table } from '@/components/admin';
import { DateFields, DatePresets, urlWith } from '@/components/report';
import { count, dateTime } from '@/lib/format';
import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { postChannels } from './channels';

const BASE = '/control-7x2k/posts';
type SP = { channel?: string; status?: string; audience?: string; edit?: string; q?: string; sort?: string; from?: string; to?: string };
const SORTS = [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['publish', 'Publish time'], ['title', 'Title A–Z']] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Posts({ searchParams }: { searchParams: Promise<SP> }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  // Old ?edit= links open the post's own page now.
  if (sp.edit) redirect(sp.edit === 'new' ? `${BASE}/new${sp.channel ? `?channel=${encodeURIComponent(sp.channel)}` : ''}` : `${BASE}/${encodeURIComponent(sp.edit)}`);
  const sb = await supabaseServer();
  const channels = await postChannels(sb, me);
  const ids = channels.map((c) => c.id);
  const channel = sp.channel && UUID.test(sp.channel) ? sp.channel : undefined;
  const from = isDate(sp.from) ? sp.from : undefined;
  const to = isDate(sp.to) ? sp.to : undefined;
  const sort = SORTS.some(([k]) => k === sp.sort) ? sp.sort! : 'newest';
  const term = (sp.q ?? '').replace(/[%_,()\\]/g, ' ').trim();
  const keep = { channel, status: sp.status, audience: sp.audience, q: term || undefined, sort: sort === 'newest' ? undefined : sort, from, to };

  let q = sb.from('posts').select('id,title,status,audience,publish_at,hidden,created_at,channel_id,post_items(count)').limit(300);
  if (sort === 'oldest') q = q.order('created_at', { ascending: true });
  else if (sort === 'publish') q = q.order('publish_at', { ascending: false, nullsFirst: false });
  else if (sort === 'title') q = q.order('title', { ascending: true });
  else q = q.order('created_at', { ascending: false });
  if (channel) q = q.eq('channel_id', channel); else if (me.role === 'content') q = q.in('channel_id', ids);
  if (sp.status) q = q.eq('status', sp.status);
  if (sp.audience) q = q.eq('audience', sp.audience);
  if (term) q = q.ilike('title', `%${term}%`);
  if (dayStart(from)) q = q.gte('created_at', dayStart(from)!);
  if (dayEnd(to)) q = q.lt('created_at', dayEnd(to)!);
  const { data: posts = [] } = await q;
  const name = new Map(channels.map((c) => [c.id, c.name]));
  const newHref = channel ? `${BASE}/new?channel=${channel}` : `${BASE}/new`;

  return (
    <>
      <PageHeader title="Posts" subtitle="Everything posted to your channels. Published posts appear in the app."
        action={channels.length ? <Link href={newHref} className="btn-primary">+ New post</Link> : <Link href="/control-7x2k/channels/new" className="btn-primary">Create a channel first</Link>} />

      <DatePresets className="mb-3" from={from} to={to} href={(f, t) => urlWith(BASE, keep, { from: f, to: t })} />
      <FilterBar reset={BASE}>
        <FilterField label="Search" grow><input name="q" className="input" defaultValue={term} placeholder="Post title" /></FilterField>
        <FilterField label="Channel">
          <select name="channel" className="input w-44" defaultValue={channel ?? ''}><option value="">All channels</option>
            {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FilterField>
        <FilterField label="Audience">
          <select name="audience" className="input w-36" defaultValue={sp.audience ?? ''}><option value="">Any audience</option>
            <option value="all">Everyone</option><option value="organic">Organic only</option><option value="ads">Ads only</option></select></FilterField>
        <FilterField label="Status">
          <select name="status" className="input w-36" defaultValue={sp.status ?? ''}><option value="">Any status</option>
            {['draft', 'published', 'scheduled'].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</select></FilterField>
        <FilterField label="Sort by">
          <select name="sort" className="input w-36" defaultValue={sort}>{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></FilterField>
        <DateFields from={from} to={to} fromLabel="Uploaded from" toLabel="to" />
      </FilterBar>

      <Count n={posts?.length ?? 0} one="post">{` · ${rangeLabel(from, to)}`}{(posts?.length ?? 0) >= 300 ? ' · newest 300 shown' : ''}</Count>

      {!posts?.length ? <Empty icon="▶" title="No posts match" action={channels.length ? <Link href={newHref} className="btn-primary">+ New post</Link> : <Link href="/control-7x2k/channels/new" className="btn-primary">Create a channel</Link>}>{channels.length ? 'Change the filters, or create a post.' : 'Posts live inside channels, so create a channel first.'}</Empty> : (
        <Table className="min-w-[760px]" cards={posts.map((p) => (
          <Link key={p.id} href={`${BASE}/${p.id}`} className={`block ${p.hidden ? 'opacity-60' : ''}`}>
            <RowCard title={p.title} sub={name.get(p.channel_id) ?? '—'} aside={<StatusBadge status={p.status} />}
              badges={<><AudienceBadge audience={p.audience} />{p.hidden && <Badge tone="red">Hidden</Badge>}</>}>
              {p.status === 'scheduled' && <RowField label="Publishes"><span className="text-xs">{dateTime(p.publish_at)}</span></RowField>}
              <RowField label="Media"><span className="tabular-nums">{count((p.post_items as unknown as { count: number }[])?.[0]?.count ?? 0)}</span></RowField>
              <RowField label="Created"><span className="text-xs">{dateTime(p.created_at)}</span></RowField>
            </RowCard>
          </Link>
        ))}>
          <thead><tr><th>Post</th><th>Channel</th><th>Audience</th><th>Status</th><th className="text-right">Media</th><th>Created</th></tr></thead>
          <tbody>
            {posts.map((p) => (
              <tr key={p.id} className={`hover:bg-slate-50 ${p.hidden ? 'opacity-60' : ''}`}>
                <td><Link href={`${BASE}/${p.id}`} className="font-medium text-ink hover:text-accent">{p.title}</Link>
                  {p.hidden && <span className="ml-2"><Badge tone="red">Hidden</Badge></span>}</td>
                <td className="whitespace-nowrap">{name.get(p.channel_id) ?? '—'}</td>
                <td><AudienceBadge audience={p.audience} /></td>
                <td><StatusBadge status={p.status} />{p.status === 'scheduled' && <span className="mt-1 block text-xs text-muted">{dateTime(p.publish_at)}</span>}</td>
                <td className="text-right tabular-nums">{count((p.post_items as unknown as { count: number }[])?.[0]?.count ?? 0)}</td>
                <td className="whitespace-nowrap text-xs text-muted">{dateTime(p.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
