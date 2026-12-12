import 'dart:convert';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../config.dart';

/// `upi://pay?pa=..&pn=..&tr=..&am=..&cu=INR&tn=SkyKeep%20<ref>`
String buildUpiUri({required String upiId, required String payee, required String reference, required num amountInr}) {
  final enc = Uri.encodeComponent;
  return 'upi://pay?pa=${enc(upiId)}&pn=${enc(payee)}&tr=${enc(reference)}'
      '&am=${amountInr.toStringAsFixed(2)}&cu=INR&tn=${enc('${Config.appName} $reference')}';
}

enum UpiOutcome { success, failure, submitted, noResponse, unknown }

class UpiResult {
  const UpiResult(this.outcome, {this.txnId, this.txnRef, this.raw});
  final UpiOutcome outcome;
  final String? txnId, txnRef, raw;
}

/// Parses the UPI app response (keys are case-insensitive). Only a hint for the UI —
/// the server re-parses the raw string and decides.
UpiResult parseUpiResult(String? raw) {
  if (raw == null || raw.trim().isEmpty) return const UpiResult(UpiOutcome.noResponse);
  final map = <String, String>{};
  for (final part in raw.split(RegExp(r'[&?]'))) {
    final i = part.indexOf('=');
    if (i <= 0) continue;
    final v = part.substring(i + 1).trim().replaceAll('+', ' ');
    String decoded;
    try { decoded = Uri.decodeComponent(v); } catch (_) { decoded = v; } // malformed %-escapes must not crash
    map[part.substring(0, i).trim().toLowerCase()] = decoded;
  }
  final status = (map['status'] ?? '').toUpperCase();
  final outcome = switch (status) {
    'SUCCESS' => UpiOutcome.success,
    'FAILURE' || 'FAILED' => UpiOutcome.failure,
    'SUBMITTED' || 'PENDING' => UpiOutcome.submitted,
    'NO_RESPONSE' => UpiOutcome.noResponse,
    _ => UpiOutcome.unknown,
  };
  return UpiResult(outcome, txnId: map['txnid'] ?? map['approvalrefno'], txnRef: map['txnref'], raw: raw);
}

/// What the native side returned.
class UpiLaunch {
  const UpiLaunch({this.response, this.noApp = false, this.cancelled = false});
  final String? response;
  final bool noApp, cancelled;
}

/// Kotlin MethodChannel 'app/upi' (Intent.createChooser + startActivityForResult).
class UpiLauncher {
  const UpiLauncher();
  static const _ch = MethodChannel('app/upi');

  /// Opens the UPI app. [orderId] is saved on the phone (native SharedPreferences) before the UPI app opens and
  /// the UPI app's answer is saved the moment it arrives, so neither is lost if Android kills SkyKeep meanwhile
  /// (see [interrupted]).
  Future<UpiLaunch> pay(String uri, {String? orderId}) async {
    final r = Map<String, dynamic>.from(await _ch.invokeMethod<Map>('pay', {'uri': uri, 'order_id': ?orderId}) ?? const {});
    return UpiLaunch(response: r['response'] as String?, noApp: r['no_app'] == true, cancelled: r['cancelled'] == true);
  }

  /// A payment Android interrupted: the order whose UPI app was open when SkyKeep was closed ([launched], no
  /// answer yet) and the saved answers {order id: raw} that never reached Dart. Empty off Android / in tests.
  Future<({String? launched, Map<String, String> answers})> interrupted() async {
    try {
      final r = Map<String, dynamic>.from(await _ch.invokeMethod<Map>('interrupted') ?? const {});
      final answers = <String, String>{};
      final raw = r['answers'];
      if (raw is String && raw.isNotEmpty) {
        (jsonDecode(raw) as Map).forEach((k, v) => answers['$k'] = v is Map ? '${v['raw'] ?? 'Status=NO_RESPONSE'}' : '$v');
      }
      return (launched: r['launched'] as String?, answers: answers);
    } catch (_) {
      return (launched: null, answers: const <String, String>{});
    }
  }

  /// Forget the saved answer (and the "UPI app open" mark) of [orderId] once Dart has it.
  Future<void> clear(String orderId) async {
    try {
      await _ch.invokeMethod<void>('clear', {'order_id': orderId});
    } catch (_) {}
  }

  /// PNG QR code of the same upi:// URI (generated natively with ZXing). Null if it could not be made.
  Future<List<int>?> qr(String uri, {int size = 600}) async {
    try {
      return await _ch.invokeMethod<List<int>>('qr', {'uri': uri, 'size': size});
    } on PlatformException {
      return null;
    } on MissingPluginException {
      return null;
    }
  }
}

/// Result strings saved locally FIRST, then reported; retried with backoff until the server answers.
class PendingPaymentsQueue {
  PendingPaymentsQueue(this._prefs, {DateTime Function()? now}) : _now = now ?? DateTime.now;
  final SharedPreferences _prefs;
  final DateTime Function() _now;
  static const _key = 'pending_payments';

  List<Map<String, dynamic>> get items =>
      (jsonDecode(_prefs.getString(_key) ?? '[]') as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();

  Future<void> _save(List<Map<String, dynamic>> xs) => _prefs.setString(_key, jsonEncode(xs));

  // Changes to the saved list run one after another, and flushes run one at a time, so a flush that is waiting
  // for the server can never write an old copy of the list over an item added meanwhile.
  Future<void> _tail = Future.value();
  Future<T> _exclusive<T>(Future<T> Function() f) {
    final r = _tail.then((_) => f());
    _tail = r.then((_) {}, onError: (Object _) {});
    return r;
  }

  Future<void> _flushTail = Future.value();

  Future<void> add(String orderId, String raw) => _exclusive(() async {
        final xs = items..removeWhere((e) => e['order_id'] == orderId);
        xs.add({'order_id': orderId, 'raw': raw, 'attempts': 0, 'next_at': _now().millisecondsSinceEpoch});
        await _save(xs);
      });

  /// Sends due items. Returns the server statuses by order id. Failures back off: 2^n s, max 1 h.
  /// The server is asked outside the list's lock (an [add] never waits for the network); the list is read again
  /// when the answers are saved, so items added or replaced meanwhile stay.
  Future<Map<String, String>> flush(Future<String> Function(String orderId, String raw) report) {
    final r = _flushTail.then((_) => _flush(report));
    _flushTail = r.then((_) {}, onError: (Object _) {});
    return r;
  }

  Future<Map<String, String>> _flush(Future<String> Function(String orderId, String raw) report) async {
    final out = <String, String>{};
    final now = _now().millisecondsSinceEpoch;
    final sent = <Map<String, dynamic>>[], failed = <Map<String, dynamic>>[];
    for (final e in items) {
      if ((e['next_at'] as int) > now) continue;
      try {
        out[e['order_id'] as String] = await report(e['order_id'] as String, e['raw'] as String);
        sent.add(e);
      } catch (_) {
        failed.add(e);
      }
    }
    if (sent.isEmpty && failed.isEmpty) return out;
    bool same(Map<String, dynamic> a, Map<String, dynamic> b) => a['order_id'] == b['order_id'] && a['raw'] == b['raw'];
    await _exclusive(() async {
      final keep = <Map<String, dynamic>>[];
      for (final e in items) {
        if (sent.any((x) => same(x, e))) continue; // the server has it
        if (failed.any((x) => same(x, e))) {
          final n = (e['attempts'] as int) + 1;
          keep.add({...e, 'attempts': n, 'next_at': now + min(3600, pow(2, n).toInt()) * 1000});
        } else {
          keep.add(e); // not due yet, or added / replaced while the server was being asked
        }
      }
      await _save(keep);
    });
    return out;
  }
}
