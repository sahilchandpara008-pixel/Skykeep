import Link from 'next/link';
import type { ReactNode } from 'react';
import { ScrollRow } from './scroll-row';

// The admin's building blocks (Flixvault admin layout), drawn with SkyKeep's own tokens:
// accent / accent-2 / ink / muted / line / bg and the btn-*, badge, input and label classes.

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm leading-6 text-muted">{subtitle}</p>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}

export function Card({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return <section id={id} className={`min-w-0 rounded-2xl border border-line bg-white p-5 shadow-sm ${className}`}>{children}</section>;
}

/** A heading inside a card or a page section, with an optional link or note on the right. */
export function SectionTitle({ children, action, description, className = 'mb-4' }: {
  children: ReactNode; action?: ReactNode; description?: ReactNode; className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-end justify-between gap-x-4 gap-y-2 ${className}`}>
      <div className="min-w-0">
        <h2 className="text-lg font-semibold text-ink">{children}</h2>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** Title row at the top of a card: name, one line about it, and a badge or link on the right. */
export function CardHeader({ title, description, action, className = 'mb-4' }: {
  title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-x-4 gap-y-2 ${className}`}>
      <div className="min-w-0 flex-1 basis-60">
        <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink">{title}</h2>
        {description && <p className="mt-1 text-sm leading-6 text-muted">{description}</p>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

/** A form field: label above, the control, then a line of help text. */
export function Field({ label, htmlFor, help, children, className = '' }: {
  label: ReactNode; htmlFor?: string; help?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      <label className="label" htmlFor={htmlFor}>{label}</label>
      {children}
      {help && <p className="help">{help}</p>}
    </div>
  );
}

/** Buttons at the end of a form, separated by a thin line. */
export function FormActions({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`flex flex-wrap items-center gap-2 border-t border-line pt-4 ${className}`}>{children}</div>;
}

/** Grey info strip (how a page works). */
export function InfoNote({ children, className = 'mb-4' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex gap-3 rounded-xl border border-line bg-white px-4 py-3 text-sm leading-6 text-slate-600 shadow-sm ${className}`}>
      <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/10 text-xs font-bold text-accent">i</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const tones = {
  gray: 'bg-slate-100 text-slate-700',
  red: 'bg-red-100 text-red-700',
  green: 'bg-emerald-100 text-emerald-700',
  amber: 'bg-amber-100 text-amber-800',
  blue: 'bg-sky-100 text-sky-700',
  purple: 'bg-violet-100 text-violet-700',
  accent: 'bg-accent/10 text-accent',
};
export type Tone = keyof typeof tones;

export function Badge({ tone = 'gray', children, className = '' }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`badge whitespace-nowrap ${tones[tone]} ${className}`}>{children}</span>;
}

export function AudienceBadge({ audience }: { audience: string | null | undefined }) {
  if (audience === 'ads') return <Badge tone="purple">Ads only</Badge>;
  if (audience === 'organic') return <Badge tone="blue">Organic only</Badge>;
  return <Badge>Everyone</Badge>;
}

export function SourceBadge({ source }: { source: string | null | undefined }) {
  if (!source) return null;
  return source === 'ads' || source === 'meta' ? <Badge tone="purple">Ads</Badge> : <Badge tone="blue">{source === 'organic' ? 'Organic' : source}</Badge>;
}

/** Any status word as a coloured badge (published, paid, failed, queued, …). */
export const sentence = (v: string) => { const t = v.replaceAll('_', ' '); return t ? t[0].toUpperCase() + t.slice(1) : t; };

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const s = status || 'draft';
  const tone: Tone = ['published', 'sent', 'success', 'paid', 'approved', 'active', 'closed'].includes(s) ? 'green'
    : ['failed', 'error', 'rejected', 'revoked', 'hidden'].includes(s) ? 'red'
      : ['pending', 'queued', 'open', 'scheduled', 'review', 'submitted', 'sending', 'draft'].includes(s) ? 'amber' : 'gray';
  const label = s.replaceAll('_', ' ');
  return <Badge tone={tone}>{label[0].toUpperCase() + label.slice(1)}</Badge>;
}

/**
 * Bordered, scrollable table (header row on the page background colour). With `cards`, phones (below md) get those
 * cards instead of the table, and the table shows from md up exactly as before.
 */
export function Table({ children, className = '', cards }: { children: ReactNode; className?: string; cards?: ReactNode }) {
  const table = (
    <div className={`min-w-0 max-w-full overflow-x-auto rounded-xl border border-line bg-white shadow-sm ${cards ? 'hidden md:block' : ''}`}>
      <table className={`table ${className}`}>{children}</table>
    </div>
  );
  if (!cards) return table;
  return <>{table}<div className="space-y-3 md:hidden">{cards}</div></>;
}

/**
 * One table row as a card on phones: the key line (title, with amount or status on the right), badges,
 * small label : value lines, then the row's buttons.
 */
export function RowCard({ title, sub, aside, badges, children, actions, className = '' }: {
  title: ReactNode; sub?: ReactNode; aside?: ReactNode; badges?: ReactNode; children?: ReactNode; actions?: ReactNode; className?: string;
}) {
  return (
    <article className={`min-w-0 rounded-2xl border border-line bg-white p-4 shadow-sm ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="break-words font-semibold text-ink">{title}</div>
          {sub && <div className="mt-0.5 break-words text-xs text-muted">{sub}</div>}
        </div>
        {aside && <div className="shrink-0 text-right">{aside}</div>}
      </div>
      {badges && <div className="mt-2 flex flex-wrap items-center gap-1.5">{badges}</div>}
      {children && <div className="mt-3 space-y-1.5 border-t border-line pt-3 text-sm">{children}</div>}
      {actions && <div className="mt-3 border-t border-line pt-3">{actions}</div>}
    </article>
  );
}

/** A "label  value" line inside a RowCard. */
export function RowField({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-xs text-muted">{label}</span>
      <span className="min-w-0 break-words text-right text-ink">{children}</span>
    </div>
  );
}

export function Empty({ children, icon = '○', title, action, plain }: {
  children?: ReactNode; icon?: string; title?: ReactNode; action?: ReactNode; plain?: boolean;
}) {
  return (
    <div className={`flex flex-col items-center px-6 py-10 text-center ${plain ? '' : 'rounded-xl border border-dashed border-line bg-white'}`}>
      <span aria-hidden="true" className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-accent/10 text-lg text-accent">{icon}</span>
      {title && <p className="mb-1 font-semibold text-ink">{title}</p>}
      {children && <div className="max-w-sm text-sm leading-6 text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** "Needs your attention" list: one row per waiting item, each a link to where it is handled. */
export function Attention({ items, title = 'Needs your attention' }: { items: { n: number; text: ReactNode; href: string }[]; title?: string }) {
  if (!items.length) return null;
  return (
    <section className="mb-6 overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm" aria-label={title}>
      <h2 className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-sm font-semibold text-amber-900">
        <span aria-hidden="true">⚑</span>{title}
      </h2>
      <ul className="divide-y divide-line">
        {items.map((x) => (
          <li key={x.href}>
            <Link href={x.href} className="flex items-center gap-3 px-5 py-3 text-sm transition-colors hover:bg-slate-50">
              <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-red-600 px-2 text-xs font-bold tabular-nums text-white">{x.n}</span>
              <span className="min-w-0 flex-1 font-medium text-ink">{x.text}</span>
              <span className="shrink-0 text-sm font-medium text-accent">Review →</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Segmented tabs (links, so the choice stays in the URL). */
export function SegmentTabs({ items, className = 'mb-4', label = 'Filter' }: {
  items: { href: string; label: ReactNode; active: boolean; count?: number }[]; className?: string; label?: string;
}) {
  return (
    <ScrollRow as="nav" aria-label={label}
      className={`no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-white p-1 md:inline-flex md:flex-wrap md:overflow-visible ${className}`}>
      {items.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.active ? 'page' : undefined}
          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors max-md:min-h-10 ${t.active ? 'bg-accent font-semibold text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-ink'}`}>
          {t.label}
          {!!t.count && <span className={`rounded-full px-1.5 text-xs font-semibold ${t.active ? 'bg-white/25 text-white' : 'bg-red-600 text-white'}`}>{t.count}</span>}
        </Link>
      ))}
    </ScrollRow>
  );
}

const statTones = {
  accent: 'bg-accent/10 text-accent',
  purple: 'bg-accent-2/10 text-accent-2',
  blue: 'bg-sky-50 text-sky-700',
  green: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-700',
  gray: 'bg-slate-100 text-slate-700',
};

/** A metric tile. `href` makes it a shortcut to the matching filtered page. */
export function Stat({ label, value, hint, href, icon, tone = 'accent', small }: {
  label: string; value: ReactNode; hint?: ReactNode; href?: string; icon?: string; tone?: keyof typeof statTones; small?: boolean;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted">{label}</p>
        {icon && <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm ${statTones[tone]}`}>{icon}</span>}
      </div>
      <p className={`mt-2 break-words font-bold tabular-nums tracking-tight text-ink ${small ? 'text-base' : 'text-2xl sm:text-3xl'}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </>
  );
  const cls = 'block min-w-0 rounded-2xl border border-line bg-white p-4 shadow-sm sm:p-5';
  return href
    ? <Link href={href} className={`${cls} transition-colors hover:border-accent/40 hover:bg-accent/5`}>{body}</Link>
    : <div className={cls}>{body}</div>;
}

/** A highlighted call to action (waiting requests, payments to check, …). */
export function Notice({ href, children, action = 'Review →', count }: { href: string; children: ReactNode; action?: string; count?: number }) {
  return (
    <Link href={href} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-3.5 text-sm text-amber-900 shadow-sm transition-colors hover:bg-amber-100">
      <span className="flex items-center gap-2 font-medium">
        {count !== undefined && <span className="rounded-full bg-red-600 px-2 text-xs font-bold text-white">{count}</span>}
        {children}
      </span>
      <span className="font-medium text-amber-800">{action}</span>
    </Link>
  );
}

/** The filters bar: a white bordered strip of labelled fields with Apply and Reset at the end. */
export function FilterBar({ children, reset, apply = 'Apply', className = 'mb-3' }: {
  children: ReactNode; reset?: string; apply?: string; className?: string;
}) {
  return (
    <form className={`filter-bar grid grid-cols-2 items-end gap-3 rounded-xl border border-line bg-white p-3 shadow-sm md:flex md:flex-wrap ${className}`}>
      {children}
      <div className="col-span-2 flex items-center gap-3">
        <button className="btn-primary max-md:flex-1">{apply}</button>
        {reset && <Link href={reset} className="text-sm font-medium text-muted hover:text-ink max-md:inline-flex max-md:min-h-10 max-md:items-center max-md:px-3">Reset</Link>}
      </div>
    </form>
  );
}

export function FilterField({ label, children, grow }: { label: string; children: ReactNode; grow?: boolean }) {
  return <label className={`flex flex-col gap-1 text-xs font-medium text-muted max-md:min-w-0 ${grow ? 'col-span-2 md:min-w-44 md:flex-1' : ''}`}>{label}{children}</label>;
}

/** "N things · range" line above a list. */
export function Count({ n, one, many, children }: { n: number; one: string; many?: string; children?: ReactNode }) {
  return (
    <p className="mb-3 text-sm text-muted">
      <b className="text-ink">{n.toLocaleString('en-IN')}</b> {n === 1 ? one : many ?? `${one}s`}{children}
    </p>
  );
}

/** Red-bordered card for a permanent delete (channel, post). */
export function DangerZone({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 min-w-0 rounded-2xl border border-red-200 bg-white p-5 shadow-sm">
      <h2 className="mb-1 font-semibold text-red-700">{title}</h2>
      {children}
    </section>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="mb-2 inline-block text-sm text-muted hover:text-accent max-md:-mt-2.5 max-md:mb-[-2px] max-md:py-2.5">← {children}</Link>;
}
