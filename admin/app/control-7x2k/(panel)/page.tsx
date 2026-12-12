import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { Button, DateInputs, DatePresets, Empty, LinkButton, Note, Notice, PageHeader, SectionTitle, SourceBadge, Stat, Table, Td, Th } from '@/components/fv';

// Flixvault's dashboard (app/(panel)/page.tsx), on SkyKeep's RPCs.

const B = '/control-7x2k';
type Day = { day: string; installs_ads: number; installs_organic: number; purchases: number; revenue_paise: number | null };
type Analytics = Record<string, number | null> & { daily?: Day[] };
type ReportRow = { source: string; campaign: string; installs: number; registrations?: number; buyers?: number };

const n = (v: number | null | undefined) => Number(v ?? 0);
const fmt = (v: number | null | undefined) => n(v).toLocaleString('en-IN');
const pct = (part: number | null | undefined, whole: number | null | undefined) =>
  n(whole) > 0 ? `${Math.round((n(part) / n(whole)) * 100)}%` : '—';
const inr = (paise: number | null | undefined) => `₹${(n(paise) / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

function dashUrl(from?: string, to?: string) {
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const s = q.toString();
  return s ? `${B}?${s}` : B;
}

// Installs per day (ads vs organic); a green dot marks days with a sale.
function DailyChart({ days, showMoney }: { days: Day[]; showMoney: boolean }) {
  const max = Math.max(1, ...days.map((d) => n(d.installs_ads) + n(d.installs_organic)));
  return (
    <div>
      {/* The gaps cannot shrink, so a long range (120 days) gets thinner gaps instead of pushing the page sideways. */}
      <div className="flex h-40 min-w-0 items-end pt-2" style={{ gap: days.length > 90 ? 1 : days.length > 45 ? 2 : 3 }} role="img" aria-label="Installs per day, ads and organic">
        {days.map((d) => {
          const ads = n(d.installs_ads);
          const org = n(d.installs_organic);
          const label = new Date(`${d.day}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
          return (
            <div key={d.day} className="relative flex h-full min-w-0 flex-1 flex-col justify-end"
              title={`${label}: ${ads} from ads, ${org} organic${d.purchases ? `, ${d.purchases} sale(s)` : ''}${showMoney && d.revenue_paise ? ` (${inr(d.revenue_paise)})` : ''}`}>
              <div className="w-full rounded-t-sm bg-brand-500" style={{ height: `${(org / max) * 100}%` }} />
              <div className="w-full bg-accent-2" style={{ height: `${(ads / max) * 100}%` }} />
              {n(d.purchases) > 0 && <span className="absolute -top-2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-green-600" />}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-gray-400">
        <span>{days[0]?.day}</span>
        <span>{days[days.length - 1]?.day}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-gray-500">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-accent-2" /> From ads</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand-500" /> Organic</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-green-600" /> Day with a sale</span>
        <span>Hover a bar for numbers</span>
      </div>
    </div>
  );
}

type Rates = Record<string, number>;

// Success / failure split for All, Ads and Organic (payments or notifications).
function RateCard({ title, href, groups, base, good, bad, rest, labels, baseLabel }: {
  title: string; href?: string; groups: Record<string, Rates>; base: string; good: string; bad: string; rest: string;
  labels: [string, string, string]; baseLabel: string;
}) {
  const share = (v: number, t: number) => (t > 0 ? Math.round((v / t) * 100) : 0);
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
        {href && <Link href={href} className="text-xs font-medium text-brand-700 hover:underline">Details →</Link>}
      </div>
      <div className="space-y-3">
        {(['all', 'ads', 'organic'] as const).map((k) => {
          const g = groups[k] ?? {};
          const t = n(g[base]);
          const ok = n(g[good]);
          const no = n(g[bad]);
          const wait = n(g[rest]);
          return (
            <div key={k}>
              <div className="mb-1 flex items-baseline justify-between text-xs">
                <span className="font-medium text-gray-700">
                  {k === 'all' ? 'All' : k === 'ads' ? 'Ads' : 'Organic'}{' '}
                  <span className="font-normal text-gray-400">· {fmt(t)} {baseLabel}</span>
                </span>
                <span className="tabular-nums">
                  <b className="text-green-700">{share(ok, t)}%</b> <span className="text-gray-400">{labels[0].toLowerCase()}</span>
                  {' · '}
                  <b className="text-red-700">{share(no, t)}%</b> <span className="text-gray-400">{labels[1].toLowerCase()}</span>
                </span>
              </div>
              <div className="flex h-2 overflow-hidden rounded-full bg-gray-100" role="img"
                aria-label={`${labels[0]} ${share(ok, t)}%, ${labels[1]} ${share(no, t)}%, ${labels[2]} ${share(wait, t)}%`}>
                <div className="h-full bg-green-600" style={{ width: `${share(ok, t)}%` }} />
                <div className="h-full bg-red-500" style={{ width: `${share(no, t)}%` }} />
              </div>
              <p className="mt-1 text-[11px] tabular-nums text-gray-400">
                {labels[0]} {fmt(ok)} · {labels[1]} {fmt(no)} · {labels[2]} {fmt(wait)}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const from = isDate(sp.from) ? sp.from : undefined;
  const to = isDate(sp.to) ? sp.to : undefined;
  const me = await requireAdmin();
  const owner = me.role === 'owner';
  const sb = await supabaseServer();

  // attribution_report has non-null defaults (-infinity / infinity): send only the ends that are set.
  const range: Record<string, string> = {};
  if (dayStart(from)) range.p_from = dayStart(from)!;
  if (dayEnd(to)) range.p_to = dayEnd(to)!;
  const dates = { p_from: dayStart(from), p_to: dayEnd(to) };
  const none = Promise.resolve({ data: null, error: null });

  const [{ data, error }, an, attr, fun, nt] = await Promise.all([
    sb.rpc('admin_stats'),
    sb.rpc('admin_analytics', dates),
    owner ? sb.rpc('attribution_report', range) : none,
    owner ? sb.rpc('admin_payment_funnel', dates) : none,
    owner ? sb.rpc('admin_notif_stats', dates) : none,
  ]);
  if (error || !data) {
    return (<><PageHeader title="Dashboard" /><p className="error-alert rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Could not load stats: {error?.message}</p></>);
  }
  const s = data as Record<string, number> & { by_campaign?: ReportRow[] };
  const a = (an.data ?? {}) as Analytics;
  const payGroups = ((fun.data as { groups?: Record<string, Rates> } | null)?.groups ?? {}) as Record<string, Rates>;
  const notifGroups = (nt.data ?? {}) as Record<string, Rates>;
  // Older database without attribution_report: the all-time list from admin_stats (installs only).
  const newReport = !!attr.data;
  const report = (attr.data ?? s.by_campaign ?? []) as ReportRow[];
  const days = (a.daily ?? []) as Day[];
  const label = rangeLabel(from, to);
  const missing = [an, attr, fun, nt].some((r) => isMissing(r.error));
  const otherErr = [an, attr, fun, nt].map((r) => r.error).find((e) => e && !isMissing(e));

  const installs = n(a.installs);
  const adsShare = installs > 0 ? (n(a.installs_ads) / installs) * 100 : 0;
  const rangeQuery = `${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`;
  const waiting = [
    // Owners only: only an owner can open the Requests view and approve or reject (same rule as the sidebar badges).
    ...(owner ? [
      { k: 'ch', n: n(s.channel_requests), href: `${B}/channels?view=requests&status=pending`, text: `${n(s.channel_requests)} new channel request${n(s.channel_requests) === 1 ? '' : 's'} to review` },
      { k: 'req', n: n(s.open_requests), href: `${B}/requests`, text: `${n(s.open_requests)} open support request${n(s.open_requests) === 1 ? '' : 's'} (account deletion or content report)` },
      { k: 'today', n: n(s.verify_today), href: `${B}/payments?f=verify_today`, text: `${n(s.verify_today)} payment${n(s.verify_today) === 1 ? '' : 's'} activated today to check against your bank` },
      { k: 'review', n: n(s.review_orders), href: `${B}/payments?f=review`, text: `${n(s.review_orders)} payment${n(s.review_orders) === 1 ? '' : 's'} waiting for your review` },
    ] : []),
  ].filter((x) => x.n > 0);

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Installs, users, subscriptions and content for the dates you pick."
        action={<LinkButton href={`${B}/posts/new`}>+ Upload content</LinkButton>} />

      {waiting.length > 0 && (
        <div className="mb-5 space-y-2">
          {waiting.map((w) => <Notice key={w.k} href={w.href}>{w.text}</Notice>)}
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <DatePresets from={from} to={to} href={dashUrl} />
          <p className="mt-2 text-xs text-gray-500">Showing <b className="text-gray-800">{label}</b></p>
        </div>
        <form className="flex flex-wrap items-end gap-2">
          <DateInputs from={from} to={to} />
          <Button type="submit">Apply</Button>
        </form>
      </div>
      {missing && <Note>Some reports for the chosen dates are not available yet. {MISSING_NOTE}</Note>}
      {otherErr && <Note>Could not load part of the report: {otherErr.message}</Note>}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-gray-900">Installs</h2>
            <span className="text-2xl font-semibold tabular-nums tracking-tight">{fmt(installs)}</span>
          </div>
          <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-brand-200" role="img" aria-label={`${Math.round(adsShare)}% of installs came from ads`}>
            <div className="h-full bg-accent-2" style={{ width: `${adsShare}%` }} />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="flex items-center gap-1.5 text-xs text-gray-500"><span className="h-2 w-2 rounded-full bg-accent-2" /> From ads</dt>
              <dd className="font-semibold tabular-nums">{fmt(a.installs_ads)} <span className="text-xs font-normal text-gray-400">{pct(a.installs_ads, installs)}</span></dd>
            </div>
            <div>
              <dt className="flex items-center gap-1.5 text-xs text-gray-500"><span className="h-2 w-2 rounded-full bg-brand-500" /> Organic</dt>
              <dd className="font-semibold tabular-nums">{fmt(a.installs_organic)} <span className="text-xs font-normal text-gray-400">{pct(a.installs_organic, installs)}</span></dd>
            </div>
          </dl>
          <p className="mt-3 border-t border-gray-100 pt-2 text-xs text-gray-500">
            {fmt(a.installs_ads_content)} ads installs get ads content · {fmt(a.installs_ads_geo)} blocked (Gujarat / Maharashtra)
          </p>
        </section>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:col-span-2">
          <Stat label="New users" value={fmt(a.users)} icon="♙" tone="blue" hint={`${fmt(a.registered)} logged in · ${fmt(a.guests)} guests`}
            href={owner ? `${B}/users?filter=all${rangeQuery}` : undefined} />
          <Stat label="New subscribers" value={fmt(a.new_subscribers)} icon="★" tone="amber" hint={`${fmt(a.purchases)} plans sold · ${fmt(a.active_subscribers)} active now`}
            href={owner ? `${B}/users?filter=premium` : undefined} />
          {owner
            ? <Stat label="Sales" value={inr(a.revenue_paise)} icon="₹" tone="green" hint={`${fmt(a.purchases)} payments`} href={`${B}/payments?view=plans${rangeQuery}`} />
            : <Stat label="Plans sold" value={fmt(a.purchases)} icon="₹" tone="green" />}
          <Stat label="Channel requests" value={fmt(a.channels_requested)} icon="▦" tone="brand"
            hint={`${fmt(a.channels_approved)} approved · ${fmt(a.channels_rejected)} rejected · ${fmt(a.channels_pending)} waiting`}
            href={owner ? `${B}/channels?view=requests${rangeQuery}` : undefined} />
          <Stat label="Posts published" value={fmt(a.posts_published)} icon="▶" tone="purple" href={`${B}/posts?status=published`} />
          <Stat label="Video views" value={fmt(a.video_views)} icon="◉" tone="gray" hint={`${fmt(a.preview_views)} preview views`} />
        </div>
      </div>

      {owner && (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <RateCard title="Payment success" href={`${B}/payments?view=funnel${rangeQuery}`} groups={payGroups} base="tried" good="paid"
            bad="not_paid" rest="waiting" labels={['Paid', "Didn't pay", 'Waiting']} baseLabel="tried to pay" />
          <RateCard title="Notifications" groups={notifGroups} base="installs" good="allowed" bad="denied" rest="unknown"
            labels={['Allowed', 'Not allowed', 'Not asked yet']} baseLabel="installs" />
        </div>
      )}

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-gray-900">Installs per day</h2>
          <span className="text-xs text-gray-400">{from || to ? label : 'Last 30 days'} · up to 120 days shown</span>
        </div>
        {days.length === 0 ? <Empty>No days in this range.</Empty> : <DailyChart days={days} showMoney={owner} />}
      </section>

      {owner && (
        <section className="mt-8">
          <SectionTitle action={<span className="text-xs text-gray-400">{newReport ? label : 'All time'}</span>}>Installs by source and campaign</SectionTitle>
          {report.length === 0 ? <Empty>No installs in this range.</Empty> : (
            <Table compact>
              <thead>
                <tr>
                  <Th>Source</Th>
                  <Th>Campaign</Th>
                  <Th className="text-right">Installs</Th>
                  {newReport && <Th className="text-right">Logged in</Th>}
                  {newReport && <Th className="text-right">Buyers</Th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {report.map((r) => (
                  <tr key={`${r.source}-${r.campaign}`}>
                    <Td main>{r.source === 'meta' || r.source === 'ads' ? <SourceBadge source="ads" /> : <span className="capitalize">{r.source}</span>}</Td>
                    <Td side>{r.campaign || '—'}</Td>
                    <Td className="text-right tabular-nums" label="Installs">{r.installs}</Td>
                    {newReport && <Td className="text-right tabular-nums" label="Logged in">{r.registrations}</Td>}
                    {newReport && <Td className="text-right tabular-nums" label="Buyers">{r.buyers}</Td>}
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <p className="mt-2 text-xs text-gray-400">
            All time: {fmt(s.users)} users, {fmt(s.premium_users)} with an active plan, {fmt(s.channels)} channels.{' '}
            <Link href={`${B}/users`} className="underline">Open Users</Link>
          </p>
        </section>
      )}
    </>
  );
}
