import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str } from '@/lib/action';
import { Submit } from '@/components/ui';
import { count, dateTime, fromIstInput, hourLabel, rupees } from '@/lib/format';
import { APP_NAME } from '@/lib/site';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { PushComposer } from './composer';
import { AUDIENCES } from './audiences';
import { Badge, Empty, PageHeader, SectionTitle, SegmentTabs, Stat, StatusBadge, Table } from '@/components/admin';
import { Note } from '@/components/report';

const BACK = '/control-7x2k/notifications';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (message: string) => ({ error: { message } });

async function sendPush(f: FormData) {
  'use server';
  await requireAdmin(true);
  const test = str(f, 'mode') === 'test';
  const title = str(f, 'title'), type = str(f, 'type') || 'none', target = str(f, 'target'), url = str(f, 'url');
  const image = str(f, 'image');
  const audience = test ? 'test' : AUDIENCES.some(([k]) => k === str(f, 'audience')) ? str(f, 'audience') : 'all';
  const channelIds = f.getAll('channel_ids').map(String).filter((v) => UUID.test(v));
  const when = test ? null : fromIstInput(str(f, 'when'));
  await run(BACK, test ? 'Test sent to your phone — it should arrive within a minute' : when ? 'Scheduled' : 'Queued — it goes out within a minute', async () => {
    if (!title) return fail('Write a title.');
    if ((type === 'post' || type === 'channel') && !UUID.test(target)) return fail(type === 'post' ? 'Choose the video to open.' : 'Choose the channel to open.');
    if (type === 'url' && !url.startsWith('https://')) return fail('The link must start with https://');
    if (image && !image.startsWith('https://')) return fail('The picture link must start with https://');
    if (audience === 'channels' && !channelIds.length) return fail('Tick at least one channel.');
    const sb = await supabaseServer();
    const args: Record<string, unknown> = {
      p_title: title, p_body: str(f, 'body'), p_image: image, p_type: type,
      p_target: target, p_url: url, p_audience: audience, p_scheduled_at: when,
    };
    // Only "Pick channels" needs the newer argument, so every other send keeps working on the current database.
    if (audience === 'channels') args.p_channel_ids = channelIds;
    const r = await sb.rpc('admin_push_create', args);
    if (r.error) return isMissing(r.error) ? fail(MISSING_NOTE) : r;
    if (!when) await sb.rpc('admin_push_kick'); // send right away when the database supports it; otherwise within a minute
    return r;
  });
}

async function cancelPush(f: FormData) {
  'use server';
  await requireAdmin(true);
  await run(BACK, 'Cancelled', async () => (await supabaseServer()).rpc('admin_push_cancel', { p_id: str(f, 'id') }));
}

async function saveSettings(f: FormData) {
  'use server';
  await requireAdmin(true);
  await run(BACK, 'Saved', async () => (await supabaseServer()).rpc('admin_push_settings_save', {
    p_auto: str(f, 'auto') === '1', p_quiet_start: Number(str(f, 'quiet_start')), p_quiet_end: Number(str(f, 'quiet_end')),
    p_daily_cap: Number(str(f, 'daily_cap')),
  }));
}

async function saveAuto(f: FormData) {
  'use server';
  await requireAdmin(true);
  await run(BACK, 'Automatic message saved', async () => {
    const sb = await supabaseServer();
    const base = {
      p_kind: str(f, 'kind'), p_enabled: str(f, 'enabled') === '1', p_title: str(f, 'title'), p_body: str(f, 'body'),
      p_title2: str(f, 'title2') || null, p_body2: str(f, 'body2') || null,
    };
    if (!f.has('title3')) return sb.rpc('admin_push_auto_save', base);
    // Come back with a third message (Flixvault's admin_push_auto_save3).
    const r = await sb.rpc('admin_push_auto_save3', { ...base, p_title3: str(f, 'title3') || null, p_body3: str(f, 'body3') || null });
    return isMissing(r.error) ? fail(MISSING_NOTE) : r;
  });
}

/** Per-channel new-video announcements: default / everyone / followers only / off (Flixvault's admin_push_channel_mode). */
async function saveChannelMode(f: FormData) {
  'use server';
  await requireAdmin(true);
  const mode = ['default', 'all', 'members', 'off'].includes(str(f, 'mode')) ? str(f, 'mode') : 'default';
  await run(BACK, 'Channel setting saved', async () => {
    if (!UUID.test(str(f, 'channel_id'))) return fail('Choose a valid channel.');
    const r = await (await supabaseServer()).rpc('admin_push_channel_mode', { p_channel_id: str(f, 'channel_id'), p_mode: mode });
    return isMissing(r.error) ? fail(MISSING_NOTE) : r;
  });
}

async function saveDaily(f: FormData) {
  'use server';
  await requireAdmin(true);
  const hours = f.getAll('hours').map(Number).filter((h) => Number.isInteger(h) && h >= 0 && h <= 23);
  const msgs = f.getAll('pos').map((p) => ({ pos: Number(p), title: str(f, `title_${p}`), body: str(f, `body_${p}`), enabled: str(f, `on_${p}`) === '1' }));
  await run(BACK, 'Daily messages saved', async () => (await supabaseServer()).rpc('admin_push_daily_save', { p_hours: hours, p_msgs: msgs }));
}

type Msg = { id: string; title: string; body: string | null; type: string; audience: string; status: string; scheduled_at: string;
  auto: boolean; created_at: string; recipients: number; sent: number; failed: number; opened: number };
type Auto = { kind: string; enabled: boolean; title: string; body: string; title2: string | null; body2: string | null;
  title3?: string | null; body3?: string | null; delay1: number | null; delay2: number | null; delay3?: number | null; sent_7d: number; opened_7d: number };
type ReportRow = { kind: string; sent: number; opened: number; paid: number; revenue: number };
type ChannelMode = { id: string; name: string; members: number; mode: string | null };
type Daily = { pos: number; source: string; title: string; body: string; enabled: boolean };
type Overview = { settings: { auto_enabled: boolean; quiet_start: number; quiet_end: number; daily_cap: number; daily_hours?: number[] } | null;
  phones: number; reachable?: number; tokens?: number; my_phones?: number; users: number; messages: Msg[]; autos?: Auto[]; daily_msgs?: Daily[] };

const AUTO: Record<string, { name: string; when: (a: Auto) => string; second?: string }> = {
  welcome: { name: 'Welcome', when: (a) => `${a.delay1 ?? 3} hours after a new phone signs up` },
  daily: { name: 'Daily messages', when: (a) => `At the times below, to free users in their first ${a.delay2 ?? 14} days` },
  come_back: { name: 'Come back', when: (a) => `After ${a.delay1 ?? 5}, ${a.delay2 ?? 14}${a.delay3 ? ` and ${a.delay3}` : ''} days without opening the app`, second: 'Second message (after {d} days)' },
  payment_reminder: { name: 'Payment reminder', when: (a) => `${a.delay1 ?? 1} hour and ${a.delay2 ?? 24} hours after an unfinished payment`, second: 'Second reminder' },
  payment_failed: { name: 'Payment failed', when: () => 'Right away' },
  payment_approved: { name: 'Plan active', when: () => 'Right away, after a real payment is approved' },
  plan_ending: { name: 'Plan ends tomorrow', when: () => '1 day before the plan ends' },
  plan_ended: { name: 'Plan ended', when: (a) => `When the plan ends, and again after ${a.delay2 ?? 3} days`, second: 'Second message' },
};
const SOURCE: Record<string, string> = { trending: 'Most watched video', newest: 'Newest video', premium: 'A premium video', channel: 'A channel', plan: 'Plan offer', watched: 'A video they previewed' };
const AUD: Record<string, string> = { ...Object.fromEntries(AUDIENCES.map(([k, l]) => [k, l])), test: 'Test (my phone)' };
const REPORT_LABEL: Record<string, string> = {
  welcome: 'Welcome', daily: 'Daily messages', come_back: 'Come back (1st)', come_back_2: 'Come back (2nd)', come_back_3: 'Come back (3rd)',
  payment_reminder: 'Payment reminder (1st)', payment_reminder_2: 'Payment reminder (2nd)', payment_failed: 'Payment failed',
  payment_approved: 'Plan active', plan_ending: 'Plan ends tomorrow', plan_ended: 'Plan ended', plan_ended_2: 'Plan ended (later)',
  new_videos: 'New videos', new_video: 'New videos', nonbuyer: 'Daily (not paid yet)',
};
const tapRate = (opened: number, sent: number) => (sent > 0 ? `${((opened / sent) * 100).toFixed(1)}%` : '—');
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const OnOff = ({ name, on, id }: { name: string; on: boolean; id?: string }) => (
  <select id={id} name={name} className="input" defaultValue={on ? '1' : '0'}><option value="1">On</option><option value="0">Off</option></select>
);

/** Asks the push sender whether the Firebase key is set (it reports only yes/no). */
async function firebaseStatus(): Promise<{ key: boolean; login?: string } | null> {
  try {
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/push-send?check=1`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

export default async function Notifications({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireAdmin(true);
  const sp = await searchParams;
  const tab = sp.tab === 'auto' || sp.tab === 'history' ? sp.tab : 'send';
  const sb = await supabaseServer();
  const [{ data, error }, fb, { data: posts }, { data: chans }, report, autoGet] = await Promise.all([
    sb.rpc('admin_push_overview'),
    firebaseStatus(),
    sb.from('flixvault_posts').select('id,title').eq('hidden', false).order('published_at', { ascending: false }).limit(500),
    sb.from('flixvault_channels').select('id,name').eq('hidden', false).order('name').limit(500),
    sb.rpc('admin_push_auto_report', { p_days: 7 }),
    sb.rpc('admin_push_auto_get'),
  ]);
  const o = (data ?? null) as Overview | null;
  const s = o?.settings;
  const autos = o?.autos ?? [];
  const fbOk = !!fb?.key && fb.login === 'ok';
  const real = (o?.messages ?? []).filter((m) => m.audience !== 'test');
  const sentTotal = real.reduce((a, m) => a + Number(m.sent ?? 0), 0);
  const openedTotal = real.reduce((a, m) => a + Number(m.opened ?? 0), 0);
  const reportRows = (report.data ?? []) as ReportRow[];
  const reportOrder = Object.keys(REPORT_LABEL);
  reportRows.sort((a, b) => reportOrder.indexOf(a.kind) - reportOrder.indexOf(b.kind));
  const channelModes = ((autoGet.data as { channels?: ChannelMode[] } | null)?.channels ?? null);
  const nvMode = (autoGet.data as { kinds?: Record<string, { nv_mode?: string }> } | null)?.kinds?.new_videos?.nv_mode;
  const subtitle = tab === 'send' ? `Send a message to ${APP_NAME} phones — new videos, offers and announcements. All times are India time (IST).`
    : tab === 'auto' ? 'Messages the app sends by itself. Turn each one on or off and edit its text.'
      : 'Every message sent or scheduled, and how many people tapped it.';
  return (
    <>
      <PageHeader title="Notifications" subtitle={subtitle} />
      {error && <Note>Could not load notifications: {error.message}</Note>}
      {!fb?.key && (
        <Note>Firebase key missing: messages are kept but not delivered. Add the Firebase service-account key in Supabase › Edge Functions › Secrets as <code>FCM_SERVICE_ACCOUNT</code>.</Note>
      )}
      {fb?.key && !fbOk && <Note>The Firebase key is set but could not log in. Check the key in Supabase › Edge Functions › Secrets.</Note>}
      <SegmentTabs className="mb-6" label="Sections" items={[['send', 'New message'], ['auto', 'Automatic'], ['history', 'History']].map(([k, l]) => (
        { href: k === 'send' ? BACK : `${BACK}?tab=${k}`, label: l, active: k === tab }))} />

      {tab === 'send' && (
        <div className="max-w-3xl">
          <PushComposer action={sendPush} myPhones={o?.my_phones ?? null}
            posts={(posts ?? []).map((p) => ({ id: p.id as string, name: p.title as string }))}
            channels={(chans ?? []).map((c) => ({ id: c.id as string, name: c.name as string }))} />
        </div>
      )}

      {tab === 'auto' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Stat label="Automatic messages on" value={`${autos.filter((a) => a.enabled).length} of ${autos.length}`} icon="⟳" tone="accent" />
            <Stat label="Phones that can receive" value={count(o?.reachable ?? o?.phones)} icon="📱" tone="blue" />
            <Stat label="Firebase key" value={fb?.key ? (fbOk ? 'Working' : 'Check key') : 'Not set'} icon="🔑" tone={fbOk ? 'green' : 'amber'} />
          </div>
          <form action={saveSettings} className="min-w-0 space-y-3 rounded-2xl border border-line bg-white p-5 shadow-sm">
          <h2 className="font-semibold">New-video announcements and quiet hours</h2>
          <p className="text-sm text-muted">Announce each new Flixvault video to everyone allowed to see it. Quiet hours apply to all automatic messages.</p>
          <div><label className="label" htmlFor="s-auto">New-video announcements</label><OnOff id="s-auto" name="auto" on={!!s?.auto_enabled} /></div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className="label" htmlFor="s-qs">Quiet from (IST)</label>
              <select id="s-qs" name="quiet_start" className="input" defaultValue={String(s?.quiet_start ?? 23)}>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select></div>
            <div><label className="label" htmlFor="s-qe">Quiet until (IST)</label>
              <select id="s-qe" name="quiet_end" className="input" defaultValue={String(s?.quiet_end ?? 9)}>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select></div>
            <div><label className="label" htmlFor="s-cap">Max per day</label>
              <select id="s-cap" name="daily_cap" className="input" defaultValue={String(s?.daily_cap ?? 2)}>{[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
          </div>
          <p className="text-xs text-muted">No messages are sent in quiet hours. Turning this on never announces videos that already exist.</p>
          <Submit>Save</Submit>
        </form>
      <section id="channels" className="min-w-0 rounded-2xl border border-line bg-white p-5 shadow-sm">
        <h2 className="mb-1 font-semibold">New videos, per channel</h2>
        <p className="mb-3 text-xs text-muted">Choose for each Flixvault channel who hears about its new videos. Default follows the setting above
          {nvMode ? ` (${nvMode === 'members' ? 'channel followers only' : 'everyone allowed to see it'})` : ''}.</p>
        {!channelModes ? <p className="text-sm text-amber-800">{isMissing(autoGet.error) ? MISSING_NOTE : `Could not load channels: ${autoGet.error?.message ?? 'no data'}`}</p> : (
          <div className="overflow-x-auto rounded-xl border border-line"><table className="table min-w-[560px]">
            <thead><tr><th>Channel</th><th className="text-right">Followers</th><th>Tell about new videos</th></tr></thead>
            <tbody>
              {channelModes.map((c) => (
                <tr key={c.id}>
                  <td className="font-medium">{c.name}</td><td className="text-right">{count(c.members)}</td>
                  <td>
                    <form action={saveChannelMode} className="flex flex-wrap gap-1">
                      <input type="hidden" name="channel_id" value={c.id} />
                      <select name="mode" aria-label={`New videos from ${c.name}`} className="input w-56" defaultValue={c.mode ?? 'default'}>
                        <option value="default">Default</option><option value="all">Everyone allowed to see it</option>
                        <option value="members">Channel followers only</option><option value="off">Off</option>
                      </select>
                      <Submit className="btn-ghost">Save</Submit>
                    </form>
                  </td>
                </tr>
              ))}
              {!channelModes.length && <tr><td colSpan={3} className="text-muted">No channels.</td></tr>}
            </tbody>
          </table></div>
        )}
      </section>
      <section className="min-w-0 rounded-2xl border border-line bg-white p-5 shadow-sm">
        <h2 className="mb-1 font-semibold">Results · last 7 days</h2>
        <p className="mb-3 text-xs text-muted">“Sent” counts phones that got the message. “Paid within 24 h” counts people who bought a plan in the 24 hours after it, and the money they paid.</p>
        {report.error ? <p className="text-sm text-amber-800">{isMissing(report.error) ? MISSING_NOTE : `Could not load results: ${report.error.message}`}</p> : (
          <div className="overflow-x-auto rounded-xl border border-line"><table className="table min-w-[560px]">
            <thead><tr><th>Message</th><th className="text-right">Sent</th><th className="text-right">Tapped</th><th className="text-right">Paid within 24 h</th><th className="text-right">Money from it</th></tr></thead>
            <tbody>
              {reportRows.map((r) => (
                <tr key={r.kind}>
                  <td className="font-medium">{REPORT_LABEL[r.kind] ?? AUTO[r.kind]?.name ?? r.kind}</td>
                  <td className="text-right">{count(r.sent)}</td>
                  <td className="whitespace-nowrap text-right">{count(r.opened)} <span className="text-xs text-muted">({tapRate(r.opened, r.sent)})</span></td>
                  <td className="text-right">{r.kind === 'payment_approved' ? '—' : count(r.paid)}</td>
                  <td className="text-right font-semibold">{r.kind === 'payment_approved' ? '—' : rupees(r.revenue)}</td>
                </tr>
              ))}
              {!reportRows.length && <tr><td colSpan={5} className="text-muted">No automatic messages delivered in the last 7 days yet.</td></tr>}
            </tbody>
          </table></div>
        )}
      </section>
          <section>
      <SectionTitle className="mb-1">Automatic messages</SectionTitle>
      <p className="mb-3 text-xs text-muted">Each person only gets videos they are allowed to see (ads/organic). Nothing is sent in quiet hours, at most one of these every 2 hours per person,
        never to admins. Words in {'{'}braces{'}'} are filled in automatically.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {autos.filter((a) => a.kind !== 'daily').map((a) => {
          const meta = AUTO[a.kind] ?? { name: a.kind, when: () => '' };
          return (
            <form key={a.kind} action={saveAuto} className="min-w-0 space-y-3 rounded-2xl border border-line bg-white p-5 shadow-sm">
              <input type="hidden" name="kind" value={a.kind} />
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">{meta.name}</h3>
                <Badge tone={a.enabled ? 'green' : 'gray'}>{a.enabled ? 'On' : 'Off'}</Badge>
              </div>
              <p className="text-xs text-muted">{meta.when(a)} · sent {count(a.sent_7d)} in 7 days · tapped {count(a.opened_7d)}</p>
              <div><label className="label" htmlFor={`en-${a.kind}`}>Status</label><OnOff id={`en-${a.kind}`} name="enabled" on={a.enabled} /></div>
              <div><label className="label" htmlFor={`t-${a.kind}`}>Title</label><input id={`t-${a.kind}`} name="title" className="input" maxLength={80} defaultValue={a.title} required /></div>
              <div><label className="label" htmlFor={`b-${a.kind}`}>Message</label><textarea id={`b-${a.kind}`} name="body" className="input" maxLength={240} rows={2} defaultValue={a.body} /></div>
              {a.title2 !== null && (
                <>
                  <div><label className="label" htmlFor={`t2-${a.kind}`}>{(meta.second ?? 'Second message').replace('{d}', String(a.delay2 ?? ''))}</label>
                    <input id={`t2-${a.kind}`} name="title2" className="input" maxLength={80} defaultValue={a.title2 ?? ''} /></div>
                  <div><label className="label" htmlFor={`b2-${a.kind}`}>Second message text</label>
                    <textarea id={`b2-${a.kind}`} name="body2" className="input" maxLength={240} rows={2} defaultValue={a.body2 ?? ''} /></div>
                </>
              )}
              {a.kind === 'come_back' && ('title3' in a ? (
                <>
                  <div><label className="label" htmlFor="t3-come_back">Third message{a.delay3 ? ` (after ${a.delay3} days)` : ''}</label>
                    <input id="t3-come_back" name="title3" className="input" maxLength={80} defaultValue={a.title3 ?? ''} required /></div>
                  <div><label className="label" htmlFor="b3-come_back">Third message text</label>
                    <textarea id="b3-come_back" name="body3" className="input" maxLength={240} rows={2} defaultValue={a.body3 ?? ''} /></div>
                </>
              ) : <p className="text-xs text-amber-800">Third come-back message: {MISSING_NOTE}</p>)}
              <Submit>Save</Submit>
            </form>
          );
        })}
        {!autos.length && <p className="text-sm text-muted">No automatic messages yet.</p>}
      </div>
          </section>
      {autos.filter((a) => a.kind === 'daily').map((a) => (
        <section key="daily" className="min-w-0 space-y-4 rounded-2xl border border-line bg-white p-5 shadow-sm">
          <div>
            <h2 className="font-semibold">Daily messages</h2>
            <p className="text-xs text-muted">{AUTO.daily.when(a)}. One per time, rotating through the list · sent {count(a.sent_7d)} in 7 days · tapped {count(a.opened_7d)}</p>
          </div>
          <form action={saveAuto} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="kind" value="daily" /><input type="hidden" name="title" value={a.title} /><input type="hidden" name="body" value={a.body} />
            <div><label className="label" htmlFor="en-daily">Status</label><OnOff id="en-daily" name="enabled" on={a.enabled} /></div>
            <Submit className="btn-ghost">Save status</Submit>
          </form>
          <form action={saveDaily} className="space-y-3">
            <div>
              <p className="label">Times (India time)</p>
              <div className="flex flex-wrap gap-2">
                {HOURS.map((h) => (
                  <label key={h} className="flex items-center gap-1 text-xs">
                    <input type="checkbox" name="hours" value={h} defaultChecked={(s?.daily_hours ?? []).includes(h)} />{hourLabel(h)}
                  </label>
                ))}
              </div>
            </div>
            {(o?.daily_msgs ?? []).map((d) => (
              <div key={d.pos} className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-[130px_1fr_1fr]">
                <input type="hidden" name="pos" value={d.pos} />
                <div className="text-xs text-muted">#{d.pos} · {SOURCE[d.source] ?? d.source}
                  <select name={`on_${d.pos}`} aria-label={`Message ${d.pos} on or off`} className="input mt-1" defaultValue={d.enabled ? '1' : '0'}><option value="1">On</option><option value="0">Off</option></select>
                </div>
                <input name={`title_${d.pos}`} aria-label={`Message ${d.pos} title`} className="input" maxLength={80} defaultValue={d.title} required />
                <input name={`body_${d.pos}`} aria-label={`Message ${d.pos} text`} className="input" maxLength={240} defaultValue={d.body} />
              </div>
            ))}
            <Submit>Save daily messages</Submit>
          </form>
        </section>
      ))}
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Phones that can receive" value={count(o?.reachable ?? o?.phones)} icon="📱" tone="accent" hint="allowed notifications" />
            <Stat label="Users" value={count(o?.users)} icon="♙" tone="green" />
            <Stat label="Messages below" value={count(real.length)} icon="✉" tone="blue" hint="not counting tests" />
            <Stat label="Tap rate" value={tapRate(openedTotal, sentTotal)} icon="👆" tone="purple" hint="of the messages below" />
          </div>
          {!o?.messages?.length ? <Empty icon="🔔">No messages yet. Write one in “New message”.</Empty> : (
        <Table className="min-w-[760px]">
          <thead><tr><th>Message</th><th>To</th><th>Status</th><th className="text-right">Phones</th><th className="text-right">Delivered</th><th className="text-right">Tapped</th><th>When</th><th /></tr></thead>
          <tbody>
            {(o?.messages ?? []).map((m) => (
              <tr key={m.id}>
                <td><div className="font-medium">{m.title}</div>{m.body && <div className="text-xs text-muted">{m.body}</div>}
                  {m.auto && <Badge tone="accent" className="mt-1">Automatic</Badge>}</td>
                <td>{AUD[m.audience] ?? m.audience}</td>
                <td><StatusBadge status={m.status} /></td>
                <td className="text-right">{count(m.recipients)}</td>
                <td className="text-right">{count(m.sent)}{m.failed ? <span className="text-xs text-red-700"> · {m.failed} failed</span> : null}</td>
                <td className="whitespace-nowrap text-right">{count(m.opened)}{m.sent > 0 && <span className="text-xs text-muted"> ({tapRate(m.opened, m.sent)})</span>}</td>
                <td className="whitespace-nowrap text-xs text-muted">{dateTime(m.status === 'queued' ? m.scheduled_at : m.created_at)}</td>
                <td>{m.status === 'queued' && (
                  <form action={cancelPush}><input type="hidden" name="id" value={m.id} /><Submit className="btn-danger" confirm="Cancel this notification?">Cancel</Submit></form>
                )}</td>
              </tr>
            ))}
          </tbody>
        </Table>
          )}
          <p className="text-xs text-muted">“Delivered” means Firebase accepted the message for that phone. “Tapped” counts people who opened the app from it.</p>
        </div>
      )}
    </>
  );
}
