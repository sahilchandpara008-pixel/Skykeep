'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { PasswordInput } from '@/components/ui';
import { APP_NAME } from '@/lib/site';

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  async function forgot() {
    if (!email.includes('@')) { setErr('Type your email above first, then tap "Forgot password?".'); return; }
    setBusy(true); setErr(null); setInfo(null);
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/control-7x2k/reset` });
    setBusy(false);
    if (error) setErr(error.message);
    else setInfo('Password reset link sent. Open it in this browser to set a new password.');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const sb = supabaseBrowser();
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error || !data.user) { setErr(error?.message ?? 'Login failed'); setBusy(false); return; }
    const { data: row } = await sb.from('admins').select('role').eq('user_id', data.user.id).maybeSingle();
    if (!row) { await sb.auth.signOut(); setErr('This account is not an admin.'); setBusy(false); return; }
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
          <p className="mt-1 text-sm text-muted">Sign in to manage content and users</p>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-xl">
          {info && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{info}</p>}
          {err && <p role="alert" className="error-alert rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-slate-700" htmlFor="email">Email</label>
            <input id="email" className="input" type="email" autoComplete="username" placeholder="you@example.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <label className="text-sm font-medium text-slate-700" htmlFor="password">Password</label>
              <button type="button" onClick={forgot} disabled={busy} className="text-xs font-medium text-accent hover:underline max-md:-my-3 max-md:py-3">Forgot password?</button>
            </div>
            <PasswordInput id="password" autoComplete="current-password" placeholder="Your password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : 'Sign in'}</button>
        </form>
        <p className="mt-6 text-center text-xs text-muted">For approved {APP_NAME} administrators only. Ask the owner for an invite.</p>
      </div>
    </main>
  );
}
