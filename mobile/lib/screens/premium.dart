import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../app_state.dart';
import '../config.dart';
import '../services/premium_web.dart';
import '../services/status.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'checkout.dart';
import 'login_sheet.dart';
import 'plans.dart';
import 'profile.dart' show ProfileButton;

/// Builds the plans WebView. Tests replace it (see test/flutter_test_config.dart).
typedef PremiumWebBuilder = Widget Function(Uri url, void Function(String message) onMessage);
PremiumWebBuilder premiumWebBuilder = (url, onMessage) => PremiumWebView(url: url, onMessage: onMessage);

class PremiumScreen extends StatelessWidget {
  const PremiumScreen({super.key, this.embedded = false});
  final bool embedded;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final s = app.status;
    final mode = premiumMode(s, playStore: !Config.sellsPlans);
    // Status not loaded yet: nothing is known about this user, so no "Free account" / plans until it is.
    final body = !s.loaded ? const SkeletonList(key: Key('status-loading'), count: 3) : switch (mode) {
      PremiumMode.freeAccount => FreeAccountCard(status: s, isGuest: app.api.isGuest),
      PremiumMode.hidden => HiddenPlansView(status: s),
      PremiumMode.web => s.hasPlan ? HiddenPlansView(status: s) : const PlanPicker(),
    };
    if (embedded) return body;
    return Scaffold(
      appBar: AppBar(
        title: Row(mainAxisSize: MainAxisSize.min, children: [
          const Icon(Icons.workspace_premium_rounded, color: C.gold),
          const SizedBox(width: 8),
          const Flexible(child: Text('Premium', overflow: TextOverflow.ellipsis)),
        ]),
        actions: const [ProfileButton()],
      ),
      body: body,
    );
  }
}

/// Free mode (or Play build while billing is off): no prices anywhere.
class FreeAccountCard extends StatelessWidget {
  const FreeAccountCard({super.key, required this.status, required this.isGuest});
  final AppStatus status;
  final bool isGuest;

  @override
  Widget build(BuildContext context) {
    return ListView(padding: const EdgeInsets.all(16), children: [
      Card(child: Padding(padding: const EdgeInsets.all(20), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Center(child: Container(width: 82, height: 82, decoration: BoxDecoration(gradient: context.sky.wash, borderRadius: BorderRadius.circular(28)),
            alignment: Alignment.center, child: const CloudMark(size: 48))),
        const SizedBox(height: 12),
        const Text('Free account', textAlign: TextAlign.center, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        Text('15 GB cloud storage', textAlign: TextAlign.center, style: TextStyle(color: context.sky.muted)),
        const SizedBox(height: 12),
        for (final x in const ['Browse content', 'Join channels', 'Upload to your cloud'])
          Padding(padding: const EdgeInsets.symmetric(vertical: 3), child: Row(children: [
            Icon(Icons.check_rounded, color: context.sky.link, size: 20), const SizedBox(width: 8), Expanded(child: Text(x)),
          ])),
        const SizedBox(height: 16),
        if (isGuest) ...[
          const Text('Log in to get 15 GB free cloud storage.'),
          const SizedBox(height: 12),
          GradientButton(label: 'Log in', onPressed: () => requireMember(context, reason: 'Log in to get 15 GB free')),
        ] else ...[
          StorageMeter(used: status.usedBytes, quota: status.quotaBytes),
        ],
      ]))),
    ]);
  }
}

/// Paid mode with plans hidden: no prices or "choose a plan"; buyers still see their plan.
class HiddenPlansView extends StatelessWidget {
  const HiddenPlansView({super.key, required this.status});
  final AppStatus status;
  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.all(16), children: [
        if (status.hasPlan) ...[
          ActivePlanCard(status: status),
          const SizedBox(height: 12),
          ListTile(leading: const Icon(Icons.receipt_long), title: const Text('Payment history'),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PaymentHistoryScreen()))),
        ] else
          Card(child: Padding(padding: const EdgeInsets.all(20), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const Text('Free account', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
            const SizedBox(height: 12),
            StorageMeter(used: status.usedBytes, quota: status.quotaBytes),
            const SizedBox(height: 12),
            Text('Premium videos and downloads are for Premium members.', style: TextStyle(color: context.sky.muted)),
          ]))),
      ]);
}

class ActivePlanCard extends StatelessWidget {
  const ActivePlanCard({super.key, required this.status});
  final AppStatus status;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(gradient: C.navyGradient, borderRadius: BorderRadius.circular(24), boxShadow: C.lift),
        child: Row(children: [
          const Icon(Icons.workspace_premium, color: C.gold, size: 36),
          const SizedBox(width: 12),
          Expanded(child: Text('${status.planName ?? 'Premium'} active until ${formatPlanEnd(status.planEndsAt)}',
              style: const TextStyle(fontWeight: FontWeight.w600, color: Colors.white))),
        ]),
      );
}

/// Paid mode, plans visible (website / ads APK): "Go Premium" page → "View plans" opens the website plans page.
class PremiumLanding extends StatelessWidget {
  const PremiumLanding({super.key, required this.status});
  final AppStatus status;

  static const _defaultPerks = ['2 TB cloud storage', 'Full premium videos', 'Downloads', 'Pay once with UPI — no auto-renewal'];

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final perks = <String>{for (final p in app.plans) ...((p['perks'] as List?) ?? const []).map((e) => '$e')}.take(5).toList();
    void open() => Navigator.push(context, MaterialPageRoute(builder: (_) => Scaffold(
        appBar: AppBar(title: const Text('Choose a plan')), body: PremiumWeb(status: AppScope.of(context).status))));
    return ListView(padding: const EdgeInsets.all(16), children: [
      if (status.hasPlan) ...[ActivePlanCard(status: status), const SizedBox(height: 12)]
      else if (app.pendingOrder != null) ...[
        Card(child: ListTile(
          leading: Icon(Icons.verified_user_outlined, color: context.sky.link),
          title: Text('Payment ${app.pendingOrder!['reference']} is being checked'),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => PaymentStatusScreen(orderId: app.pendingOrder!['id'] as String))),
        )),
        const SizedBox(height: 12),
      ],
      Card(child: Padding(padding: const EdgeInsets.fromLTRB(20, 24, 20, 20), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Center(child: Container(width: 84, height: 84, decoration: BoxDecoration(color: C.gold.withValues(alpha: .18), shape: BoxShape.circle),
            child: const Icon(Icons.workspace_premium, color: C.gold, size: 52))),
        const SizedBox(height: 14),
        Text(status.hasPlan ? 'Extend Premium' : 'Go Premium', textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        Text('More storage, full videos and downloads.', textAlign: TextAlign.center, style: TextStyle(color: context.sky.muted)),
        const SizedBox(height: 16),
        for (final x in perks.isEmpty ? _defaultPerks : perks)
          Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(Icons.check_circle, color: context.sky.link, size: 20), const SizedBox(width: 10), Expanded(child: Text(x)),
          ])),
        const SizedBox(height: 20),
        GradientButton(label: 'View plans', onPressed: open),
      ]))),
      const SizedBox(height: 12),
      Card(child: Column(children: [
        ListTile(leading: const Icon(Icons.receipt_long), title: const Text('Payment history'), trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PaymentHistoryScreen()))),
      ])),
    ]);
  }
}

/// Paid mode, plans visible (direct/ads builds): website plans page in a WebView.
class PremiumWeb extends StatelessWidget {
  const PremiumWeb({super.key, required this.status});
  final AppStatus status;

  Future<void> _onMessage(BuildContext context, String raw) async {
    final msg = parseBuyMessage(raw);
    if (msg == null) return;
    await startPurchase(context, msg);
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final url = premiumPageUrl(freePlanIds: status.freePlanIds, paymentsAvailable: status.paymentsAvailable);
    return Column(children: [
      if (status.hasPlan)
        MaterialBanner(
          backgroundColor: context.sky.surface2,
          leading: const Icon(Icons.workspace_premium, color: C.gold),
          content: Text('${status.planName ?? 'Premium'} active until ${formatPlanEnd(status.planEndsAt)}'),
          actions: [TextButton(onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PaymentHistoryScreen())), child: const Text('History'))],
        )
      else if (app.pendingOrder != null)
        MaterialBanner(
          backgroundColor: context.sky.surface2,
          leading: const Icon(Icons.hourglass_top, color: C.warning),
          content: Text('Payment ${app.pendingOrder!['reference']} is being checked'),
          actions: [TextButton(onPressed: () => Navigator.push(context, MaterialPageRoute(
              builder: (_) => PaymentStatusScreen(orderId: app.pendingOrder!['id'] as String))), child: const Text('Status'))],
        ),
      Expanded(child: premiumWebBuilder(url, (m) => _onMessage(context, m))),
    ]);
  }
}

class PremiumWebView extends StatefulWidget {
  const PremiumWebView({super.key, required this.url, required this.onMessage});
  final Uri url;
  final void Function(String) onMessage;
  @override
  State<PremiumWebView> createState() => _PremiumWebViewState();
}

class _PremiumWebViewState extends State<PremiumWebView> {
  late final WebViewController _c;
  int _progress = 0;
  bool _error = false;

  @override
  void initState() {
    super.initState();
    _c = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(C.background)
      ..addJavaScriptChannel(Config.jsChannel, onMessageReceived: (m) => widget.onMessage(m.message))
      ..setNavigationDelegate(NavigationDelegate(
        onNavigationRequest: (r) => allowWebNavigation(r.url) ? NavigationDecision.navigate : NavigationDecision.prevent,
        onProgress: (p) { if (mounted) setState(() => _progress = p); },
        onWebResourceError: (e) { if ((e.isForMainFrame ?? true) && mounted) setState(() => _error = true); },
      ))
      ..loadRequest(widget.url);
  }

  @override
  void didUpdateWidget(PremiumWebView old) {
    super.didUpdateWidget(old);
    if (old.url != widget.url) _c.loadRequest(widget.url);
  }

  @override
  Widget build(BuildContext context) {
    if (_error) {
      return ErrorRetry(message: 'Could not load plans.', onRetry: () { setState(() { _error = false; _progress = 0; }); _c.loadRequest(widget.url); });
    }
    return Stack(children: [
      WebViewWidget(controller: _c),
      if (_progress < 100) LinearProgressIndicator(value: _progress / 100),
    ]);
  }
}
