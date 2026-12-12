'use client';
import { useEffect, useMemo, useState } from 'react';
import { Submit } from '@/components/ui';
import { btn, Card, Field, Input, Select, Textarea } from '@/components/fv';
import { supabaseBrowser, uploadWithProgress } from '@/lib/supabase/client';
import { APP_NAME } from '@/lib/site';
import { AUDIENCES } from './audiences';

// Flixvault's "New message" composer (components/push-composer.tsx): four numbered steps and a live lock-screen
// preview. Field names are SkyKeep's (title, body, image, type, target, url, audience, channel_ids, when, mode).

type Option = { id: string; name: string };

const ACTIONS = [['none', 'App home'], ['premium', 'Premium page'], ['post', 'A video'], ['channel', 'A channel'], ['url', 'Website link']] as const;

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h2 className="mb-4 flex items-center gap-2.5 text-base font-semibold text-gray-900">
      <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-600">{n}</span>
      {children}
    </h2>
  );
}

export function PushComposer({ action, posts, channels, myPhones }: {
  action: (f: FormData) => Promise<void>; posts: Option[]; channels: Option[]; myPhones: number | null;
}) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [image, setImage] = useState('');
  const [imgStatus, setImgStatus] = useState<string | null>(null);
  const [tap, setTap] = useState<string>('none');
  const [postQuery, setPostQuery] = useState('');
  const [audience, setAudience] = useState('all');
  const [picked, setPicked] = useState<string[]>([]);
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [reach, setReach] = useState<number | null>(null);

  // Phones this message would reach (admin_push_reach); hidden when the database does not have it yet.
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      try {
        const { data, error } = await supabaseBrowser().rpc('admin_push_reach', { p_audience: audience, p_channel_ids: audience === 'channels' ? picked : [] });
        if (live) setReach(!error && typeof data === 'number' ? data : null);
      } catch { if (live) setReach(null); }
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [audience, picked]);

  const shownPosts = useMemo(() => {
    const q = postQuery.trim().toLowerCase();
    return (q ? posts.filter((p) => p.name.toLowerCase().includes(q)) : posts).slice(0, 100);
  }, [posts, postQuery]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(jpeg|png)$/.test(file.type)) return setImgStatus('Use a JPG or PNG image.');
    if (file.size > 1024 * 1024) return setImgStatus('Image must be 1 MB or smaller.');
    setImgStatus('Uploading…');
    const key = `push/${crypto.randomUUID()}.${file.type === 'image/png' ? 'png' : 'jpg'}`;
    try {
      await uploadWithProgress('downloads', key, file, (p) => setImgStatus(`Uploading… ${p}%`));
      setImage(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/downloads/${key}`);
      setImgStatus(null);
    } catch (e) { setImgStatus((e as Error).message); }
  }

  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm ${on ? 'border-brand-500 bg-brand-500 font-semibold text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-100'}`;

  return (
    <form action={action} className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5">
        <Card>
          <Step n={1}>Message</Step>
          <div className="space-y-4">
            <Field label="Title" hint={`Shown in bold. Keep it short. · ${title.length} / 80`}>
              <Input name="title" maxLength={80} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="🔥 New videos: …" />
            </Field>
            <Field label="Message" hint={`${body.length} / 240`}>
              <Textarea name="body" rows={2} maxLength={240} value={body} onChange={(e) => setBody(e.target.value)} placeholder="12 new clips today in your channels. Tap to watch." />
            </Field>
            <div>
              <p className="mb-1.5 text-sm font-medium text-gray-700">Image <span className="font-normal text-gray-500">(optional · wide 2:1 works best · JPG or PNG up to 1 MB)</span></p>
              <div className="flex flex-wrap items-center gap-4">
                {image
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={image} alt="" className="h-20 w-40 shrink-0 rounded-xl object-cover ring-1 ring-gray-200" />
                  : <div className="grid h-20 w-40 shrink-0 place-items-center rounded-xl border border-dashed border-gray-300 text-xs text-gray-500">No image</div>}
                <div className="min-w-0 flex-1 space-y-2">
                  <Input type="file" accept="image/jpeg,image/png" onChange={(e) => onFile(e.target.files?.[0])} aria-label="Image" />
                  <Input name="image" value={image} onChange={(e) => setImage(e.target.value)} placeholder="…or paste an https:// image link" aria-label="Image link" />
                  {image && <button type="button" className={btn('danger')} onClick={() => setImage('')}>Remove image</button>}
                  {imgStatus && <p className="text-xs text-gray-500">{imgStatus}</p>}
                </div>
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <Step n={2}>When tapped, open</Step>
          <div className="mb-4 flex flex-wrap gap-2">
            {ACTIONS.map(([v, l]) => <button key={v} type="button" className={chip(tap === v)} onClick={() => setTap(v)}>{l}</button>)}
          </div>
          <input type="hidden" name="type" value={tap} />
          {tap === 'post' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Search videos">
                <Input value={postQuery} onChange={(e) => setPostQuery(e.target.value)} placeholder="Type a title" />
              </Field>
              <Field label="Video" hint="Published videos, newest first">
                <Select name="target" defaultValue="" required>
                  <option value="">Choose a video</option>
                  {shownPosts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Field>
            </div>
          )}
          {tap === 'channel' && (
            <Field label="Channel">
              <Select name="target" defaultValue="" required>
                <option value="">Choose a channel</option>
                {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          )}
          {tap === 'url' && (
            <Field label="Link" hint="Opens in the phone's browser">
              <Input name="url" type="url" placeholder="https://" required />
            </Field>
          )}
        </Card>

        <Card>
          <Step n={3}>Send to</Step>
          <div className="grid gap-3 sm:grid-cols-3">
            {AUDIENCES.map(([value, t, sub]) => {
              const on = audience === value;
              return (
                <button key={value} type="button" onClick={() => setAudience(value)}
                  className={`relative rounded-xl border p-3 text-left ${on ? 'border-brand-500 bg-brand-50' : 'border-gray-200 hover:bg-gray-50'}`}>
                  {on && <span className="absolute right-3 top-3 grid h-5 w-5 place-items-center rounded-full bg-brand-500 text-[11px] font-bold text-white">✓</span>}
                  <span className="block text-sm font-semibold text-gray-900">{t}</span>
                  <span className="mt-0.5 block text-xs text-gray-500">{sub}</span>
                </button>
              );
            })}
          </div>
          <input type="hidden" name="audience" value={audience} />
          <input type="hidden" name="timing" value={when} />
          {audience === 'channels' && (
            <div className="mt-4 flex max-h-48 flex-wrap gap-2 overflow-y-auto">
              {channels.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <label key={c.id} className={`cursor-pointer ${chip(on)}`}>
                    <input type="checkbox" name="channel_ids" value={c.id} checked={on} className="sr-only"
                      onChange={() => setPicked(on ? picked.filter((x) => x !== c.id) : [...picked, c.id])} />
                    {c.name}
                  </label>
                );
              })}
              {!channels.length && <p className="text-xs text-gray-500">No channels.</p>}
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
            📱 Will reach <b className="text-base">{reach === null ? '…' : `${reach.toLocaleString('en-IN')} phones`}</b>
            <span className="text-gray-500">· people who allowed notifications</span>
          </div>
        </Card>

        <Card>
          <Step n={4}>When</Step>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex gap-1 rounded-xl border border-gray-200 p-1">
              {(['now', 'later'] as const).map((w) => (
                <button key={w} type="button" onClick={() => setWhen(w)}
                  className={`rounded-lg px-3 py-1.5 text-sm ${when === w ? 'bg-gray-900 font-semibold text-gray-50' : 'text-gray-600'}`}>
                  {w === 'now' ? 'Send now' : 'Schedule'}
                </button>
              ))}
            </span>
            {when === 'later' && (
              <label className="flex items-center gap-2 text-sm text-gray-600">
                <Input type="datetime-local" name="when" required className="w-auto!" />
                India time
              </label>
            )}
          </div>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="text-xs text-gray-500">
            {myPhones === null ? 'Test goes to the phones logged in as you'
              : myPhones > 0 ? `Test goes to your ${myPhones} phone${myPhones === 1 ? '' : 's'}` : 'Open the app on your phone (logged in as you) to receive tests'}
          </span>
          {/* A test never needs the schedule time: the time is required for the real send only. */}
          <span className="contents" onClickCapture={(e) => {
            const field = e.currentTarget.closest('form')?.elements.namedItem('when');
            if (!(field instanceof HTMLInputElement)) return;
            field.required = false;
            setTimeout(() => { field.required = true; }, 0);
          }}>
            <Submit name="mode" value="test" className={btn('secondary')}>📲 Send test to my phone</Submit>
          </span>
          <Submit name="mode" value="send" className={btn()} confirm="Send this notification?">
            {when === 'later' ? 'Schedule' : reach ? `Send to ${reach.toLocaleString('en-IN')} phones` : 'Send'}
          </Submit>
        </div>
      </div>

      <div className="lg:sticky lg:top-6">
        <div className="mb-3 flex justify-between text-xs font-medium text-gray-500"><span>Live preview</span><span>Android</span></div>
        <div className="mx-auto w-[300px] max-w-full rounded-[38px] border border-gray-200 bg-gray-900 p-2.5 shadow-2xl">
          <div className="min-h-[540px] rounded-[30px] px-2.5 py-3" style={{ background: 'linear-gradient(160deg, var(--color-gray-700), var(--color-gray-900) 60%, var(--color-gray-800))' }}>
            <div className="flex justify-between px-3 text-xs font-semibold text-gray-200"><span>9:41</span><span>▾ ▮ 86%</span></div>
            <p className="mt-6 text-center text-5xl font-light text-white">9:41</p>
            <p className="mb-5 text-center text-xs text-gray-300">Today</p>
            <div className="rounded-[20px] bg-gray-100/95 p-3 text-gray-900">
              <div className="flex items-center gap-2 text-[11px] text-gray-600">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icon.svg" alt="" className="h-[18px] w-[18px] rounded-[5px]" />
                {APP_NAME} · now
              </div>
              <p className="mt-1.5 break-words text-sm font-bold">{title || 'Your title'}</p>
              {(body || !title) && <p className="break-words text-[13px] leading-snug text-gray-700">{body || 'Your message'}</p>}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {image && <img src={image} alt="" className="mt-2.5 h-32 w-full rounded-xl object-cover" />}
            </div>
          </div>
        </div>
        <p className="mt-3 text-center text-xs text-gray-500">Updates as you type</p>
      </div>
    </form>
  );
}
