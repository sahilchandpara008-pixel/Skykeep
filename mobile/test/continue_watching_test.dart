import 'package:flutter_test/flutter_test.dart';
import 'package:skykeep/services/continue_watching.dart';

// IST is UTC+5:30. Pick a base UTC time that is comfortably outside the 3–9 IST quiet window after +30 min:
// 12:00 UTC == 17:30 IST, so a +30 min reminder lands at 18:00 IST (allowed).
DateTime baseNow() => DateTime.utc(2026, 12, 22, 12, 0);

Map<String, dynamic> rec({
  String post = 'post-1',
  String title = 'Big Buck',
  int pos = 120000, // 2 min in
  int dur = 600000, // 10 min long
  String uid = 'u1',
  int? at,
}) =>
    {'post': post, 'title': title, 'thumb': 't', 'pos': pos, 'dur': dur, 'uid': uid, 'at': at};

void main() {
  group('ContinueWatching.reminderFor', () {
    test('builds a reminder for a part-watched video', () {
      final now = baseNow();
      final r = ContinueWatching.reminderFor(
        rec(at: now.millisecondsSinceEpoch),
        now: now,
        uid: 'u1',
        sentToday: 0,
      );
      expect(r, isNotNull);
      expect(r!.title, 'Continue watching');
      expect(r.body, contains('Big Buck'));
      expect(r.body, contains('8 min left')); // 10 - 2 = 8
      expect(r.data['type'], 'post');
      expect(r.data['id'], 'post-1');
      // fires ~30 min later
      final fire = DateTime.fromMillisecondsSinceEpoch(r.atEpochMs, isUtc: true);
      expect(fire.difference(now).inMinutes, 30);
    });

    test('no reminder when the video is basically finished', () {
      final now = baseNow();
      final r = ContinueWatching.reminderFor(
        rec(pos: 599000, dur: 600000, at: now.millisecondsSinceEpoch), // 1s left
        now: now, uid: 'u1', sentToday: 0,
      );
      expect(r, isNull);
    });

    test('no reminder when barely started', () {
      final now = baseNow();
      final r = ContinueWatching.reminderFor(
        rec(pos: 3000, at: now.millisecondsSinceEpoch), // 3s in
        now: now, uid: 'u1', sentToday: 0,
      );
      expect(r, isNull);
    });

    test('no reminder for a different account', () {
      final now = baseNow();
      final r = ContinueWatching.reminderFor(
        rec(uid: 'someone-else', at: now.millisecondsSinceEpoch),
        now: now, uid: 'u1', sentToday: 0,
      );
      expect(r, isNull);
    });

    test('guest record matches a guest (no uid)', () {
      final now = baseNow();
      final r = ContinueWatching.reminderFor(
        rec(uid: '', at: now.millisecondsSinceEpoch),
        now: now, uid: null, sentToday: 0,
      );
      expect(r, isNotNull);
    });

    test('daily cap stops further reminders', () {
      final now = baseNow();
      final r = ContinueWatching.reminderFor(
        rec(at: now.millisecondsSinceEpoch),
        now: now, uid: 'u1', sentToday: 2,
      );
      expect(r, isNull);
    });

    test('stale record (watched long ago) is ignored', () {
      final now = baseNow();
      final old = now.subtract(const Duration(hours: 5)).millisecondsSinceEpoch;
      final r = ContinueWatching.reminderFor(
        rec(at: old),
        now: now, uid: 'u1', sentToday: 0,
      );
      expect(r, isNull);
    });

    test('a fire time inside quiet hours is pushed to 9:05 IST', () {
      // 22:00 UTC == 03:30 IST. +30 min => 04:00 IST, inside 3–9 quiet window.
      final now = DateTime.utc(2026, 12, 22, 22, 0);
      final r = ContinueWatching.reminderFor(
        rec(at: now.millisecondsSinceEpoch),
        now: now, uid: 'u1', sentToday: 0,
      );
      expect(r, isNotNull);
      final fireIst = DateTime.fromMillisecondsSinceEpoch(r!.atEpochMs, isUtc: true)
          .add(ContinueWatching.istOffset);
      expect(fireIst.hour, 9);
      expect(fireIst.minute, 5);
    });

    test('no reminder for a non-ads (organic) user', () {
      final now = baseNow();
      final r = ContinueWatching.reminderFor(
        rec(at: now.millisecondsSinceEpoch),
        now: now, uid: 'u1', sentToday: 0, adsUser: false,
      );
      expect(r, isNull);
    });

    test('empty post id yields nothing', () {
      final now = baseNow();
      final r = ContinueWatching.reminderFor(
        rec(post: '', at: now.millisecondsSinceEpoch),
        now: now, uid: 'u1', sentToday: 0,
      );
      expect(r, isNull);
    });
  });
}
