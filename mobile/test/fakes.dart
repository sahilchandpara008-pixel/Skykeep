import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:skykeep/app_state.dart';
import 'package:skykeep/main.dart';
import 'package:skykeep/services/api.dart';
import 'package:skykeep/services/flixvault.dart';
import 'package:skykeep/services/play_integrity.dart';
import 'package:skykeep/services/thumbs.dart';
import 'package:skykeep/services/upi.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show AuthChangeEvent, AuthState, Session, User;

const planMonthly = '11111111-1111-1111-1111-111111111111';
const planYearly = '22222222-2222-2222-2222-222222222222';

Json statusJson({
  bool guest = false,
  String source = 'ads',
  bool freeMode = false,
  bool plansVisible = true,
  bool paymentsAvailable = true,
  bool hasPlan = false,
  bool premium = false,
  String access = 'none',
  int quota = 0,
  int used = 0,
}) =>
    {
      'user_id': 'u1', 'is_guest': guest, 'is_admin': false, 'source': source, 'has_ads_access': source == 'ads',
      'is_premium': premium, 'has_plan': hasPlan, 'plan_name': hasPlan ? 'Yearly' : null,
      'plan_ends_at': hasPlan ? '2027-11-09T00:00:00Z' : null, 'used_bytes': used, 'quota_bytes': quota,
      'free_mode': freeMode, 'paid_enabled': !freeMode, 'access_status': access, 'payments_available': paymentsAvailable,
      'free_plans_for': 'none', 'plans_visible': plansVisible, 'play_verified': false, 'play_billing_enabled': false,
      'display_name': guest ? null : 'Asha',
    };

class FakeApi extends Api {
  FakeApi({this.guest = false, Json? status, this.freePlanIds = const [], this.posts = const [], this.channelsList = const []})
      : status = status ?? statusJson(guest: guest);
  bool guest;
  Json status;
  List<String> freePlanIds;
  List<Json> posts, channelsList;
  List<Json> plansList = [
    {'id': planMonthly, 'name': 'Monthly', 'price_inr': 99, 'duration_days': 30},
    {'id': planYearly, 'name': 'Yearly', 'price_inr': 799, 'duration_days': 365},
  ];
  Json? order;
  final reported = <String>[];
  bool reportFails = false;
  String reportStatus = 'paid';
  String orderStatusValue = 'pending';

  @override
  bool get isGuest => guest;
  @override
  User? get user => null;
  @override
  Future<void> ensureGuest() async {}

  // ---------- install / session ----------
  /// Who the server says is signed in ("uid|guest"), like [Api.sessionKey].
  @override
  String? get sessionKey => '${status['user_id']}|$guest';

  /// Every record_install, as the session it was sent for; [calls] has it in order with my_status.
  final installCalls = <String?>[];
  final calls = <String>[];
  bool installFails = false, referrerRetry = false;
  void Function()? onRecordInstall;
  @override
  Future<void> recordInstall(SharedPreferences prefs, {bool retryReferrer = false}) async {
    if (installFails) throw Exception('offline');
    calls.add(retryReferrer ? 'record_install(retry)' : 'record_install');
    installCalls.add(sessionKey);
    if (retryReferrer) referrerRetry = false;
    onRecordInstall?.call();
  }

  @override
  bool referrerRetryDue(SharedPreferences prefs) => referrerRetry;

  /// Log in with email: another account ([loginUserId]) on this phone.
  String loginUserId = 'u2';
  @override
  Future<void> signIn(String email, String password) async => googleSignedIn(loginUserId); // same signed-in event


  final googleStarts = <bool>[];
  @override
  Future<void> signInWithGoogle({bool linkGuest = true}) async => googleStarts.add(linkGuest);

  /// Auth events (the browser coming back from Google); see [googleSignedIn].
  final auth = StreamController<AuthState>.broadcast();
  @override
  Stream<AuthState> get authChanges => auth.stream;

  /// Google login finished in the browser as account [userId].
  void googleSignedIn(String userId) {
    guest = false;
    status = {...status, 'user_id': userId, 'is_guest': false};
    auth.add(AuthState(AuthChangeEvent.signedIn, Session(accessToken: 't', tokenType: 'bearer',
        user: User(id: userId, appMetadata: const {}, userMetadata: const {}, aud: 'authenticated', createdAt: '2026-11-01T00:00:00Z'))));
  }
  @override
  Future<bool> googleEnabled() async => false;
  String? savedName;
  @override
  Future<void> updateDisplayName(String name) async {
    savedName = name;
    status = {...status, 'display_name': name};
  }
  bool statusFails = false;
  @override
  Future<Json> myStatus() async {
    if (statusFails) throw Exception('offline');
    calls.add('my_status');
    return status;
  }
  String? recommendedPlanId;
  @override
  Future<Json> planOffers() async => {'free_plan_ids': freePlanIds, 'payments_available': status['payments_available'],
      'plans_visible': status['plans_visible'], 'recommended_plan_id': ?recommendedPlanId};
  @override
  Future<List<Json>> activePlans() async => plansList;
  Json? pendingOrderValue;
  @override
  Future<Json?> latestPendingOrder() async => pendingOrderValue;
  @override
  Future<Json> createOrder(String planId) async => order ??
      {'order_id': 'o1', 'reference': 'SK20261109ABCDEF12', 'amount_inr': 799, 'upi_id': 'shop@okaxis', 'payee_name': 'SkyKeep Shop'};
  @override
  Future<String> reportResult(String orderId, String raw) async {
    if (reportFails) throw Exception('offline');
    reported.add(raw);
    return reportStatus;
  }

  @override
  Future<Json?> orderStatus(String orderId) async => {'status': orderStatusValue, 'reference': 'SK20261109ABCDEF12'};
  @override
  Future<Json> claimFreePlan(String planId) async => {'plan_name': 'Monthly', 'ends_at': '2027-12-09T00:00:00Z'};
  @override
  Future<List<Json>> paymentHistory() async => const [];
  @override
  Future<String?> signedUrl(String bucket, String? key, {int seconds = 3600, bool download = false}) async => null;
  @override
  Future<List<Json>> cloudFolders(String? parentId) async => const [];
  @override
  Future<List<Json>> cloudFiles(String? folderId) async => const [];

  // ---------- explore / feed ----------
  List<Json> recentFilesList = const [];
  @override
  Future<List<Json>> recentFiles({int limit = 3}) async => recentFilesList;

  // ---------- Flixvault ----------
  final followed = <String>{};
  final blocked = <String>{};
  final reports = <List<String>>[];
  final played = <List<String>>[];
  Json? postValue;
  FvChannelPage? channelPageValue;
  String? playError; // e.g. premium_required
  List<String> exploreTabs = [];

  List<Json> get _visible => posts.where((p) => !blocked.contains(p['channel_id'] ?? (p['channels'] as Map?)?['id'])).toList();
  @override
  Future<List<Json>> fvExplore({String tab = 'all', int offset = 0, String? search, int? seed}) async {
    exploreTabs.add(tab);
    if (offset > 0) return const [];
    final q = search?.toLowerCase() ?? '';
    final list = _visible.where((p) => q.isEmpty || (p['title'] as String? ?? '').toLowerCase().contains(q)).toList();
    // Mimic fv_explore's seeded shuffle for the For-you tab: same ids, stable per seed, different across seeds.
    if (tab == 'for_you' && seed != null) {
      list.sort((a, b) => '${a['id']}:$seed'.hashCode.compareTo('${b['id']}:$seed'.hashCode));
    }
    return list;
  }

  /// Rows the server sends per page before blocked channels are left out (null: as many as are shown).
  int? exploreRaw;
  final exploreOffsets = <int>[];
  final exploreSeeds = <int?>[];
  @override
  Future<FvExplorePage> fvExplorePage({String tab = 'all', int offset = 0, String? search, int? seed}) async {
    exploreOffsets.add(offset);
    exploreSeeds.add(seed);
    final rows = await fvExplore(tab: tab, offset: offset, search: search, seed: seed);
    return (rows: rows, raw: exploreRaw ?? rows.length);
  }

  @override
  Future<List<Json>> fvFollowing() async => guest ? const [] : _visible;
  @override
  Future<List<Json>> fvChannels({String sort = 'trending', String? search}) async {
    final q = search?.toLowerCase() ?? '';
    return channelsList.where((c) => !blocked.contains(c['id']) && (q.isEmpty || (c['name'] as String).toLowerCase().contains(q))).toList();
  }

  @override
  Future<FvChannelPage?> fvChannelPage(String id, {String? before}) async => channelPageValue;
  @override
  Future<Json?> fvPost(String id) async => postValue;
  @override
  Future<String> fvPlay(String itemId, {required String kind}) async {
    played.add([itemId, kind]);
    if (playError != null && kind == 'video') throw FlixvaultError(playError!);
    return 'https://video.example/$itemId/$kind.m3u8';
  }

  @override
  Future<Set<String>> fvFollowedIds() async => {...followed};
  @override
  Future<void> fvSetFollowing(String channelId, bool follow) async => follow ? followed.add(channelId) : followed.remove(channelId);
  @override
  Future<void> fvBlock(String channelId) async {
    blocked.add(channelId);
    followed.remove(channelId);
  }

  @override
  Future<void> fvUnblock(String channelId) async => blocked.remove(channelId);
  @override
  Future<List<Json>> fvBlockedChannels() async => [for (final id in blocked) {'id': id, 'name': 'Blocked $id', 'icon_url': null}];
  @override
  Future<void> fvReport(String? postId, String reason, {String? channelId, String? details}) async =>
      reports.add([postId ?? 'channel:$channelId', reason, if (details != null && details.isNotEmpty) details]);

  // ---------- creator upload ----------
  final uploads = <Map<String, Object?>>[];
  @override
  Future<void> uploadPost({required String channelId, required String title, String? description,
      required String fileName, required List<int> bytes, String? mime,
      List<int>? thumbBytes, String? thumbMime, List<int>? trailerBytes, String? trailerName, String? trailerMime,
      bool premium = false, int? durationS}) async {
    uploads.add({'channel': channelId, 'title': title, 'file': fileName, 'mime': mime, 'thumb': thumbBytes, 'thumbMime': thumbMime,
      'trailer': trailerBytes, 'trailerName': trailerName, 'premium': premium, 'durationS': durationS});
  }

  // ---------- UPI proof ----------
  final proofs = <List<String>>[];
  String? proofError;
  @override
  Future<Json> submitPaymentProof(String reference, String utr, {String? screenshotKey}) async {
    proofs.add([reference, utr]);
    return proofError == null ? {'status': 'review', 'reference': reference} : {'status': 'error', 'error': proofError};
  }

  // ---------- play integrity ----------
  bool playVerified = false;
  @override
  Future<String> playChallenge() async => 'nonce-1';
  @override
  Future<bool> playVerify(String token, String nonce) async => playVerified = true;
}

class FakePlay extends PlayIntegrity {
  const FakePlay();
  @override
  Future<String> token(String nonce) async => 'integrity-token';
}

class FakeUpi extends UpiLauncher {
  FakeUpi(this.result);
  UpiLaunch result;
  String? lastUri;
  @override
  Future<UpiLaunch> pay(String uri, {String? orderId}) async {
    lastUri = uri;
    return result;
  }

  @override
  Future<List<int>?> qr(String uri, {int size = 600}) async => null;

  /// What MainActivity.kt kept after Android killed the app (UPI app open / its answer).
  String? launched;
  Map<String, String> answers = {};
  final cleared = <String>[];
  @override
  Future<({String? launched, Map<String, String> answers})> interrupted() async => (launched: launched, answers: {...answers});
  @override
  Future<void> clear(String orderId) async {
    cleared.add(orderId);
    answers.remove(orderId);
    if (launched == orderId) launched = null;
  }
}

Future<AppController> makeController(FakeApi api, {UpiLauncher? upi, PlayIntegrity? play, Thumbs? thumbs, int? forYouSeed}) async {
  SharedPreferences.setMockInitialValues({});
  final prefs = await SharedPreferences.getInstance();
  final c = AppController(api: api, prefs: prefs, upi: upi ?? FakeUpi(const UpiLaunch()), realtime: false, play: play ?? const FakePlay(),
      thumbs: thumbs ?? const Thumbs(), forYouSeed: forYouSeed ?? 1); // fixed in tests so For-you order (and goldens) are deterministic
  await c.refresh();
  return c;
}

Future<AppController> pumpApp(WidgetTester t, FakeApi api, Widget home,
    {UpiLauncher? upi, PlayIntegrity? play, Thumbs? thumbs, double width = 400, double height = 860, double textScale = 1, int? forYouSeed}) async {
  t.view.physicalSize = Size(width * 3, height * 3);
  t.view.devicePixelRatio = 3;
  addTearDown(t.view.reset);
  t.platformDispatcher.textScaleFactorTestValue = textScale;
  addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
  final c = await makeController(api, upi: upi, play: play, thumbs: thumbs, forYouSeed: forYouSeed);
  await t.pumpWidget(SkyKeepApp(controller: c, home: home, googleFonts: false));
  await t.pumpAndSettle();
  return c;
}
