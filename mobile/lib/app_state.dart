import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show RealtimeChannel;

import 'config.dart';
import 'services/api.dart';
import 'services/continue_watching.dart';
import 'services/measurement.dart';
import 'services/play_integrity.dart';
import 'services/status.dart';
import 'services/thumbs.dart';
import 'services/upi.dart';

/// Holds server status, the live plan catalog and the pending-payment queue.
class AppController extends ChangeNotifier with WidgetsBindingObserver {
  AppController({required this.api, required this.prefs, this.upi = const UpiLauncher(), this.realtime = true, this.play = const PlayIntegrity(),
      this.thumbs = const Thumbs(), Measurement? measurement, this.onUserChanged, int? forYouSeed})
      : queue = PendingPaymentsQueue(prefs),
        forYouSeed = forYouSeed ?? Random().nextInt(1 << 31),
        measurement = measurement ?? Measurement(api: api, prefs: prefs, enabled: false);

  final Api api;
  final SharedPreferences prefs;
  final UpiLauncher upi;
  final PendingPaymentsQueue queue;
  final bool realtime;
  final PlayIntegrity play;
  final Thumbs thumbs;

  /// Optional analytics / Meta ad measurement (only with the user's choice). Inert unless main() enables it.
  final Measurement measurement;

  /// Seed for the "For you" tab's shuffle, fixed for this app launch and new on every cold start (a new
  /// AppController). The Explore screen passes it to fv_explore so the For-you grid reshuffles each open while
  /// staying consistent across that launch's pages. int4-sized so it fits fv_explore's p_seed.
  final int forYouSeed;

  /// Called after a refresh when the signed-in user changed (push token registration).
  final void Function()? onUserChanged;
  String? _lastUser;
  bool _playSyncing = false;

  // record_install: once per cold start and again whenever the signed-in user changes (see _syncInstall).
  String? _installKey;
  Future<void>? _installing;
  bool _referrerRetried = false;

  // refresh(): a newer answer is never replaced by an older one; a failed one is tried again soon.
  int _refreshSeq = 0, _refreshApplied = 0, _refreshFails = 0;
  Timer? _retry;
  bool _started = false;

  /// First retry of a failed refresh; doubles up to the 60 s poll.
  static const refreshRetry = Duration(seconds: 3);
  static const _pollEvery = Duration(seconds: 60);

  AppStatus status = const AppStatus();
  List<Json> plans = const [];
  Json? pendingOrder;
  RealtimeChannel? _channel;
  Timer? _poll;

  Future<void> start() async {
    WidgetsBinding.instance.addObserver(this);
    _started = true;
    await refresh();
    unawaited(flushPayments());
    unawaited(checkGoogleLogin());
    unawaited(syncPlay());
    if (realtime) _channel = api.subscribeMode(() => refresh());
    _poll = Timer.periodic(_pollEvery, (_) => refresh());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _poll?.cancel();
    _retry?.cancel();
    _started = false;
    if (_channel != null) api.unsubscribe(_channel!);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      flushPayments();
      measurement.resumed();
      refresh().then((_) => syncPlay());
      ReminderNotify.cancel(); // they came back: drop any pending "continue watching" reminder
    } else if (state == AppLifecycleState.paused) {
      // Closed / backgrounded with a part-watched video: remind ads users to continue (Android schedules it).
      ContinueWatching.onPause(prefs, api.user?.id, adsUser: status.hasAdsAccess).then(
        (r) { if (r != null) ReminderNotify.schedule(r); },
        onError: (Object _) {},
      );
    }
  }

  /// Links the signed-in user to this phone's install before the status is read, so an ads install stays ads for
  /// a new account (first launch offline, log out, delete account, another login) and a logged-in account gets the
  /// plan its guest bought on this phone. One call per signed-in user change; concurrent refreshes share it. It
  /// never blocks the app: a failure is ignored and tried again on the next refresh.
  Future<void> _syncInstall() async {
    while (_installing != null) {
      await _installing; // a call for an earlier refresh (maybe an earlier user) is on its way
    }
    final key = api.sessionKey;
    if (key == null || key == _installKey) return;
    final call = _installing = _recordInstall(key);
    try {
      await call;
    } finally {
      if (identical(_installing, call)) _installing = null;
    }
  }

  Future<void> _recordInstall(String key) async {
    try {
      final retry = !_referrerRetried && api.referrerRetryDue(prefs);
      await api.recordInstall(prefs).timeout(const Duration(seconds: 10));
      _installKey = key;
      if (retry) {
        // An earlier launch could not read the Play referrer: read it again without delaying anything,
        // then show what the server says now.
        _referrerRetried = true;
        unawaited(api.recordInstall(prefs, retryReferrer: true).then((_) => refresh(), onError: (Object _) {}));
      }
    } catch (e) {
      debugPrint('record_install failed: $e');
    }
  }

  Future<void> refresh() async {
    final seq = ++_refreshSeq;
    try {
      await api.ensureGuest(); // every user is at least a guest (organic or from ads)
      await _syncInstall();
      final r = await Future.wait([api.myStatus(), api.planOffers(), api.activePlans()]);
      // guests can buy too, so everyone with a session gets their pending-payment card
      final pending = await api.latestPendingOrder();
      if (seq < _refreshApplied) return; // a refresh that started later already answered
      _refreshApplied = seq;
      _refreshFails = 0;
      _retry?.cancel();
      _retry = null;
      status = AppStatus.fromServer(r[0] as Json, r[1] as Json);
      plans = r[2] as List<Json>;
      pendingOrder = pending;
      notifyListeners();
      if (status.userId != _lastUser) {
        _lastUser = status.userId;
        unawaited(measurement.sync(status.userId));
        onUserChanged?.call();
      }
    } catch (e) {
      debugPrint('status refresh failed: $e');
      if (seq == _refreshSeq) _retryRefresh();
    }
  }

  /// A failed refresh is tried again after 3 s, 6 s, 12 s … (at most the 60 s poll) instead of waiting for the poll.
  void _retryRefresh() {
    if (!_started) return;
    final wait = refreshRetry * (1 << _refreshFails.clamp(0, 5));
    _refreshFails++;
    _retry?.cancel();
    _retry = Timer(wait < _pollEvery ? wait : _pollEvery, refresh);
  }

  /// Live catalog lookup; refetches once if the plan is unknown.
  Future<Json?> findPlan(String id) async {
    Json? hit() => plans.where((p) => p['id'] == id).firstOrNull;
    if (hit() != null) return hit();
    try {
      plans = await api.activePlans();
    } catch (_) {}
    return hit();
  }

  /// Play Store build only: Play Integrity check → free 15 GB tier (server decides in play-verify).
  Future<void> syncPlay() async {
    if (!Config.playStore || status.isGuest || status.playVerified || _playSyncing) return;
    _playSyncing = true;
    try {
      final nonce = await api.playChallenge();
      if (await api.playVerify(await play.token(nonce), nonce)) await refresh();
    } catch (e) {
      debugPrint('play integrity failed: $e');
    } finally {
      _playSyncing = false;
    }
  }

  /// Changes when the server would show this user different videos (login, ads / organic, Premium).
  String get accessKey => '${status.loaded}|${status.userId}|${status.source}|${status.isGuest}|${status.hasAdsAccess}'
      '|${status.canPlayPremium}|${status.accessStatus}|${api.isGuest}';

  /// Google login is offered when the build says so or the server's auth settings have Google turned on.
  bool googleLogin = Config.googleLogin;

  Future<void> checkGoogleLogin() async {
    if (googleLogin) return;
    if (await api.googleEnabled()) {
      googleLogin = true;
      notifyListeners();
    }
  }

  /// A UPI payment Android interrupted (SkyKeep was killed or closed while the UPI app was open): the UPI app's
  /// saved answers move into the retrying queue, and the order is returned once so its status screen reopens.
  Future<String?> takeInterruptedPayment() async {
    final r = await upi.interrupted();
    for (final e in r.answers.entries) {
      await queue.add(e.key, e.value);
      await upi.clear(e.key);
    }
    final launched = r.launched;
    if (launched != null) await upi.clear(launched);
    if (r.answers.isNotEmpty) unawaited(flushPayments());
    return launched ?? (r.answers.isEmpty ? null : r.answers.keys.last);
  }

  /// A UPI app is open for an order, or its answer has not reached the server yet.
  Future<bool> hasUnfinishedPayment() async {
    if (queue.items.isNotEmpty) return true;
    final r = await upi.interrupted();
    return r.launched != null || r.answers.isNotEmpty;
  }

  Future<Map<String, String>> flushPayments() async {
    final r = await queue.flush(api.reportResult);
    if (r.isNotEmpty) await refresh();
    return r;
  }
}

class AppScope extends InheritedNotifier<AppController> {
  const AppScope({super.key, required AppController controller, required super.child}) : super(notifier: controller);
  static AppController of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;
  static AppController read(BuildContext c) => c.getInheritedWidgetOfExactType<AppScope>()!.notifier!;
}
