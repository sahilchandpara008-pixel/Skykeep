import { Submit } from '@/components/ui';
import { FileUpload } from '@/components/file-upload';
import { FormActions } from '@/components/admin';

export type ChannelValues = {
  id?: string; name?: string; description?: string | null; category?: string | null; tags?: string[] | null;
  audience?: string; status?: string; icon_url?: string | null;
};

export const AUDIENCES = [['all', 'Everyone'], ['organic', 'Organic users only'], ['ads', 'Ads users only']] as const;
const STATUSES = [['published', 'Published'], ['active', 'Active'], ['draft', 'Draft']] as const;

/** Channel details form (Flixvault's channel form), used by New channel and a channel's page. */
export function ChannelForm({ action, values = {}, submitLabel }: {
  action: (f: FormData) => Promise<void>; values?: ChannelValues; submitLabel: string;
}) {
  return (
    <form action={action} className="grid gap-4 md:grid-cols-2">
      <input type="hidden" name="id" value={values.id ?? ''} />
      <div><label className="label" htmlFor="name">Name</label>
        <input id="name" name="name" className="input" required minLength={2} maxLength={80} defaultValue={values.name} placeholder="Daily Motivation" /></div>
      <div><label className="label" htmlFor="category">Category</label>
        <input id="category" name="category" className="input" defaultValue={values.category ?? ''} placeholder="Lifestyle" />
        <p className="help">Shown under the channel name.</p></div>
      <div className="md:col-span-2"><label className="label" htmlFor="description">Description</label>
        <textarea id="description" name="description" className="input" rows={3} maxLength={2000} defaultValue={values.description ?? ''} placeholder="What people will find in this channel" /></div>
      <div><label className="label" htmlFor="tags">Tags</label>
        <input id="tags" name="tags" className="input" defaultValue={values.tags?.join(', ')} placeholder="fitness, morning, tips" />
        <p className="help">Separate tags with commas. They help people find the channel.</p></div>
      <FileUpload name="icon_url" bucket="channel-icons" folder="admin" accept="image/*" initial={values.icon_url} label="Icon" />
      <div><label className="label" htmlFor="audience">Who can see this channel</label>
        <select id="audience" name="audience" className="input" defaultValue={values.audience ?? 'all'}>
          {AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <p className="help">Posts inside can&apos;t be shown to more people than the channel.</p></div>
      <div><label className="label" htmlFor="status">Status</label>
        <select id="status" name="status" className="input" defaultValue={values.status ?? 'published'}>
          {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <p className="help">Only published channels appear in the app.</p></div>
      <FormActions className="md:col-span-2"><Submit>{submitLabel}</Submit></FormActions>
    </form>
  );
}
