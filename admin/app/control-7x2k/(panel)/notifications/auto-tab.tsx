import type { ReactNode } from 'react';
import { Submit } from '@/components/ui';
import { Badge, SectionTitle, Stat } from '@/components/admin';
import { count, hourLabel, rupees } from '@/lib/format';
import { MISSING_NOTE } from '@/lib/rpc';
import { AutoSwitch, PhonePreview } from './auto-client';
import { EXAMPLE } from './examples';

// The "Automatic" tab of Notifications (Flixvault's push-auto / push-schedule layout, SkyKeep's colours):
// summary strip, 7-day results, then one card per automatic message grouped by what it is for, with an on/off switch,
// a phone preview and an "Edit" fold-out. All saving goes through the server actions handed in from page.tsx.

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

/** "9:00" — hours in the read-only summaries (pickers keep "09:00"). */
const hr = (h: number) => `${h}:00`;
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const tapRate = (opened: number, sent: number) => (sent > 0 ? `${Math.round((opened / sent) * 100)}%` : '—');
const HOURS = Array.from({ length: 24 }, (_, h) => h);

type Delay = { field: 'delay1' | 'delay2' | 'delay3'; options: number[]; unit: 'hour' | 'day'; fallback: number };
type Step = { label: string; title: 'title' | 'title2' | 'title3'; body: 'body' | 'body2' | 'body3'; delay?: Delay; after?: (a: Auto) => string };
type Meta = { name: string; icon: string; when: (a: Auto) => string; vars: string[]; steps: Step[]; note?: string };

const d = (a: Auto, k: Delay) => Number(a[k.field] ?? k.fallback);
const S1 = { title: 'title', body: 'body' } as const, S2 = { title: 'title2', body: 'body2' } as const, S3 = { title: 'title3', body: 'body3' } as const;
const CB = [
  { field: 'delay1', options: [3, 4, 5, 7], unit: 'day', fallback: 4 },
  { field: 'delay2', options: [6, 7, 10, 14], unit: 'day', fallback: 7 },
  { field: 'delay3', options: [14, 21, 30], unit: 'day', fallback: 14 },
] as const satisfies Delay[];
const PR = [
  { field: 'delay1', options: [1, 2, 3], unit: 'hour', fallback: 1 },
  { field: 'delay2', options: [12, 24, 48], unit: 'hour', fallback: 24 },
] as const satisfies Delay[];
const WEL = { field: 'delay1', options: [1, 3, 6, 12], unit: 'hour', fallback: 3 } as const satisfies Delay;
const PE = { field: 'delay2', options: [2, 3, 5, 7], unit: 'day', fallback: 3 } as const satisfies Delay;

const META: Record<string, Meta> = {
  welcome: {
    name: 'Welcome', icon: '👋', vars: ['title', 'channel'],
    when: (a) => `${plural(d(a, WEL), 'hour')} after someone installs`,
    steps: [{ label: 'Message', ...S1, delay: WEL }],
    note: 'Once per new install that has not watched anything yet. Shows the video’s picture and opens it.',
  },
  come_back: {
    name: 'Come back', icon: '💤', vars: ['title', 'channel', 'count', 'more'],
    when: (a) => `${and(CB.map((k) => String(d(a, k))))} days after their last visit`,
    steps: [
      { label: '1st', ...S1, delay: CB[0], after: (a) => `after ${plural(d(a, CB[0]), 'day')}` },
      { label: '2nd', ...S2, delay: CB[1], after: (a) => `after ${plural(d(a, CB[1]), 'day')}` },
      { label: '3rd', ...S3, delay: CB[2], after: (a) => `after ${plural(d(a, CB[2]), 'day')}` },
    ],
    note: 'For phones that have not opened the app for a while. Opens the newest video.',
  },
  payment_reminder: {
    name: 'Payment reminder', icon: '🛒', vars: ['plan', 'price', 'duration'],
    when: (a) => `${plural(d(a, PR[0]), 'hour')}, then ${plural(d(a, PR[1]), 'hour')} after an unfinished payment`,
    steps: [
      { label: '1st', ...S1, delay: PR[0], after: (a) => `after ${plural(d(a, PR[0]), 'hour')}` },
      { label: '2nd', ...S2, delay: PR[1], after: (a) => `after ${plural(d(a, PR[1]), 'hour')}` },
    ],
    note: 'When someone started paying but did not finish. Stops as soon as they pay. Opens the plans page.',
  },
  payment_failed: {
    name: 'Payment didn’t go through', icon: '❌', vars: ['plan', 'price', 'duration'],
    when: () => 'Right away when the UPI app says a payment failed',
    steps: [{ label: 'Message', ...S1 }],
    note: 'At most once every 2 hours per person. Opens the plans page.',
  },
  payment_approved: {
    name: 'Plan active', icon: '✅', vars: ['plan', 'price', 'duration', 'end_date'],
    when: () => 'Right away when a payment is approved',
    steps: [{ label: 'Message', ...S1 }],
  },
  plan_ending: {
    name: 'Ends tomorrow', icon: '⏰', vars: ['plan', 'end_date'],
    when: () => '1 day before a plan ends',
    steps: [{ label: 'Message', ...S1 }],
    note: 'Not sent when they already bought a longer plan. Opens the plans page.',
  },
  plan_ended: {
    name: 'Plan ended', icon: '🔚', vars: ['plan', 'from_price'],
    when: (a) => `On the day a plan ends, then ${plural(d(a, PE), 'day')} later`,
    steps: [
      { label: 'On the day', ...S1 },
      { label: 'Later', ...S2, delay: PE, after: (a) => `after ${plural(d(a, PE), 'day')}` },
    ],
    note: 'Not sent when they renewed. Opens the plans page.',
  },
};

const SECTIONS: { title: string; about: string; kinds: string[] }[] = [
  { title: 'Getting started', about: 'The first message a new phone gets.', kinds: ['welcome'] },
  { title: 'Bring people back', about: 'For people who stopped opening the app, or have not bought a plan yet.', kinds: ['come_back', 'daily'] },
  { title: 'Payments', about: 'Sent around a payment. Reminders stop as soon as the person pays.', kinds: ['payment_reminder', 'payment_failed', 'payment_approved'] },
  { title: 'Plan ending', about: 'Ask people to renew before and after their plan runs out.', kinds: ['plan_ending', 'plan_ended'] },
];

const SOURCE: Record<string, string> = {
  trending: 'Most watched video', newest: 'Newest video', premium: 'A premium video', channel: 'A channel', plan: 'Plan offer', watched: 'A video they previewed',
};
const SOURCE_VARS: Record<string, string[]> = {
  trending: ['title', 'channel', 'views'], newest: ['title', 'channel'], premium: ['title', 'channel', 'trial_price', 'trial_duration'],
  watched: ['title', 'channel'], channel: ['channel', 'count', 'title'],
  plan: ['trial_price', 'trial_duration', 'from_price', 'best_plan', 'best_price', 'best_duration'],
};

const REPORT: [string, string][] = [
  ['welcome', 'Welcome'], ['come_back', 'Come back · 1st'], ['come_back_2', 'Come back · 2nd'], ['come_back_3', 'Come back · 3rd'],
  ['daily', 'Daily messages'], ['nonbuyer', 'Daily messages'], ['payment_reminder', 'Payment reminder · 1st'], ['payment_reminder_2', 'Payment reminder · 2nd'],
  ['payment_failed', 'Payment didn’t go through'], ['payment_approved', 'Plan active'], ['plan_ending', 'Ends tomorrow'],
  ['plan_ended', 'Plan ended · on the day'], ['plan_ended_2', 'Plan ended · later'], ['new_videos', 'New videos'], ['new_video', 'New videos'],
];
const REPORT_LABEL = Object.fromEntries(REPORT);
const REPORT_ORDER = REPORT.map(([k]) => k);

export const PLACEHOLDERS: [string, string][] = [
  ['title', 'Name of the video'], ['channel', 'Name of the channel'], ['plan', 'Name of the plan they picked'],
  ['price', 'Price of that plan (number only, add ₹ yourself)'], ['duration', 'Length of that plan'], ['end_date', 'Date their plan ends'],
  ['count', 'How many new videos (or videos in the channel)'], ['more', 'How many new videos besides {title}'],
  ['views', 'How many people watched it in the last 24 hours'], ['from_price', 'Price of the cheapest plan'],
  ['trial_price', 'Price of the trial plan'], ['trial_duration', 'Length of the trial plan'], ['best_plan', 'Name of the best-value plan'],
  ['best_price', 'Price of the best-value plan'], ['best_duration', 'Length of the best-value plan'],
];

const Vars = ({ vars }: { vars: string[] }) => (
  <p className="text-xs text-muted">You can use {vars.map((v, i) => <span key={v}>{i ? ' ' : ''}<code className="rounded bg-bg px-1 text-ink">{`{${v}}`}</code></span>)}</p>
);

function Fold({ children, label = 'Edit' }: { children: ReactNode; label?: string }) {
  return (
    <details className="group rounded-xl border border-line">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-sm font-medium text-accent [&::-webkit-details-marker]:hidden">
        <span><span className="group-open:hidden">{label}</span><span className="hidden group-open:inline">Hide</span></span>
        <span aria-hidden="true" className="text-muted transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="space-y-4 border-t border-line px-4 py-4">{children}</div>
    </details>
  );
}

function Header({ icon, name, when, right }: { icon: string; name: string; when: ReactNode; right: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-lg">{icon}</span>
        <div className="min-w-0">
          <h3 className="font-semibold text-ink">{name}</h3>
          <p className="text-sm text-muted">{when}</p>
        </div>
      </div>
      {right}
    </div>
  );
}

const Sent = ({ sent, opened }: { sent: number; opened: number }) => (
  <p className="text-xs text-muted">Last 7 days: <b className="text-ink">{count(sent)}</b> sent · <b className="text-ink">{count(opened)}</b> opened ({tapRate(opened, sent)})</p>
);

const cardCls = 'min-w-0 space-y-4 rounded-2xl border border-line bg-white p-5 shadow-sm';

function DelaySelect({ id, k, value, label }: { id: string; k: Delay; value: number; label: string }) {
  const list = k.options.includes(value) ? k.options : [...k.options, value].sort((x, y) => x - y);
  return (
    <div><label className="label" htmlFor={id}>{label}</label>
      <select id={id} name={k.field} className="input w-40" defaultValue={String(value)}>
        {list.map((n) => <option key={n} value={n}>{plural(n, k.unit)}</option>)}
      </select></div>
  );
}

function AutoCard({ a, meta, v3, welcomeVideo, posts, action }: {
  a: Auto; meta: Meta; v3: boolean; welcomeVideo: string; posts: { id: string; name: string }[]; action: Action;
}) {
  // A step shows when the database has it: title2 is null for one-message kinds, title3 only exists after Flixvault's update.
  const steps = meta.steps.filter((s) => s.title === 'title' || (s.title === 'title2' ? a.title2 !== null : 'title3' in a));
  const missing3 = a.kind === 'come_back' && !('title3' in a);
  const many = steps.length > 1;
  return (
    <form action={action} className={cardCls}>
      <input type="hidden" name="kind" value={a.kind} />
      {v3 && <input type="hidden" name="v3" value="1" />}
      <Header icon={meta.icon} name={meta.name} when={meta.when(a)} right={<AutoSwitch on={a.enabled} label={`${meta.name} on or off`} />} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s) => (
          <PhonePreview key={s.title} title={String(a[s.title] ?? '')} body={String(a[s.body] ?? '')} titleName={s.title} bodyName={s.body}
            label={many ? `${s.label}${s.after ? ` · ${s.after(a)}` : ''}` : undefined} muted={!a.enabled} />
        ))}
      </div>
      <Sent sent={a.sent_7d} opened={a.opened_7d} />
      <Fold label="Edit text and timing">
        {v3 && (steps.some((s) => s.delay) || a.kind === 'welcome') && (
          <div className="flex flex-wrap items-end gap-3">
            {steps.filter((s) => s.delay).map((s) => (
              <DelaySelect key={s.title} id={`${s.delay!.field}-${a.kind}`} k={s.delay!} value={d(a, s.delay!)}
                label={many ? `${s.label} message after` : 'Send after'} />
            ))}
            {a.kind === 'welcome' && (
              <div className="min-w-0 flex-1 basis-64"><label className="label" htmlFor="v-welcome">Video</label>
                <select id="v-welcome" name="video_post_id" className="input" defaultValue={welcomeVideo}>
                  <option value="">Most watched today (automatic)</option>
                  {welcomeVideo && !posts.some((p) => p.id === welcomeVideo) && <option value={welcomeVideo}>Chosen video</option>}
                  {posts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select></div>
            )}
          </div>
        )}
        <div className={`grid gap-4 ${many ? 'lg:grid-cols-2' : ''}`}>
          {steps.map((s) => {
            const id = `${s.title}-${a.kind}`;
            return (
              <fieldset key={s.title} className="min-w-0 space-y-2">
                {many && <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{s.label} message{s.after ? ` · ${s.after(a)}` : ''}</legend>}
                <div><label className="label" htmlFor={id}>Title</label>
                  <input id={id} name={s.title} className="input" maxLength={80} defaultValue={String(a[s.title] ?? '')} required /></div>
                <div><label className="label" htmlFor={`${s.body}-${a.kind}`}>Text</label>
                  <textarea id={`${s.body}-${a.kind}`} name={s.body} className="input" maxLength={240} rows={2} defaultValue={String(a[s.body] ?? '')} /></div>
              </fieldset>
            );
          })}
        </div>
        {missing3 && <p className="text-xs text-amber-800">Third come-back message: {MISSING_NOTE}</p>}
        <Vars vars={meta.vars} />
        {meta.note && <p className="text-xs text-muted">{meta.note}</p>}
        <Submit>Save</Submit>
      </Fold>
    </form>
  );
}

function DailyCard({ a, msgs, s, action }: { a: Auto; msgs: Daily[]; s: Settings | null | undefined; action: Action }) {
  const hours = [...(s?.daily_hours ?? [])].sort((x, y) => ((x + 24 - 6) % 24) - ((y + 24 - 6) % 24));
  const days = Number(a.delay2 ?? 14);
  const nb = !!s && 'daily_audience' in s; // audience + days can be changed (Flixvault's admin_push_nonbuyer_save)
  const audience = s?.daily_audience ?? 'all';
  const on = msgs.filter((m) => m.enabled).length;
  return (
    <form action={action} className={cardCls}>
      <input type="hidden" name="title" value={a.title} /><input type="hidden" name="body" value={a.body} />
      <Header icon="📅" name="Daily messages" when={`A few times a day, for ${plural(days, 'day')} after sign-up, to people who haven’t bought a plan`}
        right={<AutoSwitch on={a.enabled} label="Daily messages on or off" />} />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-muted">Sent at</span>
        {hours.length ? hours.map((h) => <Badge key={h} tone="accent">{hr(h)}</Badge>) : <Badge tone="amber">No times chosen</Badge>}
        <span className="text-xs text-muted">IST</span>
        <span className="mx-1 hidden h-4 w-px bg-line sm:inline-block" />
        <Badge tone="blue">First {plural(days, 'day')} after sign-up</Badge>
        <Badge tone="purple">{audience === 'ads' ? 'Ads installs who haven’t paid' : 'Everyone who hasn’t paid'}</Badge>
        <Badge>{on} of {msgs.length} messages on</Badge>
      </div>
      <p className="text-xs text-muted">At each time a phone gets the next message on this list. Stops as soon as they buy a plan.</p>
      <ol className="grid gap-3 lg:grid-cols-2">
        {msgs.map((m) => (
          <li key={m.pos} className="min-w-0 space-y-3 rounded-xl border border-line p-4">
            <input type="hidden" name="pos" value={m.pos} />
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent/10 text-xs font-bold text-accent">{m.pos}</span>
                <Badge>{SOURCE[m.source] ?? m.source}</Badge>
              </div>
              <AutoSwitch name={`on_${m.pos}`} on={m.enabled} label={`Daily message ${m.pos} on or off`} />
            </div>
            <PhonePreview title={m.title} body={m.body} titleName={`title_${m.pos}`} bodyName={`body_${m.pos}`} muted={!m.enabled || !a.enabled} />
            <Fold>
              <div><label className="label" htmlFor={`dt-${m.pos}`}>Title</label>
                <input id={`dt-${m.pos}`} name={`title_${m.pos}`} className="input" maxLength={80} defaultValue={m.title} required /></div>
              <div><label className="label" htmlFor={`db-${m.pos}`}>Text</label>
                <textarea id={`db-${m.pos}`} name={`body_${m.pos}`} className="input" maxLength={240} rows={2} defaultValue={m.body} /></div>
              <Vars vars={SOURCE_VARS[m.source] ?? []} />
              <Submit>Save</Submit>
            </Fold>
          </li>
        ))}
        {!msgs.length && <li className="text-sm text-muted">No daily messages yet.</li>}
      </ol>
      <Sent sent={a.sent_7d} opened={a.opened_7d} />
      <Fold label="Edit times and who gets them">
        <div>
          <p className="label">Times (India time)</p>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-8 lg:grid-cols-12">
            {HOURS.map((h) => (
              <label key={h} className="flex items-center gap-1.5 rounded-lg border border-line px-2 py-1.5 text-xs tabular-nums has-[:checked]:border-accent has-[:checked]:bg-accent/10 has-[:checked]:text-accent">
                <input type="checkbox" name="hours" value={h} defaultChecked={(s?.daily_hours ?? []).includes(h)} className="accent-accent" />{hourLabel(h)}
              </label>
            ))}
          </div>
        </div>
        {nb && (
          <div className="flex flex-wrap items-end gap-3">
            <div><label className="label" htmlFor="d-aud">Send to</label>
              <select id="d-aud" name="audience" className="input w-64" defaultValue={audience}>
                <option value="all">Everyone who hasn’t paid</option><option value="ads">Only ads installs who haven’t paid</option>
              </select></div>
            <div><label className="label" htmlFor="d-days">For</label>
              <select id="d-days" name="days" className="input w-52" defaultValue={String(days)}>
                {[...new Set([3, 7, 14, 30, days])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{plural(n, 'day')} after sign-up</option>)}
              </select></div>
          </div>
        )}
        <p className="text-xs text-muted">A time inside quiet hours waits until they end. Skipped when the phone got another automatic message in the last 2 hours.</p>
        <Submit>Save daily messages</Submit>
      </Fold>
    </form>
  );
}

function NewVideosCard({ nv, sent, opened, channels, channelsNote, settings, saveAuto, saveSettings, saveChannelMode }: {
  nv: Kind | null; sent: number; opened: number; channels: ChannelMode[] | null; channelsNote: string; settings: Settings | null | undefined;
  saveAuto: Action; saveSettings: Action; saveChannelMode: Action;
}) {
  const on = nv ? nv.enabled : !!settings?.auto_enabled;
  const every = Number(nv?.interval_hours ?? 4);
  const defLabel = nv?.nv_mode === 'members' ? 'channel followers only' : 'everyone allowed to see it';
  return (
    <section className={cardCls}>
      {nv ? (
        <form action={saveAuto} className="space-y-4">
          <input type="hidden" name="kind" value="new_videos" /><input type="hidden" name="v3" value="1" />
          <Header icon="🎬" name="New videos" when={`When a channel posts a new video · at most 1 every ${plural(every, 'hour')}`}
            right={<AutoSwitch on={on} label="New videos on or off" />} />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <PhonePreview title={nv.title} body={nv.body} titleName="title" bodyName="body" muted={!on} />
          </div>
          <Sent sent={sent} opened={opened} />
          <Fold label="Edit text and who hears about it">
            <div className="flex flex-wrap items-end gap-3">
              <div><label className="label" htmlFor="nv-mode">Tell</label>
                <select id="nv-mode" name="nv_mode" className="input w-64" defaultValue={nv.nv_mode ?? 'all'}>
                  <option value="all">Everyone allowed to see it</option><option value="members">Channel followers only</option>
                </select></div>
              <div><label className="label" htmlFor="nv-every">At most</label>
                <select id="nv-every" name="interval_hours" className="input w-56" defaultValue={String(every)}>
                  {[...new Set([1, 2, 4, 6, 12, 24, every])].sort((x, y) => x - y).map((h) => <option key={h} value={h}>1 message every {plural(h, 'hour')}</option>)}
                </select></div>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div><label className="label" htmlFor="nv-t">Title</label><input id="nv-t" name="title" className="input" maxLength={80} defaultValue={nv.title} required /></div>
              <div><label className="label" htmlFor="nv-b">Text</label><textarea id="nv-b" name="body" className="input" maxLength={240} rows={2} defaultValue={nv.body} /></div>
            </div>
            <Vars vars={['title', 'channel']} />
            <p className="text-xs text-muted">Only videos that go live after you turn this on are announced. Ads-only videos go only to ads installs.</p>
            <Submit>Save</Submit>
          </Fold>
        </form>
      ) : (
        // Older database: only the on/off switch exists (admin_push_settings_save).
        <form action={saveSettings} className="space-y-3">
          <input type="hidden" name="quiet_start" value={settings?.quiet_start ?? 23} /><input type="hidden" name="quiet_end" value={settings?.quiet_end ?? 9} />
          <input type="hidden" name="daily_cap" value={settings?.daily_cap ?? 2} />
          <Header icon="🎬" name="New videos" when="When a channel posts a new video" right={<AutoSwitch name="auto" on={on} label="New videos on or off" />} />
          <Sent sent={sent} opened={opened} />
        </form>
      )}
      <div className="border-t border-line pt-4">
        <h4 className="text-sm font-semibold text-ink">Per channel</h4>
        <p className="mb-3 text-xs text-muted">Choose who hears about each channel’s new videos. “Default” follows the setting above ({defLabel}).</p>
        {!channels ? <p className="text-sm text-amber-800">{channelsNote}</p> : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {channels.map((c) => (
              <li key={c.id}>
                <form action={saveChannelMode} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <input type="hidden" name="channel_id" value={c.id} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{c.name}</p>
                    <p className="text-xs text-muted">{count(c.members)} followers</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select name="mode" aria-label={`New videos from ${c.name}`} className="input w-52" defaultValue={c.mode ?? 'default'}>
                      <option value="default">Default</option><option value="all">Everyone allowed to see it</option>
                      <option value="members">Channel followers only</option><option value="off">Off</option>
                    </select>
                    <Submit className="btn-ghost">Save</Submit>
                  </div>
                </form>
              </li>
            ))}
            {!channels.length && <li className="px-4 py-3 text-sm text-muted">No channels.</li>}
          </ul>
        )}
      </div>
    </section>
  );
}

function Results({ rows, error }: { rows: ReportRow[]; error: string | null }) {
  const sorted = [...rows].sort((x, y) => REPORT_ORDER.indexOf(x.kind) - REPORT_ORDER.indexOf(y.kind));
  const money = (r: ReportRow) => r.kind !== 'payment_approved';
  const tot = sorted.reduce((t, r) => ({ sent: t.sent + Number(r.sent), opened: t.opened + Number(r.opened),
    paid: t.paid + (money(r) ? Number(r.paid) : 0), revenue: t.revenue + (money(r) ? Number(r.revenue) : 0) }), { sent: 0, opened: 0, paid: 0, revenue: 0 });
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-white shadow-sm">
      <div className="px-5 pt-5">
        <SectionTitle className="mb-1">Results · last 7 days</SectionTitle>
        <p className="mb-4 text-xs text-muted">“Paid” counts people who bought a plan within 24 hours of the message, and ₹ is what they paid.</p>
      </div>
      {error ? <p className="px-5 pb-5 text-sm text-amber-800">{error}</p> : !sorted.length ? (
        <p className="px-5 pb-5 text-sm text-muted">No automatic messages delivered in the last 7 days yet.</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto border-t border-line sm:block">
            <table className="table">
              <thead><tr><th>Message</th><th className="text-right">Sent</th><th className="text-right">Opened</th><th className="text-right">Paid</th><th className="text-right">₹ Revenue</th></tr></thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.kind}>
                    <td className="font-medium">{REPORT_LABEL[r.kind] ?? META[r.kind]?.name ?? r.kind}</td>
                    <td className="text-right tabular-nums">{count(r.sent)}</td>
                    <td className="whitespace-nowrap text-right tabular-nums">{count(r.opened)} <span className="text-xs text-muted">({tapRate(r.opened, r.sent)})</span></td>
                    <td className="text-right tabular-nums">{money(r) ? count(r.paid) : '—'}</td>
                    <td className="text-right font-semibold tabular-nums">{money(r) ? rupees(r.revenue) : '—'}</td>
                  </tr>
                ))}
                <tr className="bg-bg font-semibold">
                  <td>Total</td><td className="text-right tabular-nums">{count(tot.sent)}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">{count(tot.opened)} <span className="text-xs font-normal text-muted">({tapRate(tot.opened, tot.sent)})</span></td>
                  <td className="text-right tabular-nums">{count(tot.paid)}</td><td className="text-right tabular-nums">{rupees(tot.revenue)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {/* Phones: one small block per message instead of a wide table. */}
          <ul className="divide-y divide-line border-t border-line sm:hidden">
            {sorted.map((r) => (
              <li key={r.kind} className="px-5 py-3">
                <p className="text-sm font-medium text-ink">{REPORT_LABEL[r.kind] ?? META[r.kind]?.name ?? r.kind}</p>
                <dl className="mt-1 grid grid-cols-4 gap-2 text-xs">
                  <div><dt className="text-muted">Sent</dt><dd className="font-semibold tabular-nums text-ink">{count(r.sent)}</dd></div>
                  <div><dt className="text-muted">Opened</dt><dd className="font-semibold tabular-nums text-ink">{count(r.opened)}</dd></div>
                  <div><dt className="text-muted">Paid</dt><dd className="font-semibold tabular-nums text-ink">{money(r) ? count(r.paid) : '—'}</dd></div>
                  <div><dt className="text-muted">₹</dt><dd className="font-semibold tabular-nums text-ink">{money(r) ? rupees(r.revenue) : '—'}</dd></div>
                </dl>
              </li>
            ))}
            <li className="bg-bg px-5 py-3 text-xs"><b className="text-ink">Total:</b> {count(tot.sent)} sent · {count(tot.opened)} opened · {count(tot.paid)} paid · <b className="text-ink">{rupees(tot.revenue)}</b></li>
          </ul>
        </>
      )}
    </section>
  );
}

function ScheduleCard({ s, action }: { s: Settings | null | undefined; action: Action }) {
  const hasOn = !!s && 'quiet_on' in s;
  return (
    <form action={action} className={cardCls}>
      <input type="hidden" name="auto" value={s?.auto_enabled ? '1' : '0'} />
      {hasOn && <input type="hidden" name="quiet_toggle" value="1" />}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-ink">Schedule &amp; quiet hours</h3>
          <p className="text-sm text-muted">Applies to every automatic message.</p>
        </div>
        {hasOn && <AutoSwitch name="quiet_on" on={s?.quiet_on !== false} label="Quiet hours on or off" autoSave={false} />}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className="label" htmlFor="s-qs">Quiet from (IST)</label>
          <select id="s-qs" name="quiet_start" className="input" defaultValue={String(s?.quiet_start ?? 23)}>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select></div>
        <div><label className="label" htmlFor="s-qe">Quiet until (IST)</label>
          <select id="s-qe" name="quiet_end" className="input" defaultValue={String(s?.quiet_end ?? 9)}>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select></div>
        <div><label className="label" htmlFor="s-cap">Max per person per day</label>
          <select id="s-cap" name="daily_cap" className="input" defaultValue={String(s?.daily_cap ?? 2)}>{[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
      </div>
      <p className="text-xs text-muted">Nothing is sent in quiet hours; anything due waits until they end. At most one automatic message every 2 hours per person, and never to admins.</p>
      <Submit>Save</Submit>
    </form>
  );
}

function Placeholders() {
  return (
    <section className={cardCls}>
      <div>
        <h3 className="font-semibold text-ink">Placeholders you can use</h3>
        <p className="text-sm text-muted">Type these in a title or text and each phone sees the real value. The previews above use the example values shown here.</p>
      </div>
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
        {PLACEHOLDERS.map(([k, what]) => (
          <div key={k} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <dt><code className="rounded bg-accent/10 px-1.5 py-0.5 text-xs font-semibold text-accent">{`{${k}}`}</code></dt>
            <dd className="min-w-0 text-slate-600">{what} <span className="text-xs text-muted">· e.g. {EXAMPLE[k]}</span></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function AutoTab({ autos, kinds, channels, channelsNote, settings, daily, report, reportError, phones, posts, actions }: {
  autos: Auto[]; kinds: Record<string, Kind> | null; channels: ChannelMode[] | null; channelsNote: string; settings: Settings | null | undefined;
  daily: Daily[]; report: ReportRow[]; reportError: string | null; phones: number | null | undefined; posts: { id: string; name: string }[];
  actions: { saveAuto: Action; saveDaily: Action; saveSettings: Action; saveChannelMode: Action };
}) {
  const byKind = Object.fromEntries(autos.map((a) => [a.kind, a]));
  const nv = kinds?.new_videos ?? null;
  const nvOn = nv ? nv.enabled : !!settings?.auto_enabled;
  const total = autos.length + 1; // + new videos
  const onCount = autos.filter((a) => a.enabled).length + (nvOn ? 1 : 0);
  const sent7 = report.length ? report.reduce((t, r) => t + Number(r.sent), 0) : autos.reduce((t, a) => t + Number(a.sent_7d ?? 0), 0);
  const quietOn = settings ? settings.quiet_on !== false && settings.quiet_start !== settings.quiet_end : false;
  const nvSent = report.filter((r) => r.kind === 'new_videos' || r.kind === 'new_video');
  const v3 = !!kinds;
  const card = (k: string) => {
    const a = byKind[k];
    if (!a) return null;
    if (k === 'daily') return <DailyCard key={k} a={a} msgs={daily} s={settings} action={actions.saveDaily} />;
    const meta = META[k];
    return meta ? <AutoCard key={k} a={a} meta={meta} v3={v3} welcomeVideo={kinds?.welcome?.video_post_id ?? ''} posts={posts} action={actions.saveAuto} /> : null;
  };
  const known = new Set(SECTIONS.flatMap((x) => x.kinds));
  const others = autos.filter((a) => !known.has(a.kind) && META[a.kind]);
  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="Automatic messages on" value={`${onCount} of ${total}`} icon="⟳" tone="accent" />
        <Stat label="Phones that can receive" value={count(phones)} icon="📱" tone="blue" />
        <Stat label="Sent in last 7 days" value={count(sent7)} icon="✉" tone="green" />
        <Stat label="Quiet hours" value={quietOn ? `${hr(settings!.quiet_start)}–${hr(settings!.quiet_end)}` : 'Off'} hint={quietOn ? `IST · max ${settings?.daily_cap ?? 2} a day per person` : undefined}
          icon="☾" tone="purple" small={false} />
      </div>

      <Results rows={report} error={reportError} />

      {!autos.length && <p className="text-sm text-muted">No automatic messages yet.</p>}
      {SECTIONS.map((sec) => {
        const cards = sec.kinds.map(card).filter(Boolean);
        if (!cards.length) return null;
        return (
          <section key={sec.title} className="space-y-3">
            <div>
              <h2 className="text-lg font-semibold text-ink">{sec.title}</h2>
              <p className="text-sm text-muted">{sec.about}</p>
            </div>
            {cards}
          </section>
        );
      })}
      {others.length > 0 && <section className="space-y-3"><h2 className="text-lg font-semibold text-ink">Other</h2>{others.map((a) => card(a.kind))}</section>}

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">New videos</h2>
          <p className="text-sm text-muted">Tell people when a channel they can see posts a new video.</p>
        </div>
        <NewVideosCard nv={nv} sent={nvSent.reduce((t, r) => t + Number(r.sent), 0)} opened={nvSent.reduce((t, r) => t + Number(r.opened), 0)}
          channels={channels} channelsNote={channelsNote} settings={settings}
          saveAuto={actions.saveAuto} saveSettings={actions.saveSettings} saveChannelMode={actions.saveChannelMode} />
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <ScheduleCard s={settings} action={actions.saveSettings} />
        <Placeholders />
      </div>
    </div>
  );
}
