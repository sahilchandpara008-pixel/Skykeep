import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str, bool } from '@/lib/action';
import { Submit } from '@/components/ui';
import { ADS_APK_URL, APK_URL, APP_NAME, SITE_URL } from '@/lib/site';
import { ApkUpload } from '@/components/apk-upload';
import { CopyButton } from '@/components/copy-button';
import { MISSING_NOTE } from '@/lib/rpc';
import { Badge, btn, Card, Empty, Input, PageHeader, Table, Td, Th, formatDate } from '@/components/fv';

// Flixvault's Meta Pixel page, on SkyKeep's meta_settings / meta_events and the meta-send function.

const BACK = '/control-7x2k/meta';

async function save(f: FormData) {
  'use server';
  await requireAdmin(true);
  await run(BACK, 'Meta settings saved', async () => {
    const sb = await supabaseServer();
    const token = str(f, 'capi_token');
    if (token) { const r = await sb.rpc('set_meta_token', { p_token: token }); if (r.error) return r; }
    const patch: Record<string, unknown> = { pixel_id: str(f, 'pixel_id') || null, test_code: str(f, 'test_code') || null, enabled: bool(f, 'enabled') };
    // The Meta App ID field is shown only once the backend has the meta_settings.app_id column.
    if (f.has('app_id')) {
      const appId = str(f, 'app_id');
      if (appId && !/^\d{5,20}$/.test(appId)) return { error: { message: 'The Meta App ID is a number — copy it from developers.facebook.com › your app.' } };
      patch.app_id = appId || null;
    }
    return sb.from('meta_settings').update(patch).eq('id', true);
  });
}
/** Download page text and the APK it gives (Flixvault's meta_settings.page_title / page_subtitle / apk_url). */
async function saveDownload(f: FormData) {
  'use server';
  await requireAdmin(true);
  await run(BACK, 'Download page saved', async () => {
    const apk = str(f, 'apk_url');
    if (apk && !/^https:\/\//.test(apk)) return { error: { message: 'The APK link must start with https://' } };
    return (await supabaseServer()).from('meta_settings').update({
      page_title: str(f, 'page_title').slice(0, 60) || null,
      page_subtitle: str(f, 'page_subtitle').slice(0, 160) || null,
      apk_url: apk || null,
    }).eq('id', true);
  });
}

/**
 * The sender answers 200 {skipped: …} when it sent nothing (no Pixel ID / token, or tracking is off). That is not a
 * success: say why in plain words.
 */
function skippedReason(data: unknown): string | null {
  const skipped = (data as { skipped?: unknown } | null)?.skipped;
  if (!skipped) return null;
  return skipped === 'disabled' ? 'Tracking is switched off — tick "Tracking on" and Save first. Nothing was sent.'
    : 'Add the Pixel ID and access token first. Nothing was sent.';
}

async function test() {
  'use server';
  await requireAdmin(true);
  await run(BACK, 'Test event sent — check Events Manager › Test events', async () => {
    const { data, error } = await (await supabaseServer()).functions.invoke('meta-send', { body: { test: true } });
    if (error) {
      const reason = await (error as { context?: Response }).context?.json?.().catch(() => null);
      return { error: { message: reason?.error ?? error.message } };
    }
    const skipped = skippedReason(data);
    if (skipped) return { error: { message: skipped } };
    const d = data as { ok?: boolean; error?: string } | null;
    if (d && d.ok === false) return { error: { message: d.error ?? 'Meta did not accept the test event.' } };
    return { error: null };
  });
}
async function testAll() {
  'use server';
  await requireAdmin(true);
  await run(BACK, 'All test events sent and received — check Events Manager › Test events', async () => {
    const { data, error } = await (await supabaseServer()).functions.invoke('meta-send', { body: { action: 'test_all' } });
    if (error) {
      // the function answers 400 with a plain reason when no test event code is saved
      const reason = await (error as { context?: Response }).context?.json?.().catch(() => null);
      return { error: { message: reason?.error ?? error.message } };
    }
    const skipped = skippedReason(data);
    if (skipped) return { error: { message: skipped } };
    const d = data as { ok?: boolean; sent?: number; total?: number; results?: { event: string; ok: boolean; error?: string }[] };
    if (d?.ok) return { error: null };
    const failed = (d?.results ?? []).filter((r) => !r.ok).map((r) => `${r.event}: ${r.error ?? 'not received'}`);
    return { error: { message: `${d?.sent ?? 0} of ${d?.total ?? 0} test events received. Not received — ${failed.join(' · ')}`.slice(0, 900) } };
  });
}
async function flush() {
  'use server';
  await requireAdmin(true);
  await run(BACK, 'Waiting events sent', async () => {
    const { data, error } = await (await supabaseServer()).functions.invoke('meta-send', { body: {} });
    if (error) {
      const reason = await (error as { context?: Response }).context?.json?.().catch(() => null);
      return { error: { message: reason?.error ?? error.message } };
    }
    const skipped = skippedReason(data);
    if (skipped) return { error: { message: skipped } };
    // What really happened: {sent, failed, suppressed} for this batch.
    const d = (data ?? {}) as { sent?: number; failed?: number; suppressed?: number };
    const sent = Number(d.sent ?? 0), failed = Number(d.failed ?? 0), held = Number(d.suppressed ?? 0);
    if (sent + failed + held === 0) return { okMessage: 'Nothing was waiting' };
    const parts = [`${sent} sent`, ...(failed ? [`${failed} failed`] : []), ...(held ? [`${held} not sent`] : [])];
    return failed && !sent ? { error: { message: `${parts.join(', ')} — see "Meta's answer" in Recent events` } } : { okMessage: parts.join(', ') };
  });
}

type Ev = { event_name: string; status: string; created_at: string; sent_at: string | null; last_error: string | null; value_inr?: number | null };

const EVENTS = [
  ['PageView', 'Website opened (browser Pixel)'],
  ['Lead', 'Download tapped on the website (browser Pixel + server, counted once), or the first app open'],
  ['MobileAppInstall', "First time the app is opened on a phone. This is Meta's own install event: Ads Manager counts it as App installs"],
  ['CompleteRegistration', 'A guest creates an account or logs in for the first time'],
  ['InitiateCheckout', 'A payment is started (UPI order created), with the plan price'],
  ['Purchase', 'A bank-verified payment, with the amount paid in INR — use this for ROAS'],
];

// meta_events.status: queued, processing, sent, test_sent, failed, suppressed (and skipped on old rows). A failed try
// that will be repeated goes back to queued with the error kept, which is shown as "Will retry".
const NOT_SENT = ['suppressed', 'skipped'];
const willRetry = (e: Ev) => e.status === 'retry' || (e.status === 'queued' && !!e.last_error);

function EventStatus({ e }: { e: Ev }) {
  if (e.status === 'sent') return <Badge tone="green">Received by Meta</Badge>;
  if (e.status === 'test_sent') return <Badge tone="green">Test received</Badge>;
  if (e.status === 'failed') return <Badge tone="red">Failed</Badge>;
  if (NOT_SENT.includes(e.status)) return <Badge>Not sent</Badge>;
  if (e.status === 'processing') return <Badge tone="blue">Sending</Badge>;
  if (willRetry(e)) return <Badge tone="amber">Will retry</Badge>;
  return <Badge tone="amber">Waiting</Badge>;
}

export default async function Meta() {
  await requireAdmin(true);
  const sb = await supabaseServer();
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  // Event health is counted by the database, one count per group: a row read stops at the API's 1,000-row limit.
  const countOf = (statuses: string[]) => sb.from('meta_events').select('*', { count: 'exact', head: true }).gte('created_at', since).in('status', statuses);
  const [{ data: m }, { data: masked }, { data: q }, nSent, nWaiting, nFailed, nNotSent, { data: last }] = await Promise.all([
    sb.from('meta_settings').select('*').single(),
    sb.rpc('meta_token_masked'),
    sb.from('meta_events').select('event_name,status,created_at,sent_at,last_error,value_inr').gte('created_at', since).order('created_at', { ascending: false }).limit(100),
    countOf(['sent']), countOf(['queued', 'processing', 'retry']), countOf(['failed']), countOf(NOT_SENT),
    sb.from('meta_events').select('sent_at').not('sent_at', 'is', null).order('sent_at', { ascending: false }).limit(1),
  ]);
  const list = (q ?? []) as Ev[];
  const health = { sent: nSent.count ?? 0, waiting: nWaiting.count ?? 0, failed: nFailed.count ?? 0, notSent: nNotSent.count ?? 0 };
  const ok = list.filter((e) => e.status === 'sent').length;
  const failed = list.filter((e) => e.status === 'failed').length;
  const lastSent = (last as { sent_at: string | null }[] | null)?.[0]?.sent_at;
  const ready = !!m?.pixel_id && !!masked && !!m?.enabled;
  const hasAppId = !!m && 'app_id' in m;
  const hasDownload = !!m && 'page_title' in m;
  const downloadPage = `${SITE_URL}/get`;
  const adLink = `${SITE_URL}/get?utm_source=meta&utm_medium=paid_social&utm_campaign=skykeep_meta`;

  return (
    <>
      <PageHeader title="Meta Pixel" subtitle="Enter your Pixel ID and access token once. Everything else is automatic." />

      <Card className="mb-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-semibold">Connect your Pixel</h2>
          {ready ? <Badge tone="green">Connected · tracking on</Badge> : m?.last_error ? <Badge tone="red">Error</Badge> : <Badge tone="amber">Not connected</Badge>}
        </div>
        <p className="mb-4 text-sm text-gray-600">
          Paste the values and press Save. That is all: the Pixel is on the website and the download page, and every app version reports installs,
          sign-ups, checkouts and purchases with the amount paid. No app update is needed.
        </p>
        <form action={save} className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Pixel ID
            <Input name="pixel_id" defaultValue={m?.pixel_id ?? ''} placeholder="e.g. 123456789012345" inputMode="numeric" pattern="[0-9]{5,20}" />
          </label>
          <label className="text-sm font-medium">
            Access token
            <Input name="capi_token" type="password" autoComplete="off" placeholder={masked ? `Saved (${masked}) — leave empty to keep` : 'Paste the token'} />
          </label>
          {hasAppId && (
            <label className="text-sm font-medium">
              Meta App ID
              <Input name="app_id" defaultValue={m?.app_id ?? ''} inputMode="numeric" pattern="[0-9]{5,20}" />
            </label>
          )}
          <label className="text-sm font-medium">
            Test event code <span className="font-normal text-gray-500">(only while testing in Events Manager)</span>
            <Input name="test_code" defaultValue={m?.test_code ?? ''} placeholder="e.g. TEST12345" />
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="enabled" defaultChecked={m?.enabled} /> Tracking on (send events to Meta)</label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Submit className={btn()}>Save</Submit>
          </div>
        </form>
        <p className="mt-3 text-xs text-gray-500">Last success: {formatDate(m?.last_success_at)}{m?.last_error && <> · Last error: <span className="text-red-700">{m.last_error}</span></>}</p>
        <div className="mt-5 grid gap-3 text-sm">
          <div>
            <p className="mb-1 font-medium">Download page (open it to check)</p>
            <div className="flex flex-wrap items-center gap-2">
              <a href="/get" target="_blank" className="break-all font-mono text-xs text-brand-700 underline">{downloadPage}</a>
              <CopyButton text={downloadPage} />
            </div>
          </div>
          <div>
            <p className="mb-1 font-medium">Website URL for your Meta ads (paste in the ad&apos;s Website URL)</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all rounded bg-gray-100 px-2 py-1 text-xs">{adLink}</code>
              <CopyButton text={adLink} />
            </div>
          </div>
        </div>
        <details className="mt-4 text-sm text-gray-600">
          <summary className="font-medium text-gray-900">How to create the ROAS campaign in Meta Ads Manager</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Create campaign → objective <b>Sales</b>.</li>
            <li>Conversion location <b>Website</b>, choose this Pixel, conversion event <b>Purchase</b>.</li>
            <li>Performance goal <b>Maximise value of conversions</b> (needs purchase history; start with <b>Maximise number of conversions</b>, then switch once you have about 50 purchases a week).</li>
            <li>In the ad, Website URL = the link above. Call to action: <b>Download</b>. Visitors from a paid Meta link get the Ads APK; everyone else gets the normal APK.</li>
            <li>Check Events Manager → this Pixel → Overview: PageView and Lead arrive from the page, Purchase from the server.</li>
          </ol>
        </details>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card>
          <h2 className="mb-1 font-semibold">Download page and testing</h2>
          <p className="mb-4 text-sm text-gray-600">Optional. Tracking works without changing anything here.</p>
          {!hasDownload ? <p className="mb-4 text-sm text-amber-800">{MISSING_NOTE}</p> : (
            <form action={saveDownload} className="grid gap-4">
              <div className="text-sm font-medium"><ApkUpload defaultValue={m?.apk_url} /></div>
              <label className="text-sm font-medium">
                Download page title
                <Input name="page_title" defaultValue={m?.page_title ?? ''} placeholder={`Get ${APP_NAME}`} maxLength={60} />
              </label>
              <label className="text-sm font-medium">
                Download page text
                <Input name="page_subtitle" defaultValue={m?.page_subtitle ?? ''} placeholder="15 GB free private cloud storage…" maxLength={160} />
              </label>
              <div className="flex flex-wrap gap-2"><Submit className={btn()}>Save</Submit></div>
            </form>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <form action={testAll}><Submit className={btn('secondary')}>Send all test events</Submit></form>
            <form action={test}><Submit className={btn('secondary')}>Send one test event</Submit></form>
            <form action={flush}><Submit className={btn('secondary')}>Send waiting events now</Submit></form>
          </div>
          <div className="mt-4 space-y-1 border-t border-gray-100 pt-4 text-xs">
            <p className="break-all">Ads APK: <a className="text-brand-700 underline" href={m?.apk_url || ADS_APK_URL}>{m?.apk_url || ADS_APK_URL}</a>{m?.apk_url && <span className="text-gray-500"> (uploaded here)</span>}</p>
            <p className="break-all">Normal APK: <a className="text-brand-700 underline" href={APK_URL}>{APK_URL}</a></p>
          </div>
        </Card>

        <div className="grid content-start gap-6">
          <Card>
            <h2 className="mb-3 font-semibold">Event health (last 30 days)</h2>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><p className="text-2xl font-bold">{health.sent}</p><p className="text-gray-500">Received by Meta</p></div>
              <div><p className="text-2xl font-bold">{health.waiting}</p><p className="text-gray-500">Waiting to send</p></div>
              <div><p className={`text-2xl font-bold ${health.failed ? 'text-red-600' : ''}`}>{health.failed}</p><p className="text-gray-500">Failed</p></div>
              <div><p className="text-2xl font-bold">{health.notSent}</p><p className="text-gray-500">Not sent</p></div>
            </div>
            <p className="mt-3 text-xs text-gray-500">Last sent: {lastSent ? formatDate(lastSent) : 'Never'}</p>
          </Card>

          <Card>
            <h2 className="mb-3 font-semibold">Events sent automatically</h2>
            <ul className="space-y-2 text-sm">
              {EVENTS.map(([name, text]) => (
                <li key={name} className="flex gap-3">
                  <code className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-semibold">{name}</code>
                  <span className="text-gray-600">{text}</span>
                </li>
              ))}
            </ul>
            <h3 className="mb-2 mt-6 text-sm font-semibold">How to get the Pixel ID and token</h3>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-600">
              <li>Open Meta <b>Events Manager</b> → <b>Data sources</b> → your Pixel/dataset (create one if needed). Copy its ID.</li>
              <li>In that dataset open <b>Settings</b> → <b>Conversions API</b> → <b>Generate access token</b>. Copy it.</li>
              <li>Paste both at the top of this page, tick <b>Tracking on</b> and press <b>Save</b>.</li>
              <li>To check: in Events Manager open <b>Test events</b>, copy the test code, paste it above, Save, then press <b>Send all test events</b>. Remove the test code when done.</li>
            </ol>
            <p className="mt-4 text-xs text-gray-500">
              Emails and user ids are sent only as SHA-256 hashes. The token stays on the server and is never sent to the app or the website.
              Purchase is sent once per order, only after the payment is verified.
            </p>
          </Card>
        </div>
      </div>

      <div className="mb-3 mt-8 flex items-center justify-between">
        <h2 className="font-semibold">Recent events</h2>
        <p className="text-sm text-gray-500">{ok} received · {failed} failed (last {list.length})</p>
      </div>
      {list.length === 0 ? <Empty>No events yet. They appear here once tracking is on and people use the app.</Empty> : (
        <Table>
          <thead>
            <tr><Th>Event</Th><Th>Value</Th><Th>Status</Th><Th>Meta&apos;s answer</Th><Th>Time</Th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {list.map((e, i) => (
              <tr key={i}>
                <Td className="font-medium" main>{e.event_name}</Td>
                <Td label="Value">{e.value_inr != null ? `₹${Number(e.value_inr).toFixed(2)}` : '—'}</Td>
                <Td side><EventStatus e={e} /></Td>
                <Td label="Meta's answer">
                  {/* "Not sent" is a decision (e.g. not a verified paid order), not an error: its reason is shown in grey. */}
                  <code className={`block max-w-72 break-all text-[11px] ${e.last_error && !NOT_SENT.includes(e.status) ? 'text-red-700' : 'text-gray-600'}`}>
                    {NOT_SENT.includes(e.status) ? `Not sent: ${e.last_error ?? 'no longer needed'}`
                      : e.last_error ?? (e.status === 'sent' ? 'Received' : e.status === 'test_sent' ? 'Received as a test event'
                        : e.status === 'processing' ? 'Being sent now' : e.status === 'queued' ? 'Waiting to send' : '—')}
                  </code>
                </Td>
                <Td className="whitespace-nowrap text-xs text-gray-600" label="Time">{formatDate(e.created_at)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
