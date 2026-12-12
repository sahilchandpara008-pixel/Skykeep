import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str, bool } from '@/lib/action';
import { Submit } from '@/components/ui';
import { count, dateTime } from '@/lib/format';
import { ADS_APK_URL, APK_URL, APP_NAME, SITE_URL } from '@/lib/site';
import { ApkUpload } from '@/components/apk-upload';
import { MISSING_NOTE } from '@/lib/rpc';
import { Badge, Card, CardHeader, Empty, PageHeader, RowCard, SectionTitle, StatusBadge, Table } from '@/components/admin';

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

async function test() {
  'use server';
  await requireAdmin(true);
  await run(BACK, 'Test event sent — check Events Manager › Test events', async () => {
    const { error } = await (await supabaseServer()).functions.invoke('meta-send', { body: { test: true } });
    if (!error) return { error: null };
    const reason = await (error as { context?: Response }).context?.json?.().catch(() => null);
    return { error: { message: reason?.error ?? error.message } };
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
    const { error } = await (await supabaseServer()).functions.invoke('meta-send', { body: {} });
    return { error: error ? { message: error.message } : null };
  });
}

type Ev = { event_name: string; status: string; created_at: string; sent_at: string | null; last_error: string | null; value_inr?: number | null };
const LABEL: Record<string, string> = {
  PageView: 'Opened the website', Lead: 'Tapped Download on the website, or first app open', MobileAppInstall: 'First open of the app',
  CompleteRegistration: 'Created an account', InitiateCheckout: 'Started a payment', Purchase: 'Bank-verified paid plan (INR)',
};
const STATUSES = ['queued', 'sent', 'failed', 'skipped'] as const;
const sentenceCase = (v: string) => v[0].toUpperCase() + v.slice(1);

export default async function Meta() {
  await requireAdmin(true);
  const sb = await supabaseServer();
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [{ data: m }, { data: masked }, { data: q }] = await Promise.all([
    sb.from('meta_settings').select('*').single(),
    sb.rpc('meta_token_masked'),
    sb.from('meta_events').select('event_name,status,created_at,sent_at,last_error,value_inr').gte('created_at', since).order('created_at', { ascending: false }).limit(5000),
  ]);
  const events = (q ?? []) as Ev[];
  const by = (s: string) => events.filter((e) => e.status === s).length;
  const names = [...new Set(events.map((e) => e.event_name))].sort();
  const lastSent = events.find((e) => e.sent_at)?.sent_at;
  const problems = events.filter((e) => e.last_error).slice(0, 10);
  const recent = events.slice(0, 20);
  const answer = (e: Ev) => e.last_error ?? (e.status === 'sent' ? 'Received' : e.status === 'queued' ? 'Waiting to send' : e.status === 'skipped' ? 'Not sent' : '—');
  const healthy = m?.enabled && m?.last_success_at && !m?.last_error;
  const hasAppId = !!m && 'app_id' in m;
  const hasDownload = !!m && 'page_title' in m;
  const adLink = `${SITE_URL}/get?utm_source=meta&utm_medium=paid_social&utm_campaign=skykeep_meta`;
  const steps: [boolean, string][] = [
    [!!m?.pixel_id, 'Dataset / Pixel ID saved'],
    [!!masked, 'Conversions API token saved'],
    ...(hasAppId ? [[!!m?.app_id, 'Meta App ID saved'] as [boolean, string]] : []),
    [!!m?.enabled, 'Sending events is on'],
    [!!m?.last_success_at, 'At least one event delivered'],
  ];

  return (
    <>
      <PageHeader title="Meta Pixel" subtitle="One place for the website Pixel and the server-side app events (Conversions API). Changing the IDs or token here needs no app update." />

      <Card className="mb-6">
        <CardHeader title="Connect your Pixel" description="Copy these from Meta Events Manager › your dataset › Settings."
          action={<Badge tone={healthy ? 'green' : m?.last_error ? 'red' : 'amber'}>{healthy ? 'Connected · sending' : m?.last_error ? 'Error' : 'Not sending yet'}</Badge>} />
        <div className="grid gap-6 lg:grid-cols-3">
          <form action={save} className="space-y-4 lg:col-span-2">
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className="label" htmlFor="pixel">Dataset / Pixel ID</label><input id="pixel" name="pixel_id" className="input" inputMode="numeric" pattern="[0-9]{5,20}" defaultValue={m?.pixel_id ?? ''} placeholder="e.g. 123456789012345" /></div>
              {hasAppId && <div><label className="label" htmlFor="app">Meta App ID</label><input id="app" name="app_id" className="input" inputMode="numeric" pattern="[0-9]{5,20}" defaultValue={m?.app_id ?? ''} /></div>}
              <div className="sm:col-span-2"><label className="label" htmlFor="tok">Conversions API token {masked && <span className="text-muted">(saved: {masked})</span>}</label>
                <input id="tok" name="capi_token" type="password" autoComplete="off" className="input" placeholder={masked ? 'Leave empty to keep the saved token' : 'Paste the token from Events Manager'} /></div>
              <div><label className="label" htmlFor="tc">Test event code</label><input id="tc" name="test_code" className="input" defaultValue={m?.test_code ?? ''} placeholder="TEST12345" />
                <p className="help">Only used by the test buttons below — real events always go to your live data. You can remove it after testing.</p></div>
              <label className="flex items-center gap-2 self-start text-sm sm:pt-7"><input type="checkbox" name="enabled" defaultChecked={m?.enabled} /> Send events</label>
            </div>
            <p className="text-xs text-muted">Last success: {dateTime(m?.last_success_at)}{m?.last_error && <> · Last error: <span className="text-red-700">{m.last_error}</span></>}</p>
            <div className="border-t border-line pt-4"><Submit>Save</Submit></div>
          </form>
          <div className="self-start rounded-xl border border-line bg-bg p-4">
            <h3 className="mb-2 text-sm font-semibold">Setup checklist</h3>
            <ul className="space-y-1.5 text-sm">
              {steps.map(([ok, label]) => (
                <li key={label} className="flex items-center gap-2"><span className={ok ? 'text-emerald-600' : 'text-slate-300'} aria-hidden>{ok ? '✔' : '○'}</span><span className={ok ? '' : 'text-muted'}>{label}</span></li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-5 grid gap-3 border-t border-line pt-4 text-sm">
          <p className="font-medium">Website URL for your Meta ads</p>
          <a className="break-all font-mono text-xs text-accent underline" href={adLink} target="_blank" rel="noreferrer">{adLink}</a>
          <p className="text-xs text-muted">Visitors from a paid Meta link (or with a Meta click ID) get the Ads APK; everyone else gets the normal APK. Change only <code>skykeep_meta</code> for separate campaign reporting.</p>
        </div>
        <details className="mt-4 text-sm text-slate-600">
          <summary className="cursor-pointer font-medium text-ink">Before starting ads</summary>
          <p className="mt-2">Link this dataset to your Meta app in Events Manager once. Enter a test event code, press “Send all test events”, then check Events Manager › Test events.
            A website Download tap is measured once (browser Pixel and server share one event ID, so Meta counts it once). Purchases are sent only after the payment is verified.</p>
          <p className="mt-2">Never paste access tokens into chat or public pages.</p>
        </details>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Download page and testing" description="Title and text on /get and /d, and an Ads APK uploaded here instead of the automatic build. Leave empty to use the defaults." />
          {!hasDownload ? <p className="mb-4 text-sm text-amber-800">{MISSING_NOTE}</p> : (
            <form action={saveDownload} className="mb-4 grid gap-4">
              <ApkUpload defaultValue={m?.apk_url} />
              <div><label className="label" htmlFor="pt">Download page title</label>
                <input id="pt" name="page_title" className="input" maxLength={60} defaultValue={m?.page_title ?? ''} placeholder={`Get ${APP_NAME}`} /></div>
              <div><label className="label" htmlFor="ps">Download page text</label>
                <input id="ps" name="page_subtitle" className="input" maxLength={160} defaultValue={m?.page_subtitle ?? ''} placeholder="15 GB free private cloud storage…" /></div>
              <div><Submit>Save</Submit></div>
            </form>
          )}
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <form action={testAll}><Submit className="btn-ghost">Send all test events</Submit></form>
            <form action={test}><Submit className="btn-ghost">Send one test event</Submit></form>
            <form action={flush}><Submit className="btn-ghost">Send waiting events now</Submit></form>
          </div>
          <div className="mt-4 space-y-1 border-t border-line pt-4">
            <p className="text-sm font-semibold text-ink">APK files</p>
            <p className="text-xs text-muted">Every build on main publishes the newest APKs automatically. /get and /d give Meta ad visitors the Ads APK and everyone else the normal APK.</p>
            <p className="break-all text-xs">Ads APK: <a className="text-accent underline" href={m?.apk_url || ADS_APK_URL}>{m?.apk_url || ADS_APK_URL}</a>{m?.apk_url && <span className="text-muted"> (uploaded here)</span>}</p>
            <p className="break-all text-xs">Normal APK: <a className="text-accent underline" href={APK_URL}>{APK_URL}</a></p>
          </div>
        </Card>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader title="Event health" description="Last 30 days" className="mb-3" />
            <div className="grid grid-cols-2 gap-3 text-sm">
              {([['queued', 'Waiting to send'], ['sent', 'Sent'], ['failed', 'Failed'], ['skipped', 'Skipped']] as const).map(([k, l]) => (
                <div key={k} className="rounded-xl border border-line bg-bg px-4 py-3">
                  <p className="text-xs font-medium text-muted">{l}</p>
                  <p className={`mt-1 text-2xl font-bold tabular-nums ${k === 'failed' && by(k) ? 'text-red-700' : 'text-ink'}`}>{count(by(k))}</p>
                </div>))}
            </div>
            <p className="mt-3 text-xs text-muted">Last sent: {lastSent ? dateTime(lastSent) : 'Never'}</p>
          </Card>
          <Card>
            <CardHeader title="Events sent automatically" className="mb-3" />
            <ul className="space-y-2 text-sm">
              {Object.entries(LABEL).map(([name, text]) => (
                <li key={name} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5"><code className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-ink">{name}</code><span className="text-slate-600">{text}</span></li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <section className="mt-8">
        <SectionTitle className="mb-3" description="Last 30 days, per event">Event status</SectionTitle>
        {!names.length ? <Empty icon="◎" title="No events yet">They appear once sending is on and someone uses the app or the website.</Empty> : (
          <Table className="sm:min-w-[640px]" cards={names.map((n) => (
            <RowCard key={n} title={n} sub={LABEL[n] ?? n}>
              <div className="grid grid-cols-4 gap-2 text-xs">
                {STATUSES.map((s) => {
                  const c = events.filter((e) => e.event_name === n && e.status === s).length;
                  return <div key={s}><p className="text-muted">{s === 'queued' ? 'Waiting' : sentenceCase(s)}</p>
                    <p className={`font-semibold tabular-nums ${s === 'failed' && c ? 'text-red-700' : 'text-ink'}`}>{count(c)}</p></div>;
                })}
              </div>
            </RowCard>
          ))}>
            <thead><tr><th>Event</th><th className="hidden sm:table-cell">What it means</th>{STATUSES.map((s) => <th key={s} className="text-right">{s === 'queued' ? 'Waiting' : s}</th>)}</tr></thead>
            <tbody>
              {names.map((n) => (
                <tr key={n}>
                  <td className="font-medium text-ink">{n}</td><td className="hidden text-muted sm:table-cell">{LABEL[n] ?? n}</td>
                  {STATUSES.map((s) => {
                    const c = events.filter((e) => e.event_name === n && e.status === s).length;
                    return <td key={s} className={`text-right tabular-nums ${s === 'failed' && c ? 'text-red-700' : ''}`}>{count(c)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      {problems.length > 0 && (
        <section className="mt-8">
          <SectionTitle className="mb-3" description="The last 10 events Meta did not accept">Latest problems</SectionTitle>
          <Table className="min-w-[560px]" cards={problems.map((e, i) => (
            <RowCard key={i} title={e.event_name} sub={dateTime(e.created_at)} aside={<StatusBadge status={e.status} />}>
              <p className="break-words text-xs text-red-700">{e.last_error}</p>
            </RowCard>
          ))}>
            <thead><tr><th>Time</th><th>Event</th><th>Status</th><th>Problem</th></tr></thead>
            <tbody>{problems.map((e, i) => (
              <tr key={i}><td className="whitespace-nowrap text-xs text-muted">{dateTime(e.created_at)}</td><td>{e.event_name}</td><td><StatusBadge status={e.status} /></td><td className="text-xs text-red-700">{e.last_error}</td></tr>
            ))}</tbody>
          </Table>
        </section>
      )}

      <section className="mt-8">
        <SectionTitle className="mb-3" description={`${count(by('sent'))} received · ${count(by('failed'))} failed (last 30 days)`}>Recent events</SectionTitle>
        {!recent.length ? <Empty icon="◎" title="No events yet">They appear here once tracking is on and people use the app.</Empty> : (
          <Table className="min-w-[640px]" cards={recent.map((e, i) => (
            <RowCard key={i} title={e.event_name} sub={dateTime(e.created_at)} aside={<StatusBadge status={e.status} />}>
              {e.value_inr != null && <p className="text-xs text-muted">Value <b className="tabular-nums text-ink">₹{count(e.value_inr)}</b></p>}
              <p className={`break-words text-xs ${e.last_error ? 'text-red-700' : 'text-muted'}`}>{answer(e)}</p>
            </RowCard>
          ))}>
            <thead><tr><th>Event</th><th className="text-right">Value</th><th>Status</th><th>Meta&apos;s answer</th><th>Time</th></tr></thead>
            <tbody>{recent.map((e, i) => (
              <tr key={i}><td className="font-medium text-ink">{e.event_name}</td>
                <td className="text-right tabular-nums">{e.value_inr != null ? `₹${count(e.value_inr)}` : '—'}</td>
                <td><StatusBadge status={e.status} /></td>
                <td className={`max-w-sm break-words text-xs ${e.last_error ? 'text-red-700' : 'text-muted'}`}>{answer(e)}</td>
                <td className="whitespace-nowrap text-xs text-muted">{dateTime(e.created_at)}</td></tr>
            ))}</tbody>
          </Table>
        )}
      </section>
    </>
  );
}
