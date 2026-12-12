import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:skykeep/screens/channels.dart';
import 'package:skykeep/screens/cloud.dart';
import 'package:skykeep/screens/explore.dart';
import 'package:skykeep/screens/feed.dart';
import 'package:skykeep/screens/home.dart';
import 'package:skykeep/screens/post.dart';
import 'package:skykeep/services/api.dart';
import 'package:skykeep/services/status.dart';
import 'package:skykeep/widgets/media.dart';

import 'fakes.dart';

final _posts = [
  {'id': 'p1', 'title': 'Sunrise over the hills', 'created_at': DateTime.now().subtract(const Duration(hours: 2)).toIso8601String(),
    'channels': {'id': 'c1', 'name': 'Nature Vibes', 'members_count': 245000}, 'post_items': [{'thumbnail_key': null, 'is_premium': false}]},
];

void main() {
  testWidgets('five tabs: Explore, Feed, Channels, Cloud, Premium; profile from the avatar', (t) async {
    await pumpApp(t, FakeApi(posts: _posts), const HomeShell());
    expect(find.byTooltip('Profile'), findsWidgets);
    for (final l in ['Explore', 'Feed', 'Channels', 'Cloud', 'Premium']) {
      expect(find.descendant(of: find.byKey(const Key('nav-bar')), matching: find.text(l)), findsOneWidget, reason: l);
    }
    await t.tap(find.descendant(of: find.byKey(const Key('nav-bar')), matching: find.text('Feed')));
    await t.pumpAndSettle();
    expect(find.text('For You'), findsOneWidget);
  });

  testWidgets('Explore (home): Flixvault layout, pills pinned in the bar, no cloud card or recent files', (t) async {
    final api = FakeApi(status: statusJson(quota: 16106127360, used: 1073741824), posts: _posts)
      ..recentFilesList = [{'id': 'f1', 'name': 'Vacation.jpg', 'mime': 'image/jpeg', 'size_bytes': 2400000,
        'created_at': DateTime.now().toIso8601String()}];
    await pumpApp(t, api, const ExploreScreen());
    // Owner: Cloud lives on its own tab only, not on home.
    expect(find.text('Upload files'), findsNothing);
    expect(find.text('Vacation.jpg'), findsNothing);
    expect(find.text('Recent files'), findsNothing);
    expect(find.textContaining('Your files'), findsNothing);
    expect(find.textContaining('Asha'), findsNothing); // no greeting, as in Flixvault
    expect(find.byTooltip('Search'), findsOneWidget);
    // The pills sit in the app bar, so they stay put while the grid scrolls.
    for (final c in ['All', 'Latest', 'Popular', 'Most watched']) {
      expect(find.descendant(of: find.byType(AppBar), matching: find.widgetWithText(ChoiceChip, c)), findsOneWidget, reason: c);
    }
    expect(find.widgetWithText(ChoiceChip, 'Tech'), findsNothing); // no more SkyKeep channel categories
    expect(find.text('Recommended for you'), findsOneWidget);
    expect(find.text('Sunrise over the hills'), findsOneWidget);
    expect(api.exploreTabs, ['all']);
    await t.tap(find.widgetWithText(ChoiceChip, 'Popular'));
    await t.pumpAndSettle();
    expect(api.exploreTabs.last, 'popular');
    expect(t.widget<ChoiceChip>(find.widgetWithText(ChoiceChip, 'Popular')).selected, isTrue);
    expect(find.text('Suggested channels'), findsNothing);
    expect(find.text('Sunrise over the hills'), findsOneWidget);
    // Back to All: kept alive, not loaded again.
    final calls = api.exploreTabs.length;
    await t.tap(find.widgetWithText(ChoiceChip, 'All'));
    await t.pumpAndSettle();
    expect(api.exploreTabs.length, calls);
  });

  testWidgets('Explore: swiping the grid changes the pill', (t) async {
    final api = FakeApi(status: statusJson(), posts: _posts);
    await pumpApp(t, api, const ExploreScreen());
    await t.fling(find.byType(TabBarView), const Offset(-300, 0), 1000);
    await t.pumpAndSettle();
    expect(t.widget<ChoiceChip>(find.widgetWithText(ChoiceChip, 'Latest')).selected, isTrue);
    expect(api.exploreTabs.last, 'latest');
  });

  testWidgets('Explore: tapping a poster opens the post', (t) async {
    await pumpApp(t, FakeApi(status: statusJson(), posts: _posts), const ExploreScreen());
    await t.tap(find.byType(PosterTile).first);
    await t.pumpAndSettle();
    expect(find.byType(PostScreen), findsOneWidget);
  });

  testWidgets('Explore as guest: same home, no cloud card', (t) async {
    await pumpApp(t, FakeApi(guest: true, status: statusJson(guest: true), posts: _posts), const ExploreScreen());
    expect(find.text('Get started'), findsNothing);
    expect(find.text('Recent files'), findsNothing);
    expect(find.text('Sunrise over the hills'), findsOneWidget);
  });

  testWidgets('Explore: empty state', (t) async {
    await pumpApp(t, FakeApi(status: statusJson(), posts: const []), const ExploreScreen());
    expect(find.text('Nothing here yet'), findsOneWidget);
  });

  testWidgets('Explore: error state with Retry', (t) async {
    await pumpApp(t, _FailingApi(status: statusJson()), const ExploreScreen());
    expect(find.text('Could not load videos.'), findsOneWidget);
    expect(find.text('Retry'), findsOneWidget);
  });

  testWidgets('Feed: Following shows joined channels', (t) async {
    await pumpApp(t, FakeApi(posts: _posts), const FeedScreen());
    await t.tap(find.text('Following'));
    await t.pumpAndSettle();
    expect(find.text('Nature Vibes'), findsOneWidget);
    expect(find.text('2 hours ago'), findsNothing); // upload time is no longer shown on posts
  });

  testWidgets('Feed: guest gets a log-in prompt on Following', (t) async {
    await pumpApp(t, FakeApi(guest: true, status: statusJson(guest: true), posts: _posts), const FeedScreen());
    await t.tap(find.text('Following'));
    await t.pumpAndSettle();
    expect(find.text('Log in to follow channels'), findsOneWidget);
  });

  testWidgets('Channels: Flixvault Discover list has Join buttons, no create button', (t) async {
    await pumpApp(t, FakeApi(channelsList: const [{'id': 'c1', 'name': 'Tech World', 'members_count': 245000, 'category': 'Technology', 'review_status': 'approved'}]),
        const ChannelsScreen());
    expect(find.text('Tech World'), findsWidgets);
    expect(find.text('245K members · Technology'), findsWidgets);
    expect(find.text('Join'), findsWidgets);
    expect(find.text('Create your channel'), findsNothing);
    expect(find.text('Discover'), findsOneWidget);
    expect(find.text('Joined'), findsOneWidget);
  });

  testWidgets('Cloud: storage ring with percentage', (t) async {
    await pumpApp(t, FakeApi(status: statusJson(quota: 16106127360, used: 1288490189)), const CloudScreen());
    expect(find.text('8%'), findsOneWidget);
    expect(find.text('Storage'), findsOneWidget);
  });

  test('timeAgo and compactCount', () {
    final now = DateTime(2026, 11, 12, 12);
    expect(timeAgo(now.subtract(const Duration(minutes: 5)), now: now), '5 min ago');
    expect(timeAgo(now.subtract(const Duration(hours: 1)), now: now), '1 hour ago');
    expect(timeAgo(now.subtract(const Duration(days: 3)), now: now), '3 days ago');
    expect(compactCount(950), '950');
    expect(compactCount(1200), '1.2K');
    expect(compactCount(245000), '245K');
    expect(compactCount(3400000), '3.4M');
  });
}

class _FailingApi extends FakeApi {
  _FailingApi({super.status});
  @override
  Future<List<Json>> fvExplore({String tab = 'all', int offset = 0, String? search}) async => throw Exception('offline');
}
