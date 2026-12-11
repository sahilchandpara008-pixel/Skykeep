'use client';

type Plan = { id: string; code: string; name: string; price_inr: number; duration_days: number; duration_hours: number | null; perks: string[];
  badge: string | null; position: number; active: boolean; free_eligible: boolean; recommended?: boolean };

const GRID = 'lg:grid-cols-[minmax(0,1fr)_6.5rem_11rem_4.5rem_7rem_5.5rem]';
const cellLabel = 'mb-1 block text-xs font-medium text-muted lg:sr-only';

/** Column titles above the plan rows (wide screens). */
export function PlanHeader() {
  return (
    <div aria-hidden="true" className={`hidden gap-3 border-b border-line bg-bg px-5 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted lg:grid ${GRID}`}>
      <span>Name</span><span>Price (₹)</span><span>Duration</span><span>Order</span><span>In app</span><span />
    </div>
  );
}

/** One plan as an editable row (Flixvault's plans list); confirms price/duration changes and hiding. */
export function PlanCard({ plan, action, freeOn, stats, durationHint, best }: {
  plan: Plan; action: (f: FormData) => Promise<void>; freeOn: boolean;
  stats: { subscribers: number; orders: number }; durationHint: string; best?: boolean;
}) {
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const f = new FormData(e.currentTarget);
    const warn: string[] = [];
    if (Number(f.get('price_inr')) !== plan.price_inr) warn.push(`price ₹${plan.price_inr} → ₹${f.get('price_inr')}`);
    const oldLen = plan.duration_hours ? `${plan.duration_hours} hours` : `${plan.duration_days} days`;
    const newLen = `${f.get('duration')} ${f.get('duration_unit')}`;
    if (oldLen !== newLen) warn.push(`duration ${oldLen} → ${newLen}`);
    if (plan.active && !f.get('active')) warn.push('hide it from the app');
    if (warn.length && !window.confirm(`Change ${warn.join(', ')}? Applies to new orders only; existing subscriptions keep their end date.`)) e.preventDefault();
  }
  return (
    <form action={action} onSubmit={onSubmit} className={`px-5 py-4 hover:bg-slate-50/60 ${plan.active ? '' : 'opacity-75'}`}>
      <input type="hidden" name="id" value={plan.id} />
      <div className={`grid grid-cols-2 items-end gap-3 sm:grid-cols-4 lg:items-center ${GRID}`}>
        <label className="col-span-2 block sm:col-span-4 lg:col-span-1">
          <span className={cellLabel}>Name</span>
          <span className="flex items-center gap-2">
            <input name="name" className="input min-w-0 flex-1" defaultValue={plan.name} required aria-label={`Name of ${plan.code}`} />
            {plan.recommended ? <span className="badge shrink-0 bg-accent text-white">Most popular</span>
              : best ? <span className="badge shrink-0 bg-emerald-100 text-emerald-700">★ Best value</span>
                : <span className="hidden shrink-0 font-mono text-[11px] text-muted xl:inline" title="Code is read-only">{plan.code}</span>}
          </span>
        </label>
        <label className="block">
          <span className={cellLabel}>Price (₹)</span>
          <input name="price_inr" type="number" min={1} step={1} className="input tabular-nums" defaultValue={plan.price_inr} required aria-label="Price in rupees" />
        </label>
        <label className="block">
          <span className={cellLabel}>Duration</span>
          <span className="flex gap-1">
            <input name="duration" type="number" min={1} max={8784} className="input min-w-0 tabular-nums" defaultValue={plan.duration_hours ?? plan.duration_days} required aria-label="Duration" />
            <select name="duration_unit" aria-label="Duration unit" className="input w-[5.5rem] shrink-0 px-2" defaultValue={plan.duration_hours ? 'hours' : 'days'}>
              <option value="days">days</option><option value="hours">hours</option></select>
          </span>
        </label>
        <label className="block">
          <span className={cellLabel}>Order</span>
          <input name="position" type="number" className="input tabular-nums" defaultValue={plan.position} aria-label="Order" />
        </label>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={plan.active} />
          <span className={`badge ${plan.active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{plan.active ? 'In app' : 'Hidden'}</span>
        </label>
        <button className="btn-primary col-span-2 w-full sm:col-span-4 lg:col-span-1">Save</button>
      </div>
      <p className="mt-2 text-xs text-muted">= {durationHint} · {stats.subscribers} active subscribers · {stats.orders} orders
        {freeOn && plan.free_eligible && <span className="badge ml-2 bg-emerald-100 text-emerald-700">FREE now</span>}</p>
      <details className="group mt-1">
        <summary className="inline-flex list-none items-center gap-2 text-xs text-muted [&::-webkit-details-marker]:hidden">
          <span className="font-medium text-accent group-open:hidden">Edit perks &amp; badge</span>
          <span className="hidden font-medium text-accent group-open:inline">Hide</span>
          <span className="truncate group-open:hidden">{plan.perks.length ? plan.perks.join(' · ') : 'No perks yet'}</span>
        </summary>
        <div className="mt-2 grid max-w-3xl gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><label className="label" htmlFor={`perks-${plan.id}`}>Perks (one per line)</label>
            <textarea id={`perks-${plan.id}`} name="perks" rows={3} className="input" defaultValue={plan.perks.join('\n')} /></div>
          <div><label className="label" htmlFor={`badge-${plan.id}`}>Badge</label><input id={`badge-${plan.id}`} name="badge" className="input" defaultValue={plan.badge ?? ''} /></div>
          <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="free_eligible" defaultChecked={plan.free_eligible} /> Free when free plans are on</label>
        </div>
      </details>
    </form>
  );
}
