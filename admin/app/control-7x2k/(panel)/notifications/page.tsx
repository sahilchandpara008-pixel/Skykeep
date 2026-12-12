import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str } from '@/lib/action';
import { Submit } from '@/components/ui';
import { count, fromIstInput } from '@/lib/format';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { PushComposer } from './composer';
import { AUDIENCES } from './audiences';
import { Badge, btn, Empty, Note, PageHeader, SegmentTabs, Stat, Table, Td, Th } from '@/components/fv';
import { AutoTab, type Auto, type ChannelMode, type Daily, type Kind, type ReportRow, type Settings } from './auto-tab';

const BACK = '/control-7x2k/notifications';
// Every action comes back to the tab it was pressed on.
const AUTO_TAB = `${BACK}?tab=auto`;
const HISTORY_TAB = `${BACK}?tab=history`;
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
  const later = !test && str(f, 'timing') === 'later';
  const when = later ? fromIstInput(str(f, 'when')) : null;
  await run(BACK, test ? 'Test sent to your phone — it should arrive within a minute' : when ? 'Scheduled' : 'Queued — it goes out within a minute', async () => {
    if (!title) return fail('Write a title.');
    // "Schedule" with no time must never go out at once to everyone.
    if (later && !when) return fail('Choose the date and time for the scheduled message.');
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
  await run(HISTORY_TAB, 'Cancelled', async () => (await supabaseServer()).rpc('admin_push_cancel', { p_id: str(f, 'id') }));
}

async function saveSettings(f: FormData) {
  'use server';
  await requireAdmin(true);
  await run(AUTO_TAB, 'Saved', async () => (await supabaseServer()).rpc('admin_push_settings_save', {
    p_auto: str(f, 'auto') === '1', p_quiet_start: Number(str(f, 'quiet_start')), p_quiet_end: Number(str(f, 'quiet_end')),
    p_daily_cap: Number(str(f, 'daily_cap')),
  }).then(async (r) => {
    // Quiet hours can also be switched off (Flixvault's admin_push_quiet_save), when the database has it.
    if (r.error || !f.has('quiet_toggle')) return r;
    const q = await (await supabaseServer()).rpc('admin_push_quiet_save', {
      p_on: str(f, 'quiet_on') === '1', p_from: Number(str(f, 'quiet_start')), p_to: Number(str(f, 'quiet_end')),
    });
    return isMissing(q.error) ? fail(MISSING_NOTE) : q;
  }));
}

async function saveAuto(f: FormData) {
  'use server';
  await requireAdmin(true);
  await run(AUTO_TAB, 'Automatic message saved', async () => {
    const sb = await supabaseServer();
    const base = {
      p_kind: str(f, 'kind'), p_enabled: str(f, 'enabled') === '1', p_title: str(f, 'title'), p_body: str(f, 'body'),
      p_title2: str(f, 'title2') || null, p_body2: str(f, 'body2') || null,
    };
    if (str(f, 'v3') === '1') {
      // Texts + delays + welcome video + new-video settings in one call (Flixvault's admin_push_auto_save3).
      // A field the form does not have is sent as null, which keeps the saved value.
      const n = (k: string) => (Number.isInteger(Number(str(f, k))) && str(f, k) ? Number(str(f, k)) : null);
      const video = str(f, 'video_post_id');
      const r = await sb.rpc('admin_push_auto_save3', {
        ...base, p_title3: str(f, 'title3') || null, p_body3: str(f, 'body3') || null,
        p_delay1: n('delay1'), p_delay2: n('delay2'), p_delay3: n('delay3'),
        p_video_post_id: UUID.test(video) ? video : null,
        p_nv_mode: ['all', 'members'].includes(str(f, 'nv_mode')) ? str(f, 'nv_mode') : null, p_interval_hours: n('interval_hours'),
      });
      return isMissing(r.error) ? fail(MISSING_NOTE) : r;
    }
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
  await run(AUTO_TAB, 'Channel setting saved', async () => {
    if (!UUID.test(str(f, 'channel_id'))) return fail('Choose a valid channel.');
    const r = await (await supabaseServer()).rpc('admin_push_channel_mode', { p_channel_id: str(f, 'channel_id'), p_mode: mode });
    return isMissing(r.error) ? fail(MISSING_NOTE) : r;
  });
}

async function saveDaily(f: FormData) {
  'use server';
  await requireAdmin(true);
  const hours = [...new Set(f.getAll('hours').map(Number).filter((h) => Number.isInteger(h) && h >= 0 && h <= 23))].sort((a, b) => a - b);
  const msgs = f.getAll('pos').map((p) => ({ pos: Number(p), title: str(f, `title_${p}`), body: str(f, `body_${p}`), enabled: str(f, `on_${p}`) === '1' }));
  const enabled = str(f, 'enabled') === '1';
  await run(AUTO_TAB, 'Daily messages saved', async () => {
    const sb = await supabaseServer();
    if (f.has('audience')) {
      // On / off, who, how many days, times and texts together (Flixvault's admin_push_nonbuyer_save).
      const r = await sb.rpc('admin_push_nonbuyer_save', {
        p_enabled: enabled, p_audience: str(f, 'audience') === 'ads' ? 'ads' : 'all', p_days: Number(str(f, 'days')) || 14, p_hours: hours, p_msgs: msgs,
      });
      if (!isMissing(r.error)) return r;
    }
    const a = await sb.rpc('admin_push_auto_save', { p_kind: 'daily', p_enabled: enabled, p_title: str(f, 'title') || 'Daily messages', p_body: str(f, 'body') });
    if (a.error) return a;
    return sb.rpc('admin_push_daily_save', { p_hours: hours, p_msgs: msgs });
  });
}

type Msg = { id: string; title: string; body: string | null; type: string; audience: string; status: string; scheduled_at: string;
  auto: boolean; created_at: string; recipients: number; sent: number; failed: number; opened: number };
type Overview = { settings: Settings | null; phones: number; reachable?: number; tokens?: number; my_phones?: number; users: number;
  messages: Msg[]; autos?: Auto[]; daily_msgs?: Daily[] };
type AutoGet = { kinds?: Record<string, Kind>; channels?: ChannelMode[] } | null;

const AUD: Record<string, string> = { ...Object.fromEntries(AUDIENCES.map(([k, l]) => [k, l])), test: 'Test (my phone)' };
const tapRate = (opened: number, sent: number) => (sent > 0 ? `${((opened / sent) * 100).toFixed(1)}%` : '—');
// The time it goes / went out: the scheduled time (equal to the creation time for "Send now"), not when it was written.
const when = (m: Msg) => m.scheduled_at || m.created_at;
const waiting = (m: Msg) => m.status === 'queued' || m.status === 'scheduled' || m.status === 'cancelled';

function TypeBadge({ auto }: { auto: boolean }) {
  return auto ? <Badge tone="green">Automatic</Badge> : <Badge tone="blue">Manual</Badge>;
}
const whenText = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
function MsgStatus({ status }: { status: string }) {
  if (status === 'queued' || status === 'scheduled') return <Badge tone="amber">Scheduled</Badge>;
  if (status === 'sending') return <Badge tone="blue">Sending</Badge>;
  if (status === 'cancelled') return <Badge>Cancelled</Badge>;
  if (status === 'failed') return <Badge tone="red">Failed</Badge>;
  return <Badge tone="green">Sent</Badge>;
}
/** "sent / phones", and how many failed (Flixvault's Sent column). */
function Sent({ m }: { m: Msg }) {
  if (waiting(m)) return <span>—</span>;
  return <span className="tabular-nums">{count(m.sent)} / {count(m.recipients)}{m.failed ? <span className="ml-1 text-xs text-red-700">({count(m.failed)} failed)</span> : null}</span>;
}
function Tapped({ m }: { m: Msg }) {
  return m.sent > 0 ? <span className="tabular-nums">{count(m.opened)} ({tapRate(m.opened, m.sent)})</span> : <span>—</span>;
}

/**
 * Asks the push sender whether the Firebase key is set, and whether it can log in with it. The function tells the
 * login result only to an owner, so the admin's own session token goes with the request.
 */
async function firebaseStatus(token: string | undefined): Promise<{ key: boolean; login?: string } | null> {
  try {
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/push-send?check=1`, {
      cache: 'no-store', signal: AbortSignal.timeout(4000),
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

export default async function Notifications({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireAdmin(true);
  const sp = await searchParams;
  const tab = sp.tab === 'auto' || sp.tab === 'history' ? sp.tab : 'send';
  const sb = await supabaseServer();
  const { data: { session } } = await sb.auth.getSession();
  const [{ data, error }, fb, { data: posts }, { data: chans }, report, autoGet] = await Promise.all([
    sb.rpc('admin_push_overview'),
    firebaseStatus(session?.access_token),
    sb.from('flixvault_posts').select('id,title').eq('hidden', false).order('published_at', { ascending: false }).limit(500),
    sb.from('flixvault_channels').select('id,name').eq('hidden', false).order('name').limit(500),
    sb.rpc('admin_push_auto_report', { p_days: 7 }),
    sb.rpc('admin_push_auto_get'),
  ]);
  const o = (data ?? null) as Overview | null;
  const s = o?.settings;
  const autos = o?.autos ?? [];
  // Only a real failed login counts: no answer about the login (not asked, or not told) is not a problem.
  const fbLoginFailed = !!fb?.key && !!fb.login && fb.login !== 'ok';
  const real = (o?.messages ?? []).filter((m) => m.audience !== 'test');
  const sentTotal = real.reduce((a, m) => a + Number(m.sent ?? 0), 0);
  const openedTotal = real.reduce((a, m) => a + Number(m.opened ?? 0), 0);
  const weekAgo = Date.now() - 7 * 86400000;
  const sent7 = real.filter((m) => !waiting(m) && Date.parse(when(m)) >= weekAgo).length;
  const reportRows = (report.error ? [] : report.data ?? []) as ReportRow[];
  const channelModes = (autoGet.data as AutoGet)?.channels ?? null;
  const kinds = (autoGet.error ? null : (autoGet.data as AutoGet)?.kinds) ?? null;
  const subtitle = tab === 'send' ? "Send a message with an image to people's phones — new videos, offers and announcements."
    : tab === 'auto' ? 'Messages the app sends by itself. Turn each one on or off and edit its text.'
      : 'Every message sent or scheduled, and how many people tapped it.';
  return (
    <>
      <PageHeader title="Notifications" subtitle={subtitle} />
      {error && <Note>Could not load notifications: {error.message}</Note>}
      {!fb?.key && (
        <p className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Firebase key missing: messages can&apos;t be delivered yet. Add the secret <b>FCM_SERVICE_ACCOUNT</b> in Supabase → Edge Functions → Secrets
          (Firebase → Project settings → Service accounts → Generate new private key).
        </p>
      )}
      {fbLoginFailed && <p className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Last delivery problem: the Firebase key is set but could not log in. Check the key in Supabase › Edge Functions › Secrets.</p>}
      <SegmentTabs className="mb-6" items={[['send', 'New message'], ['auto', 'Automatic'], ['history', 'History']].map(([k, l]) => (
        { href: k === 'send' ? BACK : `${BACK}?tab=${k}`, label: l, active: k === tab }))} />

      {tab === 'send' && (
        <PushComposer action={sendPush} myPhones={o?.my_phones ?? null}
          posts={(posts ?? []).map((p) => ({ id: p.id as string, name: p.title as string }))}
          channels={(chans ?? []).map((c) => ({ id: c.id as string, name: c.name as string }))} />
      )}

      {tab === 'auto' && (
        <AutoTab autos={autos} kinds={kinds} channels={channelModes} settings={s} daily={o?.daily_msgs ?? []} phones={o?.reachable ?? o?.phones}
          channelsNote={isMissing(autoGet.error) ? MISSING_NOTE : `Could not load channels: ${autoGet.error?.message ?? 'no data'}`}
          report={reportRows} reportError={report.error ? (isMissing(report.error) ? MISSING_NOTE : `Could not load results: ${report.error.message}`) : null}
          posts={(posts ?? []).map((p) => ({ id: p.id as string, name: p.title as string }))}
          actions={{ saveAuto, saveDaily, saveSettings, saveChannelMode }} />
      )}

      {tab === 'history' && (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Phones that can receive" value={count(o?.reachable ?? o?.phones)} icon="📱" hint="allowed notifications" />
            <Stat label="Phones registered" value={count(o?.tokens ?? o?.phones)} icon="🔔" tone="green" />
            <Stat label="Sent · last 7 days" value={count(sent7)} icon="✉" tone="blue" hint="messages" />
            <Stat label="Tap rate" value={tapRate(openedTotal, sentTotal)} icon="👆" tone="purple" hint="of the messages below" />
          </div>
          {!o?.messages?.length ? <Empty icon="🔔">No messages yet. Write one in “New message”.</Empty> : (
            <Table>
              <thead>
                <tr><Th>When</Th><Th>Message</Th><Th>To</Th><Th>Type</Th><Th>Status</Th><Th>Sent</Th><Th>Tapped</Th><Th /></tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {(o?.messages ?? []).map((m) => (
                  <tr key={m.id}>
                    <Td className="whitespace-nowrap" label="When">{whenText(when(m))}</Td>
                    <Td main>
                      <p className="font-semibold text-gray-900">{m.title}</p>
                      {m.body && <p className="max-w-md truncate text-xs text-gray-500">{m.body}</p>}
                    </Td>
                    <Td label="To">{AUD[m.audience] ?? m.audience}</Td>
                    <Td label="Type"><TypeBadge auto={m.auto} /></Td>
                    <Td side><MsgStatus status={m.status} /></Td>
                    <Td className="whitespace-nowrap tabular-nums" label="Sent"><Sent m={m} /></Td>
                    <Td className="whitespace-nowrap tabular-nums" label="Tapped"><Tapped m={m} /></Td>
                    <Td actions>
                      {m.status === 'queued' && (
                        <form action={cancelPush}>
                          <input type="hidden" name="id" value={m.id} />
                          <Submit className={btn('danger', 'whitespace-nowrap')} confirm="Cancel this notification?">Cancel</Submit>
                        </form>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <p className="text-xs text-gray-500">“Sent” means Firebase accepted the message for that phone. “Tapped” counts people who opened the app from it.</p>
        </div>
      )}
    </>
  );
}
