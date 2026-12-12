import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str } from '@/lib/action';
import { Submit } from '@/components/ui';
import { dayEnd, dayStart, isDate, rangeLabel } from '@/lib/dates';
import { isMissing } from '@/lib/rpc';
import { urlWith } from '@/components/report';
import { Badge, btn, Card, DatePresets, Empty, Input, Note, PageHeader, SegmentTabs, Select, formatDate } from '@/components/fv';

// Flixvault's Requests page, on SkyKeep's support_requests (deletion, website report, in-app report).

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
    const r = await sb.from(table).update({ hidden: true }).eq('id', str(f, 'target_id')).select('id');
    if (r.error) return r;
    // Nothing matched: the post or channel no longer exists, so nothing was hidden.
    const gone = !(r.data ?? []).length;
    const c = await closeWithNote(sb, str(f, 'id'), note ?? (gone ? 'Content was already removed' : 'Content hidden'));
    if (c.error) return c;
    return gone ? { okMessage: 'That content was already removed; request closed.' } : c;
  });
  if (op === 'delete_account') return run(back, 'Account deleted', async () => {
    const { error } = await sb.functions.invoke('admin-delete-account', { body: { user_id: str(f, 'user_id'), request_id: str(f, 'id') } });
    if (!error) return { error: null };
    // The function answers with a plain reason ({error: 'remove admin role first'}); show that, not "non-2xx status code".
    const reason = await (error as { context?: Response }).context?.json?.().catch(() => null);
    const text: Record<string, string> = {
      'remove admin role first': 'This account is an admin. Remove it under Admins first, then delete it.',
      'cannot delete yourself here': 'This is your own account; it cannot be deleted from here.',
      'owner only': 'Only an owner can delete accounts.', 'user_id required': 'This request is not linked to an account.',
    };
    const why = typeof reason?.error === 'string' ? reason.error : typeof reason?.message === 'string' ? reason.message : error.message;
    return { error: { message: `Account not deleted: ${text[why] ?? why}` } };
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

  return (
    <>
      <PageHeader title="Requests" subtitle="Account deletion requests and content / copyright reports from the website and the app." />
      <SegmentTabs className="mb-4" items={STATUSES.map(([k, l]) => ({ href: urlWith(BASE, { ...keep, status: k }), label: l, active: k === status }))} />
      <DatePresets className="mb-3" from={from} to={to} href={(a, b) => urlWith(BASE, { ...keep, from: a, to: b })} />
      <form className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
        <input type="hidden" name="status" value={status} />
        <label className="flex min-w-44 flex-1 flex-col gap-1 text-xs font-medium text-gray-600">
          Search
          <Input name="q" defaultValue={search} placeholder="Email, reason or text" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          Type
          <Select name="kind" defaultValue={kind} className="w-44">{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          Sort by
          <Select name="sort" defaultValue={sort} className="w-36"><option value="newest">Newest first</option><option value="oldest">Oldest first</option></Select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          From
          <Input type="date" name="from" defaultValue={from ?? ''} className="w-40" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          To
          <Input type="date" name="to" defaultValue={to ?? ''} className="w-40" />
        </label>
        <div className="flex items-center gap-3">
          <button type="submit" className={btn()}>Apply</button>
          <a href={BASE} className="text-sm font-medium text-gray-500 hover:text-gray-800 max-md:inline-flex max-md:min-h-10 max-md:items-center max-md:px-2">Reset</a>
        </div>
      </form>
      <p className="mb-3 text-sm text-gray-500"><b className="text-gray-800">{list.length}</b> request{list.length === 1 ? '' : 's'} · {rangeLabel(from, to)}</p>
      <Card className="mb-4 text-sm text-gray-600">
        <b>Delete account:</b> press <b>Delete this account now</b> (removes the account, its cloud files and data; payment records are kept for tax),
        then reply to the user by email. We promise deletion within 7 days.{' '}
        <b>Reports:</b> check the content, press <b>Hide content</b> or hide it under Posts / Channels, then mark done.
      </Card>
      {error && <Note>Could not load requests: {error.message}</Note>}
      {list.length === 0 ? <Empty>No requests match.</Empty> : (
        <div className="space-y-3">
          {list.map((r) => (
            <Card key={r.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  {r.kind === 'deletion' ? <Badge tone="red">Delete account</Badge> : <Badge tone="amber">{KINDS.find(([x]) => x === r.kind)?.[1] ?? r.kind}</Badge>}{' '}
                  {r.status !== 'open' && <Badge>{r.status}</Badge>}
                  <p className="mt-2 break-words font-semibold">{r.reason ? `${r.reason} · ` : ''}{r.email ?? (r.user_id ? `User ${r.user_id.slice(0, 8)}` : 'Anonymous')}</p>
                  {r.kind === 'deletion' && <p className="text-xs text-gray-500">{r.user_id ? 'Matches an account' : 'No account with this email'}</p>}
                </div>
                <p className="text-xs text-gray-500">{formatDate(r.created_at)}</p>
              </div>
              {r.target_id && <p className="mt-2 text-sm"><b>Content:</b> {r.target_type ?? 'post'} <span className="font-mono">{r.target_id}</span></p>}
              {r.details && <p className="mt-1 whitespace-pre-line break-words text-sm text-gray-700">{r.details}</p>}
              {r.note && <p className="mt-2 text-xs text-gray-500">Note: {r.note} · closed {formatDate(r.closed_at)}</p>}
              {r.status === 'open' ? (
                <form action={act} className="mt-3 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} />
                  <input type="hidden" name="user_id" value={r.user_id ?? ''} />
                  <input type="hidden" name="target_type" value={r.target_type ?? ''} /><input type="hidden" name="target_id" value={r.target_id ?? ''} />
                  <Input name="note" placeholder="Note (optional)" maxLength={500} aria-label="Note" className="max-w-xs" />
                  {r.kind === 'deletion' && r.user_id && <Submit name="op" value="delete_account" className={btn('danger')} confirm="Permanently delete this account and its files? Payment records are kept for tax. This cannot be undone.">Delete this account now</Submit>}
                  {r.target_id && <Submit name="op" value="hide" className={btn('danger')} confirm="Hide this content from the app?">Hide content</Submit>}
                  <Submit name="op" value="close" className={btn('success')}>Mark done</Submit>
                </form>
              ) : (
                <form action={act} className="mt-3">
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} />
                  <Submit name="op" value="reopen" className={btn('secondary')}>Reopen</Submit>
                </form>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
