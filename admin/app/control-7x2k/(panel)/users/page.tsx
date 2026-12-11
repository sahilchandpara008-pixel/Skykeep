import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str, num } from '@/lib/action';
import { Submit } from '@/components/ui';
import { bytes, count, dateTime, paise } from '@/lib/format';
import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { DateFields, DatePresets, Note, Pager, pageParams, urlWith } from '@/components/report';
import { Badge, Count, Empty, FilterBar, FilterField, PageHeader, SourceBadge, Stat, Table } from '@/components/admin';

const BASE = '/control-7x2k/users';
type SP = { q?: string; filter?: string; sort?: string; from?: string; to?: string; per?: string; page?: string;
  source?: string; plan?: string; guest?: string; access?: string };
type AR = { id: string; email: string; display_name: string; plan_name: string | null; plan_ends_at: string | null; created_at: string };
const ACCESS_TABS = [['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected']] as const;
type U = { id: string; email: string | null; display_name: string | null; is_guest: boolean; source: string; ads_access_status: string;
  plan_name: string | null; plan_ends_at: string | null; used_bytes?: number | null; created_at: string;
  campaign?: string | null; purchases?: number | null; spent_paise?: number | null; last_purchase_at?: string | null;
  total_count?: number | null; ads_content?: boolean | null };
type Stats = { new_users: number; registered: number; guests: number; from_ads: number; organic: number; purchases: number;
  revenue_paise: number; paying_customers: number; new_customers: number; repeat_customers: number; active_subscribers: number;
  all_users: number; by_plan: { plan: string; price_inr?: number | null; active_now: number; sold: number; revenue_paise: number }[] };

const FILTERS = [['all', 'All users'], ['registered', 'Logged in'], ['guest', 'Guests'], ['ads', 'Ads'], ['organic', 'Organic'],
  ['premium', 'Active plan'], ['expired', 'Plan expired'], ['paying', 'Paid at least once'], ['repeat', 'Repeat buyers (2+)'],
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
async function access(f: FormData) {
  'use server';
  await requireAdmin(true);
  await run(backOf(f), 'Access updated', async () => (await supabaseServer()).rpc('admin_set_access', {
    p_user_id: str(f, 'user_id'), p_status: str(f, 'status') }));
}

/** Old-style filters (?source=&plan=&guest=) map onto one Flixvault filter. */
function legacyFilter(sp: SP) {
  if (sp.guest === 'yes') return 'guest';
  if (sp.guest === 'no') return 'registered';
  if (sp.plan === 'active') return 'premium';
  if (sp.source === 'ads' || sp.source === 'organic') return sp.source;
  return 'all';
}

export default async function Users({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin(true);
  const sp = await searchParams;
  const filter = FILTERS.some(([k]) => k === sp.filter) ? sp.filter! : legacyFilter(sp);
  const sort = SORTS.some(([k]) => k === sp.sort) ? sp.sort! : 'newest';
  const q = (sp.q ?? '').trim();
  const from = isDate(sp.from) ? sp.from : undefined;
  const to = isDate(sp.to) ? sp.to : undefined;
  const keep = { q: q || undefined, filter: filter === 'all' ? undefined : filter, sort: sort === 'newest' ? undefined : sort, from, to, per: sp.per };
  const back = urlWith(BASE, { ...keep, page: sp.page });
  const req = pageParams(sp.per, sp.page, undefined, 100);
  const sb = await supabaseServer();

  const accessTab = ACCESS_TABS.some(([k]) => k === sp.access) ? sp.access! : 'pending';
  const [res, { data: plans = [] }, statsRes, accessRes] = await Promise.all([
    sb.rpc('admin_users', { p_filter: filter, p_search: q || null, p_limit: req.size, p_offset: req.offset,
      p_from: dayStart(from), p_to: dayEnd(to), p_sort: sort }),
    sb.from('plans').select('id,name,duration_days').order('position'),
    sb.rpc('admin_user_stats', { p_from: dayStart(from), p_to: dayEnd(to) }),
    sb.rpc('admin_access_requests', { p_status: accessTab }),
  ]);
  const accessRows = (accessRes.data ?? []) as AR[];
  const accessBack = urlWith(BASE, { ...keep, access: accessTab === 'pending' ? undefined : accessTab });
  let users = (res.data ?? []) as U[];
  let error = res.error;
  let legacy = false;
  if (isMissing(error)) {
    // Older database: the existing user search (no sorts, dates or totals).
    legacy = true;
    const old = await sb.rpc('admin_users', {
      p_search: q || null, p_source: filter === 'ads' || filter === 'organic' ? filter : null,
      p_plan: filter === 'premium' ? 'active' : null, p_guest: filter === 'guest' ? true : filter === 'registered' ? false : null,
      p_limit: req.size, p_offset: req.offset,
    });
    users = (old.data ?? []) as U[];
    error = old.error;
  }
  const total = legacy ? req.offset + users.length + (users.length === req.size ? 1 : 0) : Number(users[0]?.total_count ?? users.length);
  const stats = (statsRes.data ?? null) as Stats | null;
  const range = rangeLabel(from, to);
  const hasMoney = users.some((u) => u.spent_paise != null);
  const hasBytes = users.some((u) => u.used_bytes != null);
  const pager = <Pager total={total} size={req.size} page={req.page} href={(patch) => urlWith(BASE, keep, patch)} />;

  return (
    <>
      <PageHeader title="Users" subtitle="App users, where they came from, their plans and their access." />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <DatePresets from={from} to={to} href={(a, b) => urlWith(BASE, { ...keep, from: a, to: b })} />
        <p className="text-xs text-muted">Showing <b className="text-ink">{range}</b> · sign-up date for users, payment date for sales · India time</p>
      </div>

      {stats ? (
        <section className="mb-6" aria-label="Summary">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="New users" value={count(stats.new_users)} icon="♙" tone="accent" hint={`${count(stats.registered)} logged in · ${count(stats.guests)} guests`} href={urlWith(BASE, { ...keep, filter: undefined })} />
            <Stat label="From ads / organic" value={`${count(stats.from_ads)} / ${count(stats.organic)}`} icon="📣" tone="blue"
              hint={stats.new_users ? `${Math.round((stats.from_ads / stats.new_users) * 100)}% from ads` : '—'} href={urlWith(BASE, { ...keep, filter: 'ads' })} />
            <Stat label="Paying customers" value={count(stats.paying_customers)} icon="💳" tone="green" hint={`${count(stats.new_customers)} first-time · ${count(stats.repeat_customers)} bought again`}
              href={urlWith(BASE, { ...keep, filter: 'paying', from: undefined, to: undefined })} />
            <Stat label="Sales" value={paise(stats.revenue_paise)} icon="₹" tone="amber" hint={`${count(stats.purchases)} plan${stats.purchases === 1 ? '' : 's'} sold`}
              href={`/control-7x2k/payments?view=plans${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`} />
          </div>
          <div className="mt-3 rounded-xl border border-line bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold text-ink">Subscribers now: <span className="tabular-nums">{count(stats.active_subscribers)}</span>
                <span className="ml-2 text-sm font-normal text-muted">of {count(stats.all_users)} users</span></h2>
              <Link href={urlWith(BASE, { filter: 'premium' })} className="text-sm font-medium text-accent hover:underline">See subscribers</Link>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead><tr className="text-left text-xs uppercase tracking-wide text-muted">
                  <th className="py-1.5 pr-3 font-semibold">Plan</th><th className="py-1.5 pr-3 text-right font-semibold">Active now</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Sold ({range})</th><th className="py-1.5 text-right font-semibold">Revenue ({range})</th></tr></thead>
                <tbody className="divide-y divide-line">{(stats.by_plan ?? []).map((p) => (
                  <tr key={p.plan}><td className="py-1.5 pr-3">{p.plan} {p.price_inr != null && <span className="text-xs text-muted">₹{p.price_inr}</span>}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{count(p.active_now)}</td><td className="py-1.5 pr-3 text-right tabular-nums">{count(p.sold)}</td>
                    <td className="py-1.5 text-right tabular-nums">{paise(p.revenue_paise)}</td></tr>))}</tbody>
              </table>
            </div>
          </div>
        </section>
      ) : statsRes.error && <Note>{isMissing(statsRes.error) ? `User summary: ${MISSING_NOTE}` : `Could not load the summary: ${statsRes.error.message}`}</Note>}


      <section id="access" className="mb-6 rounded-xl border border-line bg-white p-4 shadow-sm" aria-label="Full access requests">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-ink">Full access requests{accessTab === 'pending' && accessRows.length > 0 && <span className="ml-2 rounded-full bg-red-500 px-2 py-0.5 text-xs font-semibold text-white">{accessRows.length}</span>}</h2>
          <div className="flex gap-1 text-sm">{ACCESS_TABS.map(([k, l]) => (
            <Link key={k} href={`${urlWith(BASE, { ...keep, access: k === 'pending' ? undefined : k })}#access`}
              className={`rounded-lg px-3 py-1 ${k === accessTab ? 'bg-accent text-white' : 'text-muted hover:bg-bg hover:text-ink'}`}>{l}</Link>))}</div>
        </div>
        <p className="mt-1 text-xs text-muted">Organic users who bought or claimed a plan (or asked in free mode) need your approval before they get full access and ads-audience content.</p>
        {accessRes.error ? <p className="error-alert mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{accessRes.error.message}</p>
          : !accessRows.length ? <p className="mt-3 text-sm text-muted">{accessTab === 'pending' ? 'Nobody is waiting for approval.' : `No ${accessTab} users.`}</p> : (
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[600px] text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-muted"><th className="py-1.5 pr-3 font-semibold">User</th><th className="py-1.5 pr-3 font-semibold">Plan</th>
              <th className="py-1.5 pr-3 font-semibold">Joined</th><th className="py-1.5 text-right font-semibold">Action</th></tr></thead>
            <tbody className="divide-y divide-line">{accessRows.map((u) => (
              <tr key={u.id} className={accessTab === 'pending' ? 'bg-amber-50/60' : ''}>
                <td className="py-2 pr-3"><p className="font-medium">{u.display_name ?? '—'}</p><p className="text-xs text-muted">{u.email}</p></td>
                <td className="py-2 pr-3">{u.plan_name ? <><Badge tone="amber">{u.plan_name}</Badge><p className="mt-1 text-xs text-muted">until {dateTime(u.plan_ends_at)}</p></> : <span className="text-muted">No plan</span>}</td>
                <td className="whitespace-nowrap py-2 pr-3 text-xs text-muted">{dateTime(u.created_at)}</td>
                <td className="whitespace-nowrap py-2 text-right">
                  <form action={access} className="inline-flex gap-2">
                    <input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value={accessBack} />
                    {accessTab !== 'approved' && <Submit name="status" value="approved" className="btn-success">Approve</Submit>}
                    {accessTab === 'pending' && <Submit name="status" value="rejected" className="btn-danger" confirm="Reject full access for this user?">Reject</Submit>}
                    {accessTab === 'approved' && <Submit name="status" value="rejected" className="btn-danger" confirm="Revoke full access for this user?">Revoke</Submit>}
                  </form>
                </td>
              </tr>))}</tbody>
          </table></div>)}
      </section>

      <FilterBar reset={BASE}>
        {sp.per && <input type="hidden" name="per" value={sp.per} />}
        <FilterField label="Search" grow><input name="q" className="input" defaultValue={q} placeholder="Email, name or user ID" /></FilterField>
        <FilterField label="Show">
          <select name="filter" className="input w-52" defaultValue={filter}>{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></FilterField>
        <FilterField label="Sort by">
          <select name="sort" className="input w-48" defaultValue={sort}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></FilterField>
        <DateFields from={from} to={to} fromLabel="Joined from" toLabel="to" />
      </FilterBar>
      {legacy && <Note>Sorting, dates, the extra filters and money columns: {MISSING_NOTE}</Note>}
      {error && !isMissing(error) && <p className="error-alert mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error.message}</p>}
      <Count n={total} one="user">{filter !== 'all' || q || from || to ? ' match' : ''}</Count>
      {!users.length ? <Empty>No users found.</Empty> : (
        <>
          {pager}
          <Table className="min-w-[960px]">
            <thead><tr><th>User</th><th>Source</th><th>Plan</th>{hasMoney && <th>Paid</th>}<th>Access</th>{hasBytes && <th>Storage</th>}<th>Joined</th><th>Grant premium</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td><p className="font-medium">{u.is_guest ? 'Guest' : u.display_name ?? '—'}</p><p className="text-xs text-muted">{u.email ?? u.id.slice(0, 8)}</p></td>
                  <td><SourceBadge source={u.source} />{u.campaign && <p className="mt-1 text-xs text-muted">{u.campaign}</p>}</td>
                  <td>{u.plan_name ? <><Badge tone="amber">{u.plan_name}</Badge><p className="mt-1 text-xs text-muted">until {dateTime(u.plan_ends_at)}</p></> : <span className="text-muted">Free</span>}</td>
                  {hasMoney && <td className="whitespace-nowrap">{u.spent_paise ? <>
                    <p className="font-semibold tabular-nums">{paise(u.spent_paise)}</p>
                    <Link href={`/control-7x2k/payments?f=all&user=${u.id}`} className="text-xs text-accent underline">{count(u.purchases)} purchase{u.purchases === 1 ? '' : 's'}</Link>
                    {u.last_purchase_at && <p className="text-xs text-muted">last {dateTime(u.last_purchase_at)}</p>}</> : <span className="text-xs text-muted">—</span>}</td>}
                  <td>
                    {u.source === 'ads' ? <Badge tone="purple">Full (ads)</Badge> : <AccessBadge status={u.ads_access_status} />}
                    {u.source === 'organic' && !u.is_guest && (
                      <form action={access} className="mt-1.5">
                        <input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value={back} />
                        {u.ads_access_status !== 'approved'
                          ? <Submit name="status" value="approved" className="btn-success">Approve access</Submit>
                          : <Submit name="status" value="rejected" className="btn-danger" confirm="Revoke full access?">Revoke access</Submit>}
                      </form>)}
                  </td>
                  {hasBytes && <td className="text-xs">{bytes(u.used_bytes)}</td>}
                  <td className="whitespace-nowrap text-xs text-muted">{dateTime(u.created_at)}</td>
                  <td>
                    {u.is_guest ? <span className="text-xs text-muted">Must log in first</span> : (
                      <form action={grant} className="flex flex-wrap gap-1">
                        <input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value={back} />
                        <select name="plan_id" className="input w-28" aria-label="Plan">{(plans ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                        <input name="days" type="number" min={1} max={3660} defaultValue={30} className="input w-20" aria-label="Days" />
                        <Submit className="btn-ghost" confirm="Grant premium to this user?">Grant</Submit>
                      </form>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
          {pager}
        </>
      )}
    </>
  );
}

function AccessBadge({ status }: { status: string | null | undefined }) {
  if (status === 'approved') return <Badge tone="green">Approved</Badge>;
  if (status === 'pending') return <Badge tone="amber">Waiting</Badge>;
  if (status === 'rejected') return <Badge tone="red">Rejected</Badge>;
  return <span className="text-xs text-muted">{status || 'Organic'}</span>;
}
