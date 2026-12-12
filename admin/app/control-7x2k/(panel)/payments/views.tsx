import Link from 'next/link';
import type { supabaseServer } from '@/lib/supabase/server';
import { dayEnd, dayStart, isDate } from '@/lib/dates';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { urlWith } from '@/components/report';
import { Badge, Button, Card, DateInputs, DatePresets, Empty, Input, Note, Pager, pageParams, SegmentTabs, SourceBadge, Table, Td, Th, formatDate } from '@/components/fv';

// Flixvault's Payments views (Payment success, Plan summary, Customers & repeat buyers), on SkyKeep's RPCs.

type SupabaseClient = Awaited<ReturnType<typeof supabaseServer>>;

export const BASE = '/control-7x2k/payments';
export type SP = { f?: string; view?: string; plan?: string; user?: string; sort?: string; from?: string; to?: string;
  min?: string; q?: string; per?: string; page?: string };

export const rupees = (paise: number) => (paise / 100).toFixed(2);
const pc = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');

type G = { installs: number; tried: number; paid: number; not_paid: number; waiting: number };

export async function FunnelView({ sb, sp }: { sb: SupabaseClient; sp: SP }) {
  const { data, error } = await sb.rpc('admin_payment_funnel', { p_from: dayStart(sp.from), p_to: dayEnd(sp.to) });
  const f = (data ?? {}) as { groups?: Record<string, G>; orders?: Record<string, number>; reasons?: { reason: string; n: number }[] };
  const rows: [string, G | undefined][] = [['Everyone', f.groups?.all], ['From Meta ads', f.groups?.ads], ['Organic', f.groups?.organic]];
  const o = f.orders ?? {};
  return (
    <>
      <DatePresets className="mb-3" from={sp.from} to={sp.to} href={(fr, t) => urlWith(BASE, {}, { view: 'funnel', from: fr, to: t })} />
      <form className="mb-4 flex flex-wrap items-end gap-3">
        <input type="hidden" name="view" value="funnel" />
        <DateInputs from={sp.from} to={sp.to} />
        <Button type="submit">Apply</Button>
      </form>
      {error && <Note>{isMissing(error) ? `Payment success report: ${MISSING_NOTE}` : `Could not load the report: ${error.message}`}</Note>}
      <p className="mb-3 text-sm text-gray-500">
        People who installed the app in this period, and what happened when they tried to buy a plan (at any time after installing).
        Your own test payments are left out.
      </p>
      <div className="space-y-4">
        {rows.map(([label, g]) => {
          const x = g ?? { installs: 0, tried: 0, paid: 0, not_paid: 0, waiting: 0 };
          return (
            <Card key={label}>
              <h3 className="mb-3 font-semibold">{label}</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  ['Downloaded', String(x.installs), ''],
                  ['Tried to pay', String(x.tried), `${pc(x.tried, x.installs)} of downloads`],
                  ['Paid', String(x.paid), `${pc(x.paid, x.tried)} success`],
                  ['Did not pay', String(x.not_paid), `${pc(x.not_paid, x.tried)} unsuccessful`],
                  ['Still waiting', String(x.waiting), 'payment not confirmed yet'],
                ].map(([k, v, h]) => (
                  <div key={k} className="rounded-xl border border-gray-200 px-3 py-2">
                    <p className="text-xs text-gray-500">{k}</p>
                    <p className="text-2xl font-bold tabular-nums">{v}</p>
                    {h && <p className="text-xs text-gray-500">{h}</p>}
                  </div>
                ))}
              </div>
              {x.tried > 0 && (
                <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
                  <div className="h-full bg-green-600" style={{ width: `${(x.paid / x.tried) * 100}%` }} />
                  <div className="h-full bg-red-600" style={{ width: `${(x.not_paid / x.tried) * 100}%` }} />
                  <div className="h-full bg-amber-500" style={{ width: `${(x.waiting / x.tried) * 100}%` }} />
                </div>
              )}
            </Card>
          );
        })}
        <Card>
          <h3 className="mb-3 font-semibold">Payment attempts in this period</h3>
          <p className="mb-3 text-sm text-gray-500">Every order started in this period (one person can try more than once).</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ['Started', o.total ?? 0, ''],
              ['Successful', o.approved ?? o.paid ?? 0, pc(o.approved ?? o.paid ?? 0, o.total ?? 0)],
              ['Failed', o.failed ?? 0, pc(o.failed ?? 0, o.total ?? 0)],
              ['Not completed', o.cancelled ?? 0, pc(o.cancelled ?? 0, o.total ?? 0)],
              ['Waiting', o.pending ?? 0, pc(o.pending ?? 0, o.total ?? 0)],
            ].map(([k, v, h]) => (
              <div key={String(k)} className="rounded-xl border border-gray-200 px-3 py-2">
                <p className="text-xs text-gray-500">{k}</p>
                <p className="text-2xl font-bold tabular-nums">{v}</p>
                {h && <p className="text-xs text-gray-500">{h}</p>}
              </div>
            ))}
          </div>
          {(f.reasons?.length ?? 0) > 0 && (
            <>
              <h4 className="mb-2 mt-4 text-sm font-semibold">Why payments did not go through</h4>
              <ul className="space-y-1 text-sm">
                {f.reasons!.map((x) => (
                  <li key={x.reason} className="flex justify-between gap-3"><span className="text-gray-600">{x.reason}</span><b className="tabular-nums">{x.n}</b></li>
                ))}
              </ul>
            </>
          )}
          <p className="mt-3 text-xs text-gray-500">“Not completed” counts cancelled orders and orders that expired without a payment.</p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <span className="text-gray-600">See the orders that did not go through:</span>
            {[['failed', 'Failed'], ['expired', 'Expired'], ['cancelled', 'Cancelled'], ['rejected', 'Rejected']].map(([k, l]) => (
              <Link key={k} href={urlWith(BASE, {}, { f: k, from: sp.from, to: sp.to })} className="text-brand-700 underline">{l}</Link>
            ))}
          </p>
        </Card>
      </div>
    </>
  );
}

type PlanSales = { plan_id: string; plan_name: string; price_inr: number; active: boolean; purchases: number; buyers: number;
  repeat_buyers: number; revenue_paise: number; pending: number; failed: number; last_purchase_at: string | null };

export async function PlansView({ sb, sp, fallback }: { sb: SupabaseClient; sp: SP; fallback: { name: string; orders: number; revenue: number }[] }) {
  const { data, error } = await sb.rpc('admin_plan_sales', { p_from: dayStart(sp.from), p_to: dayEnd(sp.to) });
  const rows = (data ?? []) as PlanSales[];
  const total = rows.reduce((a, r) => ({ purchases: a.purchases + Number(r.purchases), revenue: a.revenue + Number(r.revenue_paise) }), { purchases: 0, revenue: 0 });
  const best = [...rows].sort((a, b) => b.purchases - a.purchases)[0];
  return (
    <>
      <DatePresets className="mb-3" from={sp.from} to={sp.to} href={(f, t) => urlWith(BASE, {}, { view: 'plans', from: f, to: t })} />
      <form className="mb-4 flex flex-wrap items-end gap-3">
        <input type="hidden" name="view" value="plans" />
        <DateInputs from={sp.from} to={sp.to} />
        <Button type="submit">Apply</Button>
        {(isDate(sp.from) || isDate(sp.to)) && <Link href={`${BASE}?view=plans`} className="text-sm text-gray-500 underline">Clear dates</Link>}
      </form>
      {error ? (
        <>
          <Note>{isMissing(error) ? `Plan summary for dates: ${MISSING_NOTE} Showing all-time sales per plan instead.` : `Could not load plan sales: ${error.message}`}</Note>
          <Table compact>
            <thead><tr><Th>Plan</Th><Th>Paid orders</Th><Th>Revenue</Th></tr></thead>
            <tbody className="divide-y divide-gray-100">{fallback.map((r) => (
              <tr key={r.name}><Td main>{r.name}</Td><Td label="Paid orders">{r.orders}</Td><Td label="Revenue">₹{r.revenue}</Td></tr>))}</tbody>
          </Table>
        </>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Card><p className="text-xs text-gray-500">Purchases</p><p className="text-2xl font-bold">{total.purchases}</p></Card>
            <Card><p className="text-xs text-gray-500">Revenue</p><p className="text-2xl font-bold">₹{rupees(total.revenue)}</p></Card>
            <Card><p className="text-xs text-gray-500">Best-selling plan</p><p className="text-2xl font-bold">{best?.purchases ? best.plan_name : '—'}</p></Card>
          </div>
          <Table compact>
            <thead>
              <tr>
                <Th>Plan</Th><Th>Price</Th><Th>Purchases</Th><Th>Buyers</Th><Th>Bought it again</Th><Th>Revenue</Th><Th>Pending</Th>
                <Th>Failed / cancelled</Th><Th>Last purchase</Th><Th></Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => (
                <tr key={r.plan_id}>
                  <Td main><p className="font-medium">{r.plan_name}</p>{!r.active && <Badge>Inactive</Badge>}</Td>
                  <Td side>₹{r.price_inr}</Td>
                  <Td className="text-lg font-bold" label="Purchases">{r.purchases}</Td>
                  <Td label="Buyers">{r.buyers}</Td>
                  <Td label="Bought again">{r.repeat_buyers}</Td>
                  <Td className="font-semibold" label="Revenue">₹{rupees(Number(r.revenue_paise))}</Td>
                  <Td label="Pending">{r.pending}</Td>
                  <Td label="Failed / cancelled">{r.failed}</Td>
                  <Td className="whitespace-nowrap text-xs" label="Last purchase">{formatDate(r.last_purchase_at)}</Td>
                  <Td actions>
                    <Link className="text-sm text-brand-700 underline" href={urlWith(BASE, {}, { f: 'paid', plan: r.plan_id, from: sp.from, to: sp.to })}>View orders</Link>
                  </Td>
                </tr>
              ))}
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

export async function BuyersView({ sb, sp, fallback }: { sb: SupabaseClient; sp: SP; fallback: { email: string; orders: number; total: number }[] }) {
  const min = sp.min === '2' || sp.min === '3' ? sp.min : '1';
  const q = (sp.q ?? '').trim();
  const { data, error } = await sb.rpc('admin_buyers', { p_min_purchases: Number(min), p_search: q || null, p_limit: 500 });
  const allBuyers = (data ?? []) as Buyer[];
  const bp = pageParams(sp.per, sp.page, allBuyers.length);
  const buyers = allBuyers.slice(bp.offset, bp.offset + bp.size);
  const keep = { view: 'buyers', min, q: q || undefined, per: sp.per };
  const buyerPager = <Pager total={allBuyers.length} size={bp.size} page={bp.page} href={(patch) => urlWith(BASE, keep, patch)} />;
  const minFilters = [{ value: '1', label: 'All paying customers' }, { value: '2', label: 'Repeat buyers (2+)' }, { value: '3', label: 'Loyal (3+)' }];
  return (
    <>
      <SegmentTabs className="mb-3" items={minFilters.map((f) => ({ href: urlWith(BASE, {}, { view: 'buyers', min: f.value, q: q || undefined, per: sp.per }), label: f.label, active: f.value === min }))} />
      <form className="mb-4 flex flex-wrap items-end gap-3">
        <input type="hidden" name="view" value="buyers" />
        <input type="hidden" name="min" value={min} />
        {sp.per && <input type="hidden" name="per" value={sp.per} />}
        <label className="text-xs text-gray-600">
          Search email or name
          <Input name="q" defaultValue={q} placeholder="name@gmail.com" />
        </label>
        <Button type="submit">Search</Button>
      </form>
      {error ? (
        <>
          <Note>{isMissing(error) ? `Customer list: ${MISSING_NOTE} Showing repeat buyers (all time) instead.` : `Could not load customers: ${error.message}`}</Note>
          <Table compact>
            <thead><tr><Th>User</Th><Th>Orders</Th><Th>Total</Th></tr></thead>
            <tbody className="divide-y divide-gray-100">{fallback.map((r) => (
              <tr key={r.email}><Td main>{r.email}</Td><Td label="Orders">{r.orders}</Td><Td label="Total">₹{r.total}</Td></tr>))}</tbody>
          </Table>
        </>
      ) : (
        <>
          <p className="mb-3 text-sm text-gray-500">
            {allBuyers.length} customer{allBuyers.length === 1 ? '' : 's'} · {allBuyers.filter((b) => b.purchases > 1).length} bought more than once
          </p>
          {buyers.length === 0 ? <Empty>No customers match.</Empty> : (
            <>
              {buyerPager}
              <div className="space-y-3">
                {buyers.map((b) => (
                  <Card key={b.user_id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="max-md:min-w-0 max-md:max-w-full max-md:[overflow-wrap:anywhere]">
                        <p className="font-semibold">
                          {b.display_name ?? '—'}{' '}
                          {b.purchases > 1 ? <Badge tone="purple">Repeat buyer · {b.purchases} purchases</Badge> : <Badge>1 purchase</Badge>}
                        </p>
                        <p className="text-sm text-gray-600">{b.email ?? 'Guest'}</p>
                        <SourceBadge source={b.source} />
                      </div>
                      <div className="text-right text-sm">
                        <p className="text-lg font-bold">₹{rupees(Number(b.total_paise))}</p>
                        <p className="text-xs text-gray-500">total paid</p>
                        <p className="mt-1 text-xs">
                          {b.current_plan ? <>Active: <b>{b.current_plan}</b> until {formatDate(b.plan_ends_at)}</> : <span className="text-gray-500">No active plan</span>}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 grid gap-1 text-xs text-gray-600 sm:grid-cols-2">
                      <p>First purchase: {formatDate(b.first_purchase_at)}</p>
                      <p>Last purchase: {formatDate(b.last_purchase_at)}</p>
                    </div>
                    <details className="mt-3" open={b.purchases > 1}>
                      <summary className="text-sm font-medium text-brand-700">Purchase history ({b.history?.length ?? 0})</summary>
                      <ol className="mt-2 space-y-1 border-l-2 border-brand-200 pl-4">
                        {(b.history ?? []).map((h, i) => (
                          <li key={h.reference} className="text-sm">
                            <span className="font-semibold">#{i + 1}</span> · {formatDate(h.at)} · <b>{h.plan}</b> · ₹{rupees(h.amount_paise)}
                            <span className="ml-2 font-mono text-xs text-gray-400">{h.reference}{h.utr ? ` · UTR ${h.utr}` : ''}</span>
                          </li>
                        ))}
                      </ol>
                      <Link href={urlWith(BASE, {}, { f: 'all', user: b.user_id })} className="mt-2 inline-block text-xs text-gray-500 underline">
                        All orders of this user (incl. failed / pending)
                      </Link>
                    </details>
                  </Card>
                ))}
              </div>
              {buyerPager}
            </>
          )}
        </>
      )}
    </>
  );
}
