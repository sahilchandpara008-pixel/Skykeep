import { Suspense } from 'react';
import type { Metadata } from 'next';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { Flash } from '@/components/ui';
import { Breadcrumb, MobileMenu, Nav, type NavGroup } from './nav';
import { APP_NAME } from '@/lib/site';

export const metadata: Metadata = { robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const B = '/control-7x2k';

function Logo() {
  return (
    <span className="flex items-center gap-3 font-semibold tracking-tight text-gray-900">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" width={36} height={36} className="h-9 w-9 rounded-xl" />
      <span className="text-lg">
        {APP_NAME}
        <span className="block text-[10px] font-medium uppercase tracking-[.2em] text-gray-500">Admin</span>
      </span>
    </span>
  );
}

/** The admin frame (Flixvault's AdminShell): sidebar (grouped navigation, account, sign out), top bar with breadcrumb, centred content. */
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
    <div className="admin-ui min-h-screen bg-gray-50 text-gray-900">
      <aside className="bg-white max-md:sticky max-md:top-0 max-md:z-30 max-md:border-b max-md:border-gray-200 md:fixed md:inset-y-0 md:left-0 md:z-20 md:flex md:w-60 md:flex-col md:border-r md:border-gray-200">
        <div className="flex items-center justify-between gap-3 px-4 py-3 md:border-b md:border-gray-200 md:px-5 md:py-5">
          <Logo />
          <MobileMenu groups={groups} email={me.email ?? ''} roleName={roleName} />
        </div>
        <div className="max-md:hidden md:flex-1 md:overflow-y-auto md:pt-4">
          <Nav groups={groups} />
        </div>
        <div className="hidden items-center gap-3 border-t border-gray-200 px-4 py-3 md:flex">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-gray-800" title={me.email}>{me.email}</p>
            <p className="text-[11px] text-gray-500">{roleName}</p>
          </div>
          <form action={`${B}/logout`} method="post">
            <button className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-800 transition-colors hover:border-gray-300 hover:bg-gray-50">Sign out</button>
          </form>
        </div>
      </aside>

      <div className="md:pl-60">
        <div className="flex items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-3 text-xs text-gray-500 md:px-6">
          <Breadcrumb groups={groups} />
          <span className="hidden shrink-0 sm:block">{roleName} · India · IST</span>
        </div>
        <main className="mx-auto max-w-6xl p-4 md:p-6 lg:py-8">
          <Suspense><Flash /></Suspense>
          {children}
        </main>
        <footer className="mx-auto max-w-6xl px-4 pb-6 text-xs text-gray-400 md:px-6">{APP_NAME} admin</footer>
      </div>
    </div>
  );
}
