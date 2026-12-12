import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { Card, LinkButton, PageHeader } from '@/components/fv';
import { PostEditor } from '../editor';
import { postChannels } from '../channels';

export default async function NewPost({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const me = await requireAdmin();
  const { channel } = await searchParams;
  const channels = await postChannels(await supabaseServer(), me);
  return (
    <>
      <PageHeader title="Upload content"
        subtitle="Post into any channel, yours or one a user created. Fill in the details, add the videos or images (they upload straight away), then press Create post." />
      {!channels.length
        ? <Card><p className="mb-3 text-sm text-gray-600">Create a channel first.</p><LinkButton href="/control-7x2k/channels/new">New channel</LinkButton></Card>
        : <PostEditor channels={channels} post={null} defaultChannel={channel} />}
    </>
  );
}
