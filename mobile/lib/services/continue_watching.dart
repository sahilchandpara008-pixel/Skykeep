import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// "Continue watching" reminder.
///
/// While a full video plays, [record] saves the last-watched video (which post, how far in, how long, which
/// account). When the viewer closes the app ([AppController.didChangeAppLifecycleState] → paused) and that video
/// still has time left, a single local notification is scheduled a while later ("Continue watching — 8 min left"),
/// which a tap reopens to that video. It is cancelled when the app comes back, and the record is cleared when the
/// video finishes.
///
/// The notification is scheduled and shown by Android itself (AlarmManager + the existing notification channel,
/// see MainActivity "remind" / ReminderReceiver.kt), so it fires even though the app is closed. Only full-video
/// watchers get it (trailer / preview watching is not recorded), it never names a plan or price, and it honours
/// the same quiet hours (no 3–9 IST) and daily cap (2) as the server's push.
class CwReminder {
  const CwReminder({required this.title, required this.body, required this.data, required this.atEpochMs});
  final String title;
  final String body;
  final Map<String, String> data;
  final int atEpochMs; // when it should fire (UTC epoch ms)
}

class ContinueWatching {
  static const _key = 'cw_last';
  static const _dayKey = 'cw_sent_day';
  static const _countKey = 'cw_sent_n';

  static const istOffset = Duration(hours: 5, minutes: 30);

  /// Save the video now playing so it can be resumed from a reminder. No-op without a post id or a known length.
  static Future<void> record(
    SharedPreferences prefs, {
    required String postId,
    String? title,
    String? thumbKey,
    required int posMs,
    required int durMs,
    String? uid,
    DateTime? now,
  }) async {
    if (postId.isEmpty || durMs <= 0) return;
    await prefs.setString(_key, jsonEncode({
      'post': postId,
      'title': title ?? '',
      'thumb': thumbKey ?? '',
      'pos': posMs,
      'dur': durMs,
      'uid': uid ?? '',
      'at': (now ?? DateTime.now()).toUtc().millisecondsSinceEpoch,
    }));
  }

  /// Forget the last-watched video (video finished, or signed out). The scheduled reminder, if any, is cancelled
  /// separately on the next resume; a stale record is also ignored by [reminderFor] (account / freshness checks).
  static Future<void> clear(SharedPreferences prefs) => prefs.remove(_key);

  /// Called when the app is paused (closed / backgrounded). Returns the reminder to schedule, or null, and keeps
  /// the per-day count so the daily cap holds across launches.
  static Future<CwReminder?> onPause(SharedPreferences prefs, String? uid, {required bool adsUser, DateTime? now}) async {
    if (!adsUser) return null; // only users who came via ads (organic / Gujarat never)
    final raw = prefs.getString(_key);
    if (raw == null) return null;
    Map<String, dynamic> rec;
    try {
      final d = jsonDecode(raw);
      if (d is! Map) return null;
      rec = Map<String, dynamic>.from(d);
    } catch (_) {
      return null;
    }
    final n = now ?? DateTime.now();
    final day = istDay(n);
    final sentToday = prefs.getString(_dayKey) == day ? (prefs.getInt(_countKey) ?? 0) : 0;
    final r = reminderFor(rec, now: n, uid: uid, sentToday: sentToday, adsUser: adsUser);
    if (r == null) return null;
    await prefs.setString(_dayKey, day);
    await prefs.setInt(_countKey, sentToday + 1);
    return r;
  }

  /// Pure decision: given the saved record and the moment, return the reminder to fire or null. No I/O, so it is
  /// unit-tested (test/continue_watching_test.dart).
  static CwReminder? reminderFor(
    Map<String, dynamic> rec, {
    required DateTime now,
    required String? uid,
    required int sentToday,
    bool adsUser = true,
    int dailyCap = 2,
    Duration delay = const Duration(minutes: 30),
    Duration minLeft = const Duration(seconds: 60),
    Duration minWatched = const Duration(seconds: 15),
    Duration freshWithin = const Duration(hours: 3),
  }) {
    final postId = (rec['post'] as String?) ?? '';
    final dur = (rec['dur'] as num?)?.toInt() ?? 0;
    final pos = (rec['pos'] as num?)?.toInt() ?? 0;
    final savedAt = (rec['at'] as num?)?.toInt() ?? 0;
    final recUid = (rec['uid'] as String?) ?? '';
    if (!adsUser) return null; // reminder is only for users who installed via ads
    if (postId.isEmpty || dur <= 0) return null;
    if (sentToday >= dailyCap) return null;
    // Only for the account that watched it (guest = ''), so an ads-content title never shows under another login.
    if (recUid != (uid ?? '')) return null;
    final leftMs = dur - pos;
    if (leftMs < minLeft.inMilliseconds) return null; // finished or almost
    if (pos < minWatched.inMilliseconds) return null; // barely started
    final ageMs = now.toUtc().millisecondsSinceEpoch - savedAt;
    if (savedAt <= 0 || ageMs > freshWithin.inMilliseconds) return null; // not watched recently

    final title = ((rec['title'] as String?) ?? '').trim();
    final fireAt = _avoidQuietHours(now.toUtc().add(delay).millisecondsSinceEpoch);
    final body = title.isEmpty
        ? 'You still have ${_left(leftMs)}. Tap to keep watching.'
        : '"$title" — ${_left(leftMs)}. Tap to keep watching.';
    return CwReminder(
      title: 'Continue watching',
      body: body,
      data: {'type': 'post', 'id': postId},
      atEpochMs: fireAt,
    );
  }

  /// IST calendar day of [now], for the per-day cap.
  static String istDay(DateTime now) {
    final i = now.toUtc().add(istOffset);
    return '${i.year}-${i.month.toString().padLeft(2, '0')}-${i.day.toString().padLeft(2, '0')}';
  }

  // Push a fire time that lands in the 3:00–9:00 IST quiet window forward to 9:05 IST the same day.
  static int _avoidQuietHours(int fireUtcMs) {
    final ist = DateTime.fromMillisecondsSinceEpoch(fireUtcMs, isUtc: true).add(istOffset);
    if (ist.hour >= 3 && ist.hour < 9) {
      final targetIst = DateTime.utc(ist.year, ist.month, ist.day, 9, 5);
      return targetIst.subtract(istOffset).millisecondsSinceEpoch;
    }
    return fireUtcMs;
  }

  static String _left(int ms) {
    final totalMin = (ms / 60000).floor();
    if (totalMin >= 60) {
      final h = totalMin ~/ 60, m = totalMin % 60;
      return m > 0 ? '${h}h ${m}m left' : '${h}h left';
    }
    return '${totalMin < 1 ? 1 : totalMin} min left';
  }
}

/// Bridge to Android to schedule / cancel the reminder (MainActivity "app/notify": remind / cancelRemind).
/// Android only; silently does nothing elsewhere and never throws.
class ReminderNotify {
  static const _ch = MethodChannel('app/notify');
  static bool get _on => !kIsWeb && Platform.isAndroid;

  static Future<void> schedule(CwReminder r) async {
    if (!_on) return;
    try {
      await _ch.invokeMethod('remind', {
        'at': r.atEpochMs,
        'title': r.title,
        'body': r.body,
        'data': jsonEncode(r.data),
      });
    } catch (_) {}
  }

  static Future<void> cancel() async {
    if (!_on) return;
    try {
      await _ch.invokeMethod('cancelRemind');
    } catch (_) {}
  }
}
