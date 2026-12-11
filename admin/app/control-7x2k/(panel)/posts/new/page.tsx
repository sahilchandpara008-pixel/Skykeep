import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { BackLink, Card, PageHeader } from '@/components/admin';
import { PostEditor } from '../editor';
import { postChannels } from '../channels';

export default async function NewPost({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const me = await requireAdmin();
  const { channel } = await searchParams;
  const channels = await postChannels(await supabaseServer(), me);
  return (
    <>
      <BackLink href="/control-7x2k/posts">Posts</BackLink>
      <PageHeader title="New post" subtitle="Choose the channel, add videos or images (they upload straight away), then save. Mark items Premium for paid users only." />
      {!channels.length
        ? <Card><p className="text-sm text-muted">Create a channel first. <Link href="/control-7x2k/channels/new" className="text-accent underline">New channel</Link></p></Card>
        : <PostEditor channels={channels} post={null} defaultChannel={channel} />}
    </>
  );
}
