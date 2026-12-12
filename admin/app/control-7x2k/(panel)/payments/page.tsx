import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { Submit } from '@/components/ui';
import { dayEnd, dayStart, isDate } from '@/lib/dates';
import { isMissing } from '@/lib/rpc';
import { urlWith } from '@/components/report';
import { Badge, btn, Card, DateInputs, DatePresets, Empty, Input, Note, PageHeader, Pager, pageParams, SegmentTabs, Select, Table, Td, Th, formatDate, type Tone } from '@/components/fv';
import { orderAction } from './actions';
import { BASE, BuyersView, FunnelView, PlansView, rupees, type SP } from './views';

// Flixvault's Payments page (views, filters, totals, orders table) on SkyKeep's orders. SkyKeep-only parts kept:
// UTR / screenshot review (Approve, Reject), Bank verified, and Bank SMS auto-verify at the end of the page.

const views = [
  { value: 'orders', label: 'Orders' },
  { value: 'funnel', label: 'Payment success' },
  { value: 'plans', label: 'Plan summary' },
  { value: 'buyers', label: 'Customers & repeat buyers' },
];
const sorts = [
  { value: 'date_desc', label: 'Date: newest first' },
  { value: 'date_asc', label: 'Date: oldest first' },
  { value: 'amount_desc', label: 'Price: high to low' },
  { value: 'amount_asc', label: 'Price: low to high' },
  { value: 'plan', label: 'Plan' },
];
// SkyKeep's order states (the filter names the database understands).
const filters = [
  { value: 'all', label: 'All' },
  { value: 'review', label: 'To verify' },
  { value: 'verify_today', label: 'Paid today — bank not ticked' },
  { value: 'pending', label: 'Pending' },
  { value: 'paid', label: 'Success' },
  { value: 'failed', label: 'Failed' },
  { value: 'expired', label: 'Expired' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'revoked', label: 'Revoked' },
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Order = { id: string; created_at: string; email: string | null; plan_name: string; amount_paise: number; reference: string;
  txn_id: string | null; utr: string | null; utr_source: string | null; upi_id_used: string | null; status: string; raw_response: string | null;
  bank_verified: boolean; paid_at: string | null; admin_note: string | null; expires_at: string | null;
  proof_screenshot_key: string | null; user_id?: string | null; plan_id?: string | null; user_purchases?: number | null; total_count?: number | null };
type OrderEvent = { order_id: string; old_status: string | null; new_status: string; created_at: string; note: string | null };
type Credit = { id: number; received_at: string; amount_paise: number; utr: string | null; reference: string | null; order_status: string | null; note: string | null };

const SOURCE: Record<string, string> = { upi_app: 'from the UPI app', buyer: 'typed by the buyer', admin: 'entered by you', provider: 'bank webhook' };

function OrderStatus({ status }: { status: string }) {
  const map: Record<string, [Tone, string]> = {
    paid: ['green', 'Success'], failed: ['red', 'Failed'], cancelled: ['gray', 'Cancelled'], revoked: ['purple', 'Revoked'],
    rejected: ['red', 'Rejected'], expired: ['gray', 'Expired'], review: ['amber', 'To verify'], submitted: ['amber', 'To verify'],
  };
  const [tone, label] = map[status] ?? ['amber', 'Pending'];
  return <Badge tone={tone}>{label}</Badge>;
}

export default async function Payments({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin(true);
  const sp = await searchParams;
  const view = views.some((v) => v.value === sp.view) ? sp.view! : 'orders';
  const sb = await supabaseServer();

  const tabs = (
    <SegmentTabs className="mb-5" items={views.map((v) => ({ href: v.value === 'orders' ? BASE : `${BASE}?view=${v.value}`, label: v.label, active: v.value === view }))} />
  );

  const [{ data: ps }, { data: credits }] = await Promise.all([
    sb.from('payment_settings').select('activation_mode').single(),
    sb.rpc('admin_bank_credits', { p_limit: 20 }),
  ]);

  let body: React.ReactNode;
  if (view !== 'orders') {
    const { data: sales } = await sb.rpc('admin_sales');
    body = view === 'funnel' ? <FunnelView sb={sb} sp={sp} />
      : view === 'plans' ? <PlansView sb={sb} sp={sp} fallback={sales?.per_plan ?? []} />
        : <BuyersView sb={sb} sp={sp} fallback={sales?.repeat_buyers ?? []} />;
  } else {
    const f = filters.some((x) => x.value === sp.f) ? sp.f! : 'all';
    const plan = sp.plan && UUID.test(sp.plan) ? sp.plan : undefined;
    const user = sp.user && UUID.test(sp.user) ? sp.user : undefined;
    const sort = sorts.some((s) => s.value === sp.sort) ? sp.sort! : 'date_desc';
    const from = isDate(sp.from) ? sp.from : undefined;
    const to = isDate(sp.to) ? sp.to : undefined;
    const keep: Record<string, string | undefined> = { f, plan, user, sort: sort === 'date_desc' ? undefined : sort, from, to, per: sp.per };
    const back = urlWith(BASE, { ...keep, page: sp.page });
    const filter = { p_status: f, p_plan: plan ?? null, p_user: user ?? null, p_from: dayStart(from), p_to: dayEnd(to) };
    const pgReq = pageParams(sp.per, sp.page);

    const [first, totalsRes, { data: planRows }, { data: stats }] = await Promise.all([
      sb.rpc('admin_payment_orders_page', { ...filter, p_sort: sort, p_limit: pgReq.size, p_offset: pgReq.offset }),
      sb.rpc('admin_payment_orders_totals', filter),
      sb.from('plans').select('id,name,price_inr').order('position'),
      sb.rpc('admin_stats'),
    ]);
    let paged = first;
    // After acting on the last row of a later page that page no longer exists: show the last page that does.
    const known = Number((totalsRes.data as { orders?: number } | null)?.orders ?? 0);
    if (!paged.error && !(paged.data ?? []).length && pgReq.offset > 0 && known > 0) {
      paged = await sb.rpc('admin_payment_orders_page', { ...filter, p_sort: sort, p_limit: pgReq.size, p_offset: pageParams(sp.per, sp.page, known).offset });
    }
    // Waiting counts on the two "to do" tabs: the numbers behind the sidebar badge.
    const waitingOn: Record<string, number> = { review: Number((stats as Record<string, number> | null)?.review_orders ?? 0),
      verify_today: Number((stats as Record<string, number> | null)?.verify_today ?? 0) };
    const byPaidDate = f === 'paid' || f === 'verify_today';
    const plans = (planRows ?? []) as { id: string; name: string; price_inr: number }[];
    let list: Order[];
    let total: number;
    let totals = (totalsRes.data ?? null) as { orders?: number; successful?: number; received_paise?: number; test_orders?: number } | null;
    let fallbackNote = false;
    let loadError: string | null = null;
    if (!paged.error) {
      list = (paged.data ?? []) as Order[];
      total = Number(totals?.orders ?? list[0]?.total_count ?? list.length);
    } else {
      // Older database: the existing list (latest 300), filtered, sorted and paged here.
      fallbackNote = isMissing(paged.error);
      if (!fallbackNote) loadError = paged.error.message;
      totals = null;
      const { data: orders = [] } = await sb.rpc('admin_orders', { p_filter: f, p_limit: 300 });
      const planName = plans.find((p) => p.id === plan)?.name;
      const lo = dayStart(from), hi = dayEnd(to);
      const t = (o: Order) => Date.parse(o.created_at);
      const all = ((orders ?? []) as Order[]).filter((o) => (!planName || o.plan_name === planName) && (!user || o.user_id === user)
        && (!lo || t(o) >= Date.parse(lo)) && (!hi || t(o) < Date.parse(hi)));
      const by: Record<string, (a: Order, b: Order) => number> = {
        date_desc: (a, b) => b.created_at.localeCompare(a.created_at), date_asc: (a, b) => a.created_at.localeCompare(b.created_at),
        amount_desc: (a, b) => b.amount_paise - a.amount_paise, amount_asc: (a, b) => a.amount_paise - b.amount_paise,
        plan: (a, b) => a.plan_name.localeCompare(b.plan_name),
      };
      all.sort(by[sort]);
      total = all.length;
      const pg = pageParams(sp.per, sp.page, total);
      list = all.slice(pg.offset, pg.offset + pg.size);
    }
    const pg = pageParams(sp.per, sp.page, total);
    const pager = <Pager total={total} size={pg.size} page={pg.page} href={(patch) => urlWith(BASE, keep, patch)} />;
    const [{ data: events = [] }, shots] = await Promise.all([
      list.length ? sb.from('payment_order_events').select('order_id,old_status,new_status,created_at,note')
        .in('order_id', list.map((o) => o.id)).order('created_at') : Promise.resolve({ data: [] as OrderEvent[] }),
      Promise.all(list.filter((o) => o.proof_screenshot_key).map(async (o) => {
        const { data } = await sb.storage.from('payment-proofs').createSignedUrl(o.proof_screenshot_key!, 600);
        return [o.id, data?.signedUrl] as const;
      })),
    ]);
    const shotUrl = new Map(shots);
    const eventsFor = (id: string) => ((events ?? []) as OrderEvent[]).filter((e) => e.order_id === id);
    const open = (st: string) => ['pending', 'submitted', 'review', 'failed', 'expired'].includes(st);
    const hidden = (o: Order) => (<><input type="hidden" name="id" value={o.id} /><input type="hidden" name="f" value={f} /><input type="hidden" name="back" value={back} /></>);

    body = (
      <>
        <SegmentTabs className="mb-3" items={filters.map((x) => ({ href: urlWith(BASE, { ...keep, f: x.value, page: undefined }),
          label: waitingOn[x.value] ? `${x.label} (${waitingOn[x.value]})` : x.label, active: x.value === f }))} />
        <DatePresets className="mb-3" from={from} to={to} href={(a, b) => urlWith(BASE, { ...keep, from: a, to: b, page: undefined })} />
        <form className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
          <input type="hidden" name="f" value={f} />
          {sp.per && <input type="hidden" name="per" value={sp.per} />}
          {user && <input type="hidden" name="user" value={user} />}
          <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
            Plan
            <Select name="plan" defaultValue={plan ?? ''} className="w-48">
              <option value="">All plans</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name} (₹{p.price_inr})</option>)}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
            Sort by
            <Select name="sort" defaultValue={sort} className="w-44">
              {sorts.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
          </label>
          <DateInputs from={from} to={to} />
          <div className="flex items-center gap-3">
            <button type="submit" className={btn()}>Apply</button>
            <Link href={BASE} className="text-sm font-medium text-gray-500 hover:text-gray-800 max-md:inline-flex max-md:min-h-10 max-md:items-center max-md:px-2">Reset</Link>
          </div>
        </form>
        {user && (
          <p className="mb-3 text-sm">
            Showing orders of <b>{list[0]?.email ?? 'this user'}</b> ·{' '}
            <Link href={urlWith(BASE, { ...keep, user: undefined })} className="text-brand-700 underline">show everyone</Link>
          </p>
        )}
        {fallbackNote && <Note>Filters and pages apply to the latest 300 orders in this tab until the database update is deployed.</Note>}
        {loadError && <Note>Could not load orders: {loadError}</Note>}
        <div className="mb-4 grid grid-cols-3 gap-3">
          {[
            ['Orders', String(totals?.orders ?? total)],
            ['Successful', String(totals?.successful ?? 0)],
            ['Received', `₹${rupees(Number(totals?.received_paise ?? 0))}`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
              <p className="text-xs font-medium text-gray-500">{label}</p>
              <p className="mt-0.5 text-xl font-semibold tabular-nums text-gray-900">{value}</p>
            </div>
          ))}
        </div>
        <p className="-mt-2 mb-4 text-xs text-gray-500">
          {byPaidDate ? 'Dates are when the payment was received.' : 'Dates are when the order was made.'}
          {Number(totals?.test_orders ?? 0) > 0 && (
            <> {totals!.test_orders} admin test payment{totals!.test_orders === 1 ? ' is' : 's are'} not counted in these totals.</>
          )}
        </p>
        {list.length === 0 ? (
          <Empty>{f === 'review' ? 'No orders to verify. New payments with a UTR or a UPI answer show up here.' : 'No orders.'}</Empty>
        ) : (
          <>
            {pager}
            <Table>
              <thead>
                <tr><Th>Order</Th><Th>User</Th><Th>Plan · amount</Th><Th>Status</Th><Th>UTR / UPI answer</Th><Th>Action</Th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {list.map((o) => {
                  const toCheck = ['review', 'submitted'].includes(o.status);
                  return (
                    <tr key={o.id} className={toCheck ? 'bg-amber-50/60' : ''}>
                      <Td main>
                        <p className="font-mono text-xs font-semibold" title={`Order id ${o.id}`}>{o.reference}</p>
                        <p className="mt-0.5 whitespace-nowrap text-[11px] text-gray-500">{formatDate(o.created_at)}</p>
                      </Td>
                      <Td label="User">
                        <p className="text-xs text-gray-500">{o.email ?? 'Deleted user'}</p>
                        {!!o.user_purchases && o.user_purchases > 1 && (
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <Link href={urlWith(BASE, {}, { view: 'buyers', q: o.email ?? undefined, min: '1' })}>
                              <Badge tone="purple">Repeat · {o.user_purchases} purchases</Badge>
                            </Link>
                          </div>
                        )}
                      </Td>
                      <Td side>
                        <p className="whitespace-nowrap font-semibold tabular-nums">₹{rupees(o.amount_paise)}</p>
                        <p className="text-xs text-gray-500">{o.plan_name}</p>
                      </Td>
                      <Td label="Status">
                        <OrderStatus status={o.status} />
                        {o.bank_verified && <span className="ml-1"><Badge tone="green">Bank ✓</Badge></span>}
                        {o.admin_note && <p className="mt-1 max-w-48 text-xs text-gray-500">{o.admin_note}</p>}
                      </Td>
                      <Td label="UTR / UPI">
                        <p className="font-mono text-xs">{o.utr ?? o.txn_id ?? '—'}</p>
                        {o.utr && o.utr_source && <p className="text-xs text-gray-500">{SOURCE[o.utr_source] ?? o.utr_source}</p>}
                        {o.upi_id_used && <p className="text-xs text-gray-400">to {o.upi_id_used}</p>}
                        {shotUrl.get(o.id) && <a href={shotUrl.get(o.id)} target="_blank" rel="noopener noreferrer" className="block text-xs font-medium text-brand-700 underline">Payment screenshot</a>}
                        {o.raw_response || eventsFor(o.id).length ? (
                          <details>
                            <summary className="text-xs font-medium text-brand-700">Show UPI answer</summary>
                            {o.raw_response && <code className="mt-1 block max-w-64 break-all text-[11px] text-gray-700">{o.raw_response}</code>}
                            <ul className="mt-1 space-y-0.5 text-[11px] text-gray-500">{eventsFor(o.id).map((e, i) => (
                              <li key={i}>{formatDate(e.created_at)}: {e.old_status ?? 'new'} → <b>{e.new_status}</b>{e.note ? ` (${e.note})` : ''}</li>))}</ul>
                          </details>
                        ) : <span className="text-[11px] text-gray-400">UPI answer: none yet</span>}
                      </Td>
                      <Td actions>
                        {o.status === 'paid' ? (
                          <>
                            {!o.bank_verified && (
                              <form action={orderAction} className="max-md:w-full">{hidden(o)}
                                <Submit name="op" value="bank" className={btn('secondary', 'mb-1 text-xs max-md:w-full')}>Bank verified</Submit>
                              </form>
                            )}
                            <details className="group relative max-md:w-full">
                              <summary className="inline-flex list-none items-center rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 [&::-webkit-details-marker]:hidden">Revoke…</summary>
                              <form action={orderAction} className="mt-2 flex w-56 flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 p-2 max-md:w-full">{hidden(o)}
                                <Input name="note" placeholder="Reason (optional)" aria-label="Revoke reason" />
                                <Submit name="op" value="revoke" className={btn('danger')} confirm={`Revoke ${o.reference}? The user's plan ends now.`}>Revoke</Submit>
                              </form>
                            </details>
                          </>
                        ) : open(o.status) ? (
                          <>
                            {toCheck || o.status === 'expired' ? (
                              <form action={orderAction} className="mb-1 flex flex-wrap gap-1 max-md:w-full">{hidden(o)}
                                {(o.utr || o.txn_id) && <Submit name="op" value="approve" className={btn('success', 'text-xs max-md:flex-1')}
                                  confirm={`Approve ${o.reference} (₹${rupees(o.amount_paise)}, UTR ${o.utr ?? o.txn_id})? Check it is in your bank first.`}>Approve</Submit>}
                              </form>
                            ) : null}
                            <details className="group relative mb-1 max-md:w-full">
                              <summary className="inline-flex list-none items-center whitespace-nowrap rounded-lg border border-green-200 bg-white px-3 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-50 [&::-webkit-details-marker]:hidden">Mark as paid…</summary>
                              <form action={orderAction} className="mt-2 flex w-56 flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 p-2 max-md:w-full">{hidden(o)}
                                <Input name="utr" required pattern="[0-9]{12}" placeholder="Bank UTR (12 digits)" aria-label="Bank UTR" />
                                <Input name="amount" required inputMode="decimal" placeholder={`Amount received (₹${rupees(o.amount_paise)})`} aria-label="Amount received" />
                                <Submit name="op" value="mark_paid" className={btn('success')} confirm={`Mark ${o.reference} as paid? Only if the UTR and amount are in your bank.`}>Mark as paid</Submit>
                              </form>
                            </details>
                            <details className="group relative max-md:w-full">
                              <summary className="inline-flex list-none items-center rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 [&::-webkit-details-marker]:hidden">Reject…</summary>
                              <form action={orderAction} className="mt-2 flex w-56 flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 p-2 max-md:w-full">{hidden(o)}
                                <Input name="note" placeholder="Reason (optional)" aria-label="Reject reason" />
                                <Submit name="op" value="reject" className={btn('danger')} confirm={`Reject ${o.reference}?`}>Reject</Submit>
                              </form>
                            </details>
                          </>
                        ) : null}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            {pager}
          </>
        )}
      </>
    );
  }

  const smsUrl = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/bank-sms`;
  const bank = (credits ?? []) as Credit[];

  return (
    <>
      <PageHeader title="Payments" subtitle="UPI orders from the app. Check every success against your bank statement." />
      <details className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <summary className="font-semibold">How to read this page</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {ps?.activation_mode === 'instant' ? (<>
            <li><b>Success (from the UPI app)</b>: the buyer&apos;s UPI app said SUCCESS for that exact order and the plan turned on
              <b> instantly</b> (at most 3 per buyer per day; more go to <b>To verify</b>). This answer comes from the buyer&apos;s phone and
              <b> can be forged</b>. Find it in your bank and tick <b>Bank verified</b>; use <b>Revoke</b> if it isn&apos;t there.</li>
          </>) : (
            <li>The buyer&apos;s UPI app answer is only a hint: no plan is turned on from the phone. Orders with a UPI answer or a 12-digit UTR
              typed by the buyer (plus an optional screenshot) are under <b>To verify</b>.</li>
          )}
          <li><b>To verify</b>: find the credit in your bank (same amount and UTR), then <b>Approve</b>. Not there: <b>Reject</b>.</li>
          <li><b>Pending</b>: no reliable answer yet. If the money is in your bank, use <b>Mark as paid</b> with the bank UTR.</li>
          <li>Unpaid orders expire after 30 minutes. A buyer can still send proof for 24 hours.</li>
        </ul>
      </details>

      {tabs}
      {body}

      <div className="mt-8 max-w-2xl">
        <Card>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Bank SMS auto-verify</h2>
            {bank.length ? <Badge tone="green">On</Badge> : <Badge>No SMS yet</Badge>}
          </div>
          <p className="mb-3 text-sm text-gray-600">
            When your bank texts a UPI credit, an SMS-forwarder app on that phone sends it here. A plan turns on automatically only when
            the bank&apos;s amount and UTR match an order (or the amount matches exactly one open order). Anything unclear stays under <b>To verify</b>.
          </p>
          <p className="mb-3 break-all rounded-lg bg-gray-50 p-2 font-mono text-xs">{smsUrl}?key=YOUR_BANK_SMS_KEY</p>
          <p className="mb-3 text-xs text-gray-500">Last SMS: {formatDate(bank[0]?.received_at)}</p>
          {bank.length > 0 && (
            <Table>
              <thead><tr><Th>Received</Th><Th>Amount</Th><Th>UTR</Th><Th>Matched order</Th><Th>Result</Th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {bank.map((c) => (
                  <tr key={c.id}>
                    <Td main className="whitespace-nowrap text-xs">{formatDate(c.received_at)}</Td>
                    <Td side className="whitespace-nowrap font-semibold tabular-nums">₹{rupees(c.amount_paise)}</Td>
                    <Td label="UTR" className="font-mono text-xs">{c.utr ?? '—'}</Td>
                    <Td label="Matched order" className="font-mono text-xs">{c.reference ?? '—'}{c.order_status && <span className="ml-1"><OrderStatus status={c.order_status} /></span>}</Td>
                    <Td label="Result" className="text-xs">{c.note}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <details className="mt-4 text-sm text-gray-600">
            <summary className="font-medium text-gray-900">One-time setup</summary>
            <p className="mt-2">See docs/payments.md › Automatic verification.</p>
          </details>
        </Card>
      </div>
    </>
  );
}
