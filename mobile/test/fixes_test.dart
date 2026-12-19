import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:skykeep/app_state.dart';
import 'package:skykeep/main.dart';
import 'package:skykeep/screens/checkout.dart';
import 'package:skykeep/screens/explore.dart';
import 'package:skykeep/screens/feed.dart';
import 'package:skykeep/screens/login_sheet.dart';
import 'package:skykeep/screens/post.dart';
import 'package:skykeep/screens/premium.dart';
import 'package:skykeep/screens/profile.dart';
import 'package:skykeep/services/api.dart';
import 'package:skykeep/services/flixvault.dart';
import 'package:skykeep/services/play_queue.dart';
import 'package:skykeep/services/premium_web.dart';
import 'package:skykeep/services/status.dart';
import 'package:skykeep/services/upi.dart';
import 'package:skykeep/theme.dart';
import 'package:skykeep/widgets/pro_player.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show User;

import 'fakes.dart';

Json _post(String id, {String channel = 'ch1', bool premium = false, bool preview = true}) => fvPostRow({
      'id': id, 'channel_id': channel, 'title': 'Video $id', 'published_at': '2026-11-20T10:00:00Z',
      'channel': {'id': channel, 'name': 'Flix $channel'},
      'items': [
        {'id': 'i-$id', 'kind': 'video', 'is_premium': premium, 'duration_s': 95, 'position': 0, 'playable': true, 'has_preview': preview},
      ],
    });

/// The real Api with the server calls recorded (no Supabase client).
class _RpcApi extends Api {
  final rpcs = <(String, Map<String, dynamic>?)>[];
  Json referrer = {'status': 'play_ok', 'referrer': 'utm_source=meta'};
  int reads = 0;
  bool offline = false;
  Object? exploreAnswer;
  Set<String> blockedIds = {};
  @override
  User? get user => null;
  @override
  Future<Object?> callRpc(String fn, [Map<String, dynamic>? params]) async {
    if (offline) throw Exception('offline');
    rpcs.add((fn, params));
    return fn == 'fv_explore' ? exploreAnswer : null;
  }

  @override
  Future<Json> readPlayReferrer() async {
    reads++;
    return referrer;
  }

  @override
  Future<Set<String>> fvBlockedIds() async => blockedIds;
}

/// Like pumpApp, without waiting for animations to end (a spinner never ends).
Future<AppController> _pump(WidgetTester t, FakeApi api, Widget home, {UpiLauncher? upi}) async {
  t.view.physicalSize = const Size(1200, 2580);
  t.view.devicePixelRatio = 3;
  addTearDown(t.view.reset);
  final c = await makeController(api, upi: upi);
  await t.pumpWidget(SkyKeepApp(controller: c, home: home, googleFonts: false));
  await _settle(t);
  return c;
}

Future<void> _settle(WidgetTester t) async {
  for (var i = 0; i < 5; i++) {
    await t.pump(const Duration(milliseconds: 100));
  }
}

Future<void> _ticks() async {
  for (var i = 0; i < 10; i++) {
    await Future<void>.delayed(Duration.zero);
  }
}

/// A button that runs [action] with its own context.
class _Do extends StatelessWidget {
  const _Do(this.label, this.action);
  final String label;
  final void Function(BuildContext) action;
  @override
  Widget build(BuildContext context) =>
      Scaffold(body: Center(child: ElevatedButton(onPressed: () => action(context), child: Text(label))));
}

void main() {
  group('1. record_install for every account', () {
    late SharedPreferences prefs;
    setUp(() async {
      SharedPreferences.setMockInitialValues({});
      prefs = await SharedPreferences.getInstance();
    });

    test('first call reads the referrer and sends it; later calls send the stored one', () async {
      final api = _RpcApi();
      await api.recordInstall(prefs);
      final first = api.rpcs.single;
      expect(first.$1, 'record_install');
      expect(first.$2, {'p_install_id': prefs.getString('install_id'), 'p_referrer_status': 'play_ok',
        'p_raw_referrer': 'utm_source=meta', 'p_install_secret': prefs.getString('install_secret')});
      expect(prefs.getString('install_id'), hasLength(32));
      expect(prefs.getString('install_secret'), hasLength(48));
      expect(prefs.getBool('install_recorded'), true);

      api.referrer = {'status': 'not_available', 'referrer': ''}; // must not be read (or sent) again
      await api.recordInstall(prefs);
      expect(api.reads, 1);
      expect(api.rpcs, hasLength(2));
      expect(api.rpcs.last.$2, first.$2, reason: 'same install id, secret and referrer for the next account');
    });

    test('a phone that recorded its install with an older app still sends it for a new account', () async {
      SharedPreferences.setMockInitialValues({'install_recorded': true, 'install_id': 'a' * 32, 'install_secret': 'b' * 48,
        'install_referrer': '{"status":"play_ok","referrer":"utm_source=meta"}', 'referrer_tries': 1});
      prefs = await SharedPreferences.getInstance();
      final api = _RpcApi();
      await api.recordInstall(prefs);
      expect(api.reads, 0);
      expect(api.rpcs.single.$2, {'p_install_id': 'a' * 32, 'p_referrer_status': 'play_ok', 'p_raw_referrer': 'utm_source=meta',
        'p_install_secret': 'b' * 48});
    });

    test('Play referrer not ready on the first launch: read again on a later launch, not for every account', () async {
      final api = _RpcApi()..referrer = {'status': 'not_available', 'referrer': ''};
      await api.recordInstall(prefs);
      expect(api.rpcs.single.$2?['p_referrer_status'], 'not_available');
      expect(prefs.getBool('install_recorded'), isNot(true));
      expect(prefs.getInt('referrer_tries'), 1);
      expect(api.referrerRetryDue(prefs), true);

      await api.recordInstall(prefs); // another account in the same run
      expect(api.reads, 1, reason: 'no new referrer read');
      expect(prefs.getInt('referrer_tries'), 1, reason: 'logins do not use up the retries');

      api.referrer = {'status': 'play_ok', 'referrer': 'utm_source=apps.facebook.com'};
      await api.recordInstall(prefs, retryReferrer: true);
      expect(api.reads, 2);
      expect(api.rpcs.last.$2?['p_referrer_status'], 'play_ok');
      expect(api.rpcs.last.$2?['p_raw_referrer'], 'utm_source=apps.facebook.com');
      expect(prefs.getBool('install_recorded'), true);
      expect(api.referrerRetryDue(prefs), false);
    });

    test('offline first launch: nothing is marked as recorded, the next call sends it', () async {
      final api = _RpcApi()..offline = true;
      await expectLater(api.recordInstall(prefs), throwsException);
      expect(prefs.getBool('install_recorded'), isNot(true));
      api.offline = false;
      await api.recordInstall(prefs);
      expect(api.rpcs.single.$2?['p_referrer_status'], 'play_ok');
      expect(api.reads, 1, reason: 'the referrer read on the first launch is kept');
    });

    test('once per cold start, before my_status; not again while the user stays the same', () async {
      final api = FakeApi(guest: true, status: statusJson(guest: true));
      final c = await makeController(api);
      expect(api.calls, ['record_install', 'my_status']);
      await c.refresh();
      await c.refresh();
      expect(api.installCalls, ['u1|true']);
    });

    test('again when the signed-in user changes: log out, delete account, another login, guest becomes a member', () async {
      final api = FakeApi(guest: true, status: statusJson(guest: true));
      final c = await makeController(api);
      api.status = {...api.status, 'user_id': 'u2'}; // logged out / account deleted: a new guest
      await c.refresh();
      api
        ..guest = false
        ..status = {...api.status, 'is_guest': false}; // the same user id is now an account (Google linked / email added)
      await c.refresh();
      api.status = {...api.status, 'user_id': 'u1'};
      await c.refresh();
      expect(api.installCalls, ['u1|true', 'u2|true', 'u2|false', 'u1|false']);
      expect(api.calls.sublist(api.calls.length - 2), ['record_install', 'my_status']);
    });

    test('a failure does not block the status and is tried again on the next refresh', () async {
      final api = FakeApi()..installFails = true;
      final c = await makeController(api);
      expect(c.status.loaded, true);
      expect(api.installCalls, isEmpty);
      api.installFails = false;
      await c.refresh();
      expect(api.installCalls, ['u1|false']);
    });

    test('concurrent refreshes share one call', () async {
      final api = FakeApi();
      final c = await makeController(api);
      api.status = {...api.status, 'user_id': 'u2'};
      await Future.wait([c.refresh(), c.refresh(), c.refresh()]);
      expect(api.installCalls, ['u1|false', 'u2|false']);
    });

    test('background Play referrer retry, then the status once more', () async {
      final api = FakeApi()..referrerRetry = true;
      final c = await makeController(api);
      await _ticks();
      expect(api.calls.first, 'record_install', reason: 'the stored referrer first, nothing waits for the retry');
      expect(api.calls.where((x) => x == 'record_install(retry)'), hasLength(1));
      expect(api.calls.where((x) => x == 'my_status'), hasLength(2));
      expect(api.calls.last, 'my_status', reason: 'the status is read again after the retry');
      await c.refresh();
      await _ticks();
      expect(api.calls.where((x) => x == 'record_install(retry)'), hasLength(1), reason: 'one retry per cold start');
    });
  });

  group('2. guest who paid, then logs in', () {
    FakeApi paidGuest() {
      final api = FakeApi(guest: true, status: statusJson(guest: true));
      // the server moves this phone's guest plan to the logged-in account that calls record_install
      api.onRecordInstall = () {
        if (!api.guest) api.status = {...api.status, 'is_premium': true, 'has_plan': true, 'plan_name': 'Yearly'};
      };
      return api;
    }

    testWidgets('email log-in: install recorded for the account, plan shows at once', (t) async {
      final api = paidGuest();
      final c = await pumpApp(t, api, _Do('go', (c) => requireMember(c)));
      c.googleLogin = true;
      await t.tap(find.text('go'));
      await t.pumpAndSettle();
      expect(find.text('Your plan, files and channels from this phone stay with your account.'), findsOneWidget);
      await t.enterText(find.byType(TextField).at(0), 'asha@example.com');
      await t.enterText(find.byType(TextField).at(1), 'password1');
      await t.pump();
      await t.ensureVisible(find.widgetWithText(GradientButton, 'Log in'));
      await t.tap(find.widgetWithText(GradientButton, 'Log in'));
      await t.pumpAndSettle();
      expect(find.byType(LoginSheet), findsNothing);
      expect(api.installCalls, ['u1|true', 'u2|false']);
      expect(api.calls.lastIndexOf('record_install') < api.calls.lastIndexOf('my_status'), true);
      expect(c.status.hasPlan, true);
      expect(c.status.userId, 'u2');
    });

    testWidgets('Google (linked to the guest, or an existing account): the same', (t) async {
      for (final userId in ['u1', 'u7']) {
        final api = paidGuest();
        final c = await pumpApp(t, api, _Do('go', (c) => requireMember(c)));
        c.googleLogin = true;
        await t.tap(find.text('go'));
        await t.pumpAndSettle();
        await t.tap(find.byKey(const Key('google-login')));
        await t.pump();
        api.googleSignedIn(userId);
        await t.pumpAndSettle();
        expect(find.byType(LoginSheet), findsNothing, reason: userId);
        expect(api.installCalls, ['u1|true', '$userId|false']);
        expect(c.status.hasPlan, true);
      }
    });
  });

  group('3. the server\'s verified ads flag decides', () {
    testWidgets('source "ads" without has_ads_access is not an ads user', (t) async {
      final api = FakeApi(guest: true, status: {...statusJson(guest: true, source: 'ads'), 'has_ads_access': false})
        ..postValue = _post('p1');
      await pumpApp(t, api, const PostScreen(postId: 'p1'));
      expect(find.text('Log in to watch'), findsOneWidget);
    });

    testWidgets('has_ads_access gives the preview', (t) async {
      final api = FakeApi(guest: true, status: {...statusJson(guest: true, source: 'organic'), 'has_ads_access': true})
        ..postValue = _post('p1', premium: true);
      await pumpApp(t, api, const PostScreen(postId: 'p1'));
      await t.tap(find.byKey(const Key('play-video')));
      await _settle(t);
      expect(api.played, [['i-p1', 'preview']]);
    });

    test('next / previous use the same flag', () {
      final premium = _post('a', premium: true);
      expect(playableInQueue(premium, const AppStatus(source: 'ads', isGuest: false, loaded: true), guest: false), false);
      expect(playableInQueue(premium, const AppStatus(hasAdsAccess: true, isGuest: false, loaded: true), guest: false), true);
    });
  });

  group('4. status not loaded yet', () {
    testWidgets('no login or Premium wall, no "Free account": a neutral loading state', (t) async {
      final api = FakeApi(guest: true, status: statusJson(guest: true))
        ..statusFails = true
        ..postValue = _post('p1', premium: true);
      final c = await _pump(t, api, const PostScreen(postId: 'p1'));
      expect(c.status.loaded, false);
      expect(find.byKey(const Key('status-loading')), findsOneWidget);
      expect(find.text('Log in to watch'), findsNothing);
      expect(find.text('For Premium members'), findsNothing);
      expect(find.byKey(const Key('play-video')), findsNothing);

      api.statusFails = false; // the status arrives: ads guest → the video can be played
      await c.refresh();
      await _settle(t);
      expect(find.byKey(const Key('status-loading')), findsNothing);
      expect(find.byKey(const Key('play-video')), findsOneWidget);

      final c2 = await _pump(t, FakeApi(guest: true)..statusFails = true, const PremiumScreen());
      expect(c2.status.loaded, false);
      expect(find.text('Free account'), findsNothing);
      expect(find.byKey(const Key('status-loading')), findsOneWidget);

      await _pump(t, FakeApi()..statusFails = true, const Scaffold(body: AccountCard(status: AppStatus(), isGuest: false)));
      expect(find.text('Free account'), findsNothing);
    });

    test('next / previous: everything counts as playable until the status is known', () {
      final premium = _post('a', premium: true, preview: false);
      expect(playableInQueue(premium, const AppStatus(), guest: true), true);
      expect(playableInQueue(premium, const AppStatus(loaded: true), guest: true), false);
    });

    testWidgets('a failed refresh is tried again after 3 s, then 6 s', (t) async {
      SharedPreferences.setMockInitialValues({});
      final api = FakeApi()..statusFails = true;
      final c = AppController(api: api, prefs: await SharedPreferences.getInstance(), upi: FakeUpi(const UpiLaunch()),
          realtime: false, play: const FakePlay());
      await c.start();
      expect(c.status.loaded, false);
      await t.pump(const Duration(milliseconds: 2900));
      expect(c.status.loaded, false);
      await t.pump(const Duration(milliseconds: 200)); // still offline at 3 s
      api.statusFails = false;
      await t.pump(const Duration(milliseconds: 5700));
      expect(c.status.loaded, false, reason: 'second retry waits 6 s');
      await t.pump(const Duration(milliseconds: 400));
      await t.pump();
      expect(c.status.loaded, true);
      c.dispose();
    });
  });

  testWidgets('5. after paying, the post reloads with the full video', (t) async {
    final api = FakeApi(status: statusJson())..postValue = _post('p1', premium: true);
    final c = await pumpApp(t, api, const PostScreen(postId: 'p1'));
    await t.tap(find.byKey(const Key('play-video')));
    await _settle(t);
    expect(api.played, [['i-p1', 'preview']]);
    expect(find.textContaining('Preview'), findsOneWidget);
    final before = t.widget<ProPlayer>(find.byType(ProPlayer)).key;

    api.status = statusJson(premium: true, hasPlan: true); // the payment was confirmed
    await c.refresh();
    await _settle(t);
    expect(api.played, [['i-p1', 'preview'], ['i-p1', 'video']]);
    expect(find.textContaining('Preview'), findsNothing);
    final player = t.widget<ProPlayer>(find.byType(ProPlayer));
    expect(player.trailerOnly, false);
    expect(player.key, isNot(before), reason: 'a new player, so the full video loads');
  });

  group('6. paging with blocked channels', () {
    test('fvExplorePage: rows without blocked channels, raw = what the server sent', () async {
      final api = _RpcApi()
        ..blockedIds = {'bad'}
        ..exploreAnswer = [
          {'id': 'a', 'channel_id': 'bad', 'items': []},
          {'id': 'b', 'channel_id': 'ok', 'items': []},
          {'id': 'c', 'channel_id': 'bad', 'items': []},
        ];
      final page = await api.fvExplorePage(tab: 'latest', offset: 30);
      expect([for (final p in page.rows) p['id']], ['b']);
      expect(page.raw, 3);
      expect(api.rpcs.single.$2?['p_offset'], 30);
      expect(await api.fvExplore(tab: 'latest'), hasLength(1));
    });

    test('fvExplorePage sends p_seed only when a seed is given (for_you shuffle)', () async {
      final api = _RpcApi();
      await api.fvExplorePage(tab: 'for_you', seed: 5);
      expect(api.rpcs.single.$2?['p_tab'], 'for_you');
      expect(api.rpcs.single.$2?['p_seed'], 5);
      api.rpcs.clear();
      // No seed -> no p_seed key, so the call routes to the 4-arg fv_explore (unshuffled tabs stay unshuffled).
      await api.fvExplorePage(tab: 'latest');
      expect(api.rpcs.single.$2?.containsKey('p_seed'), false);
    });

    testWidgets('Feed and Explore go on to the next page by the raw count', (t) async {
      for (final screen in const <Widget>[FeedScreen(), ExploreScreen()]) {
        final api = _BlockedPagesApi();
        await pumpApp(t, api, screen);
        expect(api.offsets, [0, 30], reason: '$screen: page 1 was all blocked channels (30 rows sent, none shown)');
        expect(find.text('Video z'), findsOneWidget);
      }
    });

    testWidgets('More to watch pages by the raw count', (t) async {
      final api = _BlockedPagesApi()
        ..postValue = _post('p1')
        ..channelPageValue = (channel: fvChannelRow({'id': 'ch1', 'name': 'Flix'}), posts: [_post('p1'), _post('p2')], folders: const <Json>[]);
      await pumpApp(t, api, const PostScreen(postId: 'p1'));
      expect(api.offsets, [0]);
      await t.drag(find.byType(CustomScrollView), const Offset(0, -600));
      await t.pumpAndSettle();
      expect(api.offsets, [0, 30]);
    });
  });

  test('7. push token is sent with the install id; alone without one', () async {
    final api = _RpcApi();
    await api.registerPushToken('tok', installId: 'abc');
    await api.registerPushToken('tok');
    await api.registerPushToken('tok', installId: '');
    expect([for (final r in api.rpcs) r.$1], everyElement('register_push_token'));
    expect([for (final r in api.rpcs) r.$2], [
      {'p_install_id': 'abc', 'p_token': 'tok'},
      {'p_token': 'tok'},
      {'p_token': 'tok'},
    ]);
  });

  testWidgets('8. Feed: a late answer for the previous tab is dropped', (t) async {
    final api = _SlowExploreApi(posts: [_post('f1')]);
    await _pump(t, api, const FeedScreen());
    expect(api.pending, hasLength(1), reason: 'For You is loading');
    await t.tap(find.text('Following'));
    await _settle(t);
    expect(find.text('Video f1'), findsOneWidget);
    api.pending.single.complete((rows: [_post('x1', channel: 'other')], raw: 1));
    await _settle(t);
    expect(find.text('Video x1'), findsNothing);
    expect(find.text('Video f1'), findsOneWidget);
  });

  group('9. Google button', () {
    testWidgets('back from the browser without logging in: the button works again', (t) async {
      final api = FakeApi(guest: true, status: statusJson(guest: true));
      final c = await pumpApp(t, api, _Do('go', (c) => requireMember(c)));
      c.googleLogin = true;
      await t.tap(find.text('go'));
      await t.pumpAndSettle();
      await t.tap(find.byKey(const Key('google-login')));
      await t.pump();
      expect(find.text('Opening Google…'), findsOneWidget);
      for (final s in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused, AppLifecycleState.hidden,
          AppLifecycleState.inactive, AppLifecycleState.resumed]) {
        t.binding.handleAppLifecycleStateChanged(s);
      }
      await t.pump();
      expect(find.text('Continue with Google'), findsOneWidget);
      expect(t.widget<OutlinedButton>(find.byKey(const Key('google-login'))).onPressed, isNotNull);

      // the login that was still finishing arrives after all: the sheet closes as before
      api.googleSignedIn('u1');
      await t.pumpAndSettle();
      expect(find.byType(LoginSheet), findsNothing);
    });

    testWidgets('back without Google, then email log-in: only the sheet closes', (t) async {
      final api = FakeApi(guest: true, status: statusJson(guest: true));
      final c = await pumpApp(t, api, _Do('open', (c) => Navigator.push(c, MaterialPageRoute<void>(
          builder: (_) => _Do('go', (c) => requireMember(c))))));
      c.googleLogin = true;
      await t.tap(find.text('open'));
      await t.pumpAndSettle();
      await t.tap(find.text('go'));
      await t.pumpAndSettle();
      await t.tap(find.byKey(const Key('google-login')));
      await t.pump();
      for (final s in [AppLifecycleState.inactive, AppLifecycleState.resumed]) {
        t.binding.handleAppLifecycleStateChanged(s);
      }
      await t.pump();
      await t.enterText(find.byType(TextField).at(0), 'asha@example.com');
      await t.enterText(find.byType(TextField).at(1), 'password1');
      await t.pump();
      await t.ensureVisible(find.widgetWithText(GradientButton, 'Log in'));
      await t.tap(find.widgetWithText(GradientButton, 'Log in'));
      await t.pumpAndSettle();
      expect(find.byType(LoginSheet), findsNothing);
      expect(find.text('go'), findsOneWidget, reason: 'the page under the sheet is still open');
      expect(c.status.userId, 'u2');
    });
  });

  group('10. payment edge cases', () {
    testWidgets('the UPI answer is queued and reported even when the page that started it is gone', (t) async {
      final api = FakeApi();
      final upi = _SlowUpi();
      final c = await pumpApp(t, api, _Do('open', (c) => Navigator.push(c, MaterialPageRoute<void>(
          builder: (_) => _Do('buy', (c) => startPurchase(c, const BuyMessage(planYearly, 799)))))), upi: upi);
      await t.tap(find.text('open'));
      await t.pumpAndSettle();
      await t.tap(find.text('buy'));
      await t.pumpAndSettle();
      await t.tap(find.text('Pay ₹799 securely'));
      await t.pumpAndSettle();
      expect(upi.done.isCompleted, false, reason: 'the UPI app is open');
      t.state<NavigatorState>(find.byType(Navigator)).pop(); // the page is closed meanwhile
      await t.pumpAndSettle();
      upi.done.complete(const UpiLaunch(response: 'Status=SUCCESS&txnId=1'));
      await t.pumpAndSettle();
      expect(api.reported, ['Status=SUCCESS&txnId=1']);
      expect(upi.cleared, ['o1']);
      expect(c.queue.items, isEmpty);
    });

    testWidgets('proof sheet closed while sending: no setState after dispose', (t) async {
      for (final fail in [false, true]) {
        final api = _SlowProofApi();
        await pumpApp(t, api, _Do('paid', (c) => showPaymentProofSheet(c, reference: 'SK1')));
        await t.tap(find.text('paid'));
        await t.pumpAndSettle();
        await t.enterText(find.byType(TextField), '123456789012');
        await t.pump();
        await t.tap(find.widgetWithText(GradientButton, 'Send for verification'));
        await t.pump();
        t.state<NavigatorState>(find.byType(Navigator)).pop();
        await t.pumpAndSettle();
        fail ? api.answer.completeError(Exception('offline')) : api.answer.complete({'status': 'error', 'error': 'bad utr'});
        await t.pumpAndSettle();
        expect(t.takeException(), isNull);
      }
    });

    test('an item added while a flush waits for the server is kept', () async {
      SharedPreferences.setMockInitialValues({});
      final q = PendingPaymentsQueue(await SharedPreferences.getInstance());
      await q.add('o1', 'Status=SUCCESS');
      final server = Completer<String>();
      final flushing = q.flush((id, raw) => server.future);
      await _ticks();
      await q.add('o2', 'Status=FAILURE'); // does not wait for the server
      await q.add('o1', 'Status=SUBMITTED'); // a newer answer for the order being sent
      server.complete('paid');
      expect(await flushing, {'o1': 'paid'});
      expect({for (final e in q.items) e['order_id']: e['raw']}, {'o2': 'Status=FAILURE', 'o1': 'Status=SUBMITTED'});
    });

    test('flushes run one at a time: nothing is reported twice', () async {
      SharedPreferences.setMockInitialValues({});
      final q = PendingPaymentsQueue(await SharedPreferences.getInstance());
      await q.add('o1', 'Status=SUCCESS');
      final server = Completer<String>();
      var calls = 0;
      Future<String> report(String id, String raw) {
        calls++;
        return server.future;
      }
      final a = q.flush(report), b = q.flush(report);
      await _ticks();
      server.complete('paid');
      expect(await a, {'o1': 'paid'});
      expect(await b, isEmpty);
      expect(calls, 1);
      expect(q.items, isEmpty);
    });

    test('a failed report keeps its backoff next to a newly added item', () async {
      SharedPreferences.setMockInitialValues({});
      final q = PendingPaymentsQueue(await SharedPreferences.getInstance());
      await q.add('o1', 'Status=SUCCESS');
      final server = Completer<String>();
      final flushing = q.flush((id, raw) => server.future);
      await _ticks();
      await q.add('o2', 'Status=FAILURE');
      server.completeError(Exception('offline'));
      expect(await flushing, isEmpty);
      expect({for (final e in q.items) e['order_id']: e['attempts']}, {'o1': 1, 'o2': 0});
    });
  });

  testWidgets('12. post: a network error shows Retry; "not available" only when the server has nothing', (t) async {
    final api = _FlakyPostApi();
    await pumpApp(t, api, const PostScreen(postId: 'p1'));
    expect(find.text('This video is not available'), findsNothing);
    expect(find.text('Could not load this video.'), findsOneWidget);
    api.offline = false;
    await t.tap(find.text('Retry'));
    await t.pumpAndSettle();
    expect(find.text('Video p1'), findsOneWidget);
  });

  testWidgets('12. post: the server has no such video', (t) async {
    await pumpApp(t, FakeApi(), const PostScreen(postId: 'gone'));
    expect(find.text('This video is not available'), findsOneWidget);
    expect(find.text('Retry'), findsNothing);
  });
}

/// fv_explore: the first page is 30 rows of blocked channels (nothing to show), the second has one video.
class _BlockedPagesApi extends FakeApi {
  final offsets = <int>[];
  @override
  Future<FvExplorePage> fvExplorePage({String tab = 'all', int offset = 0, String? search, int? seed}) async {
    if (tab == 'for_you' || tab == 'latest' || tab == 'all' || tab == 'popular') offsets.add(offset);
    return offset == 0 ? (rows: const <Json>[], raw: fvPageSize) : (rows: [_post('z', channel: 'other')], raw: 1);
  }
}

class _SlowExploreApi extends FakeApi {
  _SlowExploreApi({super.posts});
  final pending = <Completer<FvExplorePage>>[];
  @override
  Future<FvExplorePage> fvExplorePage({String tab = 'all', int offset = 0, String? search, int? seed}) {
    pending.add(Completer());
    return pending.last.future;
  }
}

class _SlowUpi extends FakeUpi {
  _SlowUpi() : super(const UpiLaunch());
  final done = Completer<UpiLaunch>();
  @override
  Future<UpiLaunch> pay(String uri, {String? orderId}) => done.future;
}

class _SlowProofApi extends FakeApi {
  final answer = Completer<Json>();
  @override
  Future<Json> submitPaymentProof(String reference, String utr, {String? screenshotKey}) => answer.future;
}

class _FlakyPostApi extends FakeApi {
  bool offline = true;
  @override
  Future<Json?> fvPost(String id) async => offline ? throw Exception('offline') : _post(id);
}
