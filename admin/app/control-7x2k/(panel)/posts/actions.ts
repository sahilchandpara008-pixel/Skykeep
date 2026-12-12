'use server';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';

export type PostRow = {
  channel_id: string; title: string; description: string | null; audience: string; status: string; hidden: boolean;
  publish_at: string | null;
};

const NO_PUBLISH_TIME = 'Choose the date and time to publish, or change the status. A scheduled post with no time is never published.';

/**
 * Writes the post row as the signed-in admin (same database rules as before), after checking it on the server: a
 * scheduled post must have a publish time, because the publisher only picks up posts whose time has come.
 */
export async function savePostRow(id: string | null, row: PostRow): Promise<{ id?: string; error?: string }> {
  await requireAdmin();
  const title = String(row.title ?? '').trim();
  if (!title) return { error: 'Add a title.' };
  const scheduled = row.status === 'scheduled';
  const at = scheduled && row.publish_at ? new Date(row.publish_at) : null;
  if (scheduled && (!at || Number.isNaN(at.getTime()))) return { error: NO_PUBLISH_TIME };
  const clean = {
    channel_id: row.channel_id, title: row.title, description: row.description || null, audience: row.audience, status: row.status,
    hidden: !!row.hidden, publish_at: at ? at.toISOString() : null,
  };
  const sb = await supabaseServer();
  if (id) {
    const { error } = await sb.from('posts').update(clean).eq('id', id);
    return error ? { error: error.message } : { id };
  }
  const { data, error } = await sb.from('posts').insert(clean).select('id').single();
  return error ? { error: error.message } : { id: data.id as string };
}
