'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

export type NavItem = { href: string; label: string; badge?: number };
export type NavGroup = { label: string; items: NavItem[] };

const BASE = '/control-7x2k';

// Line icons for the menu, by page (Flixvault's set, plus Approvals and the Flixvault content page).
const ICONS: Record<string, string> = {
  [BASE]: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  [`${BASE}/channels`]: 'M3 6h18v13H3zM8 2l4 4 4-4',
  [`${BASE}/posts`]: 'M4 4h16v16H4zM10 9l5 3-5 3z',
  [`${BASE}/flixvault`]: 'M2 7h20v13H2zM6 3l2 4M12 3l2 4M18 3l2 4M10 11l5 2.5-5 2.5z',
  [`${BASE}/users`]: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c1-4 4-6 7-6s6 2 7 6M17 11a3 3 0 1 0 0-6M22 21c-.6-2.6-2-4.3-4-5',
  [`${BASE}/approvals`]: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12l3 3 5-6',
  [`${BASE}/requests`]: 'M4 4h16v12H8l-4 4z',
  [`${BASE}/payments`]: 'M3 6h18v12H3zM3 10h18M7 15h3',
  [`${BASE}/plans`]: 'M12 2 3 7l9 5 9-5zM3 12l9 5 9-5M3 17l9 5 9-5',
  [`${BASE}/meta`]: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  [`${BASE}/notifications`]: 'M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0',
  [`${BASE}/admins`]: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
};

function NavIcon({ href }: { href: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={ICONS[href] ?? ICONS[BASE]} />
    </svg>
  );
}

const isActive = (path: string, href: string) => (href === BASE ? path === BASE : path === href || path.startsWith(`${href}/`));

/**
 * The admin sidebar. Desktop (md+): fixed on the left, grouped, with icons and waiting counts. Phones: a top bar
 * with a Menu button (showing the total waiting) that opens the same grouped list, and closes on any page change.
 */
export function Sidebar({ groups, brand, footer }: { groups: NavGroup[]; brand: ReactNode; footer: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const waiting = groups.flatMap((g) => g.items).reduce((t, i) => t + (i.badge ?? 0), 0);
  return (
    <aside className="sticky top-0 z-30 border-b border-line bg-white md:fixed md:inset-y-0 md:left-0 md:z-20 md:flex md:w-60 md:flex-col md:border-b-0 md:border-r">
      <div className="flex items-center justify-between gap-3 px-4 py-3 md:border-b md:border-line md:px-5 md:py-5">
        {brand}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="admin-menu"
          className="relative inline-flex min-h-10 items-center gap-2 rounded-lg border border-line bg-white px-3 text-sm font-medium text-ink hover:bg-slate-50 md:hidden">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
          {open ? 'Close' : 'Menu'}
          {!open && waiting > 0 && (
            <span className="rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">
              <span className="sr-only">, </span>{waiting}<span className="sr-only"> waiting</span>
            </span>
          )}
        </button>
      </div>
      <div id="admin-menu" className={`${open ? 'block' : 'hidden'} max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-line pt-3 md:block md:max-h-none md:flex-1 md:border-t-0 md:pt-4`}>
        <Nav groups={groups} path={path} onNavigate={() => setOpen(false)} />
        <div className="md:hidden">{footer}</div>
      </div>
      <div className="hidden md:block">{footer}</div>
    </aside>
  );
}

function Nav({ groups, path, onNavigate }: { groups: NavGroup[]; path: string; onNavigate: () => void }) {
  return (
    <nav aria-label="Main navigation" className="px-3 pb-3 md:pb-0">
      {groups.map((g) => (
        <div key={g.label} className="mb-4">
          <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[.18em] text-muted">{g.label}</p>
          {g.items.map((i) => {
            const active = isActive(path, i.href);
            return (
              <Link key={i.href} href={i.href} aria-current={active ? 'page' : undefined} onClick={onNavigate}
                className={`relative mb-0.5 flex min-h-10 shrink-0 items-center gap-3 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${active ? 'bg-accent/10 font-semibold text-accent' : 'text-slate-700 hover:bg-slate-100 hover:text-ink'}`}>
                <NavIcon href={i.href} />
                {i.label}
                {!!i.badge && (
                  <span className="ml-auto rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
                    <span className="sr-only">, </span>{i.badge}<span className="sr-only"> waiting</span>
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** "Admin / Posts" strip in the top bar. */
export function Breadcrumb({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  const current = groups.flatMap((g) => g.items).find((i) => isActive(path, i.href));
  return (
    <span className="min-w-0 truncate">
      Admin
      {current && (
        <>
          <span aria-hidden="true" className="mx-2 text-slate-300">/</span>
          <Link href={current.href} className="font-medium text-slate-700 hover:text-accent">{current.label}</Link>
        </>
      )}
    </span>
  );
}
