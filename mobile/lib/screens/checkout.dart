import 'dart:async';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../app_state.dart';
import '../config.dart';
import '../services/api.dart';
import '../services/premium_web.dart';
import '../services/status.dart';
import '../services/upi.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'login_sheet.dart';
import 'plans.dart' show planDuration, planUnitPrice;
import 'policies.dart';

/// {type:"buy"} from the plans page → free claim or UPI checkout.
Future<void> startPurchase(BuildContext context, BuyMessage msg) async {
  final app = AppScope.read(context);
  final plan = await app.findPlan(msg.planId);
  if (!context.mounted) return;
  if (plan == null) return toast(context, 'This plan is no longer available.');

  // Guests can pay (the plan stays when they add an email later); free plans need an account.
  if (app.status.freePlanIds.contains(msg.planId)) {
    if (!await requireMember(context, reason: 'Log in to claim your free plan')) return;
    if (!context.mounted) return;
    try {
      final r = await app.api.claimFreePlan(msg.planId);
      await app.refresh();
      if (context.mounted) toast(context, 'Plan activated until ${formatPlanEnd(DateTime.tryParse(r['ends_at'].toString())?.toLocal())}');
    } catch (e) {
      if (context.mounted) toast(context, friendlyError(e));
    }
    return;
  }
  await upiCheckout(context, plan: plan, shownPriceInr: msg.shownPriceInr ?? plan['price_inr'] as num);
}

/// UPI intent checkout. The phone's answer is only a hint: the server moves the order to verification
/// and the owner approves it — premium is never activated from the app.
/// Only in builds that sell plans (Config.sellsPlans): the website / ads APKs, and the Play build with PLAY_SELLS_UPI.
Future<void> upiCheckout(BuildContext context, {required Json plan, required num? shownPriceInr}) async {
  final app = AppScope.read(context);
  if (!await confirmPlanPurchase(context, plan: plan, priceInr: shownPriceInr ?? plan['price_inr'] as num? ?? 0)) return;
  if (!context.mounted) return;
  Json order;
  try {
    order = await app.api.createOrder(plan['id'] as String);
  } catch (e) {
    if (context.mounted) toast(context, friendlyError(e));
    return;
  }
  if (!context.mounted) return;
  final amount = order['amount_inr'] as num;
  if (shownPriceInr != null && amount != shownPriceInr && !await confirmPriceChange(context, amount)) return;
  if (!context.mounted) return;

  final uri = buildUpiUri(upiId: order['upi_id'] as String, payee: order['payee_name'] as String,
      reference: order['reference'] as String, amountInr: amount);
  final orderId = order['order_id'] as String;
  UpiLaunch res;
  try {
    res = await app.upi.pay(uri, orderId: orderId);
  } on PlatformException catch (e) {
    if (context.mounted) toast(context, e.message ?? 'Could not open UPI');
    return;
  }
  if (!res.noApp) {
    // Save locally FIRST, then report (retried on resume/launch until the server answers). This happens even
    // when the page that started the payment is gone, so the answer is never left for the next cold start.
    await app.queue.add(orderId, res.response ?? (res.cancelled ? 'Status=CANCELLED' : 'Status=NO_RESPONSE'));
    await app.upi.clear(orderId); // the native copy (kept in case Android killed the app) is no longer needed
    await app.flushPayments();
  }
  if (!context.mounted) return;
  if (res.noApp) {
    await showNoUpiAppSheet(context, upiId: order['upi_id'] as String, amount: amount,
        reference: order['reference'] as String, payee: order['payee_name'] as String?, uri: uri);
  }
  if (!context.mounted) return;
  await Navigator.push(context, MaterialPageRoute(builder: (_) => PaymentStatusScreen(orderId: orderId, uri: uri)));
}

/// Before paying: what the plan gives, what will be paid and to whom, the refund promise and the policies.
/// "Pay ₹x securely" → true.
Future<bool> confirmPlanPurchase(BuildContext context, {required Json plan, required num priceInr}) async {
  final app = AppScope.read(context);
  final perks = [for (final e in (plan['perks'] as List?) ?? const []) '$e'];
  final ticks = perks.isNotEmpty ? perks.take(3).toList() : const ['2 TB cloud storage', 'Full premium videos', 'Starts as soon as your payment is confirmed'];
  final price = rupees(priceInr);
  final small = TextStyle(fontSize: 12.5, height: 1.5, color: context.sky.muted);
  final fine = TextStyle(fontSize: 11.5, color: context.sky.muted);
  final ok = await showDialog<bool>(
    context: context,
    builder: (c) => PopupCard(
      radius: 26,
      inset: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 22, 20, 16),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          PopupHeader(
            badge: const IconBadge(icon: Icons.workspace_premium_rounded, size: 46, radius: 14),
            title: '${plan['name']}',
            titleSize: 20,
            subtitle: '${planDuration(plan)} of Premium · ${planUnitPrice(plan)}',
            trailing: Text(price, style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: context.sky.link)),
          ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
            decoration: BoxDecoration(color: context.sky.background, borderRadius: BorderRadius.circular(18), border: Border.all(color: context.sky.border)),
            child: Column(children: [for (final t in ticks) TickRow(t)]),
          ),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: C.success.withValues(alpha: .08), borderRadius: BorderRadius.circular(18),
                border: Border.all(color: C.success.withValues(alpha: .35))),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Icon(Icons.lock_rounded, color: context.sky.successText, size: 18),
              const SizedBox(width: 10),
              Expanded(child: Text.rich(TextSpan(text: "You'll pay ", children: [
                TextSpan(text: '$price to ${Config.appName}', style: const TextStyle(fontWeight: FontWeight.w700)),
                const TextSpan(text: ' securely in your UPI app (Google Pay, PhonePe, Paytm…).'),
              ]), style: TextStyle(fontSize: 13.5, height: 1.45, color: context.sky.text))),
            ]),
          ),
          const SizedBox(height: 12),
          Text("Money debited but plan not active? Don't pay again. Email us with your order reference and we'll activate "
              'it or refund within 24 hours. Plans are not refundable once active, except as in the Refund Policy.', style: small),
          if (app.api.isGuest) ...[
            const SizedBox(height: 12),
            Material(
              color: context.sky.background,
              borderRadius: BorderRadius.circular(18),
              child: InkWell(
                borderRadius: BorderRadius.circular(18),
                onTap: () => requireMember(c, reason: 'Keep your plan if you change phones', signUp: true),
                child: Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(borderRadius: BorderRadius.circular(18), border: Border.all(color: context.sky.border)),
                  child: Row(children: [
                    Icon(Icons.shield_outlined, color: context.sky.link, size: 22),
                    SizedBox(width: 10),
                    Expanded(child: Text.rich(TextSpan(
                      text: 'Save your plan to your account\n',
                      style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: context.sky.text),
                      children: [
                        TextSpan(text: "As a guest your plan is saved on this phone's account. ",
                            style: TextStyle(fontWeight: FontWeight.w400, fontSize: 12.5, color: context.sky.muted)),
                        TextSpan(text: 'Log in', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 12.5, color: context.sky.link)),
                      ],
                    ))),
                  ]),
                ),
              ),
            ),
          ],
          const SizedBox(height: 16),
          PopupPrimaryButton(label: 'Pay $price securely', onPressed: () => Navigator.pop(c, true)),
          const SizedBox(height: 8),
          Text('One-time payment · No auto-renewal', textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: context.sky.muted)),
          const SizedBox(height: 6),
          Wrap(alignment: WrapAlignment.center, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text('By paying you accept the ', style: fine),
            MiniLink('Terms', () => openPolicy(c, Policy.terms), fontSize: 11.5),
            Text(' & ', style: fine),
            MiniLink('Refund Policy', () => openPolicy(c, Policy.refund), fontSize: 11.5),
          ]),
          Wrap(alignment: WrapAlignment.center, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text('Need help? ', style: fine),
            MiniLink('Email us', () => emailSupport(subject: 'Question about ${plan['name']}'), fontSize: 11.5),
          ]),
          TextButton(style: TextButton.styleFrom(foregroundColor: context.sky.muted), onPressed: () => Navigator.pop(c, false), child: const Text('Not now')),
        ]),
      ),
    ),
  );
  return ok == true;
}

/// Opens the email app to write to support (subject and text prefilled).
Future<void> emailSupport({String? subject, String? body}) async {
  final q = [
    'subject=${Uri.encodeComponent(subject ?? '${Config.appName} support')}',
    if (body != null) 'body=${Uri.encodeComponent(body)}',
  ].join('&');
  try {
    await launchUrl(Uri(scheme: 'mailto', path: Config.supportEmail, query: q));
  } catch (_) {}
}

/// "Paid but plan not active?" email with the order reference and UTR filled in.
Future<void> emailPaymentHelp({String? reference, String? utr, num? amountInr}) => emailSupport(
      subject: 'Paid but plan not active${reference == null ? '' : ' — $reference'}',
      body: 'Hi ${Config.appName} team,\n\nI paid but my plan is not active.\n\n'
          'Order reference: ${reference ?? '-'}\n'
          'UTR / UPI reference: ${utr ?? '(please add the 12-digit UTR from your UPI app)'}\n'
          '${amountInr == null ? '' : 'Amount: ${rupees(amountInr)}\n'}'
          '\nThank you.',
    );

Future<bool> confirmPriceChange(BuildContext context, num amount) async =>
    await showDialog<bool>(context: context, builder: (c) => AlertDialog(
      title: Text('Price updated to ${rupees(amount)}'),
      content: const Text('The price changed since this page loaded. Continue with the new price?'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(c, true), child: Text('Pay ${rupees(amount)}')),
      ],
    )) ==
    true;

/// No UPI app opened (ActivityNotFoundException) — or the buyer chose "Pay with QR code":
/// QR of the same upi:// link, UPI ID / amount / reference with Copy.
Future<void> showNoUpiAppSheet(BuildContext context, {required String upiId, required num amount, required String reference,
    String? payee, String? uri, String title = 'No UPI app found'}) {
  final upi = AppScope.read(context).upi;
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: context.sky.surface,
    builder: (c) {
      Widget row(String label, String value) => ListTile(
            title: Text(label, style: TextStyle(color: context.sky.muted, fontSize: 13)),
            subtitle: Text(value, style: TextStyle(color: context.sky.text, fontSize: 16, fontWeight: FontWeight.w600)),
            trailing: TextButton(onPressed: () { Clipboard.setData(ClipboardData(text: value)); toast(c, '$label copied'); }, child: const Text('Copy')),
          );
      return SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 4), child: Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600))),
        Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Text(
            'Scan this code from any UPI app (on another phone too), or pay to the UPI ID below. '
            'You will pay ${rupees(amount)}${payee == null ? '' : ' to $payee'}.',
            style: TextStyle(color: context.sky.muted))),
        if (uri != null)
          FutureBuilder<List<int>?>(
            future: upi.qr(uri),
            builder: (_, s) => s.data == null ? const SizedBox(height: 8) : Center(child: Padding(
              padding: const EdgeInsets.all(16),
              child: Semantics(label: 'UPI QR code for ${rupees(amount)}',
                  child: Image.memory(Uint8ListX.from(s.data!), width: 220, height: 220, filterQuality: FilterQuality.none)),
            )),
          ),
        row('UPI ID', upiId),
        row('Amount', amount.toStringAsFixed(2)),
        row('Reference', reference),
        Padding(padding: EdgeInsets.symmetric(horizontal: 16), child: Text('Put the reference in the payment note. After paying, tap "I have paid" and enter the 12-digit UTR.',
            style: TextStyle(color: context.sky.muted, fontSize: 13))),
        Padding(padding: const EdgeInsets.all(16), child: FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Done'))),
      ])));
    },
  );
}

/// "I have paid": 12-digit UTR (+ optional screenshot) → server → verification.
Future<bool> showPaymentProofSheet(BuildContext context, {required String reference}) async =>
    await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: context.sky.surface,
      builder: (_) => PaymentProofSheet(reference: reference),
    ) ==
    true;

class PaymentProofSheet extends StatefulWidget {
  const PaymentProofSheet({super.key, required this.reference});
  final String reference;
  @override
  State<PaymentProofSheet> createState() => _PaymentProofSheetState();
}

class _PaymentProofSheetState extends State<PaymentProofSheet> {
  final _utr = TextEditingController();
  String? _shotName, _shotExt;
  List<int>? _shotBytes;
  bool _busy = false;
  String? _error;

  String get _digits => _utr.text.replaceAll(RegExp(r'\s'), '');
  bool get _valid => RegExp(r'^\d{12}$').hasMatch(_digits);

  Future<void> _pick() async {
    final f = await FilePicker.pickFile(type: FileType.image);
    if (f == null) return;
    final bytes = await f.readAsBytes();
    if (bytes.length > 5 * 1024 * 1024) {
      if (mounted) setState(() => _error = 'Screenshot is larger than 5 MB.');
      return;
    }
    if (mounted) setState(() { _shotName = f.name; _shotExt = f.extension; _shotBytes = bytes; _error = null; });
  }

  Future<void> _submit() async {
    final api = AppScope.read(context).api;
    setState(() { _busy = true; _error = null; });
    try {
      String? key;
      final bytes = _shotBytes;
      if (bytes != null) {
        final ext = (_shotExt ?? 'jpg').toLowerCase();
        key = await api.uploadPaymentProof(widget.reference, _shotName ?? 'screenshot.$ext', bytes,
            ext == 'png' ? 'image/png' : ext == 'webp' ? 'image/webp' : 'image/jpeg');
      }
      final r = await api.submitPaymentProof(widget.reference, _digits, screenshotKey: key);
      if (!mounted) return;
      if (r['error'] != null) {
        setState(() => _error = _friendlyProofError(r['error'] as String));
      } else {
        Navigator.pop(context, true);
      }
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.fromLTRB(20, 20, 20, 20 + MediaQuery.of(context).viewInsets.bottom),
        child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('I have paid', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          Text('Enter the 12-digit UTR / UPI reference number from your UPI app (open the payment in its history).',
              style: TextStyle(color: context.sky.muted)),
          const SizedBox(height: 16),
          TextField(
            controller: _utr,
            keyboardType: TextInputType.number,
            maxLength: 14,
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9 ]'))],
            decoration: const InputDecoration(labelText: 'UTR (12 digits)', counterText: ''),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _busy ? null : _pick,
            icon: Icon(_shotBytes == null ? Icons.add_photo_alternate_outlined : Icons.check_circle, color: _shotBytes == null ? null : C.success),
            label: Text(_shotBytes == null ? 'Add payment screenshot (optional)' : _shotName ?? 'Screenshot', maxLines: 1, overflow: TextOverflow.ellipsis),
          ),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: TextStyle(color: context.sky.dangerText))),
          const SizedBox(height: 16),
          GradientButton(label: _busy ? 'Sending…' : 'Send for verification', onPressed: _busy || !_valid ? null : _submit),
        ])),
      );
}

String _friendlyProofError(String e) => switch (e) {
      'this UTR was already used for another payment' => 'This UTR was already used for another payment. Check the number.',
      _ => e.isEmpty ? 'Something went wrong. Please try again.' : e[0].toUpperCase() + e.substring(1),
    };

class PaymentStatusScreen extends StatefulWidget {
  const PaymentStatusScreen({super.key, required this.orderId, this.uri});
  final String orderId;
  final String? uri;
  @override
  State<PaymentStatusScreen> createState() => _PaymentStatusScreenState();
}

class _PaymentStatusScreenState extends State<PaymentStatusScreen> {
  String _status = 'pending';
  Json _order = const {};
  Timer? _t;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _check());
    _t = Timer.periodic(const Duration(seconds: 10), (_) { if (_status == 'pending' || _status == 'review') _check(); });
  }

  @override
  void dispose() { _t?.cancel(); super.dispose(); }

  Future<void> _check() async {
    final app = AppScope.read(context);
    await app.flushPayments();
    try {
      final r = await app.api.orderStatus(widget.orderId);
      if (r != null && mounted) setState(() { _status = r['status'] as String; _order = r; });
      if (_status == 'paid') await app.refresh();
    } catch (_) {}
  }

  String? get _ref => _order['reference'] as String?;

  Future<void> _proof() async {
    final ref = _ref;
    if (ref == null) return;
    if (await showPaymentProofSheet(context, reference: ref)) await _check();
  }

  Future<void> _qr() async {
    final o = _order;
    if (o['upi_id'] == null || _ref == null) return;
    final amount = o['amount_inr'] as num;
    await showNoUpiAppSheet(context, upiId: o['upi_id'] as String, amount: amount, reference: _ref!, payee: o['payee_name'] as String?,
        title: 'Pay with QR code',
        uri: widget.uri ?? buildUpiUri(upiId: o['upi_id'] as String, payee: o['payee_name'] as String? ?? '', reference: _ref!, amountInr: amount));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Payment status')),
        body: PaymentStatusView(status: _status, reference: _ref, utr: _order['utr'] as String?,
            amountInr: _order['amount_inr'] as num?, payee: _order['payee_name'] as String?,
            onCheck: _check, onTryAgain: () => Navigator.pop(context), onIHavePaid: _proof, onPayWithQr: _qr),
      );
}

/// Created → Waiting for payment → Verifying → Active, plus failure / expired states.
class PaymentStatusView extends StatelessWidget {
  const PaymentStatusView({super.key, required this.status, this.reference, this.utr, this.amountInr, this.payee,
      required this.onCheck, required this.onTryAgain, this.onIHavePaid, this.onPayWithQr});
  final String status;
  final String? reference, utr, payee;
  final num? amountInr;
  final VoidCallback onCheck, onTryAgain;
  final VoidCallback? onIHavePaid, onPayWithQr;

  @override
  Widget build(BuildContext context) {
    final (IconData icon, Color color, String text, String? sub) = switch (status) {
      'paid' => (Icons.check_circle, C.success, 'Payment successful! Your plan is now active.', null),
      'review' => (Icons.verified_user_outlined, context.sky.link, 'Payment received, being verified',
          'We confirm every payment with the bank — usually within minutes.'),
      'expired' => (Icons.timer_off_outlined, C.warning, 'This order expired',
          'Orders stay open for 30 minutes. Start again — or if you already paid, tap "I have paid".'),
      'failed' || 'cancelled' => (Icons.error, C.danger, 'Payment failed or cancelled', 'No money was taken? Try again. Money was taken? Tap "I have paid".'),
      'rejected' => (Icons.error, C.danger, 'Payment could not be verified', 'Contact support with your UTR if money was taken.'),
      'revoked' => (Icons.block, C.danger, 'This payment was reversed', null),
      _ => (Icons.schedule, context.sky.muted, 'Waiting for your payment', 'Finish the payment in your UPI app. Paid already? Tap "I have paid".'),
    };
    final step = switch (status) { 'paid' => 3, 'review' => 2, 'pending' => 1, _ => 0 };
    final canProve = onIHavePaid != null && (status == 'pending' || status == 'expired' || status == 'failed' || status == 'cancelled' ||
        (status == 'review' && utr == null));
    return ListView(padding: const EdgeInsets.all(20), children: [
      if (step > 0) ...[_Steps(step: step), const SizedBox(height: 24)],
      Center(child: Container(
        width: 88, height: 88,
        decoration: BoxDecoration(color: color.withValues(alpha: .12), shape: BoxShape.circle),
        child: Icon(icon, color: color, size: 48),
      )),
      const SizedBox(height: 16),
      Text(text, textAlign: TextAlign.center, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
      if (sub != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(sub, textAlign: TextAlign.center, style: TextStyle(color: context.sky.muted))),
      const SizedBox(height: 16),
      Card(child: Column(children: [
        if (amountInr != null) _kv(context, 'Amount', '${rupees(amountInr!)}${payee == null ? '' : ' to $payee'}'),
        if (reference != null) _kv(context, 'Reference', reference!),
        if (utr != null) _kv(context, 'UTR', utr!),
      ])),
      const SizedBox(height: 20),
      if (canProve) Padding(padding: const EdgeInsets.only(bottom: 10), child: GradientButton(label: 'I have paid', icon: Icons.receipt_long, onPressed: onIHavePaid)),
      if (status == 'pending' && onPayWithQr != null)
        Padding(padding: const EdgeInsets.only(bottom: 10), child: OutlinedButton.icon(onPressed: onPayWithQr, icon: const Icon(Icons.qr_code_2), label: const Text('Pay with QR code'))),
      if (status == 'pending' || status == 'review') OutlinedButton(onPressed: onCheck, child: const Text('Check again')),
      if (status == 'failed' || status == 'cancelled' || status == 'rejected' || status == 'expired')
        Padding(padding: const EdgeInsets.only(top: 10), child: canProve
            ? OutlinedButton(onPressed: onTryAgain, child: const Text('Try again'))
            : GradientButton(label: 'Try again', onPressed: onTryAgain)),
      if (status == 'paid' || status == 'review')
        Padding(padding: const EdgeInsets.only(top: 10),
            child: FilledButton(onPressed: () => Navigator.of(context).popUntil((r) => r.isFirst), child: const Text('Done'))),
      if (status != 'paid' && status != 'revoked')
        Padding(padding: const EdgeInsets.only(top: 6), child: TextButton.icon(
          onPressed: () => emailPaymentHelp(reference: reference, utr: utr, amountInr: amountInr),
          icon: const Icon(Icons.mail_outline, size: 18),
          label: const Text('Paid but plan not active? Get help'),
        )),
    ]);
  }

  static Widget _kv(BuildContext context, String k, String v) => ListTile(dense: true, title: Text(k, style: TextStyle(color: context.sky.muted)),
      trailing: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 220),
          child: Text(v, textAlign: TextAlign.end, style: TextStyle(fontWeight: FontWeight.w600, color: context.sky.text))));
}

class _Steps extends StatelessWidget {
  const _Steps({required this.step});
  final int step; // 1 waiting, 2 verifying, 3 active
  @override
  Widget build(BuildContext context) {
    const labels = ['Created', 'Waiting for payment', 'Verifying', 'Active'];
    return Semantics(
      label: 'Step ${step + 1} of 4: ${labels[step]}',
      excludeSemantics: true,
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        for (var i = 0; i < labels.length; i++) ...[
          Expanded(child: Column(children: [
            AnimatedContainer(duration: const Duration(milliseconds: 200), height: 5, decoration: BoxDecoration(color: i <= step ? C.primary : context.sky.border, borderRadius: BorderRadius.circular(6))),
            const SizedBox(height: 6),
            Text(labels[i], textAlign: TextAlign.center, maxLines: 2,
                style: TextStyle(fontSize: 11, color: i <= step ? context.sky.text : context.sky.muted, fontWeight: i == step ? FontWeight.w700 : FontWeight.w400)),
          ])),
          if (i < labels.length - 1) const SizedBox(width: 6),
        ],
      ]),
    );
  }
}

class PaymentHistoryScreen extends StatelessWidget {
  const PaymentHistoryScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final api = AppScope.read(context).api;
    return Scaffold(
      appBar: AppBar(title: const Text('Payment history')),
      body: FutureBuilder<List<Json>>(
        future: api.paymentHistory(),
        builder: (_, s) {
          if (s.hasError) return const EmptyState(icon: Icons.cloud_off, title: 'Could not load payments');
          if (!s.hasData) return const SkeletonList(count: 4, tiles: true);
          if (s.data!.isEmpty) return const EmptyState(icon: Icons.receipt_long, title: 'No payments yet');
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: s.data!.length,
            separatorBuilder: (_, _) => const SizedBox(height: 10),
            itemBuilder: (_, i) {
              final o = s.data![i];
              final st = paymentStatusLabel(context, o['status'] as String);
              return Card(child: ListTile(
                title: Text('${(o['plans'] as Map?)?['name'] ?? 'Plan'} · ${rupees((o['amount_paise'] as num) / 100)}',
                    style: const TextStyle(fontWeight: FontWeight.w600)),
                subtitle: Text([
                  o['reference'],
                  if (o['utr'] != null) 'UTR ${o['utr']}',
                  formatDate(DateTime.tryParse(o['created_at'] as String)?.toLocal()),
                ].join(' · ')),
                trailing: Text(st.$1, style: TextStyle(color: st.$2, fontWeight: FontWeight.w600)),
                onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => PaymentStatusScreen(orderId: o['id'] as String))),
              ));
            },
          );
        },
      ),
    );
  }
}

(String, Color) paymentStatusLabel(BuildContext context, String s) => switch (s) {
      'paid' => ('Paid', context.sky.successText),
      'review' => ('Verifying', context.sky.link),
      'pending' || 'submitted' => ('Waiting', context.sky.muted),
      'expired' => ('Expired', context.sky.warningText),
      'revoked' => ('Reversed', context.sky.dangerText),
      'rejected' => ('Not verified', context.sky.dangerText),
      _ => ('Failed', context.sky.dangerText),
    };
