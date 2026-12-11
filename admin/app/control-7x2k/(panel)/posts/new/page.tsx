import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { BackLink, Empty, PageHeader } from '@/components/admin';
import { PostEditor } from '../editor';
import { postChannels } from '../channels';

export default async function NewPost({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const me = await requireAdmin();
  const { channel } = await searchParams;
  const channels = await postChannels(await supabaseServer(), me);
  return (
    <>
      <BackLink href="/control-7x2k/posts">Posts</BackLink>
      <PageHeader title="New post" subtitle="Fill in the details, add videos or images (they upload straight away), then press Create post." />
      {!channels.length
        ? <Empty icon="▦" title="Create a channel first" action={<Link href="/control-7x2k/channels/new" className="btn-primary">+ New channel</Link>}>Posts live inside channels.</Empty>
        : <PostEditor channels={channels} post={null} defaultChannel={channel} />}
    </>
  );
}
