import 'package:flutter/material.dart';

import '../app_state.dart';
import '../theme.dart';
import 'channels.dart';
import 'checkout.dart' show PaymentStatusScreen;
import 'cloud.dart';
import 'explore.dart';
import 'feed.dart';
import 'premium.dart';

/// Bottom navigation: Explore · Feed · Channels · Cloud · Premium. Profile opens from the avatar at the top right.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key, this.initialTab = 0});
  final int initialTab;
  @override
  State<HomeShell> createState() => HomeShellState();

  /// Lets screens switch tabs (e.g. Explore's "Get started" → Cloud).
  static HomeShellState? of(BuildContext context) => context.findAncestorStateOfType<HomeShellState>();
}

class HomeShellState extends State<HomeShell> with WidgetsBindingObserver {
  late int _tab = widget.initialTab;
  static const _pages = [ExploreScreen(), FeedScreen(), ChannelsScreen(), CloudScreen(), PremiumScreen()];
  static const channelsTab = 2;
  static const cloudTab = 3;
  static const premiumTab = 4;

  /// The live shell, so pushed pages (Profile → "My cloud") can switch tabs.
  static HomeShellState? current;

  /// Back after more than a minute away: open on Explore (pages opened on top stay open). Short trips away
  /// (file picker, share sheet) keep the tab, and so does a UPI payment that is still open.
  static const awayBeforeReset = Duration(minutes: 1);
  DateTime? _backgroundedAt;

  @override
  void initState() {
    super.initState();
    current = this;
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _resumePayment());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (current == this) current = null;
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) {
      _backgroundedAt ??= DateTime.now();
    } else if (state == AppLifecycleState.resumed) {
      final away = _backgroundedAt;
      _backgroundedAt = null;
      if (away != null && DateTime.now().difference(away) >= awayBeforeReset) _goToExplore();
    }
  }

  Future<void> _goToExplore() async {
    if (!mounted || _tab == 0) return;
    if (await AppScope.read(context).hasUnfinishedPayment()) return; // paying can take more than a minute
    if (mounted) go(0);
  }

  /// SkyKeep was closed while the UPI app was open: show that payment's status again (its saved answer is
  /// being sent meanwhile).
  Future<void> _resumePayment() async {
    if (!mounted) return;
    final orderId = await AppScope.read(context).takeInterruptedPayment();
    if (orderId == null || !mounted) return;
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => PaymentStatusScreen(orderId: orderId)));
  }

  void go(int tab) => setState(() => _tab = tab);

  @override
  Widget build(BuildContext context) => Scaffold(
        body: IndexedStack(index: _tab, children: _pages),
        bottomNavigationBar: DecoratedBox(
          key: const Key('nav-bar'),
          decoration: BoxDecoration(boxShadow: C.lift, border: Border(top: BorderSide(color: context.sky.border))),
          child: NavigationBar(
            animationDuration: const Duration(milliseconds: 220),
            selectedIndex: _tab,
            onDestinationSelected: go,
            labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
            destinations: const [
              NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home_rounded), label: 'Explore'),
              NavigationDestination(icon: Icon(Icons.video_library_outlined), selectedIcon: Icon(Icons.video_library_rounded), label: 'Feed'),
              NavigationDestination(icon: Icon(Icons.hub_outlined), selectedIcon: Icon(Icons.hub), label: 'Channels'),
              NavigationDestination(icon: Icon(Icons.cloud_outlined), selectedIcon: Icon(Icons.cloud), label: 'Cloud'),
              NavigationDestination(icon: Icon(Icons.workspace_premium_outlined), selectedIcon: Icon(Icons.workspace_premium), label: 'Premium'),
            ],
          ),
        ),
      );
}
