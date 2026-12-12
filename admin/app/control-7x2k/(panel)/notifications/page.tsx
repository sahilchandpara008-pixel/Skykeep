import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str } from '@/lib/action';
import { Submit } from '@/components/ui';
import { count, dateTime, fromIstInput } from '@/lib/format';
import { APP_NAME } from '@/lib/site';
import { isMissing, MISSING_NOTE } from '@/lib/rpc';
import { PushComposer } from './composer';
import { AUDIENCES } from './audiences';
import { Badge, Empty, PageHeader, RowCard, RowField, SegmentTabs, Stat, StatusBadge, Table } from '@/components/admin';
import { AutoTab, type Auto, type ChannelMode, type Daily, type Kind, type ReportRow, type Settings } from './auto-tab';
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
  await run(BACK, 'Automatic message saved', async () => {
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
  const enabled = str(f, 'enabled') === '1';
  await run(BACK, 'Daily messages saved', async () => {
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
const when = (m: Msg) => (m.status === 'queued' ? m.scheduled_at : m.created_at);
const waiting = (m: Msg) => m.status === 'queued' || m.status === 'scheduled' || m.status === 'cancelled';

function TypeBadge({ auto }: { auto: boolean }) {
  return auto ? <Badge tone="green">Automatic</Badge> : <Badge tone="blue">Manual</Badge>;
}
/** "sent / phones", and how many failed (Flixvault's Sent column). */
function Sent({ m }: { m: Msg }) {
  if (waiting(m)) return <span className="text-muted">—</span>;
  return <span className="tabular-nums">{count(m.sent)} / {count(m.recipients)}{m.failed ? <span className="ml-1 text-xs text-red-700">({count(m.failed)} failed)</span> : null}</span>;
}
function Tapped({ m }: { m: Msg }) {
  return m.sent > 0 ? <span className="tabular-nums">{count(m.opened)} <span className="text-xs text-muted">({tapRate(m.opened, m.sent)})</span></span> : <span className="text-muted">—</span>;
}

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
  const weekAgo = Date.now() - 7 * 86400000;
  const sent7 = real.filter((m) => !waiting(m) && Date.parse(m.created_at) >= weekAgo).length;
  const reportRows = (report.error ? [] : report.data ?? []) as ReportRow[];
  const channelModes = (autoGet.data as AutoGet)?.channels ?? null;
  const kinds = (autoGet.error ? null : (autoGet.data as AutoGet)?.kinds) ?? null;
  const subtitle = tab === 'send' ? `Send a message to ${APP_NAME} phones — new videos, offers and announcements. All times are India time (IST).`
    : tab === 'auto' ? 'Messages the app sends by itself. Flip the switch to turn one on or off; open “Edit” to change its words or timing.'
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
        <div className="max-w-5xl">
          <PushComposer action={sendPush} myPhones={o?.my_phones ?? null}
            posts={(posts ?? []).map((p) => ({ id: p.id as string, name: p.title as string }))}
            channels={(chans ?? []).map((c) => ({ id: c.id as string, name: c.name as string }))} />
        </div>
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
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Stat label="Phones that can receive" value={count(o?.reachable ?? o?.phones)} icon="📱" tone="accent" hint="allowed notifications" />
            <Stat label="Phones registered" value={count(o?.tokens ?? o?.phones)} icon="🔔" tone="green" />
            <Stat label="Sent · last 7 days" value={count(sent7)} icon="✉" tone="blue" hint="messages" />
            <Stat label="Tap rate" value={tapRate(openedTotal, sentTotal)} icon="👆" tone="purple" hint="of the messages below" />
          </div>
          {!o?.messages?.length ? <Empty icon="🔔" title="No messages yet">Write one in “New message”. Sent and scheduled messages show up here.</Empty> : (
        <Table className="min-w-[860px]" cards={(o?.messages ?? []).map((m) => (
          <RowCard key={m.id} title={m.title} sub={m.body || undefined} aside={<StatusBadge status={m.status} />}
            badges={<TypeBadge auto={m.auto} />}
            actions={m.status === 'queued' ? <form action={cancelPush}><input type="hidden" name="id" value={m.id} /><Submit className="btn-danger w-full" confirm="Cancel this notification?">Cancel</Submit></form> : undefined}>
            <RowField label={m.status === 'queued' ? 'Scheduled' : 'When'}><span className="text-xs">{dateTime(when(m))}</span></RowField>
            <RowField label="To"><span className="text-xs">{AUD[m.audience] ?? m.audience}</span></RowField>
            <RowField label="Sent"><Sent m={m} /></RowField>
            <RowField label="Tapped"><Tapped m={m} /></RowField>
          </RowCard>
        ))}>
          <thead><tr><th>When</th><th>Message</th><th>To</th><th>Type</th><th>Status</th><th>Sent</th><th>Tapped</th><th /></tr></thead>
          <tbody>
            {(o?.messages ?? []).map((m) => (
              <tr key={m.id}>
                <td className="whitespace-nowrap text-xs text-muted">{dateTime(when(m))}</td>
                <td className="max-w-sm"><div className="font-semibold text-ink">{m.title}</div>{m.body && <div className="max-w-md truncate text-xs text-muted">{m.body}</div>}</td>
                <td className="whitespace-nowrap">{AUD[m.audience] ?? m.audience}</td>
                <td><TypeBadge auto={m.auto} /></td>
                <td><StatusBadge status={m.status} /></td>
                <td className="whitespace-nowrap"><Sent m={m} /></td>
                <td className="whitespace-nowrap"><Tapped m={m} /></td>
                <td>{m.status === 'queued' && (
                  <form action={cancelPush}><input type="hidden" name="id" value={m.id} /><Submit className="btn-danger" confirm="Cancel this notification?">Cancel</Submit></form>
                )}</td>
              </tr>
            ))}
          </tbody>
        </Table>
          )}
          <p className="text-xs text-muted">“Sent” means Firebase accepted the message for that phone. “Tapped” counts people who opened the app from it.</p>
        </div>
      )}
    </>
  );
}
