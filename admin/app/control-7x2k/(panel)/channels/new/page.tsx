import { requireAdmin } from '@/lib/supabase/server';
import { Card, PageHeader } from '@/components/fv';
import { saveChannel } from '../actions';
import { ChannelForm } from '../form';

export default async function NewChannel() {
  await requireAdmin();
  return (
    <>
      <PageHeader title="New channel" />
      <Card>
        <ChannelForm action={saveChannel} submitLabel="Create channel" />
      </Card>
    </>
  );
}
