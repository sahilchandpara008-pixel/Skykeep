import Link from 'next/link';
import type { supabaseServer } from '@/lib/supabase/server';
import { count, date, paise } from '@/lib/format';
import { dayEnd, dayStart } from '@/lib/dates';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { DateFields, DatePresets, Note, Pager, pageParams, Tile, urlWith } from '@/components/report';
import { Badge, Card, CardHeader, Empty, FilterBar, FilterField, InfoNote, RowCard, RowField, SegmentTabs, SourceBadge, Table } from '@/components/admin';

type SupabaseClient = Awaited<ReturnType<typeof supabaseServer>>;

export const BASE = '/control-7x2k/payments';
export type SP = { f?: string; view?: string; plan?: string; user?: string; sort?: string; from?: string; to?: string;
  min?: string; q?: string; per?: string; page?: string };

const pc = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');

/** Date presets + From/To form that keeps the view. */
function Range({ sp, view }: { sp: SP; view: string }) {
  return (
    <div className="mb-4">
      <DatePresets className="mb-3" from={sp.from} to={sp.to} href={(from, to) => urlWith(BASE, { view }, { from, to })} />
      <FilterBar reset={`${BASE}?view=${view}`} className="">
        <input type="hidden" name="view" value={view} />
        <DateFields from={sp.from} to={sp.to} />
      </FilterBar>
    </div>
  );
}

type G = { installs: number; tried: number; paid: number; not_paid: number; waiting: number };

/** Payment success: of the phones installed in the range, who tried to pay, paid, did not pay (Flixvault's funnel). */
export async function FunnelView({ sb, sp }: { sb: SupabaseClient; sp: SP }) {
  const { data, error } = await sb.rpc('admin_payment_funnel', { p_from: dayStart(sp.from), p_to: dayEnd(sp.to) });
  const f = (data ?? {}) as { groups?: Record<string, G>; orders?: Record<string, number>; reasons?: { reason: string; n: number }[] };
  const o = f.orders ?? {};
  const rows: [string, G | undefined][] = [['Everyone', f.groups?.all], ['From Meta ads', f.groups?.ads], ['Organic', f.groups?.organic]];
  return (
    <>
      <Range sp={sp} view="funnel" />
      {error && <Note>{isMissing(error) ? `Payment success report: ${MISSING_NOTE}` : `Could not load the report: ${error.message}`}</Note>}
      <InfoNote>People who installed the app in this period, and what happened when they tried to buy a plan (at any time after installing). Your own test payments are left out.</InfoNote>
      <div className="space-y-4">
        {rows.map(([label, g]) => {
          const x = g ?? { installs: 0, tried: 0, paid: 0, not_paid: 0, waiting: 0 };
          return (
            <Card key={label}>
              <CardHeader title={label} className="mb-3" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <Tile label="Downloaded" value={count(x.installs)} />
                <Tile label="Tried to pay" value={count(x.tried)} hint={`${pc(x.tried, x.installs)} of downloads`} />
                <Tile label="Paid" value={count(x.paid)} hint={`${pc(x.paid, x.tried)} success`} />
                <Tile label="Did not pay" value={count(x.not_paid)} hint={`${pc(x.not_paid, x.tried)} unsuccessful`} />
                <Tile label="Still waiting" value={count(x.waiting)} hint="payment not confirmed yet" />
              </div>
              {x.tried > 0 && (
                <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                  <div className="h-full bg-emerald-600" style={{ width: `${(x.paid / x.tried) * 100}%` }} />
                  <div className="h-full bg-red-600" style={{ width: `${(x.not_paid / x.tried) * 100}%` }} />
                  <div className="h-full bg-amber-500" style={{ width: `${(x.waiting / x.tried) * 100}%` }} />
                </div>
              )}
            </Card>
          );
        })}
        <Card>
          <CardHeader title="Payment attempts in this period" className="mb-3" description="Every order started in this period (one person can try more than once)." />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Tile label="Started" value={count(o.total)} />
            <Tile label="Successful" value={count(o.approved ?? o.paid)} hint={pc(o.approved ?? o.paid ?? 0, o.total ?? 0)} />
            <Tile label="Failed" value={count(o.failed)} hint={pc(o.failed ?? 0, o.total ?? 0)} />
            <Tile label="Not completed" value={count(o.cancelled)} hint={pc(o.cancelled ?? 0, o.total ?? 0)} />
            <Tile label="Waiting" value={count(o.pending)} hint={pc(o.pending ?? 0, o.total ?? 0)} />
          </div>
          {!!f.reasons?.length && (
            <>
              <h3 className="mb-2 mt-4 text-sm font-semibold">Why payments did not go through</h3>
              <ul className="space-y-1 text-sm">
                {f.reasons.map((r) => <li key={r.reason} className="flex justify-between gap-3 border-b border-line pb-1 last:border-0"><span className="text-muted">{r.reason}</span><b className="tabular-nums">{count(r.n)}</b></li>)}
              </ul>
            </>
          )}
          <Link href={urlWith(BASE, {}, { f: 'failed', from: sp.from, to: sp.to })} className="mt-4 inline-block text-sm font-medium text-accent hover:underline">See the orders that did not go through →</Link>
        </Card>
      </div>
    </>
  );
}

type PlanSales = { plan_id: string; plan_name: string; price_inr: number; active: boolean; purchases: number; buyers: number;
  repeat_buyers: number; revenue_paise: number; pending: number; failed: number; last_purchase_at: string | null };

/** Per-plan stats for the chosen dates (Flixvault's plan summary). */
export async function PlansView({ sb, sp, fallback }: { sb: SupabaseClient; sp: SP; fallback: { name: string; orders: number; revenue: number }[] }) {
  const { data, error } = await sb.rpc('admin_plan_sales', { p_from: dayStart(sp.from), p_to: dayEnd(sp.to) });
  const rows = (data ?? []) as PlanSales[];
  const total = rows.reduce((a, r) => ({ purchases: a.purchases + Number(r.purchases), revenue: a.revenue + Number(r.revenue_paise) }), { purchases: 0, revenue: 0 });
  const best = [...rows].sort((a, b) => b.purchases - a.purchases)[0];
  return (
    <>
      <Range sp={sp} view="plans" />
      {error && <Note>{isMissing(error) ? `Plan summary for dates: ${MISSING_NOTE} Showing all-time sales per plan instead.` : `Could not load plan sales: ${error.message}`}</Note>}
      {error ? (
        <section><h2 className="mb-3 font-semibold">Sales per plan (all time)</h2>
          <Table><thead><tr><th>Plan</th><th className="text-right">Paid orders</th><th className="text-right">Revenue</th></tr></thead>
            <tbody>{fallback.map((r) => <tr key={r.name}><td>{r.name}</td><td className="text-right">{count(r.orders)}</td><td className="text-right">{paise(r.revenue * 100)}</td></tr>)}</tbody></Table>
        </section>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Tile label="Purchases" value={count(total.purchases)} />
            <Tile label="Revenue" value={paise(total.revenue)} />
            <Tile label="Best-selling plan" value={best?.purchases ? best.plan_name : '—'} />
          </div>
          <Table className="min-w-[860px]" cards={rows.length ? rows.map((r) => (
            <RowCard key={r.plan_id} title={<>{r.plan_name} <span className="font-normal text-muted">· {paise(r.price_inr * 100)}</span></>}
              badges={!r.active ? <Badge>Inactive</Badge> : undefined}
              aside={<><p className="font-semibold tabular-nums text-ink">{paise(r.revenue_paise)}</p><p className="text-xs text-muted">revenue</p></>}
              actions={<Link className="btn-ghost w-full" href={urlWith(BASE, {}, { f: 'paid', plan: r.plan_id, from: sp.from, to: sp.to })}>View orders</Link>}>
              <RowField label="Purchases"><b className="tabular-nums">{count(r.purchases)}</b></RowField>
              <RowField label="Buyers"><span className="tabular-nums">{count(r.buyers)}</span></RowField>
              <RowField label="Bought it again"><span className="tabular-nums">{count(r.repeat_buyers)}</span></RowField>
              <RowField label="Pending"><span className="tabular-nums">{count(r.pending)}</span></RowField>
              <RowField label="Failed / cancelled"><span className="tabular-nums">{count(r.failed)}</span></RowField>
              <RowField label="Last purchase"><span className="text-xs">{date(r.last_purchase_at)}</span></RowField>
            </RowCard>
          )) : <Empty icon="★">No plans yet. Add them on the Plans page.</Empty>}>
              <thead><tr><th>Plan</th><th className="text-right">Price</th><th className="text-right">Purchases</th><th className="text-right">Buyers</th><th className="text-right">Bought it again</th>
                <th className="text-right">Revenue</th><th className="text-right">Pending</th><th className="text-right">Failed / cancelled</th><th>Last purchase</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.plan_id}>
                    <td><span className="font-medium">{r.plan_name}</span>{!r.active && <span className="ml-1"><Badge>Inactive</Badge></span>}</td>
                    <td className="text-right tabular-nums">{paise(r.price_inr * 100)}</td>
                    <td className="text-right font-semibold tabular-nums">{count(r.purchases)}</td><td className="text-right tabular-nums">{count(r.buyers)}</td>
                    <td className="text-right tabular-nums">{count(r.repeat_buyers)}</td><td className="whitespace-nowrap text-right font-semibold tabular-nums">{paise(r.revenue_paise)}</td>
                    <td className="text-right tabular-nums">{count(r.pending)}</td><td className="text-right tabular-nums">{count(r.failed)}</td>
                    <td className="whitespace-nowrap text-xs">{date(r.last_purchase_at)}</td>
                    <td><Link className="whitespace-nowrap text-sm font-medium text-accent hover:underline" href={urlWith(BASE, {}, { f: 'paid', plan: r.plan_id, from: sp.from, to: sp.to })}>View orders</Link></td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={10} className="text-muted">No plans yet. Add them on the Plans page.</td></tr>}
              </tbody>
          </Table>
        </>
      )}
    </>
  );
}

type Purchase = { reference: string; plan: string; amount_paise: number; at: string; utr: string | null };
type Buyer = { user_id: string; email: string | null; display_name: string | null; source: string | null; purchases: number; total_paise: number;
  first_purchase_at: string; last_purchase_at: string; current_plan: string | null; plan_ends_at: string | null; history: Purchase[] };

/** Customers & repeat buyers: All / Repeat 2+ / Loyal 3+, search, paging. */
export async function BuyersView({ sb, sp, fallback }: { sb: SupabaseClient; sp: SP; fallback: { email: string; orders: number; total: number }[] }) {
  const min = sp.min === '2' || sp.min === '3' ? sp.min : '1';
  const q = (sp.q ?? '').trim();
  const { data, error } = await sb.rpc('admin_buyers', { p_min_purchases: Number(min), p_search: q || null, p_limit: 500 });
  const all = (data ?? []) as Buyer[];
  const pg = pageParams(sp.per, sp.page, all.length, 20);
  const list = all.slice(pg.offset, pg.offset + pg.size);
  const keep = { view: 'buyers', min, q: q || undefined, per: sp.per };
  const pager = <Pager total={all.length} size={pg.size} page={pg.page} href={(patch) => urlWith(BASE, keep, patch)} />;
  return (
    <>
      <SegmentTabs className="mb-3" items={[['1', 'All paying customers'], ['2', 'Repeat buyers (2+)'], ['3', 'Loyal (3+)']].map(([v, l]) => (
        { href: urlWith(BASE, { ...keep, page: undefined }, { min: v }), label: l, active: v === min }))} />
      <FilterBar reset={`${BASE}?view=buyers`} apply="Search" className="mb-4">
        <input type="hidden" name="view" value="buyers" /><input type="hidden" name="min" value={min} />
        {sp.per && <input type="hidden" name="per" value={sp.per} />}
        <FilterField label="Search email or name" grow><input name="q" className="input" defaultValue={q} placeholder="name@gmail.com" /></FilterField>
      </FilterBar>
      {error ? (
        <>
          <Note>{isMissing(error) ? `Customer list: ${MISSING_NOTE} Showing repeat buyers (all time) instead.` : `Could not load customers: ${error.message}`}</Note>
          <section><h2 className="mb-3 font-semibold">Repeat buyers</h2>
            <Table><thead><tr><th>User</th><th className="text-right">Orders</th><th className="text-right">Total</th></tr></thead>
              <tbody>{fallback.map((r) => <tr key={r.email}><td className="text-xs">{r.email}</td><td className="text-right">{r.orders}</td><td className="text-right">{paise(r.total * 100)}</td></tr>)}
                {!fallback.length && <tr><td colSpan={3} className="text-muted">None yet.</td></tr>}</tbody></Table>
          </section>
        </>
      ) : (
        <>
          <p className="mb-2 text-sm text-muted">{count(all.length)} customer{all.length === 1 ? '' : 's'} · {count(all.filter((b) => b.purchases > 1).length)} bought more than once</p>
          {!list.length ? <Empty icon="♙" title="No customers match">Change the search, or pick another group above.</Empty> : (
            <>
              {pager}
              <div className="space-y-3">
                {list.map((b) => (
                  <Card key={b.user_id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">{b.display_name ?? '—'} {b.purchases > 1
                          ? <Badge tone="purple">Repeat buyer · {b.purchases} purchases</Badge> : <Badge>1 purchase</Badge>}</p>
                        <p className="mb-1 break-all text-sm text-muted">{b.email ?? 'Guest'}</p>
                        <SourceBadge source={b.source} />
                      </div>
                      <div className="text-right text-sm max-md:w-full max-md:text-left">
                        <p className="text-lg font-semibold tabular-nums text-ink">{paise(b.total_paise)}</p>
                        <p className="text-xs text-muted">total paid</p>
                        <p className="mt-1 text-xs">{b.current_plan ? <>Active: <b>{b.current_plan}</b> until {date(b.plan_ends_at)}</> : <span className="text-muted">No active plan</span>}</p>
                      </div>
                    </div>
                    <div className="mt-2 grid gap-1 text-xs text-muted sm:grid-cols-2">
                      <p>First purchase: {date(b.first_purchase_at)}</p><p>Last purchase: {date(b.last_purchase_at)}</p>
                    </div>
                    <details className="mt-2" open={b.purchases > 1}>
                      <summary className="cursor-pointer text-sm font-medium text-accent max-md:py-2.5">Purchase history ({b.history?.length ?? 0})</summary>
                      <ol className="mt-2 space-y-1 border-l-2 border-line pl-4">
                        {(b.history ?? []).map((h, i) => (
                          <li key={h.reference} className="text-sm"><b>#{i + 1}</b> · {date(h.at)} · <b>{h.plan}</b> · {paise(h.amount_paise)}
                            <span className="ml-2 font-mono text-xs text-muted">{h.reference}{h.utr ? ` · UTR ${h.utr}` : ''}</span></li>))}
                      </ol>
                      <Link href={urlWith(BASE, {}, { f: 'all', user: b.user_id })} className="mt-2 inline-block text-xs text-muted underline">All orders of this user (incl. failed / pending)</Link>
                    </details>
                  </Card>
                ))}
              </div>
              {pager}
            </>
          )}
        </>
      )}
    </>
  );
}
