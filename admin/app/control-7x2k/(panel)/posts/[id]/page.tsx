import { redirect } from 'next/navigation';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { AudienceBadge, BackLink, Badge, PageHeader, StatusBadge } from '@/components/admin';
import { dateTime } from '@/lib/format';
import { PostEditor } from '../editor';
import { postChannels } from '../channels';

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAdmin();
  const { id } = await params;
  const sb = await supabaseServer();
  const [channels, { data: post }] = await Promise.all([
    postChannels(sb, me),
    sb.from('posts').select('*, post_items(*)').eq('id', id).maybeSingle(),
  ]);
  // A deleted post's link lands on the list with a note instead of a bare 404.
  if (!post) redirect(`/control-7x2k/posts?err=${encodeURIComponent('That post no longer exists. It may have been deleted.')}`);
  const channel = channels.find((c) => c.id === post.channel_id);
  return (
    <>
      <BackLink href={`/control-7x2k/posts?channel=${post.channel_id}`}>{channel?.name ?? 'Posts'}</BackLink>
      <PageHeader title={post.title || 'Untitled post'}
        subtitle={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={post.status} /><AudienceBadge audience={post.audience} />
          {post.hidden && <Badge tone="red">Hidden</Badge>}<span>Created {dateTime(post.created_at)}{post.status === 'scheduled' ? ` · publishes ${dateTime(post.publish_at)}` : ''}</span></span>} />
      <PostEditor key={post.id} channels={channels} post={post} />
    </>
  );
}
