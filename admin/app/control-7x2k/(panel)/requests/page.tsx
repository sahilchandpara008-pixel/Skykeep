import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str } from '@/lib/action';
import { Submit } from '@/components/ui';
import { dateTime } from '@/lib/format';
import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { Badge, Count, Empty, FilterBar, FilterField, InfoNote, PageHeader, SegmentTabs, sentence } from '@/components/admin';
import { isMissing } from '@/lib/rpc';
import { DateFields, DatePresets, Note, urlWith } from '@/components/report';

const BASE = '/control-7x2k/requests';
const KINDS = [['all', 'All types'], ['deletion', 'Account deletion'], ['report', 'Content report'], ['in_app', 'In-app report']] as const;
const STATUSES = [['open', 'Open'], ['closed', 'Closed'], ['all', 'All']] as const;
type SP = { kind?: string; closed?: string; status?: string; q?: string; sort?: string; from?: string; to?: string };

/** Close with an optional note (Flixvault's admin_close_support_request); older databases just close. */
async function closeWithNote(sb: Awaited<ReturnType<typeof supabaseServer>>, id: string, note: string | null) {
  const r = await sb.rpc('admin_close_support_request', { p_id: id, p_status: 'closed', p_note: note });
  if (!isMissing(r.error)) return r;
  return sb.from('support_requests').update({ status: 'closed' }).eq('id', id);
}

async function act(f: FormData) {
  'use server';
  await requireAdmin(true);
  const op = str(f, 'op');
  const back = str(f, 'back').startsWith(BASE) ? str(f, 'back') : BASE;
  const note = str(f, 'note') || null;
  const sb = await supabaseServer();
  if (op === 'close') return run(back, 'Request closed', async () => closeWithNote(sb, str(f, 'id'), note));
  if (op === 'reopen') return run(back, 'Reopened', async () => {
    const r = await sb.rpc('admin_close_support_request', { p_id: str(f, 'id'), p_status: 'open', p_note: null });
    return isMissing(r.error) ? sb.from('support_requests').update({ status: 'open' }).eq('id', str(f, 'id')) : r;
  });
  if (op === 'hide') return run(back, 'Content hidden and request closed', async () => {
    const table = str(f, 'target_type') === 'channel' ? 'channels' : 'posts';
    const r = await sb.from(table).update({ hidden: true }).eq('id', str(f, 'target_id'));
    if (r.error) return r;
    return closeWithNote(sb, str(f, 'id'), note ?? 'Content hidden');
  });
  if (op === 'delete_account') return run(back, 'Account deleted', async () => {
    const { error } = await sb.functions.invoke('admin-delete-account', { body: { user_id: str(f, 'user_id'), request_id: str(f, 'id') } });
    return { error: error ? { message: error.message } : null };
  });
}

export default async function Requests({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin(true);
  const sp = await searchParams;
  const kind = KINDS.some(([k]) => k === sp.kind) ? sp.kind! : 'all';
  const status = STATUSES.some(([k]) => k === sp.status) ? sp.status! : sp.closed ? 'closed' : 'open';
  const from = isDate(sp.from) ? sp.from : undefined;
  const to = isDate(sp.to) ? sp.to : undefined;
  const search = (sp.q ?? '').trim().replace(/[%_,()*]/g, ' ').trim();
  const sort = sp.sort === 'oldest' ? 'oldest' : 'newest';
  const keep = { kind, status, q: search || undefined, sort: sort === 'newest' ? undefined : sort, from, to };
  const back = urlWith(BASE, keep);
  const sb = await supabaseServer();
  let q = sb.from('support_requests').select('*').order('created_at', { ascending: sort === 'oldest' }).limit(300);
  if (kind !== 'all') q = q.eq('kind', kind);
  if (status !== 'all') q = q.eq('status', status);
  if (search) q = q.or(`email.ilike.%${search}%,reason.ilike.%${search}%,details.ilike.%${search}%`);
  if (dayStart(from)) q = q.gte('created_at', dayStart(from)!);
  if (dayEnd(to)) q = q.lt('created_at', dayEnd(to)!);
  const { data: rows = [], error } = await q;

  const list = rows ?? [];
  const kindBadge = (k: string) => k === 'deletion' ? <Badge tone="red">Delete account</Badge>
    : <Badge tone="amber">{KINDS.find(([x]) => x === k)?.[1] ?? k}</Badge>;

  return (
    <>
      <PageHeader title="Requests" subtitle="Account deletion requests and content reports from the website and the app." />
      <SegmentTabs items={STATUSES.map(([k, l]) => ({ href: urlWith(BASE, { ...keep, status: k }), label: l, active: k === status }))} />
      <DatePresets className="mb-3" from={from} to={to} href={(a, b) => urlWith(BASE, { ...keep, from: a, to: b })} />
      <FilterBar reset={BASE}>
        <input type="hidden" name="status" value={status} />
        <FilterField label="Search" grow><input name="q" className="input" defaultValue={search} placeholder="Email, reason or text" /></FilterField>
        <FilterField label="Type">
          <select name="kind" className="input w-44" defaultValue={kind}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></FilterField>
        <FilterField label="Sort by">
          <select name="sort" className="input w-36" defaultValue={sort}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></FilterField>
        <DateFields from={from} to={to} />
      </FilterBar>
      <Count n={list.length} one="request">{` · ${rangeLabel(from, to)}`}</Count>
      <InfoNote>
        <b className="text-ink">Delete account:</b> press <b className="text-ink">Delete account</b> (removes the account and its files; payment records are kept for tax), then reply to the user by email.{' '}
        <b className="text-ink">Reports:</b> check the content, then press <b className="text-ink">Hide content</b> or close the request with a note.
      </InfoNote>
      {error && <Note>Could not load requests: {error.message}</Note>}
      {!list.length ? <Empty icon="✓" title={status === 'open' ? 'Nothing waiting' : 'No requests match'}>{status === 'open' ? 'There are no open deletion requests or reports.' : 'Change the filters or the dates.'}</Empty> : (
        <div className="space-y-3">
          {list.map((r) => (
            <form key={r.id} action={act} className="min-w-0 rounded-2xl border border-line bg-white p-5 shadow-sm">
              <input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} />
              <input type="hidden" name="user_id" value={r.user_id ?? ''} />
              <input type="hidden" name="target_type" value={r.target_type ?? ''} /><input type="hidden" name="target_id" value={r.target_id ?? ''} />
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {kindBadge(r.kind)}
                    {r.status !== 'open' && <Badge tone={r.status === 'closed' ? 'green' : 'gray'}>{sentence(r.status)}</Badge>}
                    {r.target_type && <span className="text-xs text-muted">{sentence(r.target_type)} · <span className="font-mono">{r.target_id?.slice(0, 8)}</span></span>}
                  </div>
                  <p className="mt-2 font-semibold text-ink">{r.reason ?? (r.kind === 'deletion' ? 'Deletion request' : 'Report')}</p>
                  <p className="text-xs text-muted">{r.email ?? (r.user_id ? `User ${r.user_id.slice(0, 8)}` : 'Anonymous')}</p>
                </div>
                <p className="whitespace-nowrap text-xs text-muted">{dateTime(r.created_at)}</p>
              </div>
              {r.details && <p className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-bg px-3 py-2 text-sm text-slate-700">{r.details}</p>}
              {r.note && <p className="mt-2 text-xs text-muted">Note: {r.note}{r.closed_at ? ` · closed ${dateTime(r.closed_at)}` : ''}</p>}
              {r.kind === 'deletion' && !r.user_id && r.status === 'open' && <p className="mt-2 text-xs text-muted">Web request by email — find the user in Users, then delete from the app account or reply to {r.email}.</p>}
              {r.status === 'open' ? (
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
                  <input name="note" className="input min-w-0 flex-1 basis-56 sm:max-w-xs" maxLength={500} placeholder="Note (optional)" aria-label="Close note" />
                  {r.kind === 'deletion' && r.user_id && <Submit name="op" value="delete_account" className="btn-danger" confirm="Permanently delete this account and its files? Payment records are kept for tax. This cannot be undone.">Delete account</Submit>}
                  {r.target_id && <Submit name="op" value="hide" className="btn-danger" confirm="Hide this content from the app?">Hide content</Submit>}
                  <Submit name="op" value="close" className="btn-success">Mark done</Submit>
                </div>
              ) : <div className="mt-4 border-t border-line pt-4"><Submit name="op" value="reopen" className="btn-ghost">Reopen</Submit></div>}
            </form>
          ))}
        </div>
      )}
    </>
  );
}
