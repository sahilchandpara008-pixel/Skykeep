import { requireAdmin } from '@/lib/supabase/server';
import { BackLink, Card, PageHeader } from '@/components/admin';
import { saveChannel } from '../actions';
import { ChannelForm } from '../form';

export default async function NewChannel() {
  await requireAdmin();
  return (
    <>
      <BackLink href="/control-7x2k/channels">Channels</BackLink>
      <PageHeader title="New channel" subtitle="Channels made here are approved immediately." />
      <Card><ChannelForm action={saveChannel} submitLabel="Create channel" /></Card>
    </>
  );
}
