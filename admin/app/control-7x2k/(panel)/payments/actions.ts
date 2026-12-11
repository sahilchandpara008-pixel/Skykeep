'use server';
import { requireAdmin, supabaseServer } from '@/lib/supabase/server';
import { run, str } from '@/lib/action';
import { isMissing } from '@/lib/rpc';

/** Back to the same list (filter, view, dates, page) the form was on. */
const back = (f: FormData) => {
  const b = str(f, 'back');
  if (b.startsWith('/control-7x2k/payments')) return b;
  return `/control-7x2k/payments${str(f, 'f') ? `?f=${str(f, 'f')}` : ''}`;
};
/** UPI settings are editable on both Payments and Plans; go back to the page the form was on. */
const upiBack = (f?: FormData) => (f && str(f, 'back') === '/control-7x2k/plans' ? '/control-7x2k/plans' : '/control-7x2k/payments');

export async function saveUpi(f: FormData) {
  await requireAdmin(true);
  await run(upiBack(f), 'UPI settings saved', async () => {
    const sb = await supabaseServer();
    return sb.from('payment_settings').update({ upi_id: str(f, 'upi_id'), payee_name: str(f, 'payee_name') }).eq('id', true);
  });
}

export async function clearUpi(f?: FormData) {
  await requireAdmin(true);
  await run(upiBack(f), 'UPI ID cleared — payments are off', async () => {
    const sb = await supabaseServer();
    return sb.from('payment_settings').update({ upi_id: '' }).eq('id', true);
  });
}

export async function savePaymentMode(f: FormData) {
  await requireAdmin(true);
  await run('/control-7x2k/payments', 'Saved', async () => {
    const sb = await supabaseServer();
    const r = await sb.from('payment_settings').update({ enabled: str(f, 'enabled') === 'on' }).eq('id', true);
    if (r.error) return r;
    return sb.rpc('admin_set_activation_mode', { p_mode: str(f, 'instant') === 'on' ? 'instant' : 'manual' });
  });
}

export async function orderAction(f: FormData) {
  await requireAdmin(true);
  const id = str(f, 'id');
  const op = str(f, 'op');
  const calls: Record<string, [string, Record<string, unknown>, string]> = {
    approve: ['admin_approve_review', { p_order_id: id }, 'Payment approved'],
    bank: ['admin_confirm_bank', { p_order_id: id }, 'Bank verified'],
    reject: ['admin_reject_order', { p_order_id: id, p_note: str(f, 'note') || null }, 'Order rejected'],
    revoke: ['admin_revoke_order', { p_order_id: id, p_note: str(f, 'note') || null }, 'Order revoked, plan ended'],
  };
  if (op === 'mark_paid') return markPaid(f, id);
  const c = calls[op];
  if (!c) return;
  await run(back(f), c[2], async () => (await supabaseServer()).rpc(c[0], c[1]));
}

/**
 * Mark paid asks for the amount received (Flixvault's rule): it must match the order before the plan turns on.
 * Checked here and again by the database when it supports p_amount_rupees.
 */
async function markPaid(f: FormData, id: string) {
  const utr = str(f, 'utr');
  const raw = str(f, 'amount').replace(/[₹,\s]/g, '');
  const amount = Number(raw);
  await run(back(f), 'Marked paid — the plan is active', async () => {
    if (!/^[0-9]{12}$/.test(utr)) return { error: { message: 'Enter the 12-digit UTR from your bank statement.' } };
    if (!raw || !Number.isFinite(amount) || amount <= 0) return { error: { message: 'Enter the amount you received.' } };
    const sb = await supabaseServer();
    const { data: order } = await sb.from('payment_orders').select('amount_paise').eq('id', id).maybeSingle();
    if (order && Math.round(amount * 100) !== order.amount_paise) {
      return { error: { message: `You received ₹${amount} but this order is for ₹${order.amount_paise / 100}. Check your bank; nothing was changed.` } };
    }
    const withAmount = { p_order_id: id, p_utr: utr, p_amount_rupees: amount };
    let r = await sb.rpc('admin_mark_paid', withAmount);
    if (isMissing(r.error)) r = await sb.rpc('admin_mark_payment_paid', withAmount);
    if (isMissing(r.error)) r = await sb.rpc('admin_mark_paid', { p_order_id: id, p_utr: utr });
    return r;
  });
}
