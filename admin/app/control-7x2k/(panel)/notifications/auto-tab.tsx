import type { ReactNode } from 'react';
import { Submit } from '@/components/ui';
import { Badge, btn, Card, Field, Input, SectionTitle, Select, Table, Td, Th } from '@/components/fv';
import { count, rupees } from '@/lib/format';
import { MISSING_NOTE } from '@/lib/rpc';
import { EXAMPLE } from './examples';

// The "Automatic" tab of Notifications: Flixvault's push-schedule.tsx (quiet hours, daily messages) and push-auto.tsx
// (results, payments & plans, watching, new videos), on SkyKeep's server actions and field names.

export type Auto = { kind: string; enabled: boolean; title: string; body: string; title2: string | null; body2: string | null;
  title3?: string | null; body3?: string | null; delay1: number | null; delay2: number | null; delay3?: number | null; sent_7d: number; opened_7d: number };
export type Kind = { enabled: boolean; title: string; body: string; nv_mode?: string; interval_hours?: number; video_post_id?: string | null;
  title2?: string | null; body2?: string | null; delay1?: number | null; delay2?: number | null };
export type ReportRow = { kind: string; sent: number; opened: number; paid: number; revenue: number };
export type ChannelMode = { id: string; name: string; members: number; mode: string | null };
export type Daily = { pos: number; source: string; title: string; body: string; enabled: boolean };
export type Settings = { auto_enabled: boolean; quiet_start: number; quiet_end: number; daily_cap: number; daily_hours?: number[];
  quiet_on?: boolean; daily_audience?: string };
type Action = (f: FormData) => Promise<void>;

const REPORT_LABEL: Record<string, string> = {
  payment_reminder: '🛒 Payment reminder (1st)', payment_reminder_2: '🛒 Payment reminder (2nd)', payment_failed: '❌ Payment failed',
  payment_approved: '✅ Payment approved', plan_ending: '⏰ Plan ending', plan_ended: '🔚 Plan ended (on the day)', plan_ended_2: '🔚 Plan ended (later)',
  welcome: '👋 Welcome video', come_back: '💤 Come back (1st)', come_back_2: '💤 Come back (2nd)', come_back_3: '💤 Come back (3rd)',
  new_videos: '🎬 New videos', new_video: '🎬 New videos', daily: '📣 Daily (not paid yet)', nonbuyer: '📣 Daily (not paid yet)',
};

const SOURCE: Record<string, { label: string; vars: string }> = {
  trending: { label: '🔥 Trending video (most watched today)', vars: '{title} {channel} {views}' },
  newest: { label: '🆕 Newest video', vars: '{title} {channel}' },
  premium: { label: '🔒 Top Premium video', vars: '{title} {channel} {trial_price} {trial_duration}' },
  watched: { label: '🍿 Last video they watched', vars: '{title} {channel}' },
  channel: { label: '📺 Busiest channel', vars: '{channel} {count} {title}' },
  plan: { label: '👑 Plan reminder (opens Premium)', vars: '{trial_price} {trial_duration} {from_price} {best_plan} {best_price} {best_duration}' },
};

const hourLabel = (h: number) => (h === 0 ? '12:00 midnight' : h === 12 ? '12:00 noon' : h < 12 ? `${h}:00 am` : `${h - 12}:00 pm`);
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const grid = 'grid gap-3 sm:grid-cols-2';

function Toggle({ name = 'enabled', on }: { name?: string; on: boolean }) {
  return (
    <label className="relative inline-flex shrink-0 cursor-pointer items-center gap-2 text-sm text-gray-700 max-md:min-h-10">
      <input type="checkbox" name={name} value="1" defaultChecked={on} className="peer sr-only" />
      <span className="relative h-6 w-11 rounded-full bg-gray-300 transition-colors peer-checked:bg-brand-500 after:absolute after:left-1 after:top-1 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-5" />
      <span className="peer-checked:hidden">Off</span>
      <span className="hidden peer-checked:inline">On</span>
    </label>
  );
}

function Delay({ name, value, options, unit }: { name: string; value: number | null | undefined; options: number[]; unit: 'hour' | 'day' }) {
  const v = value ?? options[0];
  const list = options.includes(v) ? options : [...options, v].sort((a, b) => a - b);
  return (
    <Select name={name} defaultValue={String(v)} className="w-44!">
      {list.map((n) => <option key={n} value={n}>{n} {unit}{n === 1 ? '' : 's'}</option>)}
    </Select>
  );
}

// One automatic message: icon, name, what it does, its fields, on/off + Save.
function Row({ a, v3, icon, title, sub, action, children }: {
  a: Auto | undefined; v3: boolean; icon: string; title: string; sub: string; action: Action; children: ReactNode;
}) {
  if (!a) return null;
  return (
    <form action={action} className="flex flex-wrap gap-4 py-5 first:pt-0 last:pb-0">
      <input type="hidden" name="kind" value={a.kind} />
      {v3 && <input type="hidden" name="v3" value="1" />}
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-lg">{icon}</span>
      <div className="min-w-0 flex-1 basis-80 space-y-3">
        <div>
          <p className="font-semibold text-gray-900">{title} <span className="text-xs font-normal text-gray-500">· {a.sent_7d ?? 0} sent in the last 7 days</span></p>
          <p className="text-sm text-gray-500">{sub}</p>
        </div>
        {children}
      </div>
      <div className="flex flex-col items-end gap-3">
        <Toggle on={a.enabled} />
        <Submit className={btn()}>Save</Submit>
      </div>
    </form>
  );
}

function Texts({ a, vars, label1, label2, label3 }: { a: Auto; vars: string; label1?: string; label2?: string; label3?: string }) {
  const p = (l?: string) => (l ? `${l} · ` : '');
  return (
    <div className={grid}>
      <Field label={`${p(label1)}Title`} hint={vars ? `You can use ${vars}` : undefined}>
        <Input name="title" defaultValue={a.title} maxLength={80} required />
      </Field>
      <Field label={`${p(label1)}Text`}><Input name="body" defaultValue={a.body} maxLength={240} /></Field>
      {label2 && a.title2 !== null && (
        <>
          <Field label={`${p(label2)}Title`}><Input name="title2" defaultValue={a.title2 ?? ''} maxLength={80} required /></Field>
          <Field label={`${p(label2)}Text`}><Input name="body2" defaultValue={a.body2 ?? ''} maxLength={240} /></Field>
        </>
      )}
      {label3 && 'title3' in a && (
        <>
          <Field label={`${p(label3)}Title`}><Input name="title3" defaultValue={a.title3 ?? ''} maxLength={80} required /></Field>
          <Field label={`${p(label3)}Text`}><Input name="body3" defaultValue={a.body3 ?? ''} maxLength={240} /></Field>
        </>
      )}
    </div>
  );
}

export const PLACEHOLDERS: [string, string][] = [
  ['title', 'Name of the video'], ['channel', 'Name of the channel'], ['plan', 'Name of the plan they picked'],
  ['price', 'Price of that plan (number only, add ₹ yourself)'], ['duration', 'Length of that plan'], ['end_date', 'Date their plan ends'],
  ['count', 'How many new videos (or videos in the channel)'], ['more', 'How many new videos besides {title}'],
  ['views', 'How many people watched it in the last 24 hours'], ['from_price', 'Price of the cheapest plan'],
  ['trial_price', 'Price of the trial plan'], ['trial_duration', 'Length of the trial plan'], ['best_plan', 'Name of the best-value plan'],
  ['best_price', 'Price of the best-value plan'], ['best_duration', 'Length of the best-value plan'],
];

export function AutoTab({ autos, kinds, channels, channelsNote, settings, daily, report, reportError, posts, actions }: {
  autos: Auto[]; kinds: Record<string, Kind> | null; channels: ChannelMode[] | null; channelsNote: string; settings: Settings | null | undefined;
  daily: Daily[]; report: ReportRow[]; reportError: string | null; phones?: number | null; posts: { id: string; name: string }[];
  actions: { saveAuto: Action; saveDaily: Action; saveSettings: Action; saveChannelMode: Action };
}) {
  const by = Object.fromEntries(autos.map((a) => [a.kind, a])) as Record<string, Auto | undefined>;
  const v3 = !!kinds;
  const nv = kinds?.new_videos ?? null;
  const order = Object.keys(REPORT_LABEL);
  const rows = [...report].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const nvSent = report.filter((r) => r.kind === 'new_videos' || r.kind === 'new_video').reduce((t, r) => t + Number(r.sent), 0);
  const defaultLabel = nv?.nv_mode === 'members' ? 'Channel members only' : 'All app users';
  const picked = kinds?.welcome?.video_post_id ?? '';
  const s = settings;
  const hasOn = !!s && 'quiet_on' in s;
  const dailyAuto = by.daily;
  const nb = !!s && 'daily_audience' in s;
  const days = Number(dailyAuto?.delay2 ?? 14);
  const slots: number[] = [...(s?.daily_hours ?? [])].sort((a, b) => ((a + 24 - 9) % 24) - ((b + 24 - 9) % 24));
  while (slots.length < 4) slots.push(-1);

  return (
    <div className="space-y-5">
      {s && (
        <Card>
          <SectionTitle>Quiet hours</SectionTitle>
          <form action={actions.saveSettings} className="flex flex-wrap items-end gap-4">
            <input type="hidden" name="auto" value={s.auto_enabled ? '1' : '0'} />
            {hasOn && <input type="hidden" name="quiet_toggle" value="1" />}
            {hasOn && <Toggle name="quiet_on" on={s.quiet_on !== false} />}
            <Field label="Don't send between">
              <Select name="quiet_start" defaultValue={String(s.quiet_start)} className="w-40!">
                {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </Select>
            </Field>
            <Field label="and">
              <Select name="quiet_end" defaultValue={String(s.quiet_end)} className="w-40!">
                {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </Select>
            </Field>
            <Field label="Max per person per day">
              <Select name="daily_cap" defaultValue={String(s.daily_cap ?? 2)} className="w-28!">
                {[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </Field>
            <Submit className={btn()}>Save</Submit>
          </form>
          <p className="mt-3 text-sm text-gray-500">
            Applies to every automatic message. Anything due at night waits until the end of the quiet hours (India time). At most one automatic
            message every 2 hours per person, and never to admins. Messages you send yourself from “New message” are not held.
          </p>
        </Card>
      )}

      {dailyAuto && (
        <Card>
          <SectionTitle action={<span className="text-xs text-gray-500">{dailyAuto.sent_7d ?? 0} sent in the last 7 days</span>}>
            Daily messages to people who haven&apos;t paid
          </SectionTitle>
          <form action={actions.saveDaily} className="space-y-4">
            <input type="hidden" name="title" value={dailyAuto.title} /><input type="hidden" name="body" value={dailyAuto.body} />
            <div className="flex flex-wrap items-end gap-3">
              <Toggle on={dailyAuto.enabled} />
              {nb && (
                <>
                  <Field label="Send to">
                    <Select name="audience" defaultValue={s?.daily_audience ?? 'all'} className="w-56!">
                      <option value="all">Everyone who hasn&apos;t paid</option>
                      <option value="ads">Only ads installs</option>
                    </Select>
                  </Field>
                  <Field label="For">
                    <Select name="days" defaultValue={String(days)} className="w-48!">
                      {[...new Set([3, 7, 14, 30, days])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{n} days after install</option>)}
                    </Select>
                  </Field>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              {slots.map((h, i) => (
                <Field key={i} label={`Time ${i + 1}`}>
                  <Select name="hours" defaultValue={String(h)} className="w-40!">
                    <option value="-1">— not used —</option>
                    {HOURS.map((x) => <option key={x} value={x}>{hourLabel(x)}</option>)}
                  </Select>
                </Field>
              ))}
            </div>
            <p className="text-sm text-gray-500">
              Each phone gets the next message below at each time (India time). A time inside the quiet hours waits until they end. Skipped when the
              phone got another automatic message in the last 2 hours; stops as soon as they buy a plan.
            </p>
            <div className="space-y-3">
              {daily.map((m) => (
                <div key={m.pos} className="rounded-xl border border-gray-200 p-3">
                  <input type="hidden" name="pos" value={m.pos} />
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Message {m.pos} · <span className="normal-case">{SOURCE[m.source]?.label ?? m.source}</span>
                    </p>
                    <label className="inline-flex items-center gap-2 text-xs text-gray-600">
                      <input type="checkbox" name={`on_${m.pos}`} value="1" defaultChecked={m.enabled} />
                      Send this one
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Title" hint={`You can use ${SOURCE[m.source]?.vars ?? ''}`}>
                      <Input name={`title_${m.pos}`} defaultValue={m.title} maxLength={80} required />
                    </Field>
                    <Field label="Text"><Input name={`body_${m.pos}`} defaultValue={m.body} maxLength={240} /></Field>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs text-gray-500">
              Video messages show the video&apos;s picture and open it. Ads installs only get ads / general videos, organic installs organic / general
              ones. When there&apos;s no fitting video, the next message is sent instead.
            </p>
            <div className="flex items-center gap-3">
              <Submit className={btn()}>Save</Submit>
              <Badge tone="purple">{slots.filter((h) => h >= 0).length} a day</Badge>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <SectionTitle>Results · last 7 days</SectionTitle>
        {reportError ? <p className="text-sm text-amber-800">{reportError}</p> : rows.length === 0 ? (
          <p className="text-sm text-gray-500">No automatic messages delivered in the last 7 days yet.</p>
        ) : (
          <Table compact>
            <thead>
              <tr><Th>Message</Th><Th>Sent</Th><Th>Tapped</Th><Th>Paid within 24 h</Th><Th>Money from it</Th></tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {rows.map((r) => (
                <tr key={r.kind}>
                  <Td className="font-semibold text-gray-900" main>{REPORT_LABEL[r.kind] ?? r.kind}</Td>
                  <Td className="tabular-nums" label="Sent">{r.sent}</Td>
                  <Td className="whitespace-nowrap tabular-nums" label="Tapped">
                    {r.opened} <span className="text-xs text-gray-500">({r.sent > 0 ? Math.round((r.opened / r.sent) * 100) : 0}%)</span>
                  </Td>
                  <Td className="tabular-nums" label="Paid within 24 h">{r.kind === 'payment_approved' ? '—' : r.paid}</Td>
                  <Td className="font-semibold tabular-nums text-gray-900" label="Money from it">{r.kind === 'payment_approved' ? '—' : rupees(Number(r.revenue))}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="mt-3 text-xs text-gray-500">“Sent” counts phones that got the message. “Paid within 24 h” counts people who bought a plan in the 24 hours after it.</p>
      </Card>

      {!autos.length && <p className="text-sm text-gray-500">No automatic messages yet.</p>}

      {(by.payment_reminder || by.payment_failed || by.payment_approved || by.plan_ending || by.plan_ended) && (
        <Card>
          <SectionTitle>Payments &amp; plans</SectionTitle>
          <div className="divide-y divide-gray-200">
            <Row a={by.payment_reminder} v3={v3} icon="🛒" title="Payment reminder" action={actions.saveAuto}
              sub="When someone started paying but didn't finish. Tapping opens Premium. Stops as soon as they pay.">
              {by.payment_reminder && (
                <>
                  {v3 && (
                    <div className="flex flex-wrap items-end gap-3">
                      <Field label="1st reminder after"><Delay name="delay1" value={by.payment_reminder.delay1} options={[1, 2, 3]} unit="hour" /></Field>
                      <Field label="2nd reminder after"><Delay name="delay2" value={by.payment_reminder.delay2} options={[12, 24, 48]} unit="hour" /></Field>
                    </div>
                  )}
                  <Texts a={by.payment_reminder} vars="{plan} {price} {duration}" label1="1st" label2="2nd" />
                </>
              )}
            </Row>
            <Row a={by.payment_failed} v3={v3} icon="❌" title="Payment failed" action={actions.saveAuto}
              sub="Sent within minutes when the UPI app says the payment failed (at most once every 2 hours). Tapping opens Premium.">
              {by.payment_failed && <Texts a={by.payment_failed} vars="{plan} {price} {duration}" />}
            </Row>
            <Row a={by.payment_approved} v3={v3} icon="✅" title="Payment approved" action={actions.saveAuto}
              sub="Sent as soon as a payment is approved (by the UPI app, your bank's SMS or by you).">
              {by.payment_approved && <Texts a={by.payment_approved} vars="{plan} {price} {duration} {end_date}" />}
            </Row>
            <Row a={by.plan_ending} v3={v3} icon="⏰" title="Plan ending" action={actions.saveAuto}
              sub="Sent 1 day before a plan ends (not if they already bought a longer one). Tapping opens Premium.">
              {by.plan_ending && <Texts a={by.plan_ending} vars="{plan} {end_date}" />}
            </Row>
            <Row a={by.plan_ended} v3={v3} icon="🔚" title="Plan ended" action={actions.saveAuto}
              sub="Sent on the day a plan ends and again a few days later, unless they renewed. Tapping opens Premium.">
              {by.plan_ended && (
                <>
                  {v3 && <Field label="2nd message after"><Delay name="delay2" value={by.plan_ended.delay2} options={[2, 3, 5, 7]} unit="day" /></Field>}
                  <Texts a={by.plan_ended} vars="{plan} {from_price} (cheapest plan)" label1="On the day" label2="Later" />
                </>
              )}
            </Row>
          </div>
        </Card>
      )}

      {(by.welcome || by.come_back) && (
        <Card>
          <SectionTitle>Watching</SectionTitle>
          <div className="divide-y divide-gray-200">
            <Row a={by.welcome} v3={v3} icon="👋" title="Welcome video" action={actions.saveAuto}
              sub="Once per new install that hasn't watched anything yet, with the video's picture. Tapping opens the video.">
              {by.welcome && (
                <>
                  {v3 && (
                    <div className="flex flex-wrap items-end gap-3">
                      <Field label="Send after"><Delay name="delay1" value={by.welcome.delay1} options={[1, 3, 6, 12]} unit="hour" /></Field>
                      <Field label="Video">
                        <Select name="video_post_id" defaultValue={picked} className="w-72!">
                          <option value="">Most watched today (automatic)</option>
                          {picked && !posts.some((p) => p.id === picked) && <option value={picked}>Chosen video</option>}
                          {posts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </Select>
                      </Field>
                    </div>
                  )}
                  <Texts a={by.welcome} vars="{title} {channel}" />
                  <p className="text-xs text-gray-500">Ads installs get ads videos, organic installs get organic videos. A chosen video that a phone can&apos;t see is swapped for the most watched one.</p>
                </>
              )}
            </Row>
            <Row a={by.come_back} v3={v3} icon="💤" title="Come back" action={actions.saveAuto}
              sub="To phones that haven't opened the app for a while, with the newest video's picture. Tapping opens it.">
              {by.come_back && (
                <>
                  {v3 && (
                    <div className="flex flex-wrap items-end gap-3">
                      <Field label="1st after"><Delay name="delay1" value={by.come_back.delay1} options={[3, 4, 5, 7]} unit="day" /></Field>
                      <Field label="2nd after"><Delay name="delay2" value={by.come_back.delay2} options={[6, 7, 10, 14]} unit="day" /></Field>
                      {'title3' in by.come_back && <Field label="3rd after"><Delay name="delay3" value={by.come_back.delay3 ?? 14} options={[14, 21, 30]} unit="day" /></Field>}
                    </div>
                  )}
                  <Texts a={by.come_back} vars="{title} {channel} {count} (new videos) {more} (the rest)" label1="1st" label2="2nd" label3="3rd" />
                  {!('title3' in by.come_back) && <p className="text-xs text-amber-800">Third come-back message: {MISSING_NOTE}</p>}
                </>
              )}
            </Row>
          </div>
        </Card>
      )}

      <Card>
        <SectionTitle action={<span className="text-xs text-gray-500">{nvSent} sent in the last 7 days</span>}>New videos</SectionTitle>
        {nv ? (
          <form action={actions.saveAuto} className="space-y-4">
            <input type="hidden" name="kind" value="new_videos" /><input type="hidden" name="v3" value="1" />
            <div className="flex flex-wrap items-end gap-4">
              <Toggle on={nv.enabled} />
              <Field label="When a new video goes live, tell">
                <Select name="nv_mode" defaultValue={nv.nv_mode ?? 'all'} className="w-56!">
                  <option value="all">All app users</option>
                  <option value="members">Channel members only</option>
                </Select>
              </Field>
              <Field label="At most">
                <Select name="interval_hours" defaultValue={String(nv.interval_hours ?? 4)} className="w-56!">
                  {[...new Set([1, 2, 4, 6, 12, 24, Number(nv.interval_hours ?? 4)])].sort((x, y) => x - y).map((h) => (
                    <option key={h} value={h}>1 message every {h} hour{h === 1 ? '' : 's'}</option>))}
                </Select>
              </Field>
            </div>
            <div className={grid}>
              <Field label="Title (one new video)" hint="{channel} {title}"><Input name="title" defaultValue={nv.title} maxLength={80} required /></Field>
              <Field label="Text"><Input name="body" defaultValue={nv.body} maxLength={240} /></Field>
            </div>
            <p className="text-xs text-gray-500">
              Sent with the video&apos;s picture; tapping opens the video. Ads-only videos go only to ads installs. Only videos that go live after you
              turn this on are announced.
            </p>
            <Submit className={btn()}>Save</Submit>
          </form>
        ) : (
          // Older database: only the on/off switch exists (admin_push_settings_save).
          <form action={actions.saveSettings} className="flex flex-wrap items-center gap-4">
            <input type="hidden" name="quiet_start" value={s?.quiet_start ?? 23} /><input type="hidden" name="quiet_end" value={s?.quiet_end ?? 9} />
            <input type="hidden" name="daily_cap" value={s?.daily_cap ?? 2} />
            <Toggle name="auto" on={!!s?.auto_enabled} />
            <Submit className={btn()}>Save</Submit>
          </form>
        )}

        <div className="mt-5">
          {!channels ? <p className="text-sm text-amber-800">{channelsNote}</p> : (
            <Table>
              <thead><tr><Th>Channel</Th><Th>Members</Th><Th>Tell about new videos</Th></tr></thead>
              <tbody className="divide-y divide-gray-200">
                {channels.map((c) => (
                  <tr key={c.id}>
                    <Td className="font-semibold text-gray-900" main>{c.name}</Td>
                    <Td className="tabular-nums" label="Members">{count(c.members)}</Td>
                    <Td label="Tell about new videos">
                      <form action={actions.saveChannelMode} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="channel_id" value={c.id} />
                        <Select name="mode" defaultValue={c.mode ?? 'default'} className="w-56!" aria-label={`New videos from ${c.name}`}>
                          <option value="default">Default ({defaultLabel})</option>
                          <option value="all">All app users</option>
                          <option value="members">Channel members only</option>
                          <option value="off">Off</option>
                        </Select>
                        <Submit className={btn('secondary')}>Save</Submit>
                      </form>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      </Card>

      {/* SkyKeep only: what each {placeholder} becomes on the phone. */}
      <Card>
        <SectionTitle>Placeholders you can use</SectionTitle>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
          {PLACEHOLDERS.map(([k, what]) => (
            <div key={k} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <dt><code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-semibold">{`{${k}}`}</code></dt>
              <dd className="min-w-0 text-gray-600">{what} <span className="text-xs text-gray-400">· e.g. {EXAMPLE[k]}</span></dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
