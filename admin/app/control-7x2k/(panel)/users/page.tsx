import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str, num } from '@/lib/action';
import { Submit } from '@/components/ui';
import { bytes, count, dateTime, paise } from '@/lib/format';
import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { DateFields, DatePresets, Note, Pager, pageParams, Tile, urlWith } from '@/components/report';

const BASE = '/control-7x2k/users';
type SP = { q?: string; filter?: string; sort?: string; from?: string; to?: string; per?: string; page?: string;
  source?: string; plan?: string; guest?: string };
type U = { id: string; email: string | null; display_name: string | null; is_guest: boolean; source: string; ads_access_status: string;
  plan_name: string | null; plan_ends_at: string | null; used_bytes?: number | null; created_at: string;
  campaign?: string | null; purchases?: number | null; spent_paise?: number | null; last_purchase_at?: string | null;
  total_count?: number | null; ads_content?: boolean | null };
type Stats = { new_users: number; registered: number; guests: number; from_ads: number; organic: number; purchases: number;
  revenue_paise: number; paying_customers: number; new_customers: number; repeat_customers: number; active_subscribers: number;
  all_users: number; by_plan: { plan: string; price_inr: number; active_now: number; sold: number; revenue_paise: number }[] };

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

  const [res, { data: plans = [] }, statsRes] = await Promise.all([
    sb.rpc('admin_users', { p_filter: filter, p_search: q || null, p_limit: req.size, p_offset: req.offset,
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
      <h1 className="h1">Users</h1>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <DatePresets from={from} to={to} href={(a, b) => urlWith(BASE, { ...keep, from: a, to: b })} />
        <p className="text-xs text-muted">Showing <b className="text-ink">{range}</b> · sign-up date for users, payment date for sales · India time</p>
      </div>

      {stats ? (
        <section className="mb-4" aria-label="Summary">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="New users" value={count(stats.new_users)} hint={`${count(stats.registered)} logged in · ${count(stats.guests)} guests`} href={urlWith(BASE, { ...keep, filter: undefined })} />
            <Tile label="From ads / organic" value={`${count(stats.from_ads)} / ${count(stats.organic)}`}
              hint={stats.new_users ? `${Math.round((stats.from_ads / stats.new_users) * 100)}% from ads` : '—'} href={urlWith(BASE, { ...keep, filter: 'ads' })} />
            <Tile label="Paying customers" value={count(stats.paying_customers)} hint={`${count(stats.new_customers)} first-time · ${count(stats.repeat_customers)} bought again`}
              href={urlWith(BASE, { ...keep, filter: 'paying', from: undefined, to: undefined })} />
            <Tile label="Sales" value={paise(stats.revenue_paise)} hint={`${count(stats.purchases)} plan${stats.purchases === 1 ? '' : 's'} sold`}
              href={`/control-7x2k/payments?view=plans${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`} />
          </div>
          <div className="card mt-3 overflow-x-auto">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="h2 mb-0">Subscribers now: {count(stats.active_subscribers)} <span className="text-sm font-normal text-muted">of {count(stats.all_users)} users</span></h2>
              <Link href={urlWith(BASE, { filter: 'premium' })} className="text-sm text-accent hover:underline">See subscribers</Link>
            </div>
            <table className="table min-w-[480px]">
              <thead><tr><th>Plan</th><th className="text-right">Active now</th><th className="text-right">Sold ({range})</th><th className="text-right">Revenue ({range})</th></tr></thead>
              <tbody>{(stats.by_plan ?? []).map((p) => (
                <tr key={p.plan}><td>{p.plan}</td><td className="text-right">{count(p.active_now)}</td><td className="text-right">{count(p.sold)}</td><td className="text-right">{paise(p.revenue_paise)}</td></tr>))}</tbody>
            </table>
          </div>
        </section>
      ) : statsRes.error && <Note>{isMissing(statsRes.error) ? `User summary: ${MISSING_NOTE}` : `Could not load the summary: ${statsRes.error.message}`}</Note>}

      <div className="mb-3 flex flex-wrap gap-1">
        {FILTERS.map(([k, l]) => <Link key={k} href={urlWith(BASE, { ...keep, filter: k === 'all' ? undefined : k })} className={k === filter ? 'btn-primary' : 'btn-ghost'}>{l}</Link>)}
      </div>
      <form className="card mb-4 flex flex-wrap items-end gap-2">
        {filter !== 'all' && <input type="hidden" name="filter" value={filter} />}
        {sp.per && <input type="hidden" name="per" value={sp.per} />}
        <div className="min-w-48 flex-1"><label className="label" htmlFor="q">Search email, name or id</label><input id="q" name="q" className="input" defaultValue={q} /></div>
        <div><label className="label" htmlFor="u-sort">Sort by</label>
          <select id="u-sort" name="sort" className="input" defaultValue={sort}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <DateFields from={from} to={to} />
        <button className="btn-ghost">Filter</button>
        <Link href={BASE} className="btn-ghost">Reset</Link>
      </form>
      {legacy && <Note>Sorting, dates, the extra filters and money columns: {MISSING_NOTE}</Note>}
      {error && !isMissing(error) && <p className="error-alert text-red-700">{error.message}</p>}
      {pager}
      <div className="card overflow-x-auto">
        <table className="table min-w-[860px]">
          <thead><tr><th>User</th><th>Source</th><th>Plan</th>{hasMoney && <th className="text-right">Total paid</th>}<th>Access</th>{hasBytes && <th>Storage</th>}<th>Joined</th><th>Actions</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><p className="font-medium">{u.is_guest ? 'Guest' : u.display_name ?? '—'}</p><p className="text-xs text-muted">{u.email ?? u.id.slice(0, 8)}</p></td>
                <td><span className={`badge ${u.source === 'ads' ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-700'}`}>{u.source}</span>
                  {u.campaign && <span className="block text-xs text-muted">{u.campaign}</span>}</td>
                <td className="text-sm">{u.plan_name ? <>{u.plan_name}<span className="block text-xs text-muted">until {dateTime(u.plan_ends_at)}</span></> : '—'}</td>
                {hasMoney && <td className="whitespace-nowrap text-right text-sm">{u.spent_paise ? <>{paise(u.spent_paise)}
                  <Link href={`/control-7x2k/payments?f=all&user=${u.id}`} className="block text-xs text-accent underline">{count(u.purchases)} purchase{u.purchases === 1 ? '' : 's'}</Link>
                  {u.last_purchase_at && <span className="block text-xs text-muted">last {dateTime(u.last_purchase_at)}</span>}</> : <span className="text-muted">—</span>}</td>}
                <td className="text-sm">{u.source === 'ads' ? 'full (ads)' : u.ads_access_status}</td>
                {hasBytes && <td className="text-xs">{bytes(u.used_bytes)}</td>}
                <td className="whitespace-nowrap text-xs">{dateTime(u.created_at)}</td>
                <td className="min-w-64">
                  {!u.is_guest && (
                    <form action={grant} className="mb-1 flex flex-wrap gap-1">
                      <input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value={back} />
                      <select name="plan_id" className="input w-28" aria-label="Plan">{(plans ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                      <input name="days" type="number" min={1} max={3660} defaultValue={30} className="input w-20" aria-label="Days" />
                      <Submit className="btn-ghost" confirm="Grant premium to this user?">Grant</Submit>
                    </form>)}
                  {u.source === 'organic' && !u.is_guest && (
                    <form action={access} className="flex gap-1">
                      <input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value={back} />
                      {u.ads_access_status !== 'approved'
                        ? <Submit name="status" value="approved" className="btn-success">Approve access</Submit>
                        : <Submit name="status" value="rejected" className="btn-danger" confirm="Revoke full access?">Revoke access</Submit>}
                    </form>)}
                </td>
              </tr>
            ))}
            {!users.length && <tr><td colSpan={8} className="text-muted">No users match.</td></tr>}
          </tbody>
        </table>
      </div>
      {pager}
    </>
  );
}
