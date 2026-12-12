import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { urlWith } from '@/components/report';
import { AudienceBadge, Badge, Button, DatePresets, Empty, Input, LinkButton, PageHeader, Select, StatusBadge, Table, Td, Th, formatDate } from '@/components/fv';
import { dayEnd, dayStart, isDate } from '@/lib/dates';

// Flixvault's Posts page, on SkyKeep's posts table.
import { postChannels } from './channels';

const BASE = '/control-7x2k/posts';
type SP = { channel?: string; status?: string; audience?: string; edit?: string; q?: string; sort?: string; from?: string; to?: string };
const SORTS = [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['publish', 'Latest published'], ['title', 'Title A–Z']] as const;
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
      <PageHeader title="Posts" subtitle="Everything posted to channels. Published posts appear in the app's Explore and Feed."
        action={channels.length ? <LinkButton href={newHref}>New post</LinkButton> : <LinkButton href="/control-7x2k/channels/new">Create a channel first</LinkButton>} />

      <DatePresets className="mb-3" from={from} to={to} href={(f, t) => urlWith(BASE, keep, { from: f, to: t })} />
      <form className="mb-4 grid gap-3 sm:grid-cols-4 lg:grid-cols-8">
        <Input name="q" defaultValue={term} placeholder="Search titles" aria-label="Search titles" />
        <Select name="channel" defaultValue={channel ?? ''} aria-label="Channel">
          <option value="">All channels</option>
          {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select name="audience" defaultValue={sp.audience ?? ''} aria-label="Audience">
          <option value="">Any audience</option>
          <option value="all">Everyone</option><option value="organic">Organic users only</option><option value="ads">Ads users only</option>
        </Select>
        <Select name="status" defaultValue={sp.status ?? ''} aria-label="Status">
          <option value="">Any status</option>
          {['draft', 'published', 'scheduled'].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
        </Select>
        <Select name="sort" defaultValue={sort} aria-label="Sort">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        <Input type="date" name="from" defaultValue={from ?? ''} aria-label="Uploaded from" title="Uploaded from" />
        <Input type="date" name="to" defaultValue={to ?? ''} aria-label="Uploaded to" title="Uploaded to" />
        <Button variant="secondary" type="submit">Filter</Button>
      </form>

      {!posts?.length ? <Empty>{channels.length ? 'No posts match. Create a post to get started.' : 'Posts live inside channels, so create a channel first.'}</Empty> : (
        <Table>
          <thead>
            <tr><Th>Post</Th><Th>Channel</Th><Th>Audience</Th><Th>Status</Th><Th>Media</Th><Th>Publish time</Th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {posts.map((p) => (
              <tr key={p.id} className="hover:bg-gray-50">
                <Td main>
                  <Link href={`${BASE}/${p.id}`} className="flex items-center gap-3 font-medium text-gray-900 hover:text-brand-700">
                    <span className="h-10 w-10 shrink-0 rounded bg-gray-100" />
                    {p.title}
                  </Link>
                </Td>
                <Td label="Channel">{name.get(p.channel_id) ?? '—'}</Td>
                <Td label="Audience"><AudienceBadge audience={p.audience} /></Td>
                <Td side>{p.hidden ? <Badge tone="red">Hidden</Badge> : <StatusBadge status={p.status} />}</Td>
                <Td label="Media">{(p.post_items as unknown as { count: number }[])?.[0]?.count ?? 0}</Td>
                <Td className="whitespace-nowrap" label="Publish time">{formatDate(p.publish_at ?? p.created_at)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
