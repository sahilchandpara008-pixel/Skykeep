import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { datePresets, isDate } from '@/lib/dates';

// Flixvault's admin building blocks (its components/ui.tsx, date-range.tsx and pager.tsx), ported as they are.
// The class names are Flixvault's; inside the admin (.admin-ui) gray-* is SkyKeep's slate scale and brand-* is
// SkyKeep's accent (see globals.css), so they draw SkyKeep's light theme.

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-3xl font-bold tracking-tight text-gray-900">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm leading-6 text-gray-500">{subtitle}</p>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}

export function Card({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`min-w-0 rounded-2xl border border-gray-200 p-5 shadow-sm ${className.includes('bg-') ? '' : 'bg-white'} ${className}`}>
      {children}
    </section>
  );
}

const buttonStyles = {
  primary: 'bg-brand-500 font-semibold text-white hover:brightness-110',
  secondary: 'bg-white text-gray-700 ring-1 ring-gray-300 hover:bg-gray-50',
  danger: 'bg-white text-red-700 ring-1 ring-red-300 hover:bg-red-50',
  success: 'bg-green-700 font-semibold text-white hover:bg-green-800',
};
export type Variant = keyof typeof buttonStyles;

const buttonBase =
  'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg px-3.5 py-2 max-md:min-h-10 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-50';

/** The class of a Flixvault button (for SkyKeep's confirming <Submit>). */
export const btn = (variant: Variant = 'primary', extra = '') => `${buttonBase} ${buttonStyles[variant]} ${extra}`;

export function Button({ variant = 'primary', className = '', ...props }: ComponentProps<'button'> & { variant?: Variant }) {
  return <button className={btn(variant, className)} {...props} />;
}

export function LinkButton({ variant = 'primary', className = '', ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={btn(variant, className)} {...props} />;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      {children}
      {hint && <span className="text-xs leading-5 text-gray-500">{hint}</span>}
    </label>
  );
}

export const inputClass =
  'block w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm outline-none placeholder:text-gray-400 focus:border-brand-600 focus:ring-1 focus:ring-brand-600 disabled:bg-gray-50 disabled:text-gray-500';

export function Input({ className = '', ...props }: ComponentProps<'input'>) {
  return <input className={`${inputClass} ${className}`} {...props} />;
}

export function Textarea({ className = '', ...props }: ComponentProps<'textarea'>) {
  return <textarea className={`${inputClass} ${className}`} rows={3} {...props} />;
}

export function Select({ className = '', ...props }: ComponentProps<'select'>) {
  return <select className={`${inputClass} ${className}`} {...props} />;
}

/** Small secondary action used on media cards (labels, buttons, links). */
export const smallAction =
  'inline-flex cursor-pointer items-center gap-1 rounded-md border border-gray-300 bg-white px-2.5 py-1 max-md:min-h-10 text-xs font-medium text-gray-700 shadow-sm hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50';

const badgeTones = {
  gray: 'bg-gray-100 text-gray-800',
  red: 'bg-red-100 text-red-800',
  green: 'bg-green-100 text-green-800',
  amber: 'bg-amber-100 text-amber-800',
  blue: 'bg-blue-100 text-blue-800',
  purple: 'bg-purple-100 text-purple-800',
};
export type Tone = keyof typeof badgeTones;

export function Badge({ tone = 'gray', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${badgeTones[tone]}`}>{children}</span>;
}

export function AudienceBadge({ audience }: { audience: string | null | undefined }) {
  if (audience === 'ads') return <Badge tone="purple">Ads only</Badge>;
  if (audience === 'organic') return <Badge tone="blue">Organic only</Badge>;
  return <Badge>Everyone</Badge>;
}

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const s = status ?? '';
  if (s === 'published') return <Badge tone="green">Published</Badge>;
  if (s === 'hidden') return <Badge tone="red">Hidden</Badge>;
  if (!s || s === 'draft') return <Badge tone="amber">Draft</Badge>;
  const tone: Tone = ['sent', 'success', 'paid', 'approved', 'active', 'ready', 'closed'].includes(s) ? 'green'
    : ['failed', 'error', 'rejected', 'revoked'].includes(s) ? 'red'
      : ['pending', 'queued', 'open', 'scheduled', 'created', 'review', 'submitted', 'sending'].includes(s) ? 'amber' : 'gray';
  const label = s.replaceAll('_', ' ');
  return <Badge tone={tone}>{label[0].toUpperCase() + label.slice(1)}</Badge>;
}

export function SourceBadge({ source }: { source: string | null | undefined }) {
  return source === 'ads' || source === 'meta' ? <Badge tone="purple">Ads</Badge> : <Badge tone="blue">Organic</Badge>;
}

/**
 * On phones (below md) the "fv-table" styles in globals.css show each row as a card; Td's label/main/side/actions
 * place the cells. Desktop is unchanged. compact: on phones the labelled cells (short numbers) sit side by side.
 */
export function Table({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return (
    <div className={`fv-table ${compact ? 'fv-compact ' : ''}min-w-0 max-w-full overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm`}>
      <table className="w-full divide-y divide-gray-200 text-left text-sm">{children}</table>
    </div>
  );
}

export function Th({ children, className = '' }: { children?: ReactNode; className?: string }) {
  return <th className={`whitespace-nowrap bg-gray-50 px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500 ${className}`}>{children}</th>;
}

/** label: shown before the value on phones. main: the card's title. side: top right. actions: buttons row. */
export function Td({ children, className = '', label, main, side, actions, colSpan }: {
  children?: ReactNode; className?: string; label?: string; main?: boolean; side?: boolean; actions?: boolean; colSpan?: number;
}) {
  return (
    <td className={`px-4 py-3 align-middle text-gray-700 ${className}`} colSpan={colSpan} data-label={label}
      data-main={main ? '' : undefined} data-side={side ? '' : undefined} data-actions={actions ? '' : undefined}>
      {children}
    </td>
  );
}

export function Empty({ children, icon = '○' }: { children: ReactNode; icon?: string }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-gray-200 bg-white px-6 py-10 text-center shadow-sm">
      <span aria-hidden="true" className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-brand-50 text-lg text-brand-600">{icon}</span>
      <div className="max-w-sm text-sm leading-6 text-gray-500">{children}</div>
    </div>
  );
}

/** Segmented filter tabs (links, so the filter stays in the URL). */
export function SegmentTabs({ items, className = '' }: { items: { href: string; label: ReactNode; active: boolean }[]; className?: string }) {
  return (
    <nav aria-label="Filter" className={`inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 ${className}`}>
      {items.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.active ? 'page' : undefined}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors max-md:inline-flex max-md:min-h-10 max-md:items-center ${
            t.active ? 'bg-gray-900 font-semibold text-gray-50' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** A heading inside a card or page section. */
export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold text-gray-900">{children}</h2>
      {action}
    </div>
  );
}

const statTones = {
  brand: 'bg-brand-50 text-brand-700',
  purple: 'bg-purple-50 text-purple-700',
  blue: 'bg-blue-50 text-blue-700',
  green: 'bg-green-50 text-green-700',
  amber: 'bg-amber-50 text-amber-700',
  gray: 'bg-gray-100 text-gray-700',
};

/** A metric tile. href makes it a shortcut to the matching filtered page. */
export function Stat({ label, value, hint, href, icon, tone = 'brand' }: {
  label: string; value: ReactNode; hint?: ReactNode; href?: string; icon?: string; tone?: keyof typeof statTones;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-gray-500">{label}</p>
        {icon && <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm ${statTones[tone]}`}>{icon}</span>}
      </div>
      <p className="mt-2 text-3xl font-bold tabular-nums tracking-tight text-gray-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-gray-400">{hint}</p>}
    </>
  );
  const cls = 'block min-w-0 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm';
  return href
    ? <Link href={href} className={`${cls} transition-colors hover:border-brand-200 hover:bg-brand-50/40`}>{body}</Link>
    : <div className={cls}>{body}</div>;
}

/** A highlighted call to action (pending reviews, payments to check, ...). */
export function Notice({ href, children, action = 'Review →', tone = 'amber' }: {
  href: string; children: ReactNode; action?: string; tone?: 'amber' | 'red';
}) {
  return (
    <Link href={href}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl px-5 py-4 text-sm shadow-sm transition-colors ${
        tone === 'red' ? 'bg-brand-500 text-white hover:brightness-110' : 'border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'}`}>
      <span className="font-medium">{children}</span>
      <span className={tone === 'red' ? 'font-semibold text-white' : 'font-medium text-amber-800'}>{action}</span>
    </Link>
  );
}

/** Amber note (missing backend, partial data). Never an error alert. */
export function Note({ children, className = 'mb-4' }: { children: ReactNode; className?: string }) {
  return <p className={`rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 ${className}`}>{children}</p>;
}

/** Quick date buttons (Today, Last 7 days, ...). `href` builds the link for a range. */
export function DatePresets({ from, to, href, className = '' }: {
  from?: string; to?: string; href: (from?: string, to?: string) => string; className?: string;
}) {
  const none = !isDate(from) && !isDate(to);
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`} role="group" aria-label="Quick date ranges">
      {datePresets().map((p) => {
        const active = p.key === 'all' ? none : p.from === from && p.to === to;
        return (
          <Link key={p.key} href={href(p.from, p.to)} aria-current={active ? 'true' : undefined}
            className={`rounded-full px-3 py-1 text-xs font-medium ring-1 transition-colors max-md:inline-flex max-md:min-h-10 max-md:items-center max-md:px-3.5 ${
              active ? 'bg-brand-500 font-semibold text-white ring-brand-500' : 'bg-white text-gray-700 ring-gray-200 hover:bg-gray-50 hover:ring-gray-300'}`}>
            {p.label}
          </Link>
        );
      })}
    </div>
  );
}

/** From / To date inputs, as Flixvault writes them in every report. */
export function DateInputs({ from, to }: { from?: string; to?: string }) {
  return (
    <>
      <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
        From
        <Input type="date" name="from" defaultValue={isDate(from) ? from : ''} className="w-40" />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
        To
        <Input type="date" name="to" defaultValue={isDate(to) ? to : ''} className="w-40" />
      </label>
    </>
  );
}

export const PAGE_SIZES = [10, 20, 50, 100, 200] as const;
export const DEFAULT_PAGE_SIZE = 20;

/** Rows per page and page number from the URL (?per=50&page=2), made safe. */
export function pageParams(per?: string, page?: string, total?: number) {
  const size = (PAGE_SIZES as readonly number[]).includes(Number(per)) ? Number(per) : DEFAULT_PAGE_SIZE;
  const pages = total === undefined ? undefined : Math.max(1, Math.ceil(total / size));
  let n = Math.max(1, Math.floor(Number(page) || 1));
  if (pages !== undefined) n = Math.min(n, pages);
  return { size, page: n, offset: (n - 1) * size };
}

/** "Rows per page 10 20 50 100 200 · Showing 21–40 of 87 · ‹ Previous  Page 2 of 5  Next ›" */
export function Pager({ total, size, page, href }: {
  total: number; size: number; page: number; href: (patch: { per?: string; page?: string }) => string;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const b = 'inline-flex min-h-9 items-center rounded-lg px-3 text-sm font-medium ring-1 ring-gray-300 transition-colors max-md:min-h-10';
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-gray-500">Rows per page</span>
        <span className="inline-flex gap-1 rounded-xl border border-gray-200 bg-white p-1">
          {PAGE_SIZES.map((n) => (
            <Link key={n} href={href({ per: String(n), page: '1' })} aria-current={n === size ? 'true' : undefined}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium tabular-nums max-md:inline-flex max-md:min-h-10 max-md:min-w-10 max-md:items-center max-md:justify-center ${
                n === size ? 'bg-gray-900 font-semibold text-gray-50' : 'text-gray-600 hover:bg-gray-100'}`}>
              {n}
            </Link>
          ))}
        </span>
        <span className="text-xs tabular-nums text-gray-500">Showing {from}–{to} of {total}</span>
      </div>
      <div className="flex items-center gap-2">
        {page > 1
          ? <Link href={href({ per: String(size), page: String(page - 1) })} className={`${b} text-gray-700 hover:bg-gray-50`}>‹ Previous</Link>
          : <span className={`${b} cursor-not-allowed text-gray-400 opacity-50`}>‹ Previous</span>}
        <span className="px-1 text-xs tabular-nums text-gray-500">Page {page} of {pages}</span>
        {page < pages
          ? <Link href={href({ per: String(size), page: String(page + 1) })} className={`${b} text-gray-700 hover:bg-gray-50`}>Next ›</Link>
          : <span className={`${b} cursor-not-allowed text-gray-400 opacity-50`}>Next ›</span>}
      </div>
    </div>
  );
}

/** Flixvault's date format: "12 Dec 2026, 09:30 am" in India time. */
export function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
}
