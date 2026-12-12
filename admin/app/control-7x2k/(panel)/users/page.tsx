import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str, num } from '@/lib/action';
import { Submit } from '@/components/ui';
import { bytes, count, date, dateTime, paise } from '@/lib/format';
import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { DateFields, DatePresets, Note, Pager, pageParams, urlWith } from '@/components/report';
import { Badge, CardHeader, Count, Empty, FilterBar, FilterField, PageHeader, RowCard, RowField, SourceBadge, Stat, Table } from '@/components/admin';

const BASE = '/control-7x2k/users';
type SP = { q?: string; filter?: string; sort?: string; from?: string; to?: string; per?: string; page?: string;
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

  // A user's grant form, built once for the table (desktop) and the card (phones).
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

  return (
    <>
      <PageHeader title="Users" subtitle="App users, where they came from, and their plans." />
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
              badges={<SourceBadge source={u.source} />}
              actions={u.is_guest ? <p className="text-xs text-muted">Grant premium: must log in first</p> : grantForm(u, true)}>
              {u.plan_name && <RowField label="Plan until"><span className="text-xs">{date(u.plan_ends_at)}</span></RowField>}
              {u.campaign && <RowField label="Campaign"><span className="text-xs">{u.campaign}</span></RowField>}
              <RowField label="Ads content"><AdsContent u={u} /></RowField>
              {hasMoney && <RowField label="Paid">{u.spent_paise ? <><b className="tabular-nums">{paise(u.spent_paise)}</b>{' '}
                <Link href={`/control-7x2k/payments?f=all&user=${u.id}`} className="text-xs text-accent underline">{count(u.purchases)} purchase{u.purchases === 1 ? '' : 's'}</Link>
                {u.last_purchase_at && <span className="block text-xs text-muted">last {date(u.last_purchase_at)}</span>}</> : <span className="text-xs text-muted">—</span>}</RowField>}
              {hasBytes && <RowField label="Storage"><span className="text-xs tabular-nums">{bytes(u.used_bytes)}</span></RowField>}
              <RowField label="Joined"><span className="text-xs">{dateTime(u.created_at)}</span></RowField>
            </RowCard>
          ))}>
            <thead><tr><th>User</th><th>Source</th><th>Plan</th>{hasMoney && <th className="text-right">Paid</th>}<th>Ads content</th>{hasBytes && <th className="text-right">Storage</th>}<th>Joined</th><th>Grant premium</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="max-w-60"><p className="break-words font-medium text-ink">{u.is_guest ? 'Guest' : u.display_name ?? '—'}</p><p className="break-all text-xs text-muted">{u.email ?? u.id.slice(0, 8)}</p></td>
                  <td className="max-w-44"><SourceBadge source={u.source} />{u.campaign && <p className="mt-1 break-all text-xs text-muted">{u.campaign}</p>}</td>
                  <td>{u.plan_name ? <><Badge tone="amber">{u.plan_name}</Badge><p className="mt-1 whitespace-nowrap text-xs text-muted">until {date(u.plan_ends_at)}</p></> : <span className="text-muted">Free</span>}</td>
                  {hasMoney && <td className="whitespace-nowrap text-right">{u.spent_paise ? <>
                    <p className="font-semibold tabular-nums">{paise(u.spent_paise)}</p>
                    <Link href={`/control-7x2k/payments?f=all&user=${u.id}`} className="text-xs text-accent underline">{count(u.purchases)} purchase{u.purchases === 1 ? '' : 's'}</Link>
                    {u.last_purchase_at && <p className="text-xs text-muted">last {date(u.last_purchase_at)}</p>}</> : <span className="text-xs text-muted">—</span>}</td>}
                  <td className="max-w-56"><AdsContent u={u} /></td>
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

/** Flixvault's "Ads content" cell: only a verified Meta-ad install gets ads content; organic users never do, plan or not. */
function AdsContent({ u }: { u: U }) {
  const yes = u.ads_content ?? u.source === 'ads';
  if (yes) return <Badge tone="purple">Yes · Meta ad install</Badge>;
  return <span className="text-xs text-muted">No{u.source === 'ads' ? ' (not a verified ad install, or Gujarat / Maharashtra)' : ''}</span>;
}
