'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { APP_NAME } from '@/lib/site';
import { PasswordInput } from '@/components/ui';

/** Opened from the password-reset email: the link signs you in, then you choose a new password. */
export default function Reset() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sb = supabaseBrowser();
    const code = new URLSearchParams(window.location.search).get('code');
    (async () => {
      if (code) {
        const { error } = await sb.auth.exchangeCodeForSession(code);
        if (error) { setErr('This reset link has expired or was opened in a different browser. Ask for a new one.'); return; }
      }
      const { data } = await sb.auth.getUser();
      if (data.user) setReady(true);
      else setErr('This reset link has expired. Go back to the login page and tap "Forgot password?" again.');
    })();
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { setErr('Use at least 8 characters.'); return; }
    setBusy(true); setErr(null);
    const { error } = await supabaseBrowser().auth.updateUser({ password });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    router.replace('/control-7x2k');
    router.refresh();
  }

  return (
    <main className="admin-ui flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
      <div className="mb-7 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={56} height={56} className="mx-auto mb-3 h-14 w-14 rounded-2xl" />
        <h1 className="text-2xl font-bold text-ink">{APP_NAME} Admin</h1>
        <p className="mt-1 text-sm text-muted">Set a new password</p>
      </div>
      <form onSubmit={save} className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-xl">
        {err && <p role="alert" className="error-alert rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        {ready && <>
          <div className="flex flex-col gap-1.5"><label className="text-sm font-medium text-slate-700" htmlFor="password">New password (8+ characters)</label>
            <PasswordInput id="password" autoComplete="new-password" required minLength={8}
              value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <button className="btn-primary w-full" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
        </>}
        {!ready && !err && <p className="text-sm text-muted">Checking your link…</p>}
        <a href="/control-7x2k/login" className="block text-center text-sm text-muted underline">Back to login</a>
      </form>
      </div>
    </main>
  );
}
