'use client';
import { useEffect, useState, type ComponentProps } from 'react';
import { useFormStatus } from 'react-dom';
import { useSearchParams } from 'next/navigation';

/**
 * After every save (?msg= / ?err=): a pop-up in the corner saying it worked or what went wrong (Flixvault's toast).
 * The message is copied into state and then removed from the address, so a refresh does not show it again and the
 * toast does not depend on the address any more. Success closes itself after 5 seconds; an error stays until closed.
 */
export function Flash() {
  const q = useSearchParams();
  const msg = q.get('msg');
  const err = q.get('err');
  const incoming = err ?? msg;
  const stamp = q.get('n'); // set by run(): a new value for every save
  // `n` makes every arrival a new toast, so saving the same thing twice shows it (and restarts the timer) again.
  const [toast, setToast] = useState<{ text: string; err: boolean; n: number } | null>(incoming ? { text: incoming, err: !!err, n: 0 } : null);

  useEffect(() => {
    if (!incoming) return;
    setToast((t) => ({ text: incoming, err: !!err, n: (t?.n ?? 0) + 1 }));
    // Clean the address in place (Next keeps useSearchParams in step with history.replaceState; router.replace would
    // start one more page load). The page load a save starts can finish a moment later and put the message back, so
    // the address is checked again for a short while.
    const strip = () => {
      const u = new URL(window.location.href);
      if ((u.searchParams.get('err') ?? u.searchParams.get('msg')) !== incoming) return;
      u.searchParams.delete('msg');
      u.searchParams.delete('err');
      u.searchParams.delete('n');
      window.history.replaceState(window.history.state, '', `${u.pathname}${u.search}${u.hash}`);
    };
    strip();
    let left = 40;
    const timer = setInterval(() => { strip(); if (--left <= 0) clearInterval(timer); }, 250);
    return () => clearInterval(timer);
  }, [incoming, err, stamp]);

  // The timer follows the stored toast, not the address, so removing ?msg= cannot cancel it.
  useEffect(() => {
    if (!toast || toast.err) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast) return null;
  const message = toast.text;
  const isErr = toast.err;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-3 sm:inset-x-auto sm:right-4 sm:top-4 sm:justify-end">
      <div key={toast.n} role={isErr ? 'alert' : 'status'} aria-live={isErr ? 'assertive' : 'polite'}
        className={`toast-in pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-xl border bg-white px-4 py-3 text-sm shadow-lg ${isErr ? 'error-alert border-red-200' : 'border-emerald-200'}`}>
        <span aria-hidden="true" className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${isErr ? 'bg-red-600' : 'bg-emerald-600'}`}>{isErr ? '!' : '✓'}</span>
        <div className="min-w-0 flex-1">
          <p className={`font-semibold ${isErr ? 'text-red-700' : 'text-emerald-700'}`}>{isErr ? "That didn't work" : 'Done'}</p>
          <p className="mt-0.5 break-words text-slate-700">{message}</p>
        </div>
        <button type="button" onClick={() => setToast(null)} aria-label="Close"
          className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted hover:bg-slate-100 hover:text-ink">✕</button>
      </div>
    </div>
  );
}

/** Submit button that asks for confirmation (every destructive action confirms). */
export function Submit({ children, confirm, className = 'btn-primary', name, value, pendingLabel }: {
  children: React.ReactNode; confirm?: string; className?: string; name?: string; value?: string; pendingLabel?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) { e.preventDefault(); return; }
        // Carry the clicked button's choice in a hidden field instead of relying on the browser/React to send the
        // submitter's name/value, so "Approve" can never arrive as a missing value.
        const form = e.currentTarget.form;
        if (!form || !name) return;
        let h = form.querySelector<HTMLInputElement>(`input[type="hidden"][data-choice="${name}"]`);
        if (!h) { h = document.createElement('input'); h.type = 'hidden'; h.name = name; h.dataset.choice = name; form.appendChild(h); }
        h.value = value ?? '';
      }}>
      {pending ? pendingLabel ?? '…' : children}
    </button>
  );
}

/** Password field with a show / hide eye; submits exactly like a plain password input. */
export function PasswordInput({ className = '', ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={shown ? 'text' : 'password'} className={`input pr-11 ${className}`} />
      <button type="button" onClick={() => setShown((s) => !s)} aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-muted hover:text-ink">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
          {shown
            ? <><path d="M3 3l18 18" /><path d="M10.6 10.6a2 2 0 002.8 2.8" /><path d="M9.9 5.1A9.8 9.8 0 0112 4.9c5 0 8.6 4.4 9.6 6.6a1.3 1.3 0 010 1c-.4.9-1.3 2.3-2.7 3.6M6.6 6.6C4.6 8 3.2 10 2.4 11.5a1.3 1.3 0 000 1C3.4 14.7 7 19.1 12 19.1c1.7 0 3.2-.5 4.5-1.2" /></>
            : <><path d="M2.4 11.5C3.4 9.3 7 4.9 12 4.9s8.6 4.4 9.6 6.6a1.3 1.3 0 010 1c-1 2.2-4.6 6.6-9.6 6.6S3.4 14.7 2.4 12.5a1.3 1.3 0 010-1z" /><circle cx="12" cy="12" r="3" /></>}
        </svg>
      </button>
    </div>
  );
}
