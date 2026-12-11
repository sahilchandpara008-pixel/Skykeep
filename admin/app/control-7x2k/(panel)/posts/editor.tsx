'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser, uploadWithProgress, videoDuration, videoThumbnail } from '@/lib/supabase/client';
import { fromIstInput, toIstInput } from '@/lib/format';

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
    setBusy(true); setMsg(null);
    const sb = supabaseBrowser();
    const row = { channel_id: channelId, title, description: description || null, audience, status, hidden,
      publish_at: status === 'scheduled' && publishAt ? fromIstInput(publishAt) : null };
    try {
      let id = post?.id;
      if (id) { const { error } = await sb.from('posts').update(row).eq('id', id); if (error) throw error; }
      else { const { data, error } = await sb.from('posts').insert(row).select('id').single(); if (error) throw error; id = data.id; }
      for (const r of removed.filter((x) => x.id)) {
        const { error } = await sb.from('post_items').delete().eq('id', r.id!); if (error) throw error;
        await sb.storage.from('media').remove([r.media_key, r.thumbnail_key, r.trailer_key].filter(Boolean) as string[]);
      }
      const rows = items.map(({ id: itemId, ...x }, position) => ({ ...(itemId ? { id: itemId } : {}), ...x, post_id: id, position }));
      if (rows.length) { const { error } = await sb.from('post_items').upsert(rows); if (error) throw error; }
      router.replace(`/control-7x2k/posts/${id}?msg=${encodeURIComponent('Post saved')}`);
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

  const card = 'min-w-0 rounded-2xl border border-line bg-white p-5 shadow-sm';
  const h2 = 'text-base font-semibold text-ink';
  return (
    <div className="space-y-6">
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`rounded-xl border px-4 py-3 text-sm ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'error-alert border-red-200 bg-red-50 text-red-700'}`}>{msg.text}</p>}

      <section className={card}>
        <div className="mb-4">
          <h2 className={h2}>Post details</h2>
          <p className="mt-1 text-sm text-muted">Title, channel and who can see this post.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div><label className="label" htmlFor="p-title">Title</label><input id="p-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Morning routine in 60 seconds" /></div>
          <div><label className="label" htmlFor="p-ch">Channel</label>
            <select id="p-ch" className="input" value={channelId} onChange={(e) => setChannelId(e.target.value)} disabled={!!post}>
              {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            {post && <p className="help">A post stays in the channel it was made in.</p>}</div>
          <div className="md:col-span-2"><label className="label" htmlFor="p-desc">Description</label><textarea id="p-desc" className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" /></div>
          <div><label className="label" htmlFor="p-aud">Who can see this post</label>
            <select id="p-aud" className="input" value={audience} onChange={(e) => setAudience(e.target.value)}>
              {[['all', 'Everyone'], ['organic', 'Organic users only'], ['ads', 'Ads users only']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div><label className="label" htmlFor="p-st">Status</label>
              <select id="p-st" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
                {[['draft', 'Draft'], ['published', 'Published'], ['scheduled', 'Scheduled']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            {status === 'scheduled' && <div><label className="label" htmlFor="p-at">Publish at (India time)</label>
              <input id="p-at" type="datetime-local" className="input" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} /></div>}
          </div>
          <label className="flex items-start gap-2 text-sm md:col-span-2"><input type="checkbox" className="mt-1" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            <span>Hidden from app<span className="block text-xs text-muted">Keeps the post here, but nobody sees it in the app.</span></span></label>
        </div>
      </section>

      <section className={card}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className={h2}>Videos &amp; images</h2>
            <p className="mt-1 text-sm text-muted">Shown in this order. Tick Premium for items only paying users can watch.</p>
          </div>
          <span className="badge bg-slate-100 text-slate-700">{items.length} item{items.length === 1 ? '' : 's'}</span>
        </div>
        {!!items.length && (
          <ul className="mb-4 divide-y divide-line rounded-xl border border-line">
            {items.map((it, i) => (
              <li key={it.id ?? it.media_key} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 text-sm">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent/10 text-xs font-semibold text-accent">{i + 1}</span>
                <span className="min-w-0 flex-1 basis-48">
                  <span className="block truncate font-medium text-ink">{it.media_key.split('/').pop()}</span>
                  <span className="block text-xs text-muted">{it.mime ?? 'file'}{it.duration_s ? ` · ${it.duration_s}s` : ''}{it.thumbnail_key ? ' · thumbnail ✓' : ''}{it.trailer_key ? ' · trailer ✓' : ''}</span>
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={it.is_premium}
                    onChange={(e) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, is_premium: e.target.checked } : x)))} /> Premium</label>
                  <label className="btn-ghost cursor-pointer text-xs">{it.trailer_key ? 'Replace trailer' : 'Add trailer'}
                    <input type="file" accept="video/*" className="sr-only" aria-label="Trailer" onChange={(e) => addTrailer(i, e.target.files?.[0])} /></label>
                  <button type="button" className="btn-ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className="btn-ghost" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" className="btn-ghost text-red-700" onClick={() => { if (window.confirm('Remove this item?')) { setRemoved((r) => [...r, it]); setItems((xs) => xs.filter((_, j) => j !== i)); } }}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-line bg-bg px-4 py-6 text-center text-sm text-muted hover:border-accent/50">
          <span className="font-medium text-accent">+ Add videos or images</span>
          <span className="text-xs">{items.length ? 'Choose one or more files.' : 'No media yet. Choose one or more files.'} They upload now; press Save to keep them.</span>
          <input type="file" multiple accept="video/*,image/*" className="sr-only" aria-label="Add media" onChange={(e) => addMedia(e.target.files)} />
        </label>
        {progress && <p className="mt-2 text-xs text-muted" aria-live="polite">Uploading {progress}</p>}
      </section>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-white p-4 shadow-sm max-md:sticky max-md:bottom-2 max-md:z-10 max-md:shadow-lg">
        <button className="btn-primary max-md:flex-1" disabled={busy || !title || !!progress} onClick={save}>{busy ? 'Saving…' : post ? 'Save post' : 'Create post'}</button>
        <button className="btn-ghost" onClick={() => router.push('/control-7x2k/posts')}>Close</button>
        {!title && <span className="text-xs text-muted">Add a title to save.</span>}
      </div>

      {post && (
        <section className="min-w-0 rounded-2xl border border-red-200 bg-white p-5 shadow-sm">
          <h2 className="mb-1 font-semibold text-red-700">Delete post</h2>
          <p className="mb-3 text-sm text-muted">Removes the post and its media from the app. This cannot be undone.</p>
          <button className="btn-danger" disabled={busy} onClick={remove}>{busy ? 'Please wait…' : 'Delete post'}</button>
        </section>
      )}
    </div>
  );
}
