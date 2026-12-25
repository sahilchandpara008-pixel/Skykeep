// Phone-size screenshots of the main screens with real fonts and sample pictures, for design review.
// Off unless asked for:
//   SKYKEEP_SHOTS=<out dir> SKYKEEP_SHOT_IMAGES=<dir with p0..p7.png, a0..a7.png> flutter test test/screenshots_test.dart
// Set SKYKEEP_DARK=1 to capture the system dark theme.
// (CI never sets these, so the test is skipped there.)
import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:skykeep/screens/channels.dart';
import 'package:skykeep/screens/explore.dart';
import 'package:skykeep/screens/home.dart';
import 'package:skykeep/screens/post.dart';
import 'package:skykeep/screens/premium.dart';
import 'package:skykeep/screens/profile.dart';
import 'package:skykeep/services/api.dart';
import 'package:skykeep/services/flixvault.dart';
import 'package:skykeep/widgets/common.dart';
import 'package:skykeep/widgets/media.dart';

import 'fakes.dart';

final _out = Platform.environment['SKYKEEP_SHOTS'];
final _images = Platform.environment['SKYKEEP_SHOT_IMAGES'] ?? '';

const _titles = ['Weekend in the hills', 'Night market food walk', 'The last ferry home', 'Monsoon diaries: Goa',
  'Desert camp under the stars', 'Old Delhi in a day', 'Kerala backwaters by houseboat', 'Snow trek to Kedarkantha',
  'Sunrise over the ghats', 'Backstreets of Jaipur', 'Tea gardens of Munnar', 'A night train to nowhere',
  'Coastal road to Gokarna', 'Markets of old Ahmedabad', 'A Himalayan homestay', 'Rann of Kutch at dusk',
  'Riverside mornings in Varanasi', 'Waterfalls of Meghalaya'];
const _channels = ['Travel Diaries', 'Street Food India', 'Slow Journeys', 'Nature Vibes'];

Json _fv(int i, {String? channelId, int? channelIndex}) {
  final c = channelIndex ?? i % _channels.length;
  return fvPostRow({
    'id': 'p$i', 'channel_id': channelId ?? 'c$c', 'title': _titles[i % _titles.length],
    'caption': 'Three friends, one old car and the long road north. Filmed over four days with a single camera and a lot of tea.',
    'published_at': '2026-11-20T10:00:00Z',
    'channel': {'id': channelId ?? 'c$c', 'name': _channels[c], 'icon_url': 'https://img.example/a$c.png'},
    'items': [
      {'id': 'i$i', 'kind': 'video', 'is_premium': i % 3 == 1, 'thumb_url': 'https://img.example/p${i % 8}.png',
        'duration_s': 95 + (i % 9) * 311, 'position': 0, 'playable': true, 'has_preview': true},
    ],
  });
}

final _posts = [for (var i = 0; i < 12; i++) _fv(i)];
final _channelRows = [
  for (var c = 0; c < 4; c++)
    fvChannelRow({'id': 'c$c', 'name': _channels[c], 'members_count': [245000, 18400, 3200, 960][c],
      'category': ['Travel', 'Food', 'Travel', 'Nature'][c], 'icon_url': 'https://img.example/a$c.png'}),
];

class _ShotApi extends FakeApi {
  _ShotApi({super.status, super.guest}) : super(posts: _posts, channelsList: _channelRows);
  @override
  Future<List<Json>> fvExplore({String tab = 'all', int offset = 0, String? search, int? seed}) async {
    if (offset > 0) return const [];
    final list = [for (var i = 0; i < 18; i++) _fv(i + 20, channelIndex: 1 + i % 3)];
    // Reshuffle the For-you grid per seed, as fv_explore does, so a second render shows a different order.
    if (tab == 'for_you' && seed != null) {
      list.sort((a, b) => '${a['id']}:$seed'.hashCode.compareTo('${b['id']}:$seed'.hashCode));
    }
    return list;
  }
}

Future<void> _loadFonts() async {
  final dir = '${Platform.environment['FLUTTER_ROOT']}/bin/cache/artifacts/material_fonts';
  final roboto = FontLoader('Roboto');
  for (final w in ['Regular', 'Medium', 'Bold', 'Black', 'Light']) {
    roboto.addFont(File('$dir/Roboto-$w.ttf').readAsBytes().then((b) => ByteData.view(b.buffer)));
  }
  await roboto.load();
  final icons = FontLoader('MaterialIcons')..addFont(File('$dir/MaterialIcons-Regular.otf').readAsBytes().then((b) => ByteData.view(b.buffer)));
  await icons.load();
}

Future<void> _shoot(WidgetTester t, String name) async {
  // Let network pictures decode (real async), then settle.
  for (var i = 0; i < 4; i++) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 150)));
    await t.pump(const Duration(milliseconds: 100));
  }
  await t.pumpAndSettle();
  final app = find.byType(MaterialApp).evaluate().single;
  final bytes = await t.runAsync(() async {
    final img = await captureImage(app);
    return (await img.toByteData(format: ui.ImageByteFormat.png))!.buffer.asUint8List();
  });
  File('$_out/$name.png')
    ..createSync(recursive: true)
    ..writeAsBytesSync(bytes!);
}

Future<void> _pump(WidgetTester t, FakeApi api, Widget home, {double width = 390, double height = 844, bool pushed = false, int? forYouSeed}) async {
  if (Platform.environment['SKYKEEP_DARK'] == '1') {
    t.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    addTearDown(t.platformDispatcher.clearPlatformBrightnessTestValue);
  }
  HttpOverrides.global = _Images(_images);
  await pumpApp(t, api, pushed ? _Pushed(home) : home, width: width, height: height, forYouSeed: forYouSeed);
}

/// Opens [page] on top of an empty first page, so it has its back arrow as in the app.
class _Pushed extends StatefulWidget {
  const _Pushed(this.page);
  final Widget page;
  @override
  State<_Pushed> createState() => _PushedState();
}

class _PushedState extends State<_Pushed> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) =>
        Navigator.push(context, PageRouteBuilder<void>(pageBuilder: (_, _, _) => widget.page)));
  }

  @override
  Widget build(BuildContext context) => const Scaffold();
}

void main() {
  final skip = _out == null;
  setUpAll(() async { if (!skip) await _loadFonts(); });

  testWidgets('home', (t) async {
    await _pump(t, _ShotApi(status: statusJson(quota: 16106127360, used: 3221225472)), const HomeShell());
    await _shoot(t, 'home_top');
    await t.drag(find.byType(CustomScrollView).first, const Offset(0, -420));
    await _shoot(t, 'home_grid');
  }, skip: skip);

  // The whole home page in one picture: a phone-width window tall enough for every poster.
  testWidgets('home full', (t) async {
    await _pump(t, _ShotApi(status: statusJson(quota: 16106127360, used: 3221225472)), const HomeShell(), height: 1660);
    await _shoot(t, 'home_full');
  }, skip: skip);

  // The default Explore page on the "For you" tab, and the same page with a different launch seed (reshuffled).
  testWidgets('for you', (t) async {
    await _pump(t, _ShotApi(status: statusJson(quota: 16106127360, used: 3221225472)), const ExploreScreen(), forYouSeed: 11);
    await _shoot(t, 'foryou_app');
  }, skip: skip);

  testWidgets('for you reshuffled', (t) async {
    await _pump(t, _ShotApi(status: statusJson(quota: 16106127360, used: 3221225472)), const ExploreScreen(), forYouSeed: 99);
    await _shoot(t, 'foryou_app_2');
  }, skip: skip);

  testWidgets('feed', (t) async {
    await _pump(t, _ShotApi(status: statusJson()), const HomeShell(initialTab: 1));
    await _shoot(t, 'feed');
  }, skip: skip);

  testWidgets('cloud', (t) async {
    await _pump(t, _ShotApi(status: statusJson(quota: 16106127360, used: 3221225472)), const HomeShell(initialTab: 3));
    await _shoot(t, 'cloud');
  }, skip: skip);

  testWidgets('channels', (t) async {
    final api = _ShotApi(status: statusJson())..followed.add('c1');
    await _pump(t, api, const HomeShell(initialTab: 2));
    await _shoot(t, 'channels');
  }, skip: skip);

  testWidgets('channel', (t) async {
    final api = _ShotApi(status: statusJson())
      ..channelPageValue = (channel: _channelRows[0]..['description'] = 'Road trips, small towns and the people we meet on the way. New videos every Friday.',
          posts: [for (var i = 0; i < 5; i++) _fv(i, channelIndex: 0)], folders: [{'id': 'f1', 'name': 'Season 1'}, {'id': 'f2', 'name': 'Season 2'}]);
    await _pump(t, api, const ChannelPage(channelId: 'c0'), pushed: true);
    await _shoot(t, 'channel');
  }, skip: skip);

  testWidgets('post', (t) async {
    final api = _ShotApi(status: statusJson())
      ..postValue = _fv(1, channelIndex: 0)
      ..channelPageValue = (channel: _channelRows[0], posts: [for (var i = 2; i < 6; i++) _fv(i, channelIndex: 0)], folders: const <Json>[]);
    await _pump(t, api, const PostScreen(postId: 'p1'), pushed: true);
    await _shoot(t, 'post_top');
    await t.drag(find.byType(CustomScrollView), const Offset(0, -420));
    await _shoot(t, 'post');
  }, skip: skip);

  testWidgets('profile', (t) async {
    await _pump(t, _ShotApi(status: statusJson(hasPlan: true, premium: true, quota: 2199023255552, used: 48318382080)), const ProfileScreen(), pushed: true);
    await _shoot(t, 'profile');
  }, skip: skip);

  testWidgets('profile guest', (t) async {
    await _pump(t, _ShotApi(guest: true, status: statusJson(guest: true)), const ProfileScreen(), pushed: true);
    await _shoot(t, 'profile_guest');
  }, skip: skip);

  testWidgets('settings', (t) async {
    await _pump(t, _ShotApi(status: statusJson()), const SettingsScreen(), pushed: true);
    await _shoot(t, 'settings');
  }, skip: skip);

  testWidgets('premium', (t) async {
    final api = _ShotApi(status: statusJson())
      ..recommendedPlanId = planYearly
      ..plansList = [
        {'id': 'w', 'name': 'Weekly', 'price_inr': 49, 'duration_days': 7, 'perks': ['2 TB cloud storage', 'Full premium videos', 'Downloads']},
        {'id': planMonthly, 'name': 'Monthly', 'price_inr': 149, 'duration_days': 30},
        {'id': planYearly, 'name': 'Yearly', 'price_inr': 799, 'duration_days': 365},
      ];
    await _pump(t, api, const PremiumScreen());
    await _shoot(t, 'premium');
  }, skip: skip);

  testWidgets('premium badge close-up', (t) async {
    await _pump(t, _ShotApi(status: statusJson()), Scaffold(body: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Row(children: [PremiumBadge(), SizedBox(width: 16), PremiumBadge(compact: true)]),
        const SizedBox(height: 16),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 120, height: 230, child: PosterTile(post: _fv(1))),
          const SizedBox(width: 12),
          Expanded(child: SizedBox(height: 200, child: ClipRRect(borderRadius: BorderRadius.circular(12),
              child: MediaThumb(keyName: 'https://img.example/p4.png', premium: true)))),
        ]),
      ]),
    )), width: 390, height: 300);
    await _shoot(t, 'premium_badge');
  }, skip: skip);
}

/// Serves `https://img.example/<name>.png` from the sample-pictures folder.
class _Images extends HttpOverrides {
  _Images(this.dir);
  final String dir;
  @override
  HttpClient createHttpClient(SecurityContext? context) => _Client(dir);
}

class _Client implements HttpClient {
  _Client(this.dir);
  final String dir;
  @override
  bool autoUncompress = true;
  @override
  Future<HttpClientRequest> getUrl(Uri url) async => _Request(File('$dir${url.path}'));
  @override
  Future<HttpClientRequest> openUrl(String method, Uri url) async => _Request(File('$dir${url.path}'));
  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _Request implements HttpClientRequest {
  _Request(this.file);
  final File file;
  @override
  final HttpHeaders headers = _Headers();
  @override
  Future<HttpClientResponse> close() async => _Response(file.existsSync() ? file.readAsBytesSync() : const <int>[]);
  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _Headers implements HttpHeaders {
  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _Response extends Stream<List<int>> implements HttpClientResponse {
  _Response(this.bytes);
  final List<int> bytes;
  @override
  int get statusCode => bytes.isEmpty ? 404 : 200;
  @override
  int get contentLength => bytes.length;
  @override
  HttpClientResponseCompressionState get compressionState => HttpClientResponseCompressionState.notCompressed;
  @override
  StreamSubscription<List<int>> listen(void Function(List<int>)? onData, {Function? onError, void Function()? onDone, bool? cancelOnError}) =>
      Stream<List<int>>.value(bytes).listen(onData, onError: onError, onDone: onDone, cancelOnError: cancelOnError);
  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}
