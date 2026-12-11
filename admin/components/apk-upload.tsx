'use client';
import { useState } from 'react';
import { uploadWithProgress } from '@/lib/supabase/client';
import { APP_NAME } from '@/lib/site';

/** Upload an APK to the public "downloads" bucket; the download page links to it (Flixvault's apk-upload). */
export function ApkUpload({ defaultValue }: { defaultValue?: string | null }) {
  const [url, setUrl] = useState(defaultValue ?? '');
  const [pct, setPct] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.apk')) return setStatus(`Choose the .apk file (for ads use ${APP_NAME}-ads.apk).`);
    if (file.size > 150 * 1024 * 1024) return setStatus('The APK must be under 150 MB.');
    setStatus(null); setPct(0);
    const key = `${APP_NAME}-${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}.apk`;
    try {
      const blob = new Blob([file], { type: 'application/vnd.android.package-archive' });
      await uploadWithProgress('downloads', key, blob, setPct);
      setUrl(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/downloads/${encodeURIComponent(key)}`);
      setStatus('Uploaded. Press Save to use it on the download page.');
    } catch (e) { setStatus((e as Error).message); }
    setPct(null);
  }

  return (
    <div className="grid gap-2">
      <label className="label" htmlFor="apk-file">Ads APK for the download page (optional)</label>
      <input id="apk-file" type="file" accept=".apk,application/vnd.android.package-archive" onChange={(e) => onFile(e.target.files?.[0])} className="file-input" />
      {pct !== null && <div className="h-2 rounded bg-slate-200"><div className="h-2 rounded bg-accent" style={{ width: `${pct}%` }} /></div>}
      <input name="apk_url" value={url} onChange={(e) => setUrl(e.target.value)} className="input" aria-label="APK link" placeholder="…or paste a download link (https://…)" />
      {status && <p className="text-xs text-muted">{status}</p>}
    </div>
  );
}
