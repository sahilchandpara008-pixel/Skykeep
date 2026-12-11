import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str, num, bool } from '@/lib/action';
import { Submit } from '@/components/ui';
import { count, planLength, rupees } from '@/lib/format';
import { PlanCard, PlanHeader } from './plan-card';
import { Badge, Card, CardHeader, PageHeader, SectionTitle } from '@/components/admin';
import { clearUpi, saveUpi } from '../payments/actions';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';

async function saveMode(f: FormData) {
  'use server';
  await requireAdmin(true);
  const patch: Record<string, unknown> = {};
  if (f.has('free_mode')) patch.free_mode = f.getAll('free_mode').includes('on');
  if (f.has('free_plans_for')) patch.free_plans_for = str(f, 'free_plans_for');
  if (f.has('plans_visible_for')) patch.plans_visible_for = str(f, 'plans_visible_for');
  await run('/control-7x2k/plans', 'Saved — the app updates live', async () => (await supabaseServer()).from('app_mode').update(patch).eq('id', true));
}

async function savePlan(f: FormData) {
  'use server';
  await requireAdmin(true);
  const id = str(f, 'id');
  const n = num(f, 'duration');
  const hours = str(f, 'duration_unit') === 'hours';
  const row = {
    name: str(f, 'name'), price_inr: num(f, 'price_inr'),
    duration_hours: hours ? n : null, duration_days: hours ? Math.max(1, Math.ceil(n / 24)) : n,
    perks: str(f, 'perks').split('\n').map((p) => p.trim()).filter(Boolean), badge: str(f, 'badge') || null,
    position: num(f, 'position'), active: bool(f, 'active'), free_eligible: bool(f, 'free_eligible'),
  };
  await run('/control-7x2k/plans', id ? 'Plan saved' : 'Plan added', async () => {
    const sb = await supabaseServer();
    return id ? sb.from('plans').update(row).eq('id', id) : sb.from('plans').insert({ ...row, code: str(f, 'code').toLowerCase() });
  });
}

/** One plan is "Recommended": the app pre-selects it and shows MOST POPULAR (Flixvault's admin_set_recommended_plan). */
async function saveRecommended(f: FormData) {
  'use server';
  await requireAdmin(true);
  const id = str(f, 'plan_id');
  await run('/control-7x2k/plans', id ? 'Recommended plan saved — the app updates live' : 'No plan is recommended now', async () => {
    const r = await (await supabaseServer()).rpc('admin_set_recommended_plan', { p_plan_id: id || null });
    return isMissing(r.error) ? { error: { message: MISSING_NOTE } } : r;
  });
}

const GROUPS = [['none', 'Off'], ['organic', 'Organic'], ['ads', 'Ads'], ['everyone', 'Everyone']];
const VIS = [['everyone', 'Everyone'], ['ads', 'Ads only'], ['organic', 'Organic only'], ['none', 'Nobody']];

export default async function Plans() {
  await requireAdmin(true);
  const sb = await supabaseServer();
  const [{ data: mode }, { data: plans = [] }, { data: sales }, { count: claims }, { data: ps }] = await Promise.all([
    sb.from('app_mode').select('*').single(),
    sb.from('plans').select('*').order('position'),
    sb.rpc('admin_sales'),
    sb.from('free_plan_claims').select('*', { count: 'exact', head: true }),
    sb.from('payment_settings').select('enabled,upi_id,payee_name').single(),
  ]);
  const live = !!(ps?.enabled && ps?.upi_id && ps?.payee_name);
  const hasRecommended = !plans?.length || plans.some((p) => 'recommended' in p);
  const recommended = (plans ?? []).find((p) => p.recommended);
  const pc = (sales?.plan_counts ?? {}) as Record<string, { subscribers: number; orders: number }>;

  const shown = (plans ?? []).filter((p) => p.active && p.duration_days > 0);
  const bestId = shown.length > 2 ? [...shown].sort((a, b) => a.price_inr / a.duration_days - b.price_inr / b.duration_days)[0].id : undefined;
  const modeCard = 'mb-5 min-w-0 rounded-2xl border border-line bg-white p-5 shadow-sm';

  return (
    <>
      <PageHeader title="Plans" subtitle="Prices and perks shown on the app's Premium page. Users pay by UPI; the app updates live." />

      <section className="mb-5 min-w-0 overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <div>
            <h2 className="text-base font-semibold text-ink">Plans</h2>
            <p className="text-sm text-muted">Edit a row and press Save. Price and length changes apply to new orders only.</p>
          </div>
          <span className="badge bg-slate-100 text-slate-700">{(plans ?? []).filter((p) => p.active).length} of {plans?.length ?? 0} shown in the app</span>
        </div>
        <PlanHeader />
        <div className="divide-y divide-line">
          {(plans ?? []).map((p) => (
            <PlanCard key={p.id} plan={p} action={savePlan} freeOn={mode?.free_plans_for !== 'none'} best={p.id === bestId}
              stats={pc[p.id] ?? { subscribers: 0, orders: 0 }} durationHint={planLength(p)} />
          ))}
          {!plans?.length && <p className="px-5 py-6 text-sm text-muted">No plans yet. Add the first one below.</p>}
        </div>
        <details className="border-t border-line">
          <summary className="cursor-pointer list-none px-5 py-3 text-sm font-medium text-accent hover:bg-slate-50 [&::-webkit-details-marker]:hidden">+ Add plan</summary>
          <form action={savePlan} className="space-y-3 border-t border-line px-5 py-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label className="label" htmlFor="n-code">Code (permanent)</label><input id="n-code" name="code" className="input" required pattern="[a-z0-9_\-]{2,40}" placeholder="monthly" /></div>
              <div><label className="label" htmlFor="n-name">Name</label><input id="n-name" name="name" className="input" required /></div>
              <div><label className="label" htmlFor="n-price">Price ₹</label><input id="n-price" name="price_inr" type="number" min={1} step={1} className="input" required /></div>
              <div><label className="label" htmlFor="n-days">Duration</label>
                <div className="flex gap-1"><input id="n-days" name="duration" type="number" min={1} max={8784} className="input" required defaultValue={30} />
                  <select name="duration_unit" aria-label="Duration unit" className="input w-28 shrink-0" defaultValue="days"><option value="days">days</option><option value="hours">hours</option></select></div></div>
              <div><label className="label" htmlFor="n-badge">Badge</label><input id="n-badge" name="badge" className="input" placeholder="Best value" /></div>
              <div><label className="label" htmlFor="n-pos">Order</label><input id="n-pos" name="position" type="number" className="input" defaultValue={(plans?.length ?? 0) + 1} /></div>
            </div>
            <div><label className="label" htmlFor="n-perks">Perks (one per line)</label><textarea id="n-perks" name="perks" rows={3} className="input" defaultValue={'2 TB cloud storage\nFull videos\nDownloads'} /></div>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked /> Show in app</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="free_eligible" /> Free when free plans are on</label>
            </div>
            <div className="border-t border-line pt-4"><Submit>Add plan</Submit></div>
          </form>
        </details>
      </section>

      <Card className="mb-8">
        <form action={saveRecommended} className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-80">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-ink">Recommended plan</h2>
              <span className="badge bg-accent text-white">MOST POPULAR</span>
            </div>
            <p className="mt-1 text-sm leading-6 text-muted">The app pre-selects this plan and marks it MOST POPULAR. None = the first plan is selected.</p>
            {!hasRecommended && <p className="mt-1 text-xs text-amber-800">{MISSING_NOTE}</p>}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted">Plan
              <select name="plan_id" className="input w-full sm:w-56" defaultValue={recommended?.id ?? ''}>
                <option value="">None (first plan is selected)</option>
                {(plans ?? []).filter((p) => p.active || p.id === recommended?.id).map((p) => <option key={p.id} value={p.id}>{p.name} ({rupees(p.price_inr)})</option>)}
              </select></label>
            <Submit>Save</Submit>
          </div>
        </form>
      </Card>

      <SectionTitle description="Who can see and buy plans, and where payments go. Every app updates as soon as you save.">Selling settings</SectionTitle>

      <form action={saveMode} className={`${modeCard} flex flex-wrap items-center gap-x-4 gap-y-3`}>
        <div className="min-w-0 flex-1 basis-72">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-ink">Free mode</h2>
            <Badge tone={mode?.free_mode ? 'amber' : 'green'}>{mode?.free_mode ? 'On: plans hidden' : 'Off: plans on sale'}</Badge>
          </div>
          <p className="mt-1 text-sm leading-6 text-muted">On: no prices or payments anywhere; logged-in users get 15 GB; ads users get full access; organic users can request full access.</p>
        </div>
        <input type="hidden" name="free_mode" value="off" />
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" name="free_mode" defaultChecked={mode?.free_mode} /> Free mode on</label>
        <Submit confirm="Change free mode? Every app updates immediately.">Save</Submit>
      </form>

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <form action={saveMode} className="min-w-0 rounded-2xl border border-line bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-ink">Free plans</h2>
          <p className="mb-4 mt-1 text-sm leading-6 text-muted">Plans marked “Free when free plans are on” can be claimed once per promotion. {count(claims)} claimed so far.</p>
          <div className="mb-4 flex flex-wrap gap-x-4 gap-y-2">{GROUPS.map(([v, l]) => (
            <label key={v} className="flex items-center gap-1.5 text-sm"><input type="radio" name="free_plans_for" value={v} defaultChecked={mode?.free_plans_for === v} /> {l}</label>))}</div>
          <Submit>Save</Submit>
        </form>
        <form action={saveMode} className="min-w-0 rounded-2xl border border-line bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-ink">Show plans in app</h2>
          <p className="mb-4 mt-1 text-sm leading-6 text-muted">Hidden users see no crown, no prices and cannot buy. Existing subscribers still see their plan.</p>
          <div className="mb-4 flex flex-wrap gap-x-4 gap-y-2">{VIS.map(([v, l]) => (
            <label key={v} className="flex items-center gap-1.5 text-sm"><input type="radio" name="plans_visible_for" value={v} defaultChecked={mode?.plans_visible_for === v} /> {l}</label>))}</div>
          <Submit>Save</Submit>
        </form>
      </div>

      <Card id="upi-settings" className="mb-5">
        <CardHeader title="UPI settings" action={<Badge tone={live ? 'green' : 'red'}>{live ? 'Payments live' : 'Payments off'}</Badge>}
          description={<>Plan payments are paid to <b className="text-ink">{ps?.upi_id || 'no UPI ID'}</b> · {ps?.payee_name ?? 'no payee name'}. Payments on/off and instant activation are on the Payments page.</>} />
        <form action={saveUpi} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <input type="hidden" name="back" value="/control-7x2k/plans" />
          <div><label className="label" htmlFor="upi">UPI ID (name@bank)</label>
            <input id="upi" name="upi_id" className="input" required pattern="[A-Za-z0-9._\-]{2,255}@[A-Za-z][A-Za-z0-9]{1,63}" defaultValue={ps?.upi_id ?? ''} /></div>
          <div><label className="label" htmlFor="payee">Payee name (exactly as your bank shows it)</label>
            <input id="payee" name="payee_name" className="input" required maxLength={100} defaultValue={ps?.payee_name ?? ''} /></div>
          <Submit confirm="New payments will go to the UPI ID you entered. Pending orders for the old UPI ID will be cancelled. Continue?">Save UPI</Submit>
        </form>
        {ps?.upi_id && <form action={clearUpi} className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4"><input type="hidden" name="back" value="/control-7x2k/plans" />
          <p className="text-xs text-muted">Clearing the UPI ID turns payments off in every app.</p>
          <Submit className="btn-ghost text-red-700" confirm="Clear the UPI ID? Payments will turn OFF in the app immediately.">Clear UPI ID</Submit></form>}
      </Card>


    </>
  );
}
