'use client';
import { useEffect, useRef, useState } from 'react';
import { APP_NAME } from '@/lib/site';
import { fill } from './examples';

/**
 * On / off switch for an automatic message. Flipping it saves straight away (it submits its form), so the owner
 * never has to find a Save button just to turn a message on or off.
 */
export function AutoSwitch({ name = 'enabled', on, label, autoSave = true }: { name?: string; on: boolean; label: string; autoSave?: boolean }) {
  return (
    <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-sm font-medium text-ink max-md:min-h-10">
      <input type="checkbox" name={name} value="1" defaultChecked={on} aria-label={label} className="peer sr-only"
        onChange={(e) => { if (autoSave) e.currentTarget.form?.requestSubmit(); }} />
      <span aria-hidden="true" className="relative h-6 w-11 rounded-full bg-slate-300 transition-colors after:absolute after:left-1 after:top-1 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-accent peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40" />
      <span className="w-7 text-muted peer-checked:hidden">Off</span>
      <span className="hidden w-7 text-accent peer-checked:inline">On</span>
    </label>
  );
}

/**
 * The message as it shows on a phone's lock screen, with example values filled in. Follows the title / text fields
 * of its form (named `titleName` / `bodyName`) while the owner types.
 */
export function PhonePreview({ title, body, titleName, bodyName, label, muted }: {
  title: string; body: string; titleName?: string; bodyName?: string; label?: string; muted?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(title);
  const [b, setB] = useState(body);
  useEffect(() => {
    const form = ref.current?.closest('form');
    if (!form || (!titleName && !bodyName)) return;
    const read = () => {
      const get = (n?: string) => (n ? (form.elements.namedItem(n) as HTMLInputElement | HTMLTextAreaElement | null)?.value : undefined);
      const nt = get(titleName), nb = get(bodyName);
      if (nt !== undefined) setT(nt);
      if (nb !== undefined) setB(nb);
    };
    form.addEventListener('input', read);
    return () => form.removeEventListener('input', read);
  }, [titleName, bodyName]);
  return (
    <div ref={ref} className="min-w-0">
      {label && <p className="mb-1.5 text-xs font-semibold text-muted">{label}</p>}
      <div className={`rounded-2xl border border-line bg-bg p-3 ${muted ? 'opacity-60' : ''}`}>
        <div className="flex items-center gap-2 text-[11px] text-muted">
          <span aria-hidden="true" className="gradient grid h-4 w-4 place-items-center rounded text-[9px] font-bold text-white">{APP_NAME[0]}</span>
          <span className="font-medium">{APP_NAME}</span><span>· now</span>
        </div>
        <p className="mt-1.5 break-words text-sm font-semibold leading-5 text-ink">{fill(t) || <span className="text-muted">No title</span>}</p>
        {b && <p className="mt-0.5 break-words text-sm leading-5 text-slate-600">{fill(b)}</p>}
      </div>
    </div>
  );
}
