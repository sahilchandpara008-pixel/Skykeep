import { Submit } from '@/components/ui';
import { FileUpload } from '@/components/file-upload';
import { btn, Field, Input, Select, Textarea } from '@/components/fv';

export type ChannelValues = {
  id?: string; name?: string; description?: string | null; category?: string | null; tags?: string[] | null;
  audience?: string; status?: string; icon_url?: string | null;
};

export const AUDIENCES = [['all', 'Everyone'], ['organic', 'Organic users only'], ['ads', 'Ads users only']] as const;
const STATUSES = [['published', 'Published'], ['active', 'Active'], ['draft', 'Draft']] as const;

/** Flixvault's channel form (components/channel-form.tsx). SkyKeep has tags where Flixvault has a handle. */
export function ChannelForm({ action, values = {}, submitLabel }: {
  action: (f: FormData) => Promise<void>; values?: ChannelValues; submitLabel: string;
}) {
  return (
    <form action={action} className="grid gap-4 md:grid-cols-2">
      <input type="hidden" name="id" value={values.id ?? ''} />
      <Field label="Name">
        <Input name="name" required minLength={2} maxLength={80} defaultValue={values.name} placeholder="Daily Motivation" />
      </Field>
      <Field label="Tags" hint="Optional, separated by commas, e.g. fitness, morning">
        <Input name="tags" defaultValue={values.tags?.join(', ')} />
      </Field>
      <Field label="Category">
        <Input name="category" defaultValue={values.category ?? ''} placeholder="Lifestyle" />
      </Field>
      <FileUpload name="icon_url" bucket="channel-icons" folder="admin" accept="image/*" initial={values.icon_url} label="Icon" />
      <div className="md:col-span-2">
        <Field label="Description">
          <Textarea name="description" maxLength={2000} defaultValue={values.description ?? ''} />
        </Field>
      </div>
      <Field label="Who can see this channel" hint="Posts inside can't be shown to more people than the channel">
        <Select name="audience" defaultValue={values.audience ?? 'all'}>{AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
      </Field>
      <Field label="Status" hint="Only published channels appear in the app">
        <Select name="status" defaultValue={values.status ?? 'published'}>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
      </Field>
      <div className="md:col-span-2"><Submit className={btn()}>{submitLabel}</Submit></div>
    </form>
  );
}
