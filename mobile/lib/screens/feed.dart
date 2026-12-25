import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/api.dart';
import '../services/flixvault.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/media.dart';
import 'explore.dart' show openSearch;
import 'home.dart';
import 'login_sheet.dart';
import 'profile.dart' show ProfileButton;

/// Feed tab: Following (Flixvault channels the user follows) / For You (newest Flixvault videos the server lets them see).
class FeedScreen extends StatefulWidget {
  const FeedScreen({super.key});
  @override
  State<FeedScreen> createState() => _FeedScreenState();
}

class _FeedScreenState extends State<FeedScreen> {
  int _tab = 1; // For You first: works for guests too
  final _posts = <Json>[];
  bool _loading = true, _more = true, _error = false;
  final _scroll = ScrollController();

  // For You paging: rows the server has sent so far (blocked channels included), the next page's offset.
  int _offset = 0;

  // Counts reloads (tab change, pull to refresh, access change): an answer to an older one is dropped, so a slow
  // answer for the previous tab never lands in the new tab.
  int _gen = 0;

  /// A page can be all blocked channels: ask for the next one straight away, at most this many times in a row.
  static const _maxEmptyPages = 4;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      if (_scroll.position.pixels > _scroll.position.maxScrollExtent - 400) _load();
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => _reload());
  }

  String? _accessKey;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Login, ads / organic or Premium changed: the server shows different videos, so load again.
    final key = AppScope.of(context).accessKey;
    final previous = _accessKey;
    _accessKey = key;
    if (previous != null && previous != key) {
      WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted && _accessKey == key) _reload(); });
    }
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _reload() async {
    if (!mounted) return;
    _gen++;
    setState(() { _posts.clear(); _offset = 0; _more = true; _error = false; _loading = true; });
    await _load(force: true);
  }

  Future<void> _load({bool force = false}) async {
    if (!mounted || (!force && (_loading || !_more))) return;
    final gen = _gen;
    bool stale() => !mounted || gen != _gen;
    setState(() => _loading = true);
    try {
      final api = AppScope.read(context).api;
      final following = _tab == 0;
      for (var empty = 0; empty < _maxEmptyPages; empty++) {
        final List<Json> xs;
        var more = false;
        if (following) {
          xs = await api.fvFollowing();
        } else {
          final page = await api.fvExplorePage(tab: 'latest', offset: _offset);
          if (stale()) return;
          xs = page.rows;
          _offset += page.raw;
          more = page.raw >= fvPageSize;
        }
        if (stale()) return;
        final seen = {for (final p in _posts) p['id']};
        final fresh = xs.where((p) => !seen.contains(p['id'])).toList();
        setState(() { _posts.addAll(fresh); _more = more; });
        if (fresh.isNotEmpty || !more) break;
      }
    } catch (_) {
      if (!stale()) setState(() => _error = true);
    } finally {
      if (!stale()) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final guest = AppScope.of(context).api.isGuest;
    Widget body;
    if (_error && _posts.isEmpty) {
      body = ErrorRetry(onRetry: _reload);
    } else if (_loading && _posts.isEmpty) {
      body = LayoutBuilder(builder: (context, box) => CustomScrollView(slivers: [
        const SliverToBoxAdapter(child: SizedBox(height: 14)),
        PosterSkeletonRow(width: box.maxWidth, rows: 3),
      ]));
    } else if (_posts.isEmpty) {
      body = _tab == 1
          ? const EmptyState(icon: Icons.movie_outlined, title: 'No videos here yet', message: 'Check back later.')
          : guest
              ? EmptyState(icon: Icons.dynamic_feed_outlined, title: 'Log in to follow channels',
                  message: 'Join channels to get their new videos here.',
                  action: FilledButton(onPressed: () => requireMember(context, reason: 'Log in to follow channels').then((_) => _reload()),
                      child: const Text('Log in')))
              : EmptyState(icon: Icons.dynamic_feed_outlined, title: 'Your feed is empty',
                  message: 'Join channels to get their new videos here.',
                  action: FilledButton.icon(onPressed: () => HomeShell.of(context)?.go(HomeShellState.channelsTab),
                      icon: const Icon(Icons.hub_outlined), label: const Text('Discover channels')));
    } else {
      // Same poster grid as Explore, with the channel under each title.
      body = LayoutBuilder(builder: (context, box) => CustomScrollView(
        controller: _scroll,
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          const SliverToBoxAdapter(child: SizedBox(height: 14)),
          PosterSliverGrid(posts: _posts, width: box.maxWidth, showChannel: true),
          if (_more) PosterSkeletonRow(width: box.maxWidth),
          const SliverToBoxAdapter(child: SizedBox(height: 12)),
        ],
      ));
    }
    return Scaffold(
      appBar: AppBar(title: const Text('Feed'), actions: [
        IconButton(tooltip: 'Search', icon: const Icon(Icons.search_rounded), onPressed: () => openSearch(context)),
        const ProfileButton(),
      ]),
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
          child: PillTabs(labels: const ['Following', 'For You'], index: _tab, onChanged: (i) { if (i != _tab) { _tab = i; _reload(); } }),
        ),
        Expanded(child: RefreshIndicator(onRefresh: _reload, child: body)),
      ]),
    );
  }
}
