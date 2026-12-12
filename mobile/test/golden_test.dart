import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:skykeep/screens/channels.dart';
import 'package:skykeep/screens/checkout.dart';
import 'package:skykeep/screens/cloud.dart';
import 'package:skykeep/screens/explore.dart';
import 'package:skykeep/screens/feed.dart';
import 'package:skykeep/screens/post.dart';
import 'package:skykeep/services/flixvault.dart';
import 'package:skykeep/screens/home.dart';
import 'package:skykeep/screens/measurement_preferences.dart';
import 'package:skykeep/screens/premium.dart';
import 'package:skykeep/screens/profile.dart';
import 'package:skykeep/screens/welcome.dart';
import 'package:skykeep/widgets/report.dart';

import 'fakes.dart';

final _posts = [
  for (var i = 0; i < 3; i++)
    {'id': 'p$i', 'title': 'Weekend trip to the hills, part ${i + 1}', 'channels': {'name': 'Travel Diaries'},
      'post_items': [{'thumbnail_key': null, 'is_premium': i == 1}]},
];
final _channels = [
  {'id': 'c1', 'name': 'SkyKeep Tips', 'members_count': 1200, 'category': 'Tech', 'review_status': 'approved'},
  {'id': 'c2', 'name': 'Travel Diaries', 'members_count': 340, 'category': 'Travel', 'review_status': 'approved'},
];

Map<String, dynamic> _fv(String id, {bool premium = false, String channel = 'Travel Diaries', int seconds = 5400}) => fvPostRow({
      'id': id, 'channel_id': 'c2', 'title': 'Weekend trip to the hills, part $id', 'caption': 'Three friends, one old car and the long road north.',
      'published_at': '2026-11-20T10:00:00Z', 'channel': {'id': 'c2', 'name': channel},
      'items': [{'id': 'i$id', 'kind': 'video', 'is_premium': premium, 'duration_s': seconds, 'position': 0, 'playable': true, 'has_preview': true}],
    });
final _fvPosts = [for (var i = 1; i <= 6; i++) _fv('$i', premium: i.isEven)];

Map<String, (FakeApi Function(), Widget)> screens() => {
      'feed': (() => FakeApi(status: statusJson(), posts: _fvPosts), const FeedScreen()),
      'post': (() => FakeApi(status: statusJson(), posts: _fvPosts)..postValue = _fv('9', premium: true), const PostScreen(postId: 'p9')),
      'channel_page': (() => FakeApi(status: statusJson(), posts: _fvPosts)
        ..channelPageValue = (channel: fvChannelRow({'id': 'c2', 'name': 'Travel Diaries', 'members_count': 12400,
            'description': 'Road trips and small towns.'}), posts: _fvPosts, folders: [{'id': 'f1', 'name': 'Season 1'}]),
          const ChannelPage(channelId: 'c2')),
      'explore': (() => FakeApi(status: statusJson(), posts: _posts), const ExploreScreen()),
      'channels': (() => FakeApi(status: statusJson(), channelsList: _channels), const ChannelsScreen()),
      'cloud': (() => FakeApi(status: statusJson(hasPlan: true, premium: true, quota: 2199023255552, used: 5368709120)), const CloudScreen()),
      'profile_guest': (() => FakeApi(guest: true, status: statusJson(guest: true)), const ProfileScreen()),
      'profile_member': (() => FakeApi(status: statusJson(hasPlan: true, premium: true, quota: 2199023255552)), const ProfileScreen()),
      'premium_web': (() => FakeApi(status: statusJson()), const PremiumScreen()),
      'free_mode': (() => FakeApi(status: statusJson(source: 'organic', freeMode: true, plansVisible: false, quota: 16106127360)), const PremiumScreen()),
      'plans_hidden': (() => FakeApi(status: statusJson(plansVisible: false)), const PremiumScreen()),
      'upi_success': (FakeApi.new, Scaffold(body: PaymentStatusView(status: 'paid', reference: 'SK20261109ABCDEF12', onCheck: () {}, onTryAgain: () {}))),
      'upi_review': (FakeApi.new, Scaffold(body: PaymentStatusView(status: 'review', reference: 'SK20261109ABCDEF12', onCheck: () {}, onTryAgain: () {}))),
      'upi_failed': (FakeApi.new, Scaffold(body: PaymentStatusView(status: 'failed', reference: 'SK20261109ABCDEF12', onCheck: () {}, onTryAgain: () {}))),
      'home': (() => FakeApi(status: statusJson(), posts: _posts), const HomeShell()),
      // Popups and settings sections (Flixvault's layout in SkyKeep's colours).
      'consent_popup': (() => FakeApi(status: statusJson(), posts: _posts), const WelcomeGate(child: HomeShell())),
      'pay_confirm_popup': (() => FakeApi(status: statusJson()), _Opens((c) => confirmPlanPurchase(c, plan: _plan, priceInr: 799))),
      'pay_confirm_popup_guest': (() => FakeApi(guest: true, status: statusJson(guest: true)),
          _Opens((c) => confirmPlanPurchase(c, plan: _plan, priceInr: 799))),
      'report_popup': (() => FakeApi(status: statusJson()), _Opens((c) => reportContent(c, postId: 'p1', what: 'video'))),
      'settings': (() => FakeApi(status: statusJson()), const SettingsScreen()),
      'measurement_preferences': (() => FakeApi(status: statusJson()), const MeasurementPreferencesScreen()),
    };

const _plan = {'id': 'yearly', 'name': 'Yearly', 'price_inr': 799, 'duration_days': 365,
  'perks': ['2 TB cloud storage', 'Full premium videos', 'Downloads']};

/// An empty page that opens a popup on its first frame.
class _Opens extends StatefulWidget {
  const _Opens(this.open);
  final Future<void> Function(BuildContext) open;
  @override
  State<_Opens> createState() => _OpensState();
}

class _OpensState extends State<_Opens> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => widget.open(context));
  }

  @override
  Widget build(BuildContext context) => const Scaffold(body: SizedBox.expand());
}

void main() {
  for (final width in [360.0, 430.0]) {
    for (final e in screens().entries) {
      testWidgets('golden ${e.key} @${width.toInt()}', (t) async {
        await pumpApp(t, e.value.$1(), e.value.$2, width: width, height: 800);
        await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/${e.key}_${width.toInt()}.png'));
      }, tags: ['golden']);
    }
  }

  // The disclaimer's lower half: optional sharing, contact and policy links.
  testWidgets('golden consent_popup_scrolled @360', (t) async {
    await pumpApp(t, FakeApi(status: statusJson(), posts: _posts), const WelcomeGate(child: HomeShell()), width: 360, height: 800);
    await t.drag(find.descendant(of: find.byType(ConsentDialog), matching: find.byType(SingleChildScrollView)), const Offset(0, -1000));
    await t.pumpAndSettle();
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/consent_popup_scrolled_360.png'));
  }, tags: ['golden']);

  // 360 px wide with 1.6× text must not overflow (overflow throws in tests).
  for (final e in screens().entries) {
    testWidgets('no overflow at 1.6× text: ${e.key}', (t) async {
      await pumpApp(t, e.value.$1(), e.value.$2, width: 360, height: 800, textScale: 1.6);
      expect(t.takeException(), isNull);
    });
  }
}
