import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:skykeep/screens/channels.dart';
import 'package:skykeep/screens/home.dart';
import 'package:skykeep/screens/login_sheet.dart';
import 'package:skykeep/screens/plans.dart';
import 'package:skykeep/screens/policies.dart';
import 'package:skykeep/screens/post.dart';
import 'package:skykeep/screens/premium.dart';
import 'package:skykeep/screens/profile.dart';
import 'package:skykeep/screens/welcome.dart';
import 'package:skykeep/services/api.dart';
import 'package:skykeep/services/flixvault.dart';
import 'package:skykeep/services/play_queue.dart';
import 'package:skykeep/services/status.dart';
import 'package:skykeep/services/upi.dart';
import 'package:skykeep/widgets/common.dart';
import 'package:skykeep/widgets/media.dart';

import 'fakes.dart';

/// Features copied from the Flixvault app.
Json _post(String id, {String channel = 'ch1', bool premium = false, bool preview = true, int parts = 1}) => fvPostRow({
      'id': id, 'channel_id': channel, 'title': 'Video $id', 'published_at': '2026-11-20T10:00:00Z',
      'channel': {'id': channel, 'name': 'Flix $channel'},
      'items': [
        for (var i = 0; i < parts; i++)
          {'id': 'i-$id-$i', 'kind': 'video', 'is_premium': premium, 'duration_s': 8340 + i, 'position': i, 'playable': true,
            'has_preview': preview},
      ],
    });

/// Popular videos 30 per page (40 in all), like fv_explore.
class _PagedApi extends FakeApi {
  _PagedApi() : super(status: statusJson());
  final offsets = <int>[];
  @override
  Future<List<Json>> fvExplore({String tab = 'all', int offset = 0, String? search, int? seed}) async {
    offsets.add(offset);
    return [for (var i = offset; i < (offset + fvPageSize).clamp(0, 40); i++) _post('x$i', channel: 'other', premium: i.isEven)];
  }
}

class _QueueApi extends FakeApi {
  _QueueApi(this.pages);
  final Map<String, List<Json>> pages;
  @override
  Future<FvChannelPage?> fvChannelPage(String id, {String? before}) async =>
      (channel: fvChannelRow({'id': id, 'name': id}), posts: pages[id] ?? const <Json>[], folders: const <Json>[]);
  @override
  Future<List<Json>> fvChannels({String sort = 'trending', String? search}) async =>
      [for (final id in pages.keys) if (!blocked.contains(id)) fvChannelRow({'id': id, 'name': id})];
}

void main() {
  group('plan deals', () {
    final plans = <Json>[
      {'id': 'w', 'name': 'Week', 'price_inr': 49, 'duration_days': 7},
      {'id': 'm', 'name': 'Month', 'price_inr': 99, 'duration_days': 30},
      {'id': 'y', 'name': 'Year', 'price_inr': 799, 'duration_days': 365},
    ];
    test('SAVE x% against the shortest plan, BEST VALUE, MOST POPULAR', () {
      final d = PlanDeals(plans, recommendedId: 'm');
      expect(d.save(plans[0]), 0);
      expect(d.save(plans[1]), 53);
      expect(d.badge(plans[0]), isNull);
      expect(d.badge(plans[1]), 'MOST POPULAR · SAVE 53%');
      expect(d.badge(plans[2]), 'BEST VALUE · SAVE 69%');
    });
    test('free plans and two-plan lists', () {
      expect(PlanDeals(plans, freeIds: ['w']).badge(plans[0]), isNull);
      final two = PlanDeals(plans.sublist(1));
      expect(two.badge(plans[2]), 'SAVE 34%', reason: 'no BEST VALUE with fewer than 3 plans');
    });
    test('plan_offers recommended plan', () {
      expect(recommendedFrom({'recommended_plan_id': 'm'}), 'm');
      expect(recommendedFrom({'recommended': 'y'}), 'y');
      expect(recommendedFrom({'free_plan_ids': []}), isNull);
    });
    testWidgets('recommended plan is pre-selected and badged', (t) async {
      final api = FakeApi(status: statusJson())..recommendedPlanId = planMonthly;
      await pumpApp(t, api, const PremiumScreen());
      expect(find.text('Continue with Monthly · ₹99'), findsOneWidget);
      expect(find.text('MOST POPULAR'), findsOneWidget);
      expect(find.text('SAVE 34%'), findsOneWidget);
    });
  });

  group('next / previous across channels', () {
    test('picks the next playable post, then the next channel', () {
      final posts = [for (final id in ['a', 'b', 'c']) _post(id)];
      expect(PlayQueue.pickInList(posts, 'a', 1, (_) => true)?['id'], 'b');
      expect(PlayQueue.pickInList(posts, 'a', 1, (p) => p['id'] != 'b')?['id'], 'c');
      expect(PlayQueue.pickInList(posts, 'c', 1, (_) => true), isNull);
      expect(PlayQueue.pickInList(posts, null, -1, (_) => true)?['id'], 'c');
      expect(PlayQueue.channelsAfter(['x', 'y', 'z'], 'x', 1), ['y', 'z']);
      expect(PlayQueue.channelsAfter(['x', 'y', 'z'], 'y', -1), ['x']);
    });

    test('skips blocked channels and locked videos', () async {
      final api = _QueueApi({
        'ch1': [_post('a'), _post('b')],
        'ch2': [_post('c', channel: 'ch2')],
        'ch3': [_post('d', channel: 'ch3', premium: true, preview: false), _post('e', channel: 'ch3')],
      })..blocked.add('ch2');
      const s = AppStatus(source: 'ads', hasAdsAccess: true, isGuest: false, loaded: true);
      bool playable(Json p) => playableInQueue(p, s, guest: false);
      expect((await PlayQueue.neighbor(api, _post('a'), 1, playable))?['id'], 'b');
      expect((await PlayQueue.neighbor(api, _post('b'), 1, playable))?['id'], 'e', reason: 'ch2 blocked, d is Premium-only');
      expect(await PlayQueue.neighbor(api, _post('e', channel: 'ch3'), 1, playable), isNull);
    });
  });

  testWidgets('a post with several videos: part picker and metadata without pre-play durations', (t) async {
    final api = FakeApi(status: statusJson())..postValue = _post('p1', premium: true, parts: 3);
    await pumpApp(t, api, const PostScreen(postId: 'p1'));
    expect(find.text('In this post (3)'), findsOneWidget);
    expect(find.text('2h 19m'), findsNothing);
    expect(find.text('2:19:00'), findsNothing);
    expect(find.text('2:19:01'), findsNothing);
    expect(find.text('HD'), findsOneWidget);
    expect(find.byType(MediaItem), findsOneWidget, reason: 'one part at a time');
    await t.tap(find.byKey(const Key('part-2')));
    await t.pump();
    expect((t.widget<MediaItem>(find.byType(MediaItem)).item)['id'], 'i-p1-2');
  });

  testWidgets('report a channel with details', (t) async {
    final api = FakeApi()
      ..channelPageValue = (channel: fvChannelRow({'id': 'ch1', 'name': 'Flix', 'members_count': 5}), posts: const <Json>[], folders: const <Json>[]);
    await pumpApp(t, api, const ChannelPage(channelId: 'ch1'));
    await t.tap(find.byTooltip('More'));
    await t.pumpAndSettle();
    await t.tap(find.text('Report channel'));
    await t.pumpAndSettle();
    expect(find.text('Report Flix'), findsOneWidget);
    await t.tap(find.text('Copyright — this is my content'));
    await t.pump();
    await t.enterText(find.byType(TextField), 'My film');
    await t.tap(find.text('Send report'));
    await t.pumpAndSettle();
    expect(api.reports, [['channel:ch1', 'Copyright', 'My film']]);
  });

  testWidgets('edit display name', (t) async {
    final api = FakeApi(status: statusJson());
    await pumpApp(t, api, const ProfileScreen());
    await t.tap(find.byTooltip('Edit name'));
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField), 'Asha K');
    await t.pump();
    await t.tap(find.text('Save'));
    await t.pumpAndSettle();
    await t.pump(const Duration(seconds: 1));
    await t.pumpAndSettle();
    expect(api.savedName, 'Asha K');
    expect(find.text('Asha K'), findsOneWidget);
  });

  testWidgets('guests cannot edit a name', (t) async {
    await pumpApp(t, FakeApi(guest: true, status: statusJson(guest: true)), const ProfileScreen());
    expect(find.byTooltip('Edit name'), findsNothing);
  });

  testWidgets('18+ consent has an Exit button and the Community Guidelines', (t) async {
    await pumpApp(t, FakeApi(), Scaffold(body: ConsentDialog(onAgree: (_) {})));
    expect(find.text('Disclaimer'), findsOneWidget);
    expect(find.textContaining('at least 18 years old'), findsOneWidget);
    expect(find.text("I don't agree — Exit"), findsOneWidget);
    await t.ensureVisible(find.text('Guidelines'));
    await t.tap(find.text('Guidelines'));
    await t.pumpAndSettle();
    expect(find.byType(PolicyScreen), findsOneWidget);
    expect(find.text('Report content'), findsOneWidget);
  });

  testWidgets('settings policies open in the app', (t) async {
    await pumpApp(t, FakeApi(), const SettingsScreen());
    for (final p in Policy.values) {
      await t.tap(find.text(p.title));
      await t.pumpAndSettle();
      expect(find.widgetWithText(AppBar, p.title), findsOneWidget);
      await t.pageBack();
      await t.pumpAndSettle();
    }
  });

  testWidgets('Google button only when Google login is on', (t) async {
    final c = await pumpApp(t, FakeApi(guest: true, status: statusJson(guest: true)),
        const Scaffold(body: LoginSheet(reason: 'Log in')));
    expect(find.byKey(const Key('google-login')), findsNothing);
    c.googleLogin = true;
    c.refresh();
    await t.pumpAndSettle();
    expect(find.text('Continue with Google'), findsOneWidget);
  });

  testWidgets('UPI result saved natively after Android killed the app: reported and the status screen reopens', (t) async {
    final api = FakeApi()..orderStatusValue = 'review';
    final upi = FakeUpi(const UpiLaunch())..answers = {'o9': 'Status=SUCCESS&txnId=1'};
    await pumpApp(t, api, const HomeShell(), upi: upi);
    await t.pumpAndSettle();
    expect(api.reported, ['Status=SUCCESS&txnId=1']);
    expect(upi.cleared, ['o9']);
    expect(find.text('Payment received, being verified'), findsOneWidget);
  });

  testWidgets('UPI app still open when the app was closed: status screen reopens once', (t) async {
    final upi = FakeUpi(const UpiLaunch())..launched = 'o8';
    final c = await pumpApp(t, FakeApi(), const HomeShell(), upi: upi);
    await t.pumpAndSettle();
    expect(find.text('Waiting for your payment'), findsOneWidget);
    expect(upi.launched, isNull);
    expect(await c.hasUnfinishedPayment(), isFalse);
    upi.launched = 'o7';
    expect(await c.hasUnfinishedPayment(), isTrue, reason: 'no jump to Explore while paying');
  });

  testWidgets('a short trip away keeps the tab', (t) async {
    await pumpApp(t, FakeApi(), const HomeShell());
    HomeShellState.current!.go(HomeShellState.cloudTab);
    await t.pumpAndSettle();
    final shell = t.state<HomeShellState>(find.byType(HomeShell));
    shell.didChangeAppLifecycleState(AppLifecycleState.paused);
    shell.didChangeAppLifecycleState(AppLifecycleState.resumed);
    await t.pumpAndSettle();
    expect(t.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex, HomeShellState.cloudTab, reason: 'short trip');
  });

  testWidgets('More to watch is a poster grid like Explore and loads more as you scroll', (t) async {
    final api = _PagedApi()..postValue = _post('p1');
    await pumpApp(t, api, const PostScreen(postId: 'p1'), height: 900);
    expect(find.text('More to watch'), findsOneWidget);
    expect(find.byType(SliverGrid), findsWidgets);
    final first = find.byType(PosterTile).evaluate().length;
    expect(first, greaterThan(0));
    expect(find.descendant(of: find.byType(PosterTile), matching: find.byType(PremiumBadge)), findsWidgets);
    for (var i = 0; i < 12; i++) {
      await t.drag(find.byType(CustomScrollView), const Offset(0, -900));
      await t.pumpAndSettle();
    }
    expect(api.offsets, contains(30), reason: 'next page of the Popular list');
    expect(find.text('Video x39'), findsOneWidget, reason: 'the last popular video is reached');
  });

  testWidgets('Premium badge: PREMIUM tag, crown-only when compact', (t) async {
    await pumpApp(t, FakeApi(), const Scaffold(body: Column(children: [PremiumBadge(), PremiumBadge(compact: true)])));
    expect(find.text('PREMIUM'), findsOneWidget);
    expect(find.byIcon(Icons.workspace_premium_rounded), findsNWidgets(2));
  });
}
