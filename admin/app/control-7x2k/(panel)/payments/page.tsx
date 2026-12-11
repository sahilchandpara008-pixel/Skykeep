import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { Submit } from '@/components/ui';
import { count, dateTime, paise, rupees } from '@/lib/format';
import { dayEnd, dayStart, isDate } from '@/lib/dates';
import { isMissing } from '@/lib/rpc';
import { DateFields, DatePresets, Note, Pager, pageParams, urlWith } from '@/components/report';
import { Badge, Card, CardHeader, Empty, FilterBar, FilterField, PageHeader, RowCard, RowField, SectionTitle, SegmentTabs, Stat, Table, sentence, type Tone } from '@/components/admin';
import { clearUpi, orderAction, savePaymentMode, saveUpi } from './actions';
import { BASE, BuyersView, FunnelView, PlansView, type SP } from './views';

const VIEWS = [['orders', 'Orders'], ['funnel', 'Payment success'], ['plans', 'Plan summary'], ['buyers', 'Customers & repeat buyers']] as const;
const SORTS = [['date_desc', 'Date: newest first'], ['date_asc', 'Date: oldest first'], ['amount_desc', 'Price: high to low'],
  ['amount_asc', 'Price: low to high'], ['plan', 'Plan']] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FILTERS = [['review', 'To verify'], ['all', 'All'], ['verify_today', 'Paid today — bank not ticked'],
  ['pending', 'Waiting for payment'], ['expired', 'Expired'], ['paid', 'Paid'], ['failed', 'Failed'], ['cancelled', 'Cancelled'],
  ['rejected', 'Rejected'], ['revoked', 'Revoked']];

type Order = { id: string; created_at: string; email: string | null; plan_name: string; amount_paise: number; reference: string;
  txn_id: string | null; utr: string | null; utr_source: string | null; upi_id_used: string | null; status: string; raw_response: string | null;
  bank_verified: boolean; paid_at: string | null; admin_note: string | null; expires_at: string | null;
  proof_screenshot_key: string | null; proof_submitted_at: string | null;
  user_id?: string | null; plan_id?: string | null; user_purchases?: number | null; total_count?: number | null };
type OrderEvent = { order_id: string; old_status: string | null; new_status: string; created_at: string; note: string | null };

const SOURCE: Record<string, string> = { upi_app: 'from UPI app', buyer: 'typed by buyer', admin: 'entered by you', provider: 'bank webhook' };

const STATUS_TONE: Record<string, Tone> = { paid: 'green', review: 'amber', submitted: 'amber', pending: 'gray', failed: 'red',
  expired: 'gray', rejected: 'red', revoked: 'red', cancelled: 'gray' };

export default async function Payments({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin(true);
  const sp = await searchParams;
  const view = VIEWS.some(([k]) => k === sp.view) ? sp.view! : 'orders';
  const sb = await supabaseServer();
  const tabs = (
    <SegmentTabs className="mb-5" label="Views" items={VIEWS.map(([k, l]) => ({ href: k === 'orders' ? BASE : `${BASE}?view=${k}`, label: l, active: k === view }))} />
  );
  const header = <PageHeader title="Payments" subtitle="UPI orders from the app. Check every success against your bank statement." />;
  if (view !== 'orders') {
    const { data: sales } = await sb.rpc('admin_sales');
    return (
      <>
        {header}
        {tabs}
        {view === 'funnel' && <FunnelView sb={sb} sp={sp} />}
        {view === 'plans' && <PlansView sb={sb} sp={sp} fallback={sales?.per_plan ?? []} />}
        {view === 'buyers' && <BuyersView sb={sb} sp={sp} fallback={sales?.repeat_buyers ?? []} />}
      </>
    );
  }

  const f = sp.f ?? 'review';
  const plan = sp.plan && UUID.test(sp.plan) ? sp.plan : undefined;
  const user = sp.user && UUID.test(sp.user) ? sp.user : undefined;
  const sort = SORTS.some(([k]) => k === sp.sort) ? sp.sort! : 'date_desc';
  const from = isDate(sp.from) ? sp.from : undefined;
  const to = isDate(sp.to) ? sp.to : undefined;
  const keep: Record<string, string | undefined> = { f, plan, user, sort: sort === 'date_desc' ? undefined : sort, from, to, per: sp.per };
  const back = urlWith(BASE, { ...keep, page: sp.page });
  const filter = { p_status: f, p_plan: plan ?? null, p_user: user ?? null, p_from: dayStart(from), p_to: dayEnd(to) };
  const pgReq = pageParams(sp.per, sp.page);

  const [{ data: ps }, paged, totalsRes, { data: sales }, { data: audit = [] }, { data: stats }, { data: credits = [] }, { data: planRows }] = await Promise.all([
    sb.from('payment_settings').select('*').single(),
    sb.rpc('admin_payment_orders_page', { ...filter, p_sort: sort, p_limit: pgReq.size, p_offset: pgReq.offset }),
    sb.rpc('admin_payment_orders_totals', filter),
    sb.rpc('admin_sales'),
    sb.from('settings_audit').select('*').order('changed_at', { ascending: false }).limit(50),
    sb.rpc('admin_stats'),
    sb.rpc('admin_bank_credits', { p_limit: 20 }),
    sb.from('plans').select('id,name,price_inr').order('position'),
  ]);
  const plans = (planRows ?? []) as { id: string; name: string; price_inr: number }[];
  let list: Order[];
  let total: number;
  let totals = (totalsRes.data ?? null) as { orders?: number; successful?: number; received_paise?: number } | null;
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
  const smsUrl = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/bank-sms`;
  const live = !!(ps?.enabled && ps?.upi_id && ps?.payee_name);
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
  const toCheck = (o: Order) => ['review', 'submitted'].includes(o.status);

  // One order's buttons, built once for the table (desktop) and the card (phones) so both send exactly the same form.
  const orderForm = (o: Order, phone = false) => {
    const wide = phone ? ' flex-1' : '';
    return (
      <form action={orderAction} className={phone ? 'flex flex-wrap gap-2' : 'flex flex-wrap items-start gap-1'}>
        <input type="hidden" name="id" value={o.id} /><input type="hidden" name="f" value={f} /><input type="hidden" name="back" value={back} />
        {open(o.status) && <>
          {['review', 'submitted', 'expired'].includes(o.status) && (o.utr || o.txn_id) && <Submit name="op" value="approve" className={`btn-success${wide}`} confirm={`Approve ${o.reference} (${paise(o.amount_paise)}, UTR ${o.utr ?? o.txn_id})? Check it is in your bank first.`}>Approve</Submit>}
          <Submit name="op" value="reject" className={`btn-danger${wide}`} confirm={`Reject ${o.reference}?`}>Reject</Submit>
          <details className="w-full">
            <summary className={`inline-flex cursor-pointer list-none items-center whitespace-nowrap rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 [&::-webkit-details-marker]:hidden${phone ? ' min-h-10 w-full justify-center' : ''}`}>Mark as paid…</summary>
            <div className={`mt-2 flex ${phone ? 'w-full' : 'w-56'} flex-col gap-2 rounded-lg border border-line bg-bg p-2`}>
              <input name="utr" className="input" placeholder="12-digit UTR" pattern="[0-9]{12}" aria-label="UTR" />
              <input name="amount" className="input" inputMode="decimal" placeholder={`₹ received (${o.amount_paise / 100})`} aria-label="Amount received" />
              <Submit name="op" value="mark_paid" className="btn-success" confirm={`Mark ${o.reference} as paid? Only if the UTR and amount are in your bank.`}>Mark paid</Submit>
            </div>
          </details>
        </>}
        {o.status === 'paid' && <>
          {!o.bank_verified && <Submit name="op" value="bank" className={`btn-ghost${wide}`}>Bank verified</Submit>}
          <Submit name="op" value="revoke" className={`btn-danger${wide}`} confirm={`Revoke ${o.reference}? The user's plan ends now.`}>Revoke</Submit>
        </>}
      </form>
    );
  };
  const orderDetails = (o: Order, phone = false) => (
    <details className={phone ? 'text-xs' : 'mt-1 text-xs'}><summary className={`cursor-pointer font-medium text-accent${phone ? ' py-2.5 text-sm' : ''}`}>Details</summary>
      {o.raw_response && <pre className={`${phone ? '' : 'max-w-xs '}whitespace-pre-wrap break-all`}>{o.raw_response}</pre>}{o.admin_note && <p>Note: {o.admin_note}</p>}
      <ul className="mt-1 space-y-0.5">{eventsFor(o.id).map((e, i) => (
        <li key={i}>{dateTime(e.created_at)}: {e.old_status ?? 'new'} → <b>{e.new_status}</b>{e.note ? ` (${e.note})` : ''}</li>))}</ul></details>
  );

  return (
    <>
      {header}
      <details className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <summary className="font-semibold max-md:-my-3 max-md:py-3">How payments are verified</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          {ps?.activation_mode === 'instant' ? (<>
            <li>The buyer pays in their UPI app. When the app answers <b>SUCCESS</b> for that exact order (right reference, a new transaction id/UTR),
              the plan turns on <b>instantly</b>. At most 3 instant activations per buyer per day; more go to <b>To verify</b>.</li>
            <li>Every instant activation appears under <b>Paid today — bank not ticked</b>. Find it in your bank → <b>Bank verified</b>. Not there → <b>Revoke</b>.</li>
          </>) : (<>
            <li>The buyer pays in their UPI app. The app&apos;s answer is only a hint — no plan is activated from the phone.</li>
            <li>Orders with a valid UPI answer, or a 12-digit UTR typed by the buyer (plus optional screenshot), appear under <b>To verify</b>.</li>
          </>)}
          <li>Find the credit in your bank (same amount + UTR) → <b>Approve</b>. Not there → <b>Reject</b>. No UTR yet → type it from your bank and <b>Mark paid</b>.</li>
          <li>Unpaid orders expire after 30 minutes. A buyer can still send proof for 24 hours.</li>
        </ol>
      </details>
      {tabs}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Revenue today" value={rupees(stats?.revenue_today)} icon="₹" tone="green" />
        <Stat label="Revenue this month" value={rupees(stats?.revenue_month)} icon="₹" tone="accent" />
        <Stat label="To verify today" value={count(stats?.verify_today)} icon="✓" tone="amber" href={urlWith(BASE, { f: 'verify_today' })} />
        <Stat label="In review" value={count(stats?.review_orders)} icon="⏳" tone="amber" href={urlWith(BASE, { f: 'review' })} />
      </div>

      <SegmentTabs className="mb-3" items={FILTERS.map(([k, l]) => ({ href: urlWith(BASE, { ...keep, f: k, page: undefined }), label: l, active: k === f }))} />
      <DatePresets className="mb-3" from={from} to={to} href={(a, b) => urlWith(BASE, { ...keep, from: a, to: b })} />
      <FilterBar reset={`${BASE}?f=${f}`}>
        <input type="hidden" name="f" value={f} />
        {user && <input type="hidden" name="user" value={user} />}
        {sp.per && <input type="hidden" name="per" value={sp.per} />}
        <FilterField label="Plan">
          <select name="plan" className="input w-48" defaultValue={plan ?? ''}><option value="">All plans</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name} ({rupees(p.price_inr)})</option>)}</select></FilterField>
        <FilterField label="Sort by">
          <select name="sort" className="input w-48" defaultValue={sort}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></FilterField>
        <DateFields from={from} to={to} />
      </FilterBar>
      {user && <p className="mb-3 text-sm">Showing the orders of <b>{list[0]?.email ?? 'this user'}</b> · <Link href={urlWith(BASE, { ...keep, user: undefined })} className="text-accent underline">show everyone</Link></p>}
      {fallbackNote && <Note>Filters and pages apply to the latest 300 orders in this tab until the database update is deployed.</Note>}
      {loadError && <Note>Could not load orders: {loadError}</Note>}
      {totals && (
        <div className="mb-4 flex flex-wrap divide-x divide-line overflow-hidden rounded-xl border border-line bg-white shadow-sm" aria-label="Totals for these filters">
          {[['Orders', count(totals.orders)], ['Successful', count(totals.successful)], ['Received', paise(totals.received_paise)]].map(([l, v]) => (
            <div key={l} className="min-w-0 flex-1 px-4 py-3"><p className="text-xs font-medium text-muted">{l}</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums text-ink sm:text-xl">{v}</p></div>))}
        </div>
      )}
      {!list.length ? <Empty icon="₹" title="No orders here">{f === 'review' ? 'Nothing is waiting to be checked. New payments with a UTR or a UPI answer show up here.' : 'Change the filter or the dates.'}</Empty> : (
        <>
          {pager}
          <Table className="min-w-[980px]" cards={list.map((o) => (
            <RowCard key={o.id} className={toCheck(o) ? 'border-amber-200 bg-amber-50/60' : ''}
              title={<span className="tabular-nums">{paise(o.amount_paise)} <span className="font-normal text-muted">· {o.plan_name}</span></span>}
              sub={<span className="break-all">{o.email ?? 'Deleted user'}</span>}
              aside={<div className="flex flex-col items-end gap-1"><Badge tone={STATUS_TONE[o.status] ?? 'gray'}>{sentence(o.status)}</Badge>{o.bank_verified && <Badge tone="green">Bank ✓</Badge>}</div>}
              badges={!!o.user_purchases && o.user_purchases > 1 ? <Link href={urlWith(BASE, { view: 'buyers', q: o.email ?? undefined })}><Badge tone="purple">Repeat · {o.user_purchases} purchases</Badge></Link> : undefined}
              actions={(open(o.status) || o.status === 'paid') ? orderForm(o, true) : undefined}>
              <RowField label="Order"><span className="font-mono text-xs font-semibold">{o.reference}</span></RowField>
              <RowField label="Created"><span className="text-xs">{dateTime(o.created_at)}</span></RowField>
              {o.upi_id_used && <RowField label="Paid to"><span className="break-all text-xs">{o.upi_id_used}</span></RowField>}
              <RowField label="UTR"><span className="break-all font-mono text-xs">{o.utr ?? o.txn_id ?? '—'}</span>
                {o.utr && o.utr_source && <span className="block text-xs text-muted">{SOURCE[o.utr_source] ?? o.utr_source}</span>}</RowField>
              {shotUrl.get(o.id) && <RowField label="Proof"><a href={shotUrl.get(o.id)} target="_blank" rel="noopener noreferrer" className="inline-block py-1 text-sm text-accent underline">Screenshot</a></RowField>}
              {(o.raw_response || o.admin_note || eventsFor(o.id).length > 0) && <div>{orderDetails(o, true)}</div>}
            </RowCard>
          ))}>
            <thead><tr><th>Order</th><th>User</th><th className="text-right">Amount · plan</th><th>Status</th><th>UTR / proof</th><th>Action</th></tr></thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.id} className={['review', 'submitted'].includes(o.status) ? 'bg-amber-50/60' : ''}>
                  <td><p className="font-mono text-xs font-semibold">{o.reference}</p>
                    <p className="mt-0.5 whitespace-nowrap text-[11px] text-muted">{dateTime(o.created_at)}</p>
                    {o.upi_id_used && <p className="text-[11px] text-muted">to {o.upi_id_used}</p>}</td>
                  <td><p className="text-sm text-ink">{o.email ?? 'Deleted user'}</p>
                    {!!o.user_purchases && o.user_purchases > 1 && <Link href={urlWith(BASE, { view: 'buyers', q: o.email ?? undefined })} className="mt-1 inline-block"><Badge tone="purple">Repeat · {o.user_purchases} purchases</Badge></Link>}</td>
                  <td className="text-right"><p className="whitespace-nowrap font-semibold tabular-nums text-ink">{paise(o.amount_paise)}</p><p className="text-xs text-muted">{o.plan_name}</p></td>
                  <td><div className="flex flex-wrap gap-1"><Badge tone={STATUS_TONE[o.status] ?? 'gray'}>{sentence(o.status)}</Badge>{o.bank_verified && <Badge tone="green">Bank ✓</Badge>}</div>
                    {orderDetails(o)}</td>
                  <td className="text-xs"><span className="font-mono">{o.utr ?? o.txn_id ?? '—'}</span>
                    {o.utr && o.utr_source && <span className="block text-muted">{SOURCE[o.utr_source] ?? o.utr_source}</span>}
                    {shotUrl.get(o.id) && <a href={shotUrl.get(o.id)} target="_blank" rel="noopener noreferrer" className="block text-accent underline">Screenshot</a>}</td>
                  <td className="min-w-48">
                    {orderForm(o)}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
          {pager}
        </>
      )}

      <SectionTitle className="mb-4 mt-10" description="Where payments go, how plans turn on, and automatic checks from your bank's SMS.">Settings</SectionTitle>
      <div className="mb-6 grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="UPI settings" action={<Badge tone={live ? 'green' : 'red'}>{live ? 'Payments live' : 'Payments off'}</Badge>}
            description={<>Paid to <b className="text-ink">{ps?.upi_id || 'no UPI ID'}</b> · {ps?.payee_name ?? 'no payee name'}</>} />
          <form action={saveUpi} className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="upi">UPI ID (name@bank)</label>
              <input id="upi" name="upi_id" className="input" required pattern="[A-Za-z0-9._\-]{2,255}@[A-Za-z][A-Za-z0-9]{1,63}" defaultValue={ps?.upi_id ?? ''} /></div>
            <div><label className="label" htmlFor="payee">Payee name (exactly as your bank shows it)</label>
              <input id="payee" name="payee_name" className="input" required maxLength={100} defaultValue={ps?.payee_name ?? ''} /></div>
            <div className="sm:col-span-2"><Submit confirm="New payments will go to the UPI ID you entered. Pending orders for the old UPI ID will be cancelled. Continue?">Save UPI</Submit></div>
          </form>
          <form action={clearUpi} className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            <p className="text-xs text-muted">Clearing the UPI ID turns payments off in every app.</p>
            <Submit className="btn-ghost text-red-700" confirm="Clear the UPI ID? Payments will turn OFF in the app immediately.">Clear UPI ID</Submit></form>
        </Card>
        <Card>
          <CardHeader title="Payments and activation"
            description="Turn payments off to hide buying in every app. Instant activation turns the plan on as soon as the UPI app says SUCCESS (check those in your bank the same day)." />
          <form action={savePaymentMode} className="space-y-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={ps?.enabled} /> Payments enabled</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="instant" defaultChecked={ps?.activation_mode === 'instant'} /> Activate instantly when the UPI app says SUCCESS</label>
            <Submit>Save</Submit>
          </form>
        </Card>
      </div>

      <Card className="mb-6">
        <CardHeader title="Bank SMS auto-verify" className="mb-3"
          action={<Badge tone={credits?.length ? 'green' : 'gray'}>{credits?.length ? `Last SMS ${dateTime(credits[0].received_at)}` : 'No bank SMS received yet'}</Badge>}
          description={<>When your bank texts a UPI credit, an SMS-forwarder app on that phone sends it here. A plan turns on automatically only when the
            bank&apos;s amount and UTR match an order (or the amount matches exactly one open order). Anything unclear stays under <b className="text-ink">To verify</b>.</>} />
        <p className="mb-3 break-all rounded-lg bg-bg p-2 font-mono text-xs">{smsUrl}?key=YOUR_BANK_SMS_KEY</p>
        {!credits?.length ? <Empty icon="✉" title="No bank SMS yet">Set it up with docs/payments.md › Automatic verification.</Empty> : (
          <Table cards={credits.map((c: { id: number; received_at: string; amount_paise: number; utr: string | null; reference: string | null; order_status: string | null; note: string | null }) => (
            <RowCard key={c.id} title={<span className="tabular-nums">{paise(c.amount_paise)}</span>} sub={dateTime(c.received_at)}
              aside={c.order_status ? <Badge tone={STATUS_TONE[c.order_status] ?? 'gray'}>{sentence(c.order_status)}</Badge> : undefined}>
              <RowField label="UTR"><span className="break-all font-mono text-xs">{c.utr ?? '—'}</span></RowField>
              <RowField label="Matched order"><span className="font-mono text-xs">{c.reference ?? '—'}</span></RowField>
              {c.note && <RowField label="Result"><span className="text-xs">{c.note}</span></RowField>}
            </RowCard>
          ))}>
            <thead><tr><th>Received</th><th className="text-right">Amount</th><th>UTR</th><th>Matched order</th><th>Result</th></tr></thead>
            <tbody>
              {credits.map((c: { id: number; received_at: string; amount_paise: number; utr: string | null; reference: string | null; order_status: string | null; note: string | null }) => (
                <tr key={c.id}>
                  <td className="whitespace-nowrap text-xs">{dateTime(c.received_at)}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">{paise(c.amount_paise)}</td>
                  <td className="font-mono text-xs">{c.utr ?? '—'}</td>
                  <td className="font-mono text-xs">{c.reference ?? '—'}{c.order_status && <span className="ml-1"><Badge tone={STATUS_TONE[c.order_status] ?? 'gray'}>{sentence(c.order_status)}</Badge></span>}</td>
                  <td className="text-xs">{c.note}</td>
                </tr>))}
            </tbody>
          </Table>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <section>
          <SectionTitle description="All time">Sales per plan</SectionTitle>
          <Table><thead><tr><th>Plan</th><th className="text-right">Paid orders</th><th className="text-right">Revenue</th></tr></thead>
            <tbody>{(sales?.per_plan ?? []).map((r: { name: string; orders: number; revenue: number }) => (
              <tr key={r.name}><td>{r.name}</td><td className="text-right tabular-nums">{count(r.orders)}</td><td className="text-right tabular-nums">{rupees(r.revenue)}</td></tr>))}
              {!sales?.per_plan?.length && <tr><td colSpan={3} className="text-muted">None yet.</td></tr>}</tbody></Table>
        </section>
        <section>
          <SectionTitle description="People who paid more than once">Repeat buyers</SectionTitle>
          <Table><thead><tr><th>User</th><th className="text-right">Orders</th><th className="text-right">Total</th></tr></thead>
            <tbody>{(sales?.repeat_buyers ?? []).map((r: { email: string; orders: number; total: number }) => (
              <tr key={r.email}><td className="break-all text-xs">{r.email}</td><td className="text-right tabular-nums">{r.orders}</td><td className="text-right tabular-nums">{rupees(r.total)}</td></tr>))}
              {!sales?.repeat_buyers?.length && <tr><td colSpan={3} className="text-muted">None yet.</td></tr>}</tbody></Table>
        </section>
      </div>

      <section className="mt-6">
        <SectionTitle description="Changes to payment and plan settings, newest first.">Change history</SectionTitle>
        {!audit?.length ? <Empty icon="↺">No changes yet.</Empty> : (
          <Table cards={audit.map((a) => (
            <RowCard key={a.id} title={a.field} sub={<>{a.table_name} {a.row_ref && a.row_ref !== 'true' ? `(${a.row_ref})` : ''} · {dateTime(a.changed_at)}</>}>
              <RowField label="Old"><span className="break-all text-xs">{a.old_value ?? '∅'}</span></RowField>
              <RowField label="New"><b className="break-all text-xs">{a.new_value ?? '∅'}</b></RowField>
            </RowCard>
          ))}><thead><tr><th>When</th><th>What</th><th>Field</th><th>Old → New</th></tr></thead>
            <tbody>{audit.map((a) => (
              <tr key={a.id}><td className="whitespace-nowrap text-xs">{dateTime(a.changed_at)}</td><td className="text-xs">{a.table_name} {a.row_ref && a.row_ref !== 'true' ? `(${a.row_ref})` : ''}</td>
                <td className="text-xs">{a.field}</td><td className="break-all text-xs">{a.old_value ?? '∅'} → <b>{a.new_value ?? '∅'}</b></td></tr>))}</tbody></Table>
        )}
      </section>
    </>
  );
}
