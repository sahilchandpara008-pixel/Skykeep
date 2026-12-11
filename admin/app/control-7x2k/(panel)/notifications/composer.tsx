'use client';
import { useEffect, useMemo, useState } from 'react';
import { Submit } from '@/components/ui';
import { supabaseBrowser, uploadWithProgress } from '@/lib/supabase/client';
import { AUDIENCES } from './audiences';
import { PhonePreview } from './auto-client';

type Option = { id: string; name: string };

const TAPS = [['none', 'The app'], ['post', 'A video'], ['channel', 'A channel'], ['premium', 'Plans page'], ['url', 'A web link']] as const;

/** "Send a message" form: image upload, video search, channel audiences, live reach, test to my phone. */
export function PushComposer({ action, posts, channels, myPhones }: {
  action: (f: FormData) => Promise<void>; posts: Option[]; channels: Option[]; myPhones: number | null;
}) {
  const [title, setTitle] = useState('');
  const [image, setImage] = useState('');
  const [pct, setPct] = useState<number | null>(null);
  const [imgErr, setImgErr] = useState<string | null>(null);
  const [tap, setTap] = useState('none');
  const [postQuery, setPostQuery] = useState('');
  const [audience, setAudience] = useState('all');
  const [picked, setPicked] = useState<string[]>([]);
  const [reach, setReach] = useState<number | null>(null);

  // Phones this message would reach (Flixvault's admin_push_reach); hidden when the database does not have it yet.
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      try {
        const { data, error } = await supabaseBrowser().rpc('admin_push_reach', { p_audience: audience, p_channel_ids: audience === 'channels' ? picked : [] });
        if (live) setReach(!error && typeof data === 'number' ? data : null);
      } catch { if (live) setReach(null); }
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [audience, picked]);

  const shownPosts = useMemo(() => {
    const q = postQuery.trim().toLowerCase();
    return (q ? posts.filter((p) => p.name.toLowerCase().includes(q)) : posts).slice(0, 200);
  }, [posts, postQuery]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setImgErr(null);
    if (!/^image\/(jpeg|png)$/.test(file.type)) return setImgErr('Use a JPG or PNG image.');
    if (file.size > 1024 * 1024) return setImgErr('Image must be 1 MB or smaller.');
    setPct(0);
    const key = `push/${crypto.randomUUID()}.${file.type === 'image/png' ? 'png' : 'jpg'}`;
    try {
      await uploadWithProgress('downloads', key, file, setPct);
      setImage(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/downloads/${key}`);
    } catch (e) { setImgErr((e as Error).message); }
    setPct(null);
  }

  return (
    <form action={action} className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
     <div className="min-w-0 space-y-4 rounded-2xl border border-line bg-white p-5 shadow-sm">
      <div>
        <h2 className="text-base font-semibold text-ink">Send a message</h2>
        <p className="mt-1 text-sm text-muted">Write it, pick who gets it, then send a test to your phone before sending to everyone.</p>
      </div>
      <div><label className="label flex justify-between gap-2" htmlFor="p-title"><span>Title</span><span className="tabular-nums">{title.length} / 80</span></label>
        <input id="p-title" name="title" className="input" maxLength={80} required placeholder="New videos are waiting" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div><label className="label" htmlFor="p-body">Message (optional)</label><textarea id="p-body" name="body" className="input" maxLength={240} rows={2} placeholder="12 new clips today in your channels" /></div>

      <div>
        <label className="label" htmlFor="p-img-file">Picture (optional)</label>
        <div className="flex flex-wrap items-center gap-3 max-md:flex-col max-md:items-stretch">
          {image
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={image} alt="" className="h-16 w-32 shrink-0 rounded-lg object-cover max-md:h-auto max-md:w-full max-md:aspect-[2/1]" />
            : <div className="grid h-16 w-32 shrink-0 place-items-center rounded-lg border border-dashed border-line text-xs text-muted max-md:w-full">No picture</div>}
          <div className="min-w-0 flex-1 space-y-1 max-md:space-y-2">
            <input id="p-img-file" type="file" accept="image/jpeg,image/png" onChange={(e) => onFile(e.target.files?.[0])} className="file-input" />
            {pct !== null && <div className="h-2 rounded bg-slate-200"><div className="h-2 rounded bg-accent" style={{ width: `${pct}%` }} /></div>}
            <input name="image" className="input" aria-label="Picture link" placeholder="…or paste an https:// image link" value={image} onChange={(e) => setImage(e.target.value)} />
            {image && <button type="button" className="btn-ghost" onClick={() => setImage('')}>Remove picture</button>}
            {imgErr && <p className="text-xs text-red-700">{imgErr}</p>}
          </div>
        </div>
        <p className="help">Wide (2:1) pictures work best. JPG or PNG, up to 1 MB.</p>
      </div>

      <div>
        <label className="label" htmlFor="p-aud">Send to</label>
        <select id="p-aud" name="audience" className="input" value={audience} onChange={(e) => setAudience(e.target.value)}>
          {AUDIENCES.map(([k, l, d]) => <option key={k} value={k}>{l} — {d}</option>)}
        </select>
        {audience === 'channels' && (
          <div className="mt-2 flex max-h-48 flex-wrap gap-1 overflow-y-auto rounded-lg border border-line p-2">
            {channels.map((c) => {
              const on = picked.includes(c.id);
              return (
                <label key={c.id} className={`cursor-pointer ${on ? 'btn-primary' : 'btn-ghost'}`}>
                  <input type="checkbox" name="channel_ids" value={c.id} checked={on} className="sr-only"
                    onChange={() => setPicked(on ? picked.filter((x) => x !== c.id) : [...picked, c.id])} />{c.name}
                </label>
              );
            })}
            {!channels.length && <p className="text-xs text-muted">No channels.</p>}
          </div>
        )}
        {reach !== null && <p className="mt-1 text-xs text-emerald-700">Will reach <b>{reach.toLocaleString('en-IN')}</b> phone{reach === 1 ? '' : 's'} that allowed notifications.</p>}
      </div>

      <div>
        <label className="label" htmlFor="p-type">When tapped, open</label>
        <select id="p-type" name="type" className="input" value={tap} onChange={(e) => setTap(e.target.value)}>
          {TAPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      {tap === 'post' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="p-q">Search videos</label>
            <input id="p-q" className="input" value={postQuery} onChange={(e) => setPostQuery(e.target.value)} placeholder="Type a title" /></div>
          <div><label className="label" htmlFor="p-target">Video ({shownPosts.length} shown, newest first)</label>
            <select id="p-target" name="target" className="input" defaultValue="" required>
              <option value="">Choose a video</option>{shownPosts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        </div>
      )}
      {tap === 'channel' && (
        <div><label className="label" htmlFor="p-channel">Channel</label>
          <select id="p-channel" name="target" className="input" defaultValue="" required>
            <option value="">Choose a channel</option>{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      )}
      {tap === 'url' && <div><label className="label" htmlFor="p-url">Web link</label><input id="p-url" name="url" type="url" className="input" placeholder="https://…" required /></div>}

      <div><label className="label" htmlFor="p-when">Schedule (optional)</label><input id="p-when" type="datetime-local" name="when" className="input sm:w-64" />
        <p className="help">India time. Leave empty to send now.</p></div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
        <span className="mr-auto text-xs text-muted max-md:w-full">{myPhones === null ? 'The test goes to the phones logged in as you.'
          : myPhones > 0 ? `The test goes to your ${myPhones} phone${myPhones === 1 ? '' : 's'}.` : 'Open the app on your phone (logged in as you) to receive tests.'}</span>
        <Submit name="mode" value="test" className="btn-ghost max-md:w-full">Send test to my phone</Submit>
        <Submit name="mode" value="send" className="btn-primary max-md:w-full" confirm="Send this notification?">{reach ? `Send to ${reach.toLocaleString('en-IN')} phones` : 'Send'}</Submit>
      </div>
     </div>
      <aside className="min-w-0 space-y-2 lg:sticky lg:top-4">
        <PhonePreview title={title} body="" titleName="title" bodyName="body" label="Preview on a phone" />
        <p className="text-xs text-muted">This is how the message looks on a lock screen. The picture shows when the message is opened.</p>
      </aside>
    </form>
  );
}
