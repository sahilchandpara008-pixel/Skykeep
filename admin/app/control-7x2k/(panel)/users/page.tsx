import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str, num } from '@/lib/action';
import { Submit } from '@/components/ui';

import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { urlWith } from '@/components/report';
import { Badge, btn, DatePresets, Empty, Input, Note, PageHeader, Select, SourceBadge, Stat, Table, Td, Th, formatDate } from '@/components/fv';

// Flixvault's Users page, on SkyKeep's admin_users / admin_user_stats / admin_grant_premium.

const BASE = '/control-7x2k/users';
type SP = { q?: string; filter?: string; sort?: string; from?: string; to?: string; page?: string;
  source?: string; plan?: string; guest?: string };
type U = { id: string; email: string | null; display_name: string | null; is_guest: boolean; source: string;
  plan_name: string | null; plan_ends_at: string | null; used_bytes?: number | null; created_at: string;
  campaign?: string | null; purchases?: number | null; spent_paise?: number | null; last_purchase_at?: string | null;
  total_count?: number | null; ads_content?: boolean | null };
type Stats = { new_users: number; registered: number; guests: number; from_ads: number; organic: number; purchases: number;
  revenue_paise: number; paying_customers: number; new_customers: number; repeat_customers: number; active_subscribers: number;
  all_users: number; by_plan: { plan: string; price_inr?: number | null; active_now: number; sold: number; revenue_paise: number }[] };

const FILTERS = [['all', 'All users'], ['registered', 'Registered (logged in)'], ['guest', 'Guests'], ['ads', 'Gets ads content'],
  ['organic', 'Organic (no ads content)'], ['premium', 'Active subscribers'], ['expired', 'Plan expired'], ['paying', 'Paid at least once'], ['repeat', 'Repeat buyers (2+)'],
  ['never_paid', 'Never paid']] as const;
const SORTS = [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['name', 'Name A–Z'], ['spent', 'Spent: high to low'],
  ['purchases', 'Most purchases'], ['last_purchase', 'Latest purchase'], ['plan_end', 'Plan ends soonest']] as const;

const backOf = (f: FormData) => (str(f, 'back').startsWith(BASE) ? str(f, 'back') : BASE);

async function grant(f: FormData) {
  'use server';
  await requireAdmin(true);
  await run(backOf(f), 'Premium granted', async () => (await supabaseServer()).rpc('admin_grant_premium', {
    p_user_id: str(f, 'user_id'), p_plan_id: str(f, 'plan_id') || null, p_days: num(f, 'days') }));
}

/** Old-style filters (?source=&plan=&guest=) map onto one Flixvault filter. */
function legacyFilter(sp: SP) {
  if (sp.guest === 'yes') return 'guest';
  if (sp.guest === 'no') return 'registered';
  if (sp.plan === 'active') return 'premium';
  if (sp.source === 'ads' || sp.source === 'organic') return sp.source;
  return 'all';
}

const PAGE_SIZE = 100;
const inr = (p: number) => `₹${(Number(p) / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export default async function Users({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin(true);
  const sp = await searchParams;
  const filter = FILTERS.some(([k]) => k === sp.filter) ? sp.filter! : legacyFilter(sp);
  const sort = SORTS.some(([k]) => k === sp.sort) ? sp.sort! : 'newest';
  const q = (sp.q ?? '').trim();
  const from = isDate(sp.from) ? sp.from : undefined;
  const to = isDate(sp.to) ? sp.to : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const keep = { q: q || undefined, filter: filter === 'all' ? undefined : filter, sort: sort === 'newest' ? undefined : sort, from, to };
  const back = urlWith(BASE, { ...keep, page: page > 1 ? String(page) : undefined });
  const sb = await supabaseServer();

  const [res, { data: plans = [] }, statsRes] = await Promise.all([
    sb.rpc('admin_users', { p_filter: filter, p_search: q || null, p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE,
      p_from: dayStart(from), p_to: dayEnd(to), p_sort: sort }),
    sb.from('plans').select('id,name,duration_days').order('position'),
    sb.rpc('admin_user_stats', { p_from: dayStart(from), p_to: dayEnd(to) }),
  ]);
  let users = (res.data ?? []) as U[];
  let error = res.error;
  let legacy = false;
  if (isMissing(error)) {
    // Older database: the existing user search (no sorts, dates or totals).
    legacy = true;
    const old = await sb.rpc('admin_users', {
      p_search: q || null, p_source: filter === 'ads' || filter === 'organic' ? filter : null,
      p_plan: filter === 'premium' ? 'active' : null, p_guest: filter === 'guest' ? true : filter === 'registered' ? false : null,
      p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE,
    });
    users = (old.data ?? []) as U[];
    error = old.error;
  }
  const total = legacy ? (page - 1) * PAGE_SIZE + users.length + (users.length === PAGE_SIZE ? 1 : 0) : Number(users[0]?.total_count ?? users.length);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const stats = (statsRes.data ?? null) as Stats | null;
  const range = rangeLabel(from, to);
  const filtered = filter !== 'all' || !!q;

  return (
    <>
      <PageHeader title="Users" subtitle="App users, where they came from, and their plans." />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <DatePresets from={from} to={to} href={(a, b) => urlWith(BASE, { ...keep, from: a, to: b })} />
        <p className="text-xs text-gray-500">Showing <b className="text-gray-800">{range}</b> · sign-up date for users, payment date for sales</p>
      </div>

      {stats ? (
        <section className="mb-6" aria-label="Summary">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="New users" value={stats.new_users.toLocaleString('en-IN')} hint={`${stats.registered} registered · ${stats.guests} guests`} icon="👥" tone="brand"
              href={urlWith(BASE, { ...keep, filter: undefined })} />
            <Stat label="From ads / organic" value={`${stats.from_ads.toLocaleString('en-IN')} / ${stats.organic.toLocaleString('en-IN')}`}
              hint={stats.new_users ? `${Math.round((stats.from_ads / stats.new_users) * 100)}% from ads` : '—'} icon="📣" tone="blue"
              href={urlWith(BASE, { ...keep, filter: 'ads' })} />
            <Stat label="Paying customers" value={stats.paying_customers.toLocaleString('en-IN')} hint={`${stats.new_customers} first-time · ${stats.repeat_customers} bought again`}
              icon="💳" tone="green" href={urlWith(BASE, { ...keep, filter: 'paying', from: undefined, to: undefined })} />
            <Stat label="Sales" value={inr(stats.revenue_paise)} hint={`${stats.purchases} plan${stats.purchases === 1 ? '' : 's'} sold`} icon="₹" tone="amber"
              href={`/control-7x2k/payments?view=plans${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`} />
          </div>
          <div className="mt-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold text-gray-900">
                Subscribers now: <span className="tabular-nums">{stats.active_subscribers}</span>
                <span className="ml-2 text-sm font-normal text-gray-500">of {stats.all_users.toLocaleString('en-IN')} users</span>
              </h2>
              <Link href={urlWith(BASE, { filter: 'premium' })} className="text-sm font-medium text-brand-700 hover:underline">See subscribers</Link>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm max-md:min-w-0 max-md:text-xs">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="py-1.5 pr-3 font-semibold">Plan</th>
                    <th className="py-1.5 pr-3 text-right font-semibold">Active now</th>
                    <th className="py-1.5 pr-3 text-right font-semibold">Sold ({range})</th>
                    <th className="py-1.5 text-right font-semibold">Revenue ({range})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {(stats.by_plan ?? []).map((p) => (
                    <tr key={p.plan}>
                      <td className="py-1.5 pr-3">{p.plan} {p.price_inr != null && <span className="text-xs text-gray-400">₹{p.price_inr}</span>}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{p.active_now}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{p.sold}</td>
                      <td className="py-1.5 text-right tabular-nums">{inr(p.revenue_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : statsRes.error && <Note>{isMissing(statsRes.error) ? `User summary: ${MISSING_NOTE}` : `Could not load the summary: ${statsRes.error.message}`}</Note>}

      <form className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs font-medium text-gray-600">
          Search
          <Input name="q" defaultValue={q} placeholder="Name, email or user ID" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          Show
          <Select name="filter" defaultValue={filter} className="w-52">{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          Sort by
          <Select name="sort" defaultValue={sort} className="w-44">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          Joined from
          <Input type="date" name="from" defaultValue={from ?? ''} className="w-40" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          to
          <Input type="date" name="to" defaultValue={to ?? ''} className="w-40" />
        </label>
        <div className="flex items-center gap-3">
          <button type="submit" className={btn()}>Apply</button>
          <Link href={BASE} className="text-sm font-medium text-gray-500 hover:text-gray-800 max-md:inline-flex max-md:min-h-10 max-md:items-center max-md:px-2">Reset</Link>
        </div>
      </form>
      {legacy && <Note>Sorting, dates, the extra filters and money columns: {MISSING_NOTE}</Note>}
      {error && !isMissing(error) && <p className="error-alert mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error.message}</p>}

      <p className="mb-3 text-sm text-gray-500">
        <b className="text-gray-800">{total.toLocaleString('en-IN')}</b> user{total === 1 ? '' : 's'}
        {filtered || from || to ? ' match' : ''}
        {total > PAGE_SIZE && ` · page ${page} of ${pages}`}
      </p>

      {users.length === 0 ? <Empty>No users found.</Empty> : (
        <Table>
          <thead>
            <tr><Th>User</Th><Th>Source</Th><Th>Plan</Th><Th>Paid</Th><Th>Ads content</Th><Th>Joined</Th><Th>Grant premium</Th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {users.map((u) => (
              <tr key={u.id}>
                <Td main>
                  <p className="font-medium">{u.is_guest ? 'Guest' : u.display_name ?? '—'}</p>
                  <p className="text-xs text-gray-500 max-md:break-all">{u.is_guest ? 'Guest' : u.email ?? u.id.slice(0, 8)}</p>
                </Td>
                <Td side>
                  <SourceBadge source={u.source} />
                  {u.campaign && <p className="mt-1 text-xs text-gray-500 max-md:break-all">{u.campaign}</p>}
                </Td>
                <Td label="Plan">
                  {u.plan_name ? (
                    <><Badge tone="amber">👑 {u.plan_name}</Badge><p className="mt-1 text-xs text-gray-500">until {formatDate(u.plan_ends_at)}</p></>
                  ) : <span className="text-gray-400">Free</span>}
                </Td>
                <Td className="whitespace-nowrap" label="Paid">
                  {u.purchases ? (
                    <>
                      <p className="font-semibold tabular-nums">{inr(u.spent_paise ?? 0)}</p>
                      <p className="text-xs text-gray-500">
                        <Link href={`/control-7x2k/payments?f=all&user=${u.id}`} className="underline">{u.purchases} purchase{u.purchases === 1 ? '' : 's'}</Link>
                        {u.last_purchase_at ? ` · last ${formatDate(u.last_purchase_at)}` : ''}
                      </p>
                    </>
                  ) : <span className="text-xs text-gray-400">—</span>}
                </Td>
                <Td label="Ads content"><AdsContent u={u} /></Td>
                <Td className="whitespace-nowrap" label="Joined">{formatDate(u.created_at)}</Td>
                <Td actions>
                  {u.is_guest ? <span className="text-xs text-gray-400">Must log in first</span> : (
                    <form action={grant} className="flex gap-2">
                      <input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value={back} />
                      <Select name="plan_id" aria-label="Plan" className="w-auto! min-w-28">{(plans ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
                      <Input name="days" type="number" min={1} max={3660} defaultValue={30} aria-label="Days" className="w-16! tabular-nums" />
                      <Submit className={btn('secondary')} confirm="Grant premium to this user?">Grant</Submit>
                    </form>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pages">
          {page > 1 ? <Link href={urlWith(BASE, { ...keep, page: String(page - 1) })} className="font-medium text-brand-700 hover:underline">← Previous</Link> : <span />}
          <span className="text-gray-500">Page {page} of {pages}</span>
          {page < pages ? <Link href={urlWith(BASE, { ...keep, page: String(page + 1) })} className="font-medium text-brand-700 hover:underline">Next →</Link> : <span />}
        </nav>
      )}
    </>
  );
}

/** Flixvault's "Ads content" cell: only a verified Meta-ad install gets ads content; organic users never do, plan or not. */
function AdsContent({ u }: { u: U }) {
  const yes = u.ads_content ?? u.source === 'ads';
  if (yes) return <Badge tone="purple">Yes · Meta ad install</Badge>;
  return <span className="text-xs text-gray-500">No{u.source === 'ads' ? ' (not a verified ad install, or Gujarat / Maharashtra)' : ''}</span>;
}
