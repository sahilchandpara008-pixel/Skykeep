import { date, IST_ZONE } from './format';

// Date-range helpers for admin reports. A range is Indian calendar days (YYYY-MM-DD, IST);
// the database gets the matching instants (start inclusive, end exclusive).

export const isDate = (v?: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Start of an Indian day as an ISO timestamp (null when not a date). */
export const dayStart = (v?: string | null) => (isDate(v) ? new Date(`${v}T00:00:00+05:30`).toISOString() : null);

/** End (exclusive) of an Indian day: the start of the next one. */
export const dayEnd = (v?: string | null) => {
  if (!isDate(v)) return null;
  const d = new Date(`${v}T00:00:00+05:30`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
};

const ymd = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: IST_ZONE });
export const istToday = (now = new Date()) => ymd(now);

function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00+05:30`);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
}

export type Preset = { key: string; label: string; from?: string; to?: string };

/** Quick ranges shown above reports (IST). */
export function datePresets(now = new Date()): Preset[] {
  const today = istToday(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(monthStart, -1);
  return [
    { key: 'today', label: 'Today', from: today, to: today },
    { key: 'yesterday', label: 'Yesterday', from: addDays(today, -1), to: addDays(today, -1) },
    { key: '7d', label: 'Last 7 days', from: addDays(today, -6), to: today },
    { key: '30d', label: 'Last 30 days', from: addDays(today, -29), to: today },
    { key: 'month', label: 'This month', from: monthStart, to: today },
    { key: 'last_month', label: 'Last month', from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
    { key: 'all', label: 'All time' },
  ];
}

/** "1 Nov 2026 – 19 Nov 2026" (India time). */
export function rangeLabel(from?: string, to?: string) {
  const f = (d: string) => date(`${d}T12:00:00+05:30`);
  if (isDate(from) && isDate(to)) return from === to ? f(from) : `${f(from)} – ${f(to)}`;
  if (isDate(from)) return `from ${f(from)}`;
  if (isDate(to)) return `until ${f(to)}`;
  return 'All time';
}
