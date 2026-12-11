import Link from 'next/link';
import type { ReactNode } from 'react';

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
export function SectionTitle({ children, action, className = 'mb-4' }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 ${className}`}>
      <h2 className="text-base font-semibold text-ink">{children}</h2>
      {action}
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
export function StatusBadge({ status }: { status: string | null | undefined }) {
  const s = status || 'draft';
  const tone: Tone = ['published', 'sent', 'success', 'paid', 'approved', 'active', 'closed'].includes(s) ? 'green'
    : ['failed', 'error', 'rejected', 'revoked', 'hidden'].includes(s) ? 'red'
      : ['pending', 'queued', 'open', 'scheduled', 'review', 'submitted', 'sending', 'draft'].includes(s) ? 'amber' : 'gray';
  const label = s.replaceAll('_', ' ');
  return <Badge tone={tone}>{label[0].toUpperCase() + label.slice(1)}</Badge>;
}

/** Bordered, scrollable table (header row on the page background colour). */
export function Table({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className="min-w-0 max-w-full overflow-x-auto rounded-xl border border-line bg-white shadow-sm">
      <table className={`table ${className}`}>{children}</table>
    </div>
  );
}

export function Empty({ children, icon = '○' }: { children: ReactNode; icon?: string }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-line bg-white px-6 py-10 text-center shadow-sm">
      <span aria-hidden="true" className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-accent/10 text-lg text-accent">{icon}</span>
      <div className="max-w-sm text-sm leading-6 text-muted">{children}</div>
    </div>
  );
}

/** Segmented tabs (links, so the choice stays in the URL). */
export function SegmentTabs({ items, className = 'mb-4', label = 'Filter' }: {
  items: { href: string; label: ReactNode; active: boolean; count?: number }[]; className?: string; label?: string;
}) {
  return (
    <nav aria-label={label} className={`inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-line bg-white p-1 ${className}`}>
      {items.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.active ? 'page' : undefined}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${t.active ? 'bg-accent font-semibold text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-ink'}`}>
          {t.label}
          {!!t.count && <span className={`rounded-full px-1.5 text-xs font-semibold ${t.active ? 'bg-white/25 text-white' : 'bg-red-600 text-white'}`}>{t.count}</span>}
        </Link>
      ))}
    </nav>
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
      <p className={`mt-2 font-bold tabular-nums tracking-tight text-ink ${small ? 'text-base' : 'text-2xl sm:text-3xl'}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </>
  );
  const cls = 'block min-w-0 rounded-2xl border border-line bg-white p-5 shadow-sm';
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
    <form className={`flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-3 shadow-sm ${className}`}>
      {children}
      <div className="flex items-center gap-3">
        <button className="btn-primary">{apply}</button>
        {reset && <Link href={reset} className="text-sm font-medium text-muted hover:text-ink">Reset</Link>}
      </div>
    </form>
  );
}

export function FilterField({ label, children, grow }: { label: string; children: ReactNode; grow?: boolean }) {
  return <label className={`flex flex-col gap-1 text-xs font-medium text-muted ${grow ? 'min-w-44 flex-1' : ''}`}>{label}{children}</label>;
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
      <h2 className="font-semibold text-red-700">{title}</h2>
      {children}
    </section>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="mb-2 inline-block text-sm text-muted hover:text-accent">← {children}</Link>;
}
