import { requireAdmin } from '@/lib/supabase/server';
import { BackLink, Card, CardHeader, PageHeader } from '@/components/admin';
import { saveChannel } from '../actions';
import { ChannelForm } from '../form';

export default async function NewChannel() {
  await requireAdmin();
  return (
    <>
      <BackLink href="/control-7x2k/channels">Channels</BackLink>
      <PageHeader title="New channel" subtitle="Channels made here are approved straight away and can hold posts at once." />
      <Card className="max-w-4xl">
        <CardHeader title="Channel details" description="Name, picture and who can see it. You can change all of this later." />
        <ChannelForm action={saveChannel} submitLabel="Create channel" />
      </Card>
    </>
  );
}
