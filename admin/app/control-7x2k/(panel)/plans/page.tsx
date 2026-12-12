import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str, num, bool } from '@/lib/action';
import { Submit } from '@/components/ui';
import { count } from '@/lib/format';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { btn, Card, Input, PageHeader, Select } from '@/components/fv';
import { clearUpi, saveUpiSettings } from '../payments/actions';
import { PlanHeader, PlanRow, UpiForm } from './plan-card';

// Flixvault's Plans page (free mode, UPI settings, recommended plan, the plans list), on SkyKeep's tables.
// SkyKeep-only: hour-long plans, badges, "+ Add plan", and Free plans / Show plans in app at the end.

const P = '/control-7x2k/plans';

async function saveMode(f: FormData) {
  'use server';
  await requireAdmin(true);
  const patch: Record<string, unknown> = {};
  if (f.has('free_mode')) patch.free_mode = f.getAll('free_mode').includes('on');
  if (f.has('free_plans_for')) patch.free_plans_for = str(f, 'free_plans_for');
  if (f.has('plans_visible_for')) patch.plans_visible_for = str(f, 'plans_visible_for');
  await run(P, 'Saved — the app updates live', async () => (await supabaseServer()).from('app_mode').update(patch).eq('id', true));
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
  await run(P, id ? 'Plan saved' : 'Plan added', async () => {
    const sb = await supabaseServer();
    return id ? sb.from('plans').update(row).eq('id', id) : sb.from('plans').insert({ ...row, code: str(f, 'code').toLowerCase() });
  });
}

/** One plan is "Recommended": the app pre-selects it and shows MOST POPULAR. */
async function saveRecommended(f: FormData) {
  'use server';
  await requireAdmin(true);
  const id = str(f, 'plan_id');
  await run(P, id ? 'Recommended plan saved. The app now opens with it selected.' : 'No recommended plan: the first plan is selected.', async () => {
    const r = await (await supabaseServer()).rpc('admin_set_recommended_plan', { p_plan_id: id || null });
    return isMissing(r.error) ? { error: { message: MISSING_NOTE } } : r;
  });
}

const GROUPS = [['none', 'Off'], ['organic', 'Organic'], ['ads', 'Ads'], ['everyone', 'Everyone']];
const VIS = [['everyone', 'Everyone'], ['ads', 'Ads only'], ['organic', 'Organic only'], ['none', 'Nobody']];

export default async function Plans() {
  await requireAdmin(true);
  const sb = await supabaseServer();
  const [{ data: mode }, { data: plans = [] }, { count: claims }, { data: upi }] = await Promise.all([
    sb.from('app_mode').select('*').single(),
    sb.from('plans').select('*').order('position'),
    sb.from('free_plan_claims').select('*', { count: 'exact', head: true }),
    sb.from('payment_settings').select('enabled,upi_id,payee_name,activation_mode').single(),
  ]);
  const list = plans ?? [];
  const freeMode = !!mode?.free_mode;
  const recommended = list.find((p) => p.recommended);
  // Same rule as the app: lowest price per day among plans shown (3 or more).
  const shown = list.filter((p) => p.active && p.duration_days > 0);
  const bestId = shown.length > 2 ? [...shown].sort((a, b) => a.price_inr / a.duration_days - b.price_inr / b.duration_days)[0].id : undefined;

  return (
    <>
      <PageHeader title="Plans" subtitle="Prices and perks shown on the app's Premium page. Users pay by UPI; the app updates live." />

      <Card className="mb-5 py-4">
        <form action={saveMode} className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-72">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold text-gray-900">Free mode</h2>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${freeMode ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'}`}>
                {freeMode ? 'On: plans hidden' : 'Off: plans on sale'}
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-gray-500">
              On: the app is free, no plans or payments are shown, and logged-in users get 15 GB. Off: plans and UPI payments are shown in
              the app. Either way only people who installed from your Meta ads see Ads-only content; organic users never do, even with a plan.
            </p>
          </div>
          <input type="hidden" name="free_mode" value="off" />
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <input type="checkbox" name="free_mode" defaultChecked={freeMode} className="h-4 w-4" />
            Free mode on
          </label>
          <Submit className={btn()} confirm="Change free mode? Every app updates immediately.">Save</Submit>
        </form>
      </Card>

      <Card className="mb-5">
        <h2 className="mb-1 font-semibold text-gray-900">UPI settings</h2>
        <p className="mb-3 text-xs text-gray-500">Where plan payments in the app are paid to.</p>
        <UpiForm action={saveUpiSettings} upiId={upi?.upi_id ?? ''} payee={upi?.payee_name ?? ''} enabled={upi?.enabled ?? true}
          instant={upi?.activation_mode === 'instant'} />
        {upi?.upi_id && (
          <form action={clearUpi} className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-4">
            <p className="text-xs text-gray-500">Clearing the UPI ID turns payments off in every app.</p>
            <Submit className={btn('danger')} confirm="Clear the UPI ID? Payments will turn OFF in the app immediately.">Clear UPI ID</Submit>
          </form>
        )}
      </Card>

      <Card className="mb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-80">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold text-gray-900">Recommended plan</h2>
              <span className="rounded-full bg-brand-500 px-2.5 py-0.5 text-xs font-bold text-white">🔥 MOST POPULAR</span>
            </div>
            <p className="mt-1 text-xs leading-5 text-gray-500">
              This plan is already selected when people open the Premium page, and shows a “🔥 Most popular” badge. The plan with the
              lowest price per day keeps its “★ Best value” badge. Changes show in the app right away.
            </p>
          </div>
          <form action={saveRecommended} className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
              Plan
              <Select name="plan_id" defaultValue={recommended?.id ?? ''} className="w-56!">
                <option value="">None (first plan is selected)</option>
                {list.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active ? '' : ' (hidden)'}</option>)}
              </Select>
            </label>
            <Submit className={btn()}>Save</Submit>
          </form>
        </div>
      </Card>

      <Card className="mb-5 overflow-hidden p-0!">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-5 py-3">
          <h2 className="font-semibold text-gray-900">Plans</h2>
          <span className="text-xs text-gray-500">{list.filter((p) => p.active).length} of {list.length} shown in the app</span>
        </div>
        <PlanHeader />
        <div className="divide-y divide-gray-100">
          {list.map((p) => (
            <PlanRow key={p.id} plan={p} action={savePlan} best={p.id === bestId} freeOn={mode?.free_plans_for !== 'none'} />
          ))}
          {!list.length && <p className="px-5 py-6 text-sm text-gray-500">No plans yet. Add the first one below.</p>}
        </div>
        <details className="border-t border-gray-100">
          <summary className="list-none px-5 py-3 text-sm font-medium text-brand-700 hover:bg-gray-50 [&::-webkit-details-marker]:hidden">+ Add plan</summary>
          <form action={savePlan} className="space-y-3 border-t border-gray-100 px-5 py-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-sm">Code (permanent)<Input name="code" required pattern="[a-z0-9_\-]{2,40}" placeholder="monthly" /></label>
              <label className="text-sm">Name<Input name="name" required /></label>
              <label className="text-sm">Price (₹)<Input name="price_inr" type="number" min={1} step={1} required /></label>
              <div className="text-sm">Duration
                <div className="flex gap-1">
                  <Input name="duration" type="number" min={1} max={8784} required defaultValue={30} aria-label="Duration" />
                  <Select name="duration_unit" aria-label="Duration unit" className="w-28 shrink-0" defaultValue="days"><option value="days">days</option><option value="hours">hours</option></Select>
                </div>
              </div>
              <label className="text-sm">Badge<Input name="badge" placeholder="Best value" /></label>
              <label className="text-sm">Order<Input name="position" type="number" defaultValue={list.length + 1} /></label>
            </div>
            <label className="block text-sm">Perks (one per line)
              <textarea name="perks" rows={3} className="block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm" defaultValue={'2 TB cloud storage\nFull videos\nDownloads'} /></label>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked /> Show in app</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="free_eligible" /> Free when free plans are on</label>
            </div>
            <Submit className={btn()}>Add plan</Submit>
          </form>
        </details>
      </Card>

      {/* SkyKeep only: free plans and who sees plans in the app. */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <form action={saveMode}>
            <h2 className="mb-1 font-semibold text-gray-900">Free plans</h2>
            <p className="mb-3 text-xs leading-5 text-gray-500">Plans marked “Free when free plans are on” can be claimed once per promotion. {count(claims)} claimed so far.</p>
            <div className="mb-4 flex flex-wrap gap-x-4 gap-y-2">{GROUPS.map(([v, l]) => (
              <label key={v} className="flex items-center gap-1.5 text-sm"><input type="radio" name="free_plans_for" value={v} defaultChecked={mode?.free_plans_for === v} /> {l}</label>))}</div>
            <Submit className={btn()}>Save</Submit>
          </form>
        </Card>
        <Card>
          <form action={saveMode}>
            <h2 className="mb-1 font-semibold text-gray-900">Show plans in app</h2>
            <p className="mb-3 text-xs leading-5 text-gray-500">Hidden users see no crown, no prices and cannot buy. Existing subscribers still see their plan.</p>
            <div className="mb-4 flex flex-wrap gap-x-4 gap-y-2">{VIS.map(([v, l]) => (
              <label key={v} className="flex items-center gap-1.5 text-sm"><input type="radio" name="plans_visible_for" value={v} defaultChecked={mode?.plans_visible_for === v} /> {l}</label>))}</div>
            <Submit className={btn()}>Save</Submit>
          </form>
        </Card>
      </div>
    </>
  );
}
