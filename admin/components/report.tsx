import Link from 'next/link';
import { datePresets, isDate } from '@/lib/dates';

/** Amber note (missing backend, partial data). Never an error alert. */
export function Note({ children }: { children: React.ReactNode }) {
  return <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{children}</p>;
}

/** Small number card, the dashboard's existing tile style. */
export function Tile({ label, value, hint, href }: { label: string; value: React.ReactNode; hint?: React.ReactNode; href?: string }) {
  const body = (<><p className="text-xs text-muted">{label}</p><p className="mt-1 text-xl font-semibold">{value}</p>
    {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}</>);
  return href ? <Link href={href} className="card block hover:bg-slate-50">{body}</Link> : <div className="card">{body}</div>;
}

/** Quick date buttons (Today, Last 7 days, …, All time). `href` builds the link for a range. */
export function DatePresets({ from, to, href }: { from?: string; to?: string; href: (from?: string, to?: string) => string }) {
  const none = !isDate(from) && !isDate(to);
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Quick date ranges">
      {datePresets().map((p) => {
        const active = p.key === 'all' ? none : p.from === from && p.to === to;
        return <Link key={p.key} href={href(p.from, p.to)} aria-current={active ? 'true' : undefined} className={active ? 'btn-primary' : 'btn-ghost'}>{p.label}</Link>;
      })}
    </div>
  );
}

/** From / To date inputs (India days) plus any hidden fields to keep. */
export function DateFields({ from, to }: { from?: string; to?: string }) {
  return (
    <>
      <div><label className="label" htmlFor="dr-from">From</label><input id="dr-from" type="date" name="from" className="input w-40" defaultValue={isDate(from) ? from : ''} /></div>
      <div><label className="label" htmlFor="dr-to">To</label><input id="dr-to" type="date" name="to" className="input w-40" defaultValue={isDate(to) ? to : ''} /></div>
    </>
  );
}

export const PAGE_SIZES = [20, 50, 100, 200] as const;

/** Rows per page and page number from ?per=&page=, made safe. */
export function pageParams(per?: string, page?: string, total?: number, def = 50) {
  const size = (PAGE_SIZES as readonly number[]).includes(Number(per)) ? Number(per) : def;
  let n = Math.max(1, Math.floor(Number(page) || 1));
  if (total !== undefined) n = Math.min(n, Math.max(1, Math.ceil(total / size)));
  return { size, page: n, offset: (n - 1) * size };
}

/** "Rows per page · Showing 21–40 of 87 · ‹ Previous  Page 2 of 5  Next ›" */
export function Pager({ total, size, page, href }: {
  total: number; size: number; page: number; href: (patch: { per?: string; page?: string }) => string;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const first = total === 0 ? 0 : (page - 1) * size + 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-xs text-muted">Rows per page</span>
        {PAGE_SIZES.map((n) => (
          <Link key={n} href={href({ per: String(n), page: '1' })} aria-current={n === size ? 'true' : undefined} className={n === size ? 'btn-primary' : 'btn-ghost'}>{n}</Link>
        ))}
        <span className="ml-1 text-xs text-muted">Showing {first}–{Math.min(total, page * size)} of {total}</span>
      </div>
      <div className="flex items-center gap-2">
        {page > 1 ? <Link href={href({ per: String(size), page: String(page - 1) })} className="btn-ghost">‹ Previous</Link>
          : <span className="btn-ghost opacity-50">‹ Previous</span>}
        <span className="text-xs text-muted">Page {page} of {pages}</span>
        {page < pages ? <Link href={href({ per: String(size), page: String(page + 1) })} className="btn-ghost">Next ›</Link>
          : <span className="btn-ghost opacity-50">Next ›</span>}
      </div>
    </div>
  );
}

/** Builds `${base}?…` from the current params plus a patch, dropping empty values. */
export function urlWith(base: string, sp: Record<string, string | undefined>, patch: Record<string, string | undefined> = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...sp, msg: undefined, err: undefined, ...patch })) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}
