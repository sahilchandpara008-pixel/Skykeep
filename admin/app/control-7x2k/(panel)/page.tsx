import Link from 'next/link';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { count, date, paise, rupees } from '@/lib/format';
import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { DateFields, DatePresets, Note } from '@/components/report';
import { Attention, Card, CardHeader, Empty, PageHeader, RowCard, RowField, SectionTitle, SourceBadge, Stat, Table } from '@/components/admin';

const BASE = '/control-7x2k';
type Day = { day: string; installs_ads: number; installs_organic: number; purchases: number; revenue_paise: number | null };
type Analytics = Record<string, number | null> & { daily?: Day[] };
type Rates = Record<string, number>;
type ReportRow = { source: string; campaign: string; installs: number; registrations?: number; buyers?: number };

const n = (v: number | null | undefined) => Number(v ?? 0);
const pct = (part: number | null | undefined, whole: number | null | undefined) => (n(whole) > 0 ? `${Math.round((n(part) / n(whole)) * 100)}%` : '—');
const share = (v: number, t: number) => (t > 0 ? Math.round((v / t) * 100) : 0);

function dashUrl(from?: string, to?: string) {
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const s = q.toString();
  return s ? `${BASE}?${s}` : BASE;
}

/** Installs per day (ads / organic); a green dot marks days with a sale. */
function DailyChart({ days, money }: { days: Day[]; money: boolean }) {
  const max = Math.max(1, ...days.map((d) => n(d.installs_ads) + n(d.installs_organic)));
  return (
    <div>
      <div className={`flex h-40 items-end gap-[3px] pt-2 ${days.length > 60 ? 'max-md:gap-0' : days.length > 31 ? 'max-md:gap-px' : ''}`} role="img" aria-label="Installs per day, ads and organic">
        {days.map((d) => {
          const ads = n(d.installs_ads), org = n(d.installs_organic);
          return (
            <div key={d.day} className="relative flex h-full min-w-0 flex-1 flex-col justify-end"
              title={`${date(`${d.day}T12:00:00+05:30`)}: ${ads} from ads, ${org} organic${d.purchases ? `, ${d.purchases} sale(s)` : ''}${money && d.revenue_paise ? ` (${paise(d.revenue_paise)})` : ''}`}>
              <div className="w-full rounded-t-sm bg-accent" style={{ height: `${(org / max) * 100}%` }} />
              <div className="w-full bg-accent-2" style={{ height: `${(ads / max) * 100}%` }} />
              {n(d.purchases) > 0 && <span className="absolute -top-2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-emerald-600" />}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted">
        <span>{date(`${days[0]?.day}T12:00:00+05:30`)}</span><span>{date(`${days[days.length - 1]?.day}T12:00:00+05:30`)}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-accent-2" /> From ads</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-accent" /> Organic</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-600" /> Day with a sale</span>
        <span className="hidden md:inline">Hover a bar for numbers</span>
      </div>
    </div>
  );
}

/** Success / failure split for All, Ads and Organic (payments or notification permission). */
function RateCard({ title, href, groups, base, good, bad, rest, labels, baseLabel }: {
  title: string; href?: string; groups: Record<string, Rates>; base: string; good: string; bad: string; rest: string;
  labels: [string, string, string]; baseLabel: string;
}) {
  return (
    <Card>
      <CardHeader title={title} action={href && <Link href={href} className="text-sm font-medium text-accent hover:underline">Details →</Link>} />
      <div className="space-y-3">
        {(['all', 'ads', 'organic'] as const).map((k) => {
          const g = groups[k] ?? {};
          const t = n(g[base]), ok = n(g[good]), no = n(g[bad]), wait = n(g[rest]);
          return (
            <div key={k}>
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-1 text-xs">
                <span className="font-medium">{k === 'all' ? 'All' : k === 'ads' ? 'Ads' : 'Organic'} <span className="font-normal text-muted">· {count(t)} {baseLabel}</span></span>
                <span><b className="text-emerald-700">{share(ok, t)}%</b> <span className="text-muted">{labels[0].toLowerCase()}</span> · <b className="text-red-700">{share(no, t)}%</b> <span className="text-muted">{labels[1].toLowerCase()}</span></span>
              </div>
              <div className="flex h-2 overflow-hidden rounded-full bg-slate-100" role="img"
                aria-label={`${labels[0]} ${share(ok, t)}%, ${labels[1]} ${share(no, t)}%, ${labels[2]} ${share(wait, t)}%`}>
                <div className="h-full bg-emerald-600" style={{ width: `${share(ok, t)}%` }} />
                <div className="h-full bg-red-500" style={{ width: `${share(no, t)}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-muted">{labels[0]} {count(ok)} · {labels[1]} {count(no)} · {labels[2]} {count(wait)}</p>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const me = await requireAdmin();
  const owner = me.role === 'owner';
  const sp = await searchParams;
  const from = isDate(sp.from) ? sp.from : undefined;
  const to = isDate(sp.to) ? sp.to : undefined;
  const range = { p_from: dayStart(from), p_to: dayEnd(to) };
  // attribution_report has non-null defaults (-infinity / infinity): send only the ends that are set.
  const attrRange: Record<string, string> = {};
  if (range.p_from) attrRange.p_from = range.p_from;
  if (range.p_to) attrRange.p_to = range.p_to;
  const none = Promise.resolve({ data: null, error: null });

  const sb = await supabaseServer();
  const [{ data: s, error }, an, attr, fun, nt] = await Promise.all([
    sb.rpc('admin_stats'),
    sb.rpc('admin_analytics', range),
    owner ? sb.rpc('attribution_report', attrRange) : none,
    owner ? sb.rpc('admin_payment_funnel', range) : none,
    owner ? sb.rpc('admin_notif_stats', range) : none,
  ]);
  if (error || !s) return <><PageHeader title="Dashboard" /><p className="error-alert rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Could not load stats: {error?.message}</p></>;

  const a = (an.data ?? null) as Analytics | null;
  const days = (a?.daily ?? []) as Day[];
  const payGroups = ((fun.data as { groups?: Record<string, Rates> } | null)?.groups ?? null);
  const notifGroups = (nt.data ?? null) as Record<string, Rates> | null;
  const report: ReportRow[] = attr.data ? (attr.data as ReportRow[]) : (s.by_campaign as ReportRow[]);
  const newReport = !!attr.data;
  const missing = [an, attr, fun, nt].some((r) => isMissing(r.error));
  const otherErr = [an, attr, fun, nt].map((r) => r.error).find((e) => e && !isMissing(e));
  const label = rangeLabel(from, to);
  const rq = `${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`;
  const installs = n(a?.installs);
  const adsShare = installs > 0 ? (n(a?.installs_ads) / installs) * 100 : 0;

  const alerts = [
    { n: s.channel_requests, text: 'Channel requests waiting for review', href: owner ? '/control-7x2k/channels?view=requests' : '/control-7x2k/channels' },
    ...(owner ? [
      { n: s.organic_waiting, text: 'Organic buyers waiting for full access', href: '/control-7x2k/users#access' },
      { n: s.verify_today, text: 'Payments activated today: check them against your bank', href: '/control-7x2k/payments?f=verify_today' },
      { n: s.review_orders, text: 'Payments waiting for your review', href: '/control-7x2k/payments?f=review' },
    ] : []),
  ].filter((x) => x.n > 0);

  const tiles = [
    ['Ads installs', count(s.ads_installs)], ['Organic installs', count(s.organic_installs)],
    ['Users', count(s.users)], ['Logged in', count(s.logged_in)], ['Premium users', count(s.premium_users)],
    ['Channels', count(s.channels)], ['Posts', count(s.posts)],
    ...(owner ? [['Revenue today', rupees(s.revenue_today)], ['Revenue this month', rupees(s.revenue_month)],
      ['Free plans claimed', count(s.free_claims)]] : []),
  ];

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Installs, users, subscriptions and content for the dates you pick."
        action={<Link href="/control-7x2k/posts/new" className="btn-primary">+ New post</Link>} />
      <Attention items={alerts} />

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 rounded-xl border border-line bg-white p-3 shadow-sm">
        <div className="min-w-0">
          <DatePresets from={from} to={to} href={dashUrl} />
          <p className="mt-2 text-xs text-muted">Showing <b className="text-ink">{label}</b> · India time</p>
        </div>
        <form className="filter-bar grid w-full grid-cols-2 items-end gap-2 md:flex md:w-auto md:flex-wrap">
          <DateFields from={from} to={to} />
          <button className="btn-primary col-span-2">Apply</button>
        </form>
      </div>
      {missing && <Note>Some reports for the chosen dates are not available yet. {MISSING_NOTE}</Note>}
      {otherErr && <Note>Could not load part of the report: {otherErr.message}</Note>}

      {a && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="flex flex-col">
            <div className="flex items-baseline justify-between"><h2 className="text-base font-semibold text-ink">Installs</h2><span className="text-2xl font-bold tabular-nums tracking-tight sm:text-3xl">{count(installs)}</span></div>
            <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-accent" role="img" aria-label={`${Math.round(adsShare)}% of installs came from ads`}>
              <div className="h-full bg-accent-2" style={{ width: `${adsShare}%` }} />
            </div>
            <dl className="mb-4 mt-3 grid grid-cols-2 gap-2 text-sm">
              <div><dt className="flex items-center gap-1.5 text-xs text-muted"><span className="h-2 w-2 rounded-full bg-accent-2" /> From ads</dt>
                <dd className="font-semibold tabular-nums">{count(a.installs_ads)} <span className="text-xs font-normal text-muted">{pct(a.installs_ads, installs)}</span></dd></div>
              <div><dt className="flex items-center gap-1.5 text-xs text-muted"><span className="h-2 w-2 rounded-full bg-accent" /> Organic</dt>
                <dd className="font-semibold tabular-nums">{count(a.installs_organic)} <span className="text-xs font-normal text-muted">{pct(a.installs_organic, installs)}</span></dd></div>
            </dl>
            {a.installs_ads_content != null && (
              <p className="mt-auto border-t border-line pt-3 text-xs leading-5 text-muted">{count(a.installs_ads_content)} ads installs get ads content · {count(a.installs_ads_geo)} blocked (Gujarat / Maharashtra)</p>
            )}
          </Card>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:col-span-2">
            <Stat label="New users" value={count(a.users)} icon="♙" tone="blue" hint={`${count(a.registered)} logged in · ${count(a.guests)} guests`}
              href={owner ? `/control-7x2k/users?filter=all${rq}` : undefined} />
            <Stat label="New subscribers" value={count(a.new_subscribers)} icon="★" tone="amber" hint={`${count(a.purchases)} plans sold · ${count(a.active_subscribers)} active now`}
              href={owner ? '/control-7x2k/users?filter=premium' : undefined} />
            {owner
              ? <Stat label="Sales" value={paise(a.revenue_paise)} icon="₹" tone="green" hint={`${count(a.purchases)} payments`} href={`/control-7x2k/payments?view=plans${rq}`} />
              : <Stat label="Plans sold" value={count(a.purchases)} icon="₹" tone="green" />}
            <Stat label="Channel requests" value={count(a.channels_requested)} icon="▦" tone="accent"
              hint={`${count(a.channels_approved)} approved · ${count(a.channels_rejected)} rejected · ${count(a.channels_pending)} waiting`}
              href={owner ? `/control-7x2k/channels?view=requests${rq}` : '/control-7x2k/channels'} />
            <Stat label="Posts published" value={count(a.posts_published)} icon="▶" tone="purple" href="/control-7x2k/posts?status=published" />
            <Stat label="Video views" value={count(a.video_views)} icon="◉" tone="gray" hint={`${count(a.preview_views)} preview views`} />
          </div>
        </div>
      )}

      {owner && (payGroups || notifGroups) && (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          {payGroups && <RateCard title="Payment success" href={`/control-7x2k/payments?view=funnel${rq}`} groups={payGroups} base="tried" good="paid"
            bad="not_paid" rest="waiting" labels={['Paid', "Didn't pay", 'Waiting']} baseLabel="tried to pay" />}
          {notifGroups && <RateCard title="Notifications" href="/control-7x2k/notifications?tab=history" groups={notifGroups} base="installs" good="allowed" bad="denied" rest="unknown"
            labels={['Allowed', 'Not allowed', 'Not asked yet']} baseLabel="installs" />}
        </div>
      )}

      {a && (
        <Card className="mt-6">
          <CardHeader title="Installs per day" description={`${from || to ? label : 'Last 30 days'} · up to 120 days shown`} />
          {days.length ? <DailyChart days={days} money={owner} /> : <Empty plain icon="▥">No installs in this range.</Empty>}
        </Card>
      )}

      <section className="mt-8">
        <SectionTitle description={`Where installs came from · ${newReport ? label : 'all time'}`}>Installs by source and campaign</SectionTitle>
        {!report.length ? <Empty icon="▥" title={`No installs ${newReport ? 'in this range' : 'yet'}`}>Pick a longer date range, or check back after the app is installed.</Empty> : (
          <Table cards={report.map((r) => (
            <RowCard key={r.source + r.campaign} title={r.campaign || <span className="font-normal text-muted">No campaign</span>} aside={<><p className="font-semibold tabular-nums text-ink">{count(r.installs)}</p><p className="text-xs text-muted">installs</p></>}
              badges={<SourceBadge source={r.source} />}>
              {newReport && <><RowField label="Logged in"><span className="tabular-nums">{count(r.registrations)}</span></RowField>
                <RowField label="Buyers"><span className="tabular-nums">{count(r.buyers)}</span></RowField></>}
            </RowCard>
          ))}>
            <thead><tr><th>Source</th><th>Campaign</th><th className="text-right">Installs</th>
              {newReport && <><th className="text-right">Logged in</th><th className="text-right">Buyers</th></>}</tr></thead>
            <tbody>
              {report.map((r) => (
                <tr key={r.source + r.campaign}>
                  <td><SourceBadge source={r.source} /></td>
                  <td>{r.campaign || '—'}</td><td className="text-right tabular-nums">{count(r.installs)}</td>
                  {newReport && <><td className="text-right tabular-nums">{count(r.registrations)}</td><td className="text-right tabular-nums">{count(r.buyers)}</td></>}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      <section className="mt-8">
        <SectionTitle description="Totals since the app started, whatever dates are picked above.">All time</SectionTitle>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {tiles.map(([l, v]) => <Stat key={l} label={l} value={v} />)}
        </div>
      </section>
    </>
  );
}
