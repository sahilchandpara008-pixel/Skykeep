import { Suspense } from 'react';
import type { Metadata } from 'next';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { Flash } from '@/components/ui';
import { Breadcrumb, Nav, type NavGroup } from './nav';
import { SHORT_CODE, APP_NAME } from '@/lib/site';

export const metadata: Metadata = { robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const B = '/control-7x2k';

/** The admin frame (Flixvault's admin shell): grouped sidebar with waiting counts, top bar with breadcrumb, centred page. */
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAdmin();
  const owner = me.role === 'owner';
  const sb = await supabaseServer();
  const { data: s } = await sb.rpc('admin_stats');
  const n = (v: unknown) => Number(v ?? 0);

  // Same pages and the same owner-only rule as before; only grouped. (Every owner-only page also checks the role.)
  const groups: NavGroup[] = [
    { label: 'Overview', items: [{ href: B, label: 'Dashboard' }] },
    {
      label: 'Content',
      items: [
        { href: `${B}/channels`, label: 'Channels', badge: owner ? n(s?.channel_requests) : 0 },
        { href: `${B}/posts`, label: 'Posts' },
        { href: `${B}/flixvault`, label: 'Flixvault' },
      ],
    },
    ...(owner ? [
      {
        label: 'People',
        items: [
          { href: `${B}/users`, label: 'Users' },
          { href: `${B}/approvals`, label: 'Approvals', badge: n(s?.organic_waiting) },
          { href: `${B}/requests`, label: 'Requests', badge: n(s?.open_requests) },
        ],
      },
      {
        label: 'Revenue',
        items: [
          { href: `${B}/payments`, label: 'Payments', badge: n(s?.review_orders) + n(s?.verify_today) },
          { href: `${B}/plans`, label: 'Plans' },
          { href: `${B}/meta`, label: 'Meta Pixel' },
        ],
      },
      { label: 'Engage', items: [{ href: `${B}/notifications`, label: 'Notifications' }] },
      { label: 'Settings', items: [{ href: `${B}/admins`, label: 'Admins' }] },
    ] : []),
  ];
  const roleName = owner ? 'Owner' : 'Content admin';

  return (
    <div className="min-h-screen">
      <aside className="border-b border-line bg-white md:fixed md:inset-y-0 md:left-0 md:z-20 md:flex md:w-60 md:flex-col md:border-b-0 md:border-r">
        <div className="flex items-center justify-between gap-3 px-4 py-3 md:border-b md:border-line md:px-5 md:py-5">
          <span className="flex items-center gap-3 font-semibold tracking-tight">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-sm font-bold text-white">{SHORT_CODE}</span>
            <span className="text-lg leading-tight">{APP_NAME}
              <span className="block text-[10px] font-medium uppercase tracking-[.2em] text-muted">Admin</span></span>
          </span>
          <form action={`${B}/logout`} method="post" className="md:hidden"><button className="btn-ghost text-xs">Log out</button></form>
        </div>
        <div className="md:flex-1 md:overflow-y-auto md:pt-4">
          <Nav groups={groups} />
        </div>
        <div className="hidden items-center gap-3 border-t border-line px-4 py-3 md:flex">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-ink" title={me.email}>{me.email}</p>
            <p className="text-[11px] text-muted">{roleName}</p>
          </div>
          <form action={`${B}/logout`} method="post"><button className="btn-ghost text-xs">Log out</button></form>
        </div>
      </aside>

      <div className="md:pl-60">
        <div className="flex items-center justify-between gap-4 border-b border-line bg-white px-4 py-3 text-xs text-muted md:px-6">
          <Breadcrumb groups={groups} />
          <span className="hidden shrink-0 sm:block">{roleName} · India · IST</span>
        </div>
        <main className="mx-auto max-w-6xl p-4 md:p-6 lg:py-8">
          <Suspense><Flash /></Suspense>
          {children}
        </main>
        <footer className="mx-auto max-w-6xl px-4 pb-6 text-xs text-muted md:px-6">{APP_NAME} admin</footer>
      </div>
    </div>
  );
}
