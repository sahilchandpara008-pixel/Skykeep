import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/api.dart';
import '../services/premium_web.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'checkout.dart';
import 'policies.dart';

/// "2 Days", "1 Month", "6 Months", "1 Year", "6 Hours".
String planDuration(Json p) {
  final h = (p['duration_hours'] as num?)?.toInt();
  if (h != null && h % 24 != 0) return '$h ${h == 1 ? 'Hour' : 'Hours'}';
  final d = h != null ? h ~/ 24 : (p['duration_days'] as num? ?? 1).toInt();
  if (d % 365 == 0) return '${d ~/ 365} ${d == 365 ? 'Year' : 'Years'}';
  if (d % 30 == 0) return '${d ~/ 30} ${d == 30 ? 'Month' : 'Months'}';
  return '$d ${d == 1 ? 'Day' : 'Days'}';
}

String _num(num v) => v == v.roundToDouble() ? v.round().toString() : v.toStringAsFixed(1);

/// "₹49.5 / day", or "₹19 / hour" for plans shorter than a day.
String planUnitPrice(Json p) {
  final price = p['price_inr'] as num? ?? 0;
  final h = (p['duration_hours'] as num?)?.toInt();
  if (h != null && h < 24) return '₹${_num(price / h)} / hour';
  final days = h != null ? h / 24 : (p['duration_days'] as num? ?? 1);
  return '₹${_num(price / days)} / day';
}

/// Automatic plan labels, worked out from the live plans (like Flixvault): SAVE x% against the shortest plan's
/// price per day, BEST VALUE for the cheapest per day (with 3+ plans) and MOST POPULAR for the owner's
/// recommended plan. Free plans get none.
class PlanDeals {
  PlanDeals(List<Json> plans, {this.recommendedId, Iterable<String> freeIds = const []}) : _free = freeIds.toSet() {
    final valid = plans.where((p) => !_free.contains(p['id']) && days(p) > 0 && (p['price_inr'] as num? ?? 0) > 0).toList();
    if (valid.isEmpty) return;
    valid.sort((a, b) => days(a).compareTo(days(b)));
    _base = perDay(valid.first);
    valid.sort((a, b) => perDay(a).compareTo(perDay(b)));
    _bestId = valid.length > 2 ? valid.first['id'] as String? : null;
  }

  final String? recommendedId;
  final Set<String> _free;
  double _base = 0;
  String? _bestId;

  static double days(Json p) {
    final h = (p['duration_hours'] as num?)?.toDouble();
    return h != null ? h / 24 : (p['duration_days'] as num? ?? 0).toDouble();
  }

  static double perDay(Json p) => days(p) > 0 ? (p['price_inr'] as num? ?? 0) / days(p) : double.infinity;

  /// Percent cheaper per day than the shortest plan (0 when not cheaper).
  int save(Json p) {
    if (_free.contains(p['id']) || _base <= 0 || !perDay(p).isFinite) return 0;
    final s = ((1 - perDay(p) / _base) * 100).round();
    return s > 0 ? s : 0;
  }

  bool isBest(Json p) => p['id'] != null && p['id'] == _bestId;
  bool isRecommended(Json p) => p['id'] != null && p['id'] == recommendedId;

  String? badge(Json p) {
    if (_free.contains(p['id'])) return null;
    final s = save(p);
    final off = s >= 5 ? ' · SAVE $s%' : '';
    if (isRecommended(p)) return 'MOST POPULAR$off';
    if (isBest(p)) return 'BEST VALUE$off';
    return s >= 5 ? 'SAVE $s%' : null;
  }
}

/// Native plan picker (Premium tab): perks, one row per plan, and a "Get `plan` · ₹`price`" button.
class PlanPicker extends StatefulWidget {
  const PlanPicker({super.key});
  @override
  State<PlanPicker> createState() => _PlanPickerState();
}

class _PlanPickerState extends State<PlanPicker> {
  String? _selected;
  bool _busy = false;

  static const _defaultPerks = ['2 TB storage', 'Full videos', 'Downloads'];

  String? _defaultId(List<Json> plans, String? recommended) {
    if (plans.isEmpty) return null;
    if (plans.any((p) => p['id'] == recommended)) return recommended;
    final popular = plans.where((p) => (p['badge'] as String? ?? '').toLowerCase() == 'popular');
    return (popular.isNotEmpty ? popular.first : plans[plans.length ~/ 2])['id'] as String;
  }

  Future<void> _buy(Json plan) async {
    setState(() => _busy = true);
    try {
      await startPurchase(context, BuyMessage(plan['id'] as String, plan['price_inr'] as num?));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final s = app.status;
    final plans = app.plans;
    if (plans.isEmpty) {
      return const EmptyState(icon: Icons.workspace_premium_outlined, title: 'No plans right now', message: 'Please check back later.');
    }
    if (!plans.any((p) => p['id'] == _selected)) _selected = _defaultId(plans, s.recommendedPlanId);
    final deals = PlanDeals(plans, recommendedId: s.recommendedPlanId, freeIds: s.freePlanIds);
    final plan = plans.firstWhere((p) => p['id'] == _selected);
    final free = s.freePlanIds.contains(plan['id']);
    final perks = <String>{for (final p in plans) ...((p['perks'] as List?) ?? const []).map((e) => '$e')}.toList();
    final chips = (perks.length >= 3 ? perks : _defaultPerks).take(3).toList();
    final canPay = free || s.paymentsAvailable;

    return Column(children: [
      Expanded(child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 16), children: [
        if (app.pendingOrder != null) ...[
          Card(clipBehavior: Clip.antiAlias, child: ListTile(
            tileColor: C.warning.withValues(alpha: .12),
            leading: Icon(Icons.hourglass_top_rounded, color: context.sky.warningText),
            title: Text('Payment ${app.pendingOrder!['reference']} is being checked'),
            trailing: const Icon(Icons.chevron_right_rounded),
            onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => PaymentStatusScreen(orderId: app.pendingOrder!['id'] as String))),
          )),
          const SizedBox(height: 16),
        ],
        ClipRRect(
          borderRadius: BorderRadius.circular(22),
          child: const SkyBanner(child: Padding(
            padding: EdgeInsets.all(18),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Go Premium', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Colors.white, letterSpacing: -.7)),
              SizedBox(height: 4),
              Text('One-time UPI payment · No auto-renewal', style: TextStyle(fontSize: 13.5, color: Colors.white)),
            ]),
          )),
        ),
        const SizedBox(height: 14),
        Wrap(spacing: 8, runSpacing: 8, children: [for (final c in chips) _PerkChip(c)]),
        const SizedBox(height: 22),
        Text('Choose your plan', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: context.sky.text)),
        const SizedBox(height: 16),
        for (final p in plans)
          PlanRow(plan: p, selected: p['id'] == _selected, free: s.freePlanIds.contains(p['id']), deal: deals.badge(p),
              featured: deals.isRecommended(p), onTap: () => setState(() => _selected = p['id'] as String)),
        const SizedBox(height: 2),
        // Support link under the plans, as on Flixvault's plans page
        Center(child: TextButton.icon(
          style: TextButton.styleFrom(foregroundColor: context.sky.muted),
          onPressed: () => emailSupport(subject: 'Question about plans'),
          icon: const Icon(Icons.mail_outline_rounded, size: 18),
          label: Text.rich(TextSpan(text: 'Questions? ', children: [
            TextSpan(text: 'Email us', style: TextStyle(color: context.sky.link, fontWeight: FontWeight.w700)),
          ])),
        )),
        const PolicyLinks(),
      ])),
      // Sticky "Get <plan> · ₹<price>" bar, as on Flixvault's plans page.
      DecoratedBox(
        decoration: BoxDecoration(color: context.sky.surface, border: Border(top: BorderSide(color: context.sky.border))),
        child: SafeArea(top: false, child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (!canPay) Padding(padding: EdgeInsets.only(bottom: 8),
                child: Text('Payments are paused right now. Please try again later.', textAlign: TextAlign.center, style: TextStyle(color: context.sky.muted))),
            GradientButton(
              label: _busy ? 'Please wait…' : 'Continue with ${plan['name']} · ${free ? 'Free' : '₹${_num(plan['price_inr'] as num)}'}',
              onPressed: _busy || !canPay ? null : () => _buy(plan),
            ),
          ]),
        )),
      ),
    ]);
  }
}

class _PerkChip extends StatelessWidget {
  const _PerkChip(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
        decoration: BoxDecoration(color: context.sky.surface, borderRadius: BorderRadius.circular(999), border: Border.all(color: context.sky.border)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.check_circle_rounded, size: 15, color: context.sky.link),
          const SizedBox(width: 5),
          Flexible(child: Text(text, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: context.sky.text))),
        ]),
      );
}

/// One plan: radio, name and length on the left, price and price per day on the right, and a floating
/// MOST POPULAR / BEST VALUE / SAVE x% tag on the top edge.
class PlanRow extends StatelessWidget {
  const PlanRow({super.key, required this.plan, required this.selected, required this.onTap, this.free = false, this.deal, this.featured = false});
  final Json plan;
  final bool selected, free;

  /// MOST POPULAR / BEST VALUE / SAVE x% (see [PlanDeals]); shown in place of the plan's own badge.
  final String? deal;

  /// The owner's recommended plan: its tag is solid brand blue.
  final bool featured;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final badge = deal ?? plan['badge'] as String?;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Stack(clipBehavior: Clip.none, children: [
        Semantics(
          selected: selected,
          button: true,
          child: Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(21),
              onTap: onTap,
              child: AnimatedContainer(
                curve: Curves.easeOutCubic, duration: const Duration(milliseconds: 220),
                padding: const EdgeInsets.fromLTRB(14, 17, 16, 14),
                decoration: BoxDecoration(
                  color: selected ? context.sky.primarySoft : context.sky.surface,
                  borderRadius: BorderRadius.circular(21),
                  border: Border.all(color: selected ? context.sky.link : context.sky.border, width: 1.6),
                  boxShadow: selected ? C.glow : C.lift,
                ),
                child: Row(children: [
                  AnimatedContainer(
                    curve: Curves.easeOutCubic, duration: const Duration(milliseconds: 220),
                    width: 22,
                    height: 22,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: context.sky.surface,
                      border: Border.all(color: selected ? context.sky.link : context.sky.muted, width: selected ? 7 : 2),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${plan['name']}', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: context.sky.text)),
                    const SizedBox(height: 2),
                    Text(planDuration(plan), style: TextStyle(fontSize: 12.5, color: context.sky.muted)),
                  ])),
                  const SizedBox(width: 8),
                  Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                    Text(free ? 'FREE' : '₹${_num(plan['price_inr'] as num)}',
                        style: TextStyle(fontSize: 21, fontWeight: FontWeight.w800, color: selected ? context.sky.link : context.sky.text)),
                    if (!free) Text(planUnitPrice(plan), style: TextStyle(fontSize: 12, color: context.sky.muted)),
                  ]),
                ]),
              ),
            ),
          ),
        ),
        if (badge != null && badge.isNotEmpty)
          Positioned(
            top: -10,
            left: 14,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
              decoration: BoxDecoration(
                color: featured ? C.primary : C.success.withValues(alpha: .14),
                borderRadius: BorderRadius.circular(999),
                border: featured ? null : Border.all(color: C.success.withValues(alpha: .5)),
              ),
              child: Text(badge, textScaler: TextScaler.noScaling, style: TextStyle(
                  fontSize: 10, fontWeight: FontWeight.w800, letterSpacing: .4, color: featured ? Colors.white : context.sky.successText)),
            ),
          ),
      ]),
    );
  }
}

/// Privacy Policy · Terms & Conditions · Refund Policy (read in the app).
class PolicyLinks extends StatelessWidget {
  const PolicyLinks({super.key});
  @override
  Widget build(BuildContext context) {
    final style = TextButton.styleFrom(
        minimumSize: const Size(48, 40), padding: const EdgeInsets.symmetric(horizontal: 10),
        tapTargetSize: MaterialTapTargetSize.shrinkWrap, textStyle: const TextStyle(fontFamily: 'Roboto', fontSize: 13, fontWeight: FontWeight.w600));
    return Wrap(alignment: WrapAlignment.center, children: [
      for (final p in const [Policy.privacy, Policy.terms, Policy.refund])
        TextButton(style: style, onPressed: () => openPolicy(context, p), child: Text(p.title)),
    ]);
  }
}
