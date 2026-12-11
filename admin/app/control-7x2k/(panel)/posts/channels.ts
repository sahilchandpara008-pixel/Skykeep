import type { AdminCtx, supabaseServer } from '@/lib/supabase/server';

/** Channels this admin may post to (content admins: their assigned channels only). */
export async function postChannels(sb: Awaited<ReturnType<typeof supabaseServer>>, me: AdminCtx) {
  let cq = sb.from('channels').select('id,name').order('name');
  if (me.role === 'content') {
    const { data: acc } = await sb.from('admin_channel_access').select('channel_id').eq('user_id', me.userId);
    cq = cq.in('id', (acc ?? []).map((a) => a.channel_id));
  }
  const { data } = await cq;
  return (data ?? []) as { id: string; name: string }[];
}
