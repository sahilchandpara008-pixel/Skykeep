'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser, uploadWithProgress, videoDuration, videoThumbnail } from '@/lib/supabase/client';
import { fromIstInput, toIstInput } from '@/lib/format';
import { btn, Card, Field, Input, Select, smallAction, Textarea } from '@/components/fv';
import { savePostRow } from './actions';

const NO_PUBLISH_TIME = 'Choose the date and time to publish, or change the status. A scheduled post with no time is never published.';

type Item = {
  id?: string; media_key: string; thumbnail_key: string | null; trailer_key: string | null; mime: string | null;
  is_premium: boolean; duration_s: number | null; size_bytes: number | null; position: number;
};
type Post = {
  id: string; channel_id: string; title: string; description: string | null; audience: string; status: string;
  publish_at: string | null; hidden: boolean; post_items: Item[];
};

const ext = (f: File) => (f.name.includes('.') ? f.name.split('.').pop() : 'bin');

export function PostEditor({ channels, post, defaultChannel }: { channels: { id: string; name: string }[]; post: Post | null; defaultChannel?: string }) {
  const router = useRouter();
  const [channelId, setChannelId] = useState(post?.channel_id ?? defaultChannel ?? channels[0]?.id);
  const [title, setTitle] = useState(post?.title ?? '');
  const [description, setDescription] = useState(post?.description ?? '');
  const [audience, setAudience] = useState(post?.audience ?? 'all');
  const [status, setStatus] = useState(post?.status ?? 'draft');
  const [publishAt, setPublishAt] = useState(toIstInput(post?.publish_at));
  const [hidden, setHidden] = useState(post?.hidden ?? false);
  const [items, setItems] = useState<Item[]>([...(post?.post_items ?? [])].sort((a, b) => a.position - b.position));
  const [removed, setRemoved] = useState<Item[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function addMedia(files: FileList | null) {
    if (!files || !channelId) return;
    for (const f of Array.from(files)) {
      try {
        const key = `${channelId}/${crypto.randomUUID()}.${ext(f)}`;
        await uploadWithProgress('media', key, f, (p) => setProgress(`${f.name}: ${p}%`));
        let thumb: string | null = null;
        const blob = await videoThumbnail(f);
        if (blob) { thumb = `${channelId}/${crypto.randomUUID()}.jpg`; await uploadWithProgress('media', thumb, blob, () => {}); }
        else if (f.type.startsWith('image/')) thumb = key;
        const duration = await videoDuration(f);
        setItems((xs) => [...xs, { media_key: key, thumbnail_key: thumb, trailer_key: null, mime: f.type || null,
          is_premium: false, duration_s: duration, size_bytes: f.size, position: xs.length }]);
      } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    }
    setProgress(null);
  }

  async function addTrailer(i: number, f: File | undefined) {
    if (!f || !channelId) return;
    try {
      const key = `${channelId}/${crypto.randomUUID()}-trailer.${ext(f)}`;
      await uploadWithProgress('media', key, f, (p) => setProgress(`Trailer: ${p}%`));
      setItems((xs) => xs.map((x, j) => (j === i ? { ...x, trailer_key: key } : x)));
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setProgress(null);
  }

  const move = (i: number, d: -1 | 1) => setItems((xs) => {
    const ys = [...xs]; const j = i + d;
    if (j < 0 || j >= ys.length) return xs;
    [ys[i], ys[j]] = [ys[j], ys[i]];
    return ys;
  });

  async function save() {
    if (status === 'scheduled' && !publishAt) { setMsg({ ok: false, text: NO_PUBLISH_TIME }); return; }
    setBusy(true); setMsg(null);
    const sb = supabaseBrowser();
    const row = { channel_id: channelId, title, description: description || null, audience, status, hidden,
      publish_at: status === 'scheduled' && publishAt ? fromIstInput(publishAt) : null };
    try {
      // The post row is checked and written on the server (a scheduled post must have its time).
      const saved = await savePostRow(post?.id ?? null, row);
      if (saved.error || !saved.id) throw new Error(saved.error ?? 'Could not save the post.');
      const id = saved.id;
      for (const r of removed.filter((x) => x.id)) {
        const { error } = await sb.from('post_items').delete().eq('id', r.id!); if (error) throw error;
        await sb.storage.from('media').remove([r.media_key, r.thumbnail_key, r.trailer_key].filter(Boolean) as string[]);
      }
      const rows = items.map(({ id: itemId, ...x }, position) => ({ ...(itemId ? { id: itemId } : {}), ...x, post_id: id, position }));
      if (rows.length) { const { error } = await sb.from('post_items').upsert(rows); if (error) throw error; }
      router.replace(`/control-7x2k/posts/${id}?msg=${encodeURIComponent('Post saved')}&n=${Date.now().toString(36)}`);
      router.refresh();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  async function remove() {
    if (!post || !window.confirm(`Delete “${post.title}” and its media? This cannot be undone.`)) return;
    setBusy(true);
    const sb = supabaseBrowser();
    const { error } = await sb.functions.invoke('post-delete', { body: { post_id: post.id } });
    if (error) { setMsg({ ok: false, text: error.message }); setBusy(false); return; }
    router.replace(`/control-7x2k/posts?msg=${encodeURIComponent('Post deleted')}`);
    router.refresh();
  }

  const details = (
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Channel" hint={post ? 'A post stays in the channel it was made in.' : 'Pick where this goes. Ads-only channels are seen only by people who came from your ads.'}>
        <Select value={channelId} onChange={(e) => setChannelId(e.target.value)} disabled={!!post} aria-label="Channel">
          {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>
      <Field label="Status">
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {[['draft', 'Draft'], ['published', 'Published'], ['scheduled', 'Scheduled']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </Field>
      <Field label="Who can see this" hint="Everyone, organic users only, or users from your ads only">
        <Select value={audience} onChange={(e) => setAudience(e.target.value)} aria-label="Who can see this post">
          {[['all', 'Everyone'], ['organic', 'Organic users only'], ['ads', 'Ads users only']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </Field>
      {status === 'scheduled' ? (
        <Field label="Publish at (India time)" hint="Required. A future time schedules the post.">
          <Input type="datetime-local" required aria-required="true" aria-invalid={!publishAt} value={publishAt} onChange={(e) => setPublishAt(e.target.value)} />
        </Field>
      ) : <div />}
      <label className="flex items-center gap-2 text-sm text-gray-700 md:col-span-2">
        <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
        Hidden from app: keeps the post here, but nobody sees it in the app
      </label>
      <div className="md:col-span-2">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Morning routine in 60 seconds" />
        </Field>
      </div>
      <div className="md:col-span-2">
        <Field label="Caption" hint="Emojis and #hashtags are fine">
          <Textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" />
        </Field>
      </div>
    </div>
  );

  const media = (
    <>
      {items.length === 0 ? <p className="mb-4 text-sm text-gray-500">No media yet.</p> : (
        <ul className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((it, i) => (
            <li key={it.id ?? it.media_key} className="flex min-w-0 flex-col gap-2 rounded-xl border border-gray-200 p-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-gray-900">{it.media_key.split('/').pop()}</span>
                  <span className="block text-xs text-gray-500">{it.mime ?? 'file'}{it.duration_s ? ` · ${it.duration_s}s` : ''}{it.thumbnail_key ? ' · thumbnail ✓' : ''}{it.trailer_key ? ' · preview ✓' : ''}</span>
                </span>
              </div>
              <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={it.is_premium}
                onChange={(e) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, is_premium: e.target.checked } : x)))} /> 👑 Premium</label>
              <div className="flex flex-wrap gap-1.5">
                <label className={smallAction}>{it.trailer_key ? 'Replace preview' : 'Add preview'}
                  <input type="file" accept="video/*" className="sr-only" aria-label="Trailer" onChange={(e) => addTrailer(i, e.target.files?.[0])} /></label>
                <button type="button" className={smallAction} aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button type="button" className={smallAction} aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button type="button" className={`${smallAction} text-red-700!`} onClick={() => { if (window.confirm('Remove this item?')) { setRemoved((r) => [...r, it]); setItems((xs) => xs.filter((_, j) => j !== i)); } }}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 px-4 py-6 text-center text-sm text-gray-500 hover:border-brand-300">
        <span className="font-medium text-brand-700">+ Add videos or images</span>
        <span className="text-xs">Choose one or more files. They upload now; press {post ? 'Save post' : 'Create post'} to keep them.</span>
        <input type="file" multiple accept="video/*,image/*" className="sr-only" aria-label="Add media" onChange={(e) => addMedia(e.target.files)} />
      </label>
      {progress && <p className="mt-2 text-xs text-gray-500" aria-live="polite">Uploading {progress}</p>}
    </>
  );

  const saveButton = (
    <button type="button" className={btn('primary', post ? '' : 'w-full')} disabled={busy || !title || !!progress} onClick={save}>
      {busy ? 'Saving…' : !title ? 'Add a title to continue' : post ? 'Save post' : 'Create post'}
    </button>
  );
  const alert = msg && (
    <p role={msg.ok ? 'status' : 'alert'} className={`mb-4 rounded-xl border px-4 py-3 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'error-alert border-red-200 bg-red-50 text-red-800'}`}>{msg.text}</p>
  );

  // New post: Flixvault's "Upload content" card (details, files, one wide button).
  if (!post) {
    return (
      <Card>
        {alert}
        {details}
        <div className="mt-5 rounded-xl border border-gray-200 p-3">{media}</div>
        <div className="mt-4">{saveButton}</div>
      </Card>
    );
  }

  // Existing post: media card, details card, delete card (Flixvault's post page).
  return (
    <>
      {alert}
      <Card className="mb-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Videos &amp; images</h2>
          <p className="text-sm text-gray-500">Shown in this order. Tick Premium for items only paying users can watch.</p>
        </div>
        {media}
      </Card>

      <Card>
        <h2 className="mb-4 font-semibold">Post details</h2>
        {details}
        <div className="mt-4 flex items-end">{saveButton}</div>
      </Card>

      <Card className="mt-6 border-red-200">
        <h2 className="font-semibold text-red-800">Delete post</h2>
        <p className="mb-3 text-sm text-gray-600">Removes the post and its media from the app.</p>
        <button type="button" className={btn('danger')} disabled={busy} onClick={remove}>{busy ? 'Deleting… please wait' : 'Delete post'}</button>
      </Card>
    </>
  );
}
