'use client';
import { btn, Input, inputClass, Select } from '@/components/fv';

type Plan = { id: string; code: string; name: string; price_inr: number; duration_days: number; duration_hours: number | null; perks: string[];
  badge: string | null; position: number; active: boolean; free_eligible: boolean; recommended?: boolean };

const GRID = 'lg:grid-cols-[minmax(0,1fr)_7rem_10rem_5rem_7.5rem_6.5rem]';

/** Column titles above the plan rows (wide screens). Flixvault's, with Duration (days or hours) for Days. */
export function PlanHeader() {
  return (
    <div aria-hidden="true" className={`hidden gap-3 border-b border-gray-100 bg-gray-50 px-5 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 lg:grid ${GRID}`}>
      <span>Name</span><span>Price (₹)</span><span>Duration</span><span>Order</span><span>In app</span><span />
    </div>
  );
}

/** One plan as an editable row (Flixvault's plans list); asks before a price/duration change or hiding it. */
export function PlanRow({ plan: p, action, best, freeOn }: { plan: Plan; action: (f: FormData) => Promise<void>; best?: boolean; freeOn: boolean }) {
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const f = new FormData(e.currentTarget);
    const warn: string[] = [];
    if (Number(f.get('price_inr')) !== p.price_inr) warn.push(`price ₹${p.price_inr} → ₹${f.get('price_inr')}`);
    const oldLen = p.duration_hours ? `${p.duration_hours} hours` : `${p.duration_days} days`;
    const newLen = `${f.get('duration')} ${f.get('duration_unit')}`;
    if (oldLen !== newLen) warn.push(`duration ${oldLen} → ${newLen}`);
    if (p.active && !f.get('active')) warn.push('hide it from the app');
    if (warn.length && !window.confirm(`Change ${warn.join(', ')}? Applies to new orders only; existing subscriptions keep their end date.`)) e.preventDefault();
  }
  return (
    <form action={action} onSubmit={onSubmit} className="px-5 py-4 hover:bg-gray-50/60">
      <input type="hidden" name="id" value={p.id} />
      <div className={`grid grid-cols-2 items-end gap-3 sm:grid-cols-4 lg:items-center ${GRID}`}>
        <label className="col-span-2 block sm:col-span-4 lg:col-span-1">
          <span className="mb-1 block text-xs font-medium text-gray-600 lg:sr-only">Name</span>
          <div className="flex items-center gap-2">
            <Input name="name" defaultValue={p.name} required className="min-w-0 flex-1" />
            {p.recommended ? (
              <span className="shrink-0 rounded-full bg-brand-500 px-2 py-0.5 text-[11px] font-bold text-white">🔥 Most popular</span>
            ) : best ? (
              <span className="shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-800">★ Best value</span>
            ) : (
              <span className="hidden shrink-0 font-mono text-[11px] text-gray-400 xl:inline">{p.code}</span>
            )}
          </div>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-gray-600 lg:sr-only">Price (₹)</span>
          <Input name="price_inr" type="number" min={1} step={1} defaultValue={p.price_inr} required className="tabular-nums" />
        </label>
        <div className="block">
          <span className="mb-1 block text-xs font-medium text-gray-600 lg:sr-only">Duration</span>
          <span className="flex gap-1">
            <Input name="duration" type="number" min={1} max={8784} defaultValue={p.duration_hours ?? p.duration_days} required className="tabular-nums" aria-label="Duration" />
            <Select name="duration_unit" aria-label="Duration unit" className="w-[5.5rem]! shrink-0 px-2!" defaultValue={p.duration_hours ? 'hours' : 'days'}>
              <option value="days">days</option><option value="hours">hours</option>
            </Select>
          </span>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-gray-600 lg:sr-only">Order</span>
          <Input name="position" type="number" defaultValue={p.position} className="tabular-nums" />
        </label>
        <label className="flex min-h-9 items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" name="active" defaultChecked={p.active} className="h-4 w-4" />
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${p.active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>
            {p.active ? 'In app' : 'Hidden'}
          </span>
          {freeOn && p.free_eligible && <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">Free now</span>}
        </label>
        <button type="submit" className={btn('primary', 'col-span-2 w-full sm:col-span-4 lg:col-span-1')}>Save</button>
      </div>
      <details className="group mt-2">
        <summary className="inline-flex list-none items-center gap-2 text-xs text-gray-500 max-md:flex max-md:min-h-10 max-md:max-w-full [&::-webkit-details-marker]:hidden">
          <span className="font-medium text-brand-700 group-open:hidden max-md:shrink-0 max-md:whitespace-nowrap">Edit perks</span>
          <span className="hidden font-medium text-brand-700 group-open:inline">Hide perks</span>
          <span className="truncate group-open:hidden max-md:min-w-0">{p.perks.length ? p.perks.join(' · ') : 'No perks yet'}</span>
        </summary>
        <div className="mt-2 grid max-w-2xl gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
            <span className="text-sm font-medium text-gray-700">Perks</span>
            <textarea name="perks" rows={3} className={inputClass} defaultValue={p.perks.join('\n')} />
            <span className="text-xs leading-5 text-gray-500">One per line</span>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-medium text-gray-700">Badge</span>
            <Input name="badge" defaultValue={p.badge ?? ''} />
          </label>
          <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="free_eligible" defaultChecked={p.free_eligible} /> Free when free plans are on</label>
        </div>
      </details>
    </form>
  );
}

/** Flixvault's UPI settings form. Asks first when payments are being turned off, and when the UPI ID changes (pending orders for the old one are cancelled). */
export function UpiForm({ action, upiId, payee, enabled, instant }: {
  action: (f: FormData) => Promise<void>; upiId: string; payee: string; enabled: boolean; instant: boolean;
}) {
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        const data = new FormData(e.currentTarget);
        const v = String(data.get('upi_id') ?? '').trim();
        if (enabled && data.get('enabled') !== 'on'
          && !window.confirm('This turns payments off in every app. Nobody can buy a plan until you turn it on again. Continue?')) { e.preventDefault(); return; }
        if (upiId && v !== upiId && !window.confirm('New payments will go to the UPI ID you entered. Pending orders for the old UPI ID will be cancelled. Continue?')) e.preventDefault();
      }}>
      <label className="text-sm">
        UPI ID
        <Input name="upi_id" defaultValue={upiId} required pattern="[A-Za-z0-9._\-]{2,255}@[A-Za-z][A-Za-z0-9]{1,63}" />
      </label>
      <label className="text-sm">
        Payee name (shown in the UPI app)
        <Input name="payee_name" defaultValue={payee} required maxLength={100} />
      </label>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="enabled" defaultChecked={enabled} /> Accept payments in the app
      </label>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="instant" defaultChecked={instant} /> Activate the plan instantly when the UPI app says SUCCESS (check those in your bank the same day)
      </label>
      <div>
        <button type="submit" className={btn()}>Save</button>
      </div>
    </form>
  );
}
