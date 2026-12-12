import { redirect } from 'next/navigation';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { Submit } from '@/components/ui';
import { AudienceBadge, Badge, btn, Card, LinkButton, PageHeader, StatusBadge } from '@/components/fv';
import { deleteChannel, saveChannel, toggleHidden } from '../actions';
import { ChannelForm, type ChannelValues } from '../form';

// Flixvault's channel page (details form, side cards, delete). SkyKeep has no folders or follower override, so the
// side column holds the channel's "In the app" card (hide / unhide).

const LIST = '/control-7x2k/channels';

export default async function ChannelPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAdmin();
  const { id } = await params;
  const sb = await supabaseServer();
  if (me.role === 'content') {
    const { data: acc } = await sb.from('admin_channel_access').select('channel_id').eq('user_id', me.userId);
    if (!(acc ?? []).some((a) => a.channel_id === id)) redirect(`${LIST}?err=${encodeURIComponent('You do not have access to that channel.')}`);
  }
  const { data: c } = await sb.from('channels').select('*').eq('id', id).maybeSingle();
  // A deleted channel's link lands on the list with a note instead of a bare 404.
  if (!c) redirect(`${LIST}?err=${encodeURIComponent('That channel no longer exists. It may have been deleted.')}`);
  const back = `${LIST}/${id}`;

  return (
    <>
      <PageHeader title={c.name}
        subtitle={`${Number(c.members_count).toLocaleString('en-IN')} followers shown in the app · Created by ${c.created_by ? 'an app user' : 'admin panel'}`}
        action={
          <div className="flex gap-2">
            <LinkButton variant="secondary" href={`/control-7x2k/posts?channel=${id}`}>View posts</LinkButton>
            <LinkButton href={`/control-7x2k/posts/new?channel=${id}`}>New post</LinkButton>
          </div>
        } />

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <h2 className="mb-4 font-semibold">Channel details</h2>
          <ChannelForm action={saveChannel} values={c as ChannelValues} submitLabel="Save channel" />
        </Card>

        <div className="space-y-6">
          <Card>
            <h2 className="mb-1 font-semibold">In the app</h2>
            <div className="mb-3 mt-2 flex flex-wrap gap-2">
              <AudienceBadge audience={c.audience} />
              <StatusBadge status={c.status} />
              {c.review_status !== 'approved' && <Badge tone={c.review_status === 'pending' ? 'amber' : 'red'}>{c.review_status === 'pending' ? 'Waiting for review' : 'Rejected'}</Badge>}
              {c.hidden && <Badge tone="red">Hidden</Badge>}
            </div>
            <p className="mb-4 text-sm text-gray-500">{c.hidden ? 'Hidden: nobody sees this channel in the app.' : 'Hide the channel to take it out of the app without deleting it.'}</p>
            <form action={toggleHidden}>
              <input type="hidden" name="id" value={c.id} /><input type="hidden" name="hidden" value={String(!c.hidden)} /><input type="hidden" name="back" value={back} />
              <Submit className={btn(c.hidden ? 'primary' : 'secondary')} confirm={c.hidden ? undefined : `Hide “${c.name}” from the app?`}>{c.hidden ? 'Unhide' : 'Hide from app'}</Submit>
            </form>
          </Card>
        </div>
      </div>

      {me.role === 'owner' && (
        <Card className="mt-6 border-red-200">
          <h2 className="font-semibold text-red-800">Delete channel</h2>
          <p className="mb-3 text-sm text-gray-600">Deletes the channel with all its posts. This cannot be undone.</p>
          <form action={deleteChannel}>
            <input type="hidden" name="id" value={c.id} />
            <Submit className={btn('danger')} pendingLabel="Deleting… please wait" confirm={`Delete “${c.name}” and all its posts? This cannot be undone.`}>Delete channel</Submit>
          </form>
        </Card>
      )}
    </>
  );
}
