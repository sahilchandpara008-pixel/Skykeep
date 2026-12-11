import Link from 'next/link';
import { datePresets, isDate } from '@/lib/dates';
import { Stat } from './admin';
import { ScrollRow } from './scroll-row';

/** Amber note (missing backend, partial data). Never an error alert. */
export function Note({ children }: { children: React.ReactNode }) {
  return <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{children}</p>;
}

/** Small number tile (the admin's Stat without an icon). */
export function Tile({ label, value, hint, href, small }: { label: string; value: React.ReactNode; hint?: React.ReactNode; href?: string; small?: boolean }) {
  return <Stat label={label} value={value} hint={hint} href={href} small={small} />;
}

/** Quick date buttons (Today, Last 7 days, …, All time). `href` builds the link for a range. */
export function DatePresets({ from, to, href, className = '' }: {
  from?: string; to?: string; href: (from?: string, to?: string) => string; className?: string;
}) {
  const none = !isDate(from) && !isDate(to);
  return (
    <ScrollRow className={`no-scrollbar flex gap-1.5 overflow-x-auto max-md:p-px md:flex-wrap md:overflow-visible ${className}`} role="group" aria-label="Quick date ranges">
      {datePresets().map((p) => {
        const active = p.key === 'all' ? none : p.from === from && p.to === to;
        return (
          <Link key={p.key} href={href(p.from, p.to)} aria-current={active ? 'true' : undefined}
            className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ring-1 transition-colors max-md:inline-flex max-md:min-h-10 max-md:items-center ${active ? 'bg-accent font-semibold text-white ring-accent' : 'bg-white text-slate-700 ring-line hover:bg-slate-50 hover:ring-slate-300'}`}>
            {p.label}
          </Link>
        );
      })}
    </ScrollRow>
  );
}

/** From / To date inputs (India days), labelled like the filters bar. */
export function DateFields({ from, to, fromLabel = 'From', toLabel = 'To' }: { from?: string; to?: string; fromLabel?: string; toLabel?: string }) {
  return (
    <>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted" htmlFor="dr-from">{fromLabel}
        <input id="dr-from" type="date" name="from" className="input w-40" defaultValue={isDate(from) ? from : ''} /></label>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted" htmlFor="dr-to">{toLabel}
        <input id="dr-to" type="date" name="to" className="input w-40" defaultValue={isDate(to) ? to : ''} /></label>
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

/** "Rows per page 20 50 100 200 · Showing 21–40 of 87 · ‹ Previous  Page 2 of 5  Next ›" */
export function Pager({ total, size, page, href }: {
  total: number; size: number; page: number; href: (patch: { per?: string; page?: string }) => string;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const first = total === 0 ? 0 : (page - 1) * size + 1;
  const btn = 'inline-flex min-h-9 items-center rounded-lg px-3 text-sm font-medium ring-1 ring-line transition-colors max-md:min-h-10';
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted">Rows per page</span>
        <span className="inline-flex gap-1 rounded-xl border border-line bg-white p-1">
          {PAGE_SIZES.map((n) => (
            <Link key={n} href={href({ per: String(n), page: '1' })} aria-current={n === size ? 'true' : undefined}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium tabular-nums max-md:inline-flex max-md:min-h-10 max-md:min-w-10 max-md:items-center max-md:justify-center ${n === size ? 'bg-accent font-semibold text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{n}</Link>
          ))}
        </span>
        <span className="text-xs tabular-nums text-muted">Showing {first}–{Math.min(total, page * size)} of {total}</span>
      </div>
      <div className="flex items-center gap-2">
        {page > 1 ? <Link href={href({ per: String(size), page: String(page - 1) })} className={`${btn} bg-white text-slate-700 hover:bg-slate-50`}>‹ Previous</Link>
          : <span className={`${btn} cursor-not-allowed text-muted opacity-50`}>‹ Previous</span>}
        <span className="px-1 text-xs tabular-nums text-muted">Page {page} of {pages}</span>
        {page < pages ? <Link href={href({ per: String(size), page: String(page + 1) })} className={`${btn} bg-white text-slate-700 hover:bg-slate-50`}>Next ›</Link>
          : <span className={`${btn} cursor-not-allowed text-muted opacity-50`}>Next ›</span>}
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
