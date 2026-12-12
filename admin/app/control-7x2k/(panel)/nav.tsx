'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

// Flixvault's components/nav.tsx and mobile-menu.tsx, in SkyKeep's light sidebar.

export type NavItem = { href: string; label: string; badge?: number };
export type NavGroup = { label: string; items: NavItem[] };

const BASE = '/control-7x2k';

// Line icons for the menu, by page (Flixvault's set, plus SkyKeep's Flixvault content page).
const ICONS: Record<string, string> = {
  [BASE]: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  [`${BASE}/channels`]: 'M3 6h18v13H3zM8 2l4 4 4-4',
  [`${BASE}/posts`]: 'M4 4h16v16H4zM10 9l5 3-5 3z',
  [`${BASE}/flixvault`]: 'M2 7h20v13H2zM6 3l2 4M12 3l2 4M18 3l2 4M10 11l5 2.5-5 2.5z',
  [`${BASE}/users`]: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c1-4 4-6 7-6s6 2 7 6M17 11a3 3 0 1 0 0-6M22 21c-.6-2.6-2-4.3-4-5',
  [`${BASE}/requests`]: 'M4 4h16v12H8l-4 4z',
  [`${BASE}/payments`]: 'M3 6h18v12H3zM3 10h18M7 15h3',
  [`${BASE}/plans`]: 'M12 2 3 7l9 5 9-5zM3 12l9 5 9-5M3 17l9 5 9-5',
  [`${BASE}/notifications`]: 'M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0',
  [`${BASE}/meta`]: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  [`${BASE}/admins`]: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
};

function NavIcon({ href }: { href: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" className="hidden shrink-0 md:block">
      <path d={ICONS[href] ?? ICONS[BASE]} />
    </svg>
  );
}

const isActive = (path: string, href: string) => (href === BASE ? path === BASE : path === href || path.startsWith(`${href}/`));

/** Sidebar on desktop (grouped, with icons). */
export function Nav({ groups }: { groups: NavGroup[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main navigation" className="flex gap-1 overflow-x-auto px-3 pb-3 md:block md:overflow-visible md:pb-0">
      {groups.map((g) => (
        <div key={g.label} className="contents md:mb-4 md:block">
          <p className="hidden px-3 pb-1 text-[10px] font-semibold uppercase tracking-[.18em] text-gray-500 md:block">{g.label}</p>
          {g.items.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-10 shrink-0 items-center gap-3 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors md:mb-0.5 ${
                  active ? 'bg-brand-500/10 font-semibold text-brand-700' : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'}`}>
                <NavIcon href={item.href} />
                {item.label}
                {!!item.badge && (
                  <span className="ml-auto rounded-full bg-brand-500 px-2 py-0.5 text-xs font-bold text-white">
                    <span className="sr-only">, </span>{item.badge}<span className="sr-only"> waiting</span>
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

/** "Admin / Posts" strip above every page. */
export function Breadcrumb({ groups }: { groups: NavGroup[] }) {
  const pathname = usePathname();
  const current = groups.flatMap((g) => g.items).find((i) => isActive(pathname, i.href));
  return (
    <span className="min-w-0 truncate">
      Admin
      {current && (
        <>
          <span aria-hidden="true" className="mx-2 text-gray-300">/</span>
          <Link href={current.href} className="font-medium text-gray-700 hover:text-brand-700 max-md:inline-block max-md:py-3">{current.label}</Link>
        </>
      )}
    </span>
  );
}

/**
 * Phones only (hidden from md up, where the sidebar shows): a Menu button in the top bar that opens the full page
 * list, with the same "waiting" badges.
 */
export function MobileMenu({ groups, email, roleName }: { groups: NavGroup[]; email: string; roleName: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const waiting = groups.flatMap((g) => g.items).reduce((n, i) => n + (i.badge ?? 0), 0);

  useEffect(() => { setOpen(false); }, [pathname]);
  // Close with the Escape key and stop the page scrolling behind it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [open]);

  return (
    <div className="md:hidden">
      <button type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="admin-menu"
        className="relative inline-flex min-h-10 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-800">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
        Menu
        {waiting > 0 && (
          <span className="rounded-full bg-brand-500 px-2 py-0.5 text-xs font-bold text-white">
            {waiting}<span className="sr-only"> waiting in total</span>
          </span>
        )}
      </button>

      {open && (
        <div id="admin-menu" role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-0 z-50">
          <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="absolute inset-0 h-full w-full bg-slate-900/40" />
          <div className="absolute inset-y-0 right-0 flex w-[86%] max-w-xs flex-col border-l border-gray-200 bg-white">
            <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
              <span className="text-lg font-semibold text-gray-900">Menu</span>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close menu"
                className="grid h-10 w-10 place-items-center rounded-lg text-xl text-gray-600 hover:bg-gray-100">✕</button>
            </div>
            <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-3">
              {groups.map((g) => (
                <div key={g.label} className="mb-3">
                  <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[.18em] text-gray-500">{g.label}</p>
                  {g.items.map((item) => {
                    const active = isActive(pathname, item.href);
                    return (
                      <Link key={item.href} href={item.href} onClick={() => setOpen(false)} aria-current={active ? 'page' : undefined}
                        className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-medium ${
                          active ? 'bg-brand-500/10 font-semibold text-brand-700' : 'text-gray-700 hover:bg-gray-100'}`}>
                        {item.label}
                        {!!item.badge && (
                          <span className="ml-auto rounded-full bg-brand-500 px-2 py-0.5 text-xs font-bold text-white">
                            {item.badge}<span className="sr-only"> waiting</span>
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </nav>
            <div className="flex items-center gap-3 border-t border-gray-200 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-gray-800">{email}</p>
                <p className="text-[11px] text-gray-500">{roleName}</p>
              </div>
              <form action={`${BASE}/logout`} method="post">
                <button className="min-h-10 rounded-lg border border-gray-200 px-3 text-sm font-medium text-gray-800">Sign out</button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
