import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { Submit } from '@/components/ui';
import { AudienceBadge, BackLink, Badge, Card, CardHeader, DangerZone, PageHeader, StatusBadge } from '@/components/admin';
import { count, dateTime } from '@/lib/format';
import { deleteChannel, saveChannel, toggleHidden } from '../actions';
import { ChannelForm, type ChannelValues } from '../form';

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
      <BackLink href={LIST}>Channels</BackLink>
      <PageHeader title={c.name}
        subtitle={<>{count(c.members_count)} members · created {dateTime(c.created_at)} · {c.created_by ? 'requested by an app user' : 'made in the admin panel'}</>}
        action={<>
          <Link href={`/control-7x2k/posts?channel=${id}`} className="btn-ghost">View posts</Link>
          <Link href={`/control-7x2k/posts/new?channel=${id}`} className="btn-primary">New post</Link>
        </>} />

      <div className="grid items-start gap-6 xl:grid-cols-3">
        <Card className="min-w-0 xl:col-span-2">
          <CardHeader title="Channel details" description="Changes show in the app as soon as you save." />
          <ChannelForm action={saveChannel} values={c as ChannelValues} submitLabel="Save channel" />
        </Card>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="In the app" className="mb-3" />
            <div className="mb-4 flex flex-wrap gap-2">
              <AudienceBadge audience={c.audience} />
              <StatusBadge status={c.status} />
              {c.review_status !== 'approved' && <Badge tone={c.review_status === 'pending' ? 'amber' : 'red'}>{c.review_status === 'pending' ? 'Waiting for review' : 'Rejected'}</Badge>}
              {c.hidden && <Badge tone="red">Hidden</Badge>}
            </div>
            <p className="mb-3 text-sm text-muted">{c.hidden ? 'Hidden: nobody sees this channel in the app.' : 'Hide the channel to take it out of the app without deleting it.'}</p>
            <form action={toggleHidden}>
              <input type="hidden" name="id" value={c.id} /><input type="hidden" name="hidden" value={String(!c.hidden)} /><input type="hidden" name="back" value={back} />
              <Submit className={c.hidden ? 'btn-success' : 'btn-ghost'} confirm={c.hidden ? undefined : `Hide “${c.name}” from the app?`}>{c.hidden ? 'Unhide' : 'Hide from app'}</Submit>
            </form>
          </Card>
        </div>
      </div>

      {me.role === 'owner' && (
        <DangerZone title="Delete channel">
          <p className="mb-3 text-sm text-muted">Deletes the channel with all its posts. This cannot be undone.</p>
          <form action={deleteChannel}>
            <input type="hidden" name="id" value={c.id} />
            <Submit className="btn-danger" pendingLabel="Deleting… please wait" confirm={`Delete “${c.name}” and all its posts? This cannot be undone.`}>Delete channel</Submit>
          </form>
        </DangerZone>
      )}
    </>
  );
}
