import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str, num } from '@/lib/action';
import { Submit } from '@/components/ui';
import { bytes, count, date, dateTime, paise } from '@/lib/format';
import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { DateFields, DatePresets, Note, Pager, pageParams, urlWith } from '@/components/report';
import { Badge, CardHeader, Count, Empty, FilterBar, FilterField, PageHeader, RowCard, RowField, SegmentTabs, SourceBadge, Stat, Table } from '@/components/admin';

const BASE = '/control-7x2k/users';
type SP = { q?: string; filter?: string; sort?: string; from?: string; to?: string; per?: string; page?: string;
  source?: string; plan?: string; guest?: string; access?: string };
type AR = { id: string; email: string; display_name: string; plan_name: string | null; plan_ends_at: string | null; created_at: string };
const ACCESS_GRID = 'md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.4fr)_minmax(0,1fr)_auto]';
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

  // A user's access and grant forms, built once for the table (desktop) and the card (phones).
  const accessForm = (u: U, phone = false) => (
    <form action={access} className={phone ? 'flex-1' : 'mt-1.5'}>
      <input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value={back} />
      {u.ads_access_status !== 'approved'
        ? <Submit name="status" value="approved" className={`btn-success${phone ? ' w-full' : ''}`}>Approve access</Submit>
        : <Submit name="status" value="rejected" className={`btn-danger${phone ? ' w-full' : ''}`} confirm="Revoke full access?">Revoke access</Submit>}
    </form>
  );
  const grantForm = (u: U, phone = false) => (
    <details className={phone ? 'group w-full' : 'group'}>
      <summary className={`btn-ghost cursor-pointer list-none [&::-webkit-details-marker]:hidden${phone ? ' w-full' : ''}`}>Grant…</summary>
      <form action={grant} className={`mt-2 grid ${phone ? 'w-full' : 'w-52'} grid-cols-[minmax(0,1fr)_auto] gap-1.5 rounded-lg border border-line bg-bg p-2`}>
      <input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value={back} />
      <select name="plan_id" className="input col-span-2" aria-label="Plan">{(plans ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <label className="flex min-w-0 items-center gap-1.5 text-xs text-muted"><input name="days" type="number" min={1} max={3660} defaultValue={30} className="input tabular-nums" aria-label="Days" /> days</label>
      <Submit className="btn-primary" confirm="Grant premium to this user?">Grant</Submit>
    </form></details>
  );
  const canAccess = (u: U) => u.source === 'organic' && !u.is_guest;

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
          <div className="mt-4 rounded-2xl border border-line bg-white p-5 shadow-sm">
            <CardHeader className="mb-3"
              title={<>Subscribers now: <span className="tabular-nums">{count(stats.active_subscribers)}</span><span className="text-sm font-normal text-muted">of {count(stats.all_users)} users</span></>}
              action={<Link href={urlWith(BASE, { filter: 'premium' })} className="text-sm font-medium text-accent hover:underline">See subscribers →</Link>} />
            <ul className="-mx-5 divide-y divide-line border-t border-line md:hidden">{(stats.by_plan ?? []).map((p) => (
              <li key={p.plan} className="px-5 py-3">
                <p className="text-sm font-medium text-ink">{p.plan} {p.price_inr != null && <span className="ml-1 text-xs font-normal text-muted">₹{p.price_inr}</span>}</p>
                <dl className="mt-1 grid grid-cols-3 gap-2 text-xs">
                  <div><dt className="text-muted">Active now</dt><dd className="font-semibold tabular-nums text-ink">{count(p.active_now)}</dd></div>
                  <div><dt className="text-muted">Sold</dt><dd className="font-semibold tabular-nums text-ink">{count(p.sold)}</dd></div>
                  <div><dt className="text-muted">Revenue</dt><dd className="font-semibold tabular-nums text-ink">{paise(p.revenue_paise)}</dd></div>
                </dl>
              </li>))}
              {!stats.by_plan?.length && <li className="px-5 py-3 text-sm text-muted">No plans yet.</li>}
              <li className="px-5 py-2 text-[11px] text-muted">Sold and revenue: {range}</li>
            </ul>
            <div className="-mx-5 hidden overflow-x-auto border-t border-line md:block">
              <table className="table min-w-[480px]">
                <thead><tr><th>Plan</th><th className="text-right">Active now</th><th className="text-right">Sold ({range})</th><th className="text-right">Revenue ({range})</th></tr></thead>
                <tbody>{(stats.by_plan ?? []).map((p) => (
                  <tr key={p.plan}><td className="font-medium text-ink">{p.plan} {p.price_inr != null && <span className="ml-1 text-xs font-normal text-muted">₹{p.price_inr}</span>}</td>
                    <td className="text-right tabular-nums">{count(p.active_now)}</td><td className="text-right tabular-nums">{count(p.sold)}</td>
                    <td className="text-right tabular-nums">{paise(p.revenue_paise)}</td></tr>))}
                  {!stats.by_plan?.length && <tr><td colSpan={4} className="text-muted">No plans yet.</td></tr>}</tbody>
              </table>
            </div>
          </div>
        </section>
      ) : statsRes.error && <Note>{isMissing(statsRes.error) ? `User summary: ${MISSING_NOTE}` : `Could not load the summary: ${statsRes.error.message}`}</Note>}


      <section id="access" className="mb-6 scroll-mt-4 overflow-hidden max-md:scroll-mt-20 rounded-2xl border border-line bg-white shadow-sm" aria-label="Full access requests">
        <div className="p-5">
          <CardHeader className=""
            title={<>Full access requests{accessTab === 'pending' && accessRows.length > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">{accessRows.length}</span>}</>}
            description="Organic users who bought or claimed a plan (or asked in free mode) need your approval before they get full access and ads-audience content."
            action={<SegmentTabs className="" label="Access requests" items={ACCESS_TABS.map(([k, l]) => (
              { href: `${urlWith(BASE, { ...keep, access: k === 'pending' ? undefined : k })}#access`, label: l, active: k === accessTab }))} />} />
        </div>
        {accessRes.error ? <p className="error-alert mx-5 mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{accessRes.error.message}</p>
          : !accessRows.length ? <div className="border-t border-line"><Empty plain icon="✓">{accessTab === 'pending' ? 'Nobody is waiting for approval.' : `No ${accessTab === 'approved' ? 'approved' : 'rejected'} users.`}</Empty></div> : (
          <div className="border-t border-line">
            <div aria-hidden="true" className={`hidden gap-4 border-b border-line bg-bg px-5 py-3 text-xs font-semibold uppercase tracking-wide text-muted md:grid ${ACCESS_GRID}`}>
              <span>User</span><span>Plan</span><span>Joined</span><span className="text-right">Action</span></div>
            <ul className="divide-y divide-line">{accessRows.map((u) => (
              <li key={u.id} className={`grid items-center gap-x-4 gap-y-2 px-5 py-3 text-sm ${ACCESS_GRID} ${accessTab === 'pending' ? 'bg-amber-50/60' : ''}`}>
                <div className="min-w-0"><p className="font-medium text-ink">{u.display_name ?? '—'}</p><p className="break-all text-xs text-muted">{u.email}</p></div>
                <div className="min-w-0">{u.plan_name ? <><Badge tone="amber">{u.plan_name}</Badge><p className="mt-1 text-xs text-muted">until {dateTime(u.plan_ends_at)}</p></> : <span className="text-muted">No plan</span>}</div>
                <p className="text-xs text-muted"><span className="md:hidden">Joined </span>{dateTime(u.created_at)}</p>
                <form action={access} className="flex flex-wrap gap-2 md:justify-end">
                  <input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value={accessBack} />
                  {accessTab !== 'approved' && <Submit name="status" value="approved" className="btn-success max-md:flex-1">Approve</Submit>}
                  {accessTab === 'pending' && <Submit name="status" value="rejected" className="btn-danger max-md:flex-1" confirm="Reject full access for this user?">Reject</Submit>}
                  {accessTab === 'approved' && <Submit name="status" value="rejected" className="btn-danger max-md:flex-1" confirm="Revoke full access for this user?">Revoke</Submit>}
                </form>
              </li>))}</ul>
          </div>)}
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
      {!users.length ? <Empty icon="♙" title="No users found">Change the search or filters, or pick a longer date range.</Empty> : (
        <>
          {pager}
          <Table className="min-w-[960px]" cards={users.map((u) => (
            <RowCard key={u.id} title={u.is_guest ? 'Guest' : u.display_name ?? '—'} sub={<span className="break-all">{u.email ?? u.id.slice(0, 8)}</span>}
              aside={u.plan_name ? <Badge tone="amber">{u.plan_name}</Badge> : <span className="text-xs text-muted">Free</span>}
              badges={<><SourceBadge source={u.source} />{u.source === 'ads' ? <Badge tone="purple">Full (ads)</Badge> : <AccessBadge status={u.ads_access_status} />}</>}
              actions={<div className="flex flex-wrap gap-2">{canAccess(u) && accessForm(u, true)}
                {u.is_guest ? <p className="text-xs text-muted">Grant premium: must log in first</p> : grantForm(u, true)}</div>}>
              {u.plan_name && <RowField label="Plan until"><span className="text-xs">{date(u.plan_ends_at)}</span></RowField>}
              {u.campaign && <RowField label="Campaign"><span className="text-xs">{u.campaign}</span></RowField>}
              {hasMoney && <RowField label="Paid">{u.spent_paise ? <><b className="tabular-nums">{paise(u.spent_paise)}</b>{' '}
                <Link href={`/control-7x2k/payments?f=all&user=${u.id}`} className="text-xs text-accent underline">{count(u.purchases)} purchase{u.purchases === 1 ? '' : 's'}</Link>
                {u.last_purchase_at && <span className="block text-xs text-muted">last {date(u.last_purchase_at)}</span>}</> : <span className="text-xs text-muted">—</span>}</RowField>}
              {hasBytes && <RowField label="Storage"><span className="text-xs tabular-nums">{bytes(u.used_bytes)}</span></RowField>}
              <RowField label="Joined"><span className="text-xs">{dateTime(u.created_at)}</span></RowField>
            </RowCard>
          ))}>
            <thead><tr><th>User</th><th>Source</th><th>Plan</th>{hasMoney && <th className="text-right">Paid</th>}<th>Access</th>{hasBytes && <th className="text-right">Storage</th>}<th>Joined</th><th>Grant premium</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td><p className="font-medium text-ink">{u.is_guest ? 'Guest' : u.display_name ?? '—'}</p><p className="text-xs text-muted">{u.email ?? u.id.slice(0, 8)}</p></td>
                  <td><SourceBadge source={u.source} />{u.campaign && <p className="mt-1 text-xs text-muted">{u.campaign}</p>}</td>
                  <td>{u.plan_name ? <><Badge tone="amber">{u.plan_name}</Badge><p className="mt-1 whitespace-nowrap text-xs text-muted">until {date(u.plan_ends_at)}</p></> : <span className="text-muted">Free</span>}</td>
                  {hasMoney && <td className="whitespace-nowrap text-right">{u.spent_paise ? <>
                    <p className="font-semibold tabular-nums">{paise(u.spent_paise)}</p>
                    <Link href={`/control-7x2k/payments?f=all&user=${u.id}`} className="text-xs text-accent underline">{count(u.purchases)} purchase{u.purchases === 1 ? '' : 's'}</Link>
                    {u.last_purchase_at && <p className="text-xs text-muted">last {date(u.last_purchase_at)}</p>}</> : <span className="text-xs text-muted">—</span>}</td>}
                  <td>
                    {u.source === 'ads' ? <Badge tone="purple">Full (ads)</Badge> : <AccessBadge status={u.ads_access_status} />}
                    {canAccess(u) && accessForm(u)}
                  </td>
                  {hasBytes && <td className="whitespace-nowrap text-right text-xs tabular-nums">{bytes(u.used_bytes)}</td>}
                  <td className="whitespace-nowrap text-xs text-muted">{dateTime(u.created_at)}</td>
                  <td>
                    {u.is_guest ? <span className="text-xs text-muted">Must log in first</span> : grantForm(u)}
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
  return <span className="text-xs text-muted">{!status || status === 'none' ? 'Not requested' : status}</span>;
}
