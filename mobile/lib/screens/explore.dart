import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/api.dart';
import '../services/flixvault.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/media.dart';
import 'channels.dart' show ChannelTile;
import 'profile.dart' show ProfileButton;

/// Home (first tab), laid out like Flixvault's Explore in SkyKeep's colours: logo bar with Search and the
/// profile avatar, the All · Latest · Popular · Most watched pills pinned under it, and one swipeable page
/// per pill with "Recommended for you" over the poster grid. Cloud storage lives on its own tab.
class ExploreScreen extends StatefulWidget {
  const ExploreScreen({super.key});
  @override
  State<ExploreScreen> createState() => _ExploreScreenState();
}

class _ExploreScreenState extends State<ExploreScreen> with SingleTickerProviderStateMixin {
  static final _tabs = fvExploreTabs.entries.toList();
  late final TabController _tc = TabController(length: _tabs.length, vsync: this)..addListener(_onTab);

  void _onTab() { if (mounted) setState(() {}); }

  @override
  void dispose() {
    _tc.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          title: const FittedBox(fit: BoxFit.scaleDown, child: Logo(size: 34, wordmark: true)),
          actions: [
            IconButton(tooltip: 'Search', icon: const Icon(Icons.search_rounded), onPressed: () => openSearch(context)),
            const ProfileButton(),
          ],
          bottom: PreferredSize(
            preferredSize: const Size.fromHeight(50),
            child: SizedBox(height: 50, child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
              children: [
                for (var i = 0; i < _tabs.length; i++)
                  Padding(padding: const EdgeInsets.only(right: 8), child: TabPill(
                    label: _tabs[i].value,
                    // "For you" (the default tab) wears a sparkle to read as the personalised, shuffled feed.
                    icon: _tabs[i].key == 'for_you' ? Icons.auto_awesome_rounded : null,
                    selected: _tc.index == i,
                    onSelected: () => _tc.animateTo(i),
                  )),
              ],
            )),
          ),
        ),
        body: TabBarView(
          controller: _tc,
          children: [for (final t in _tabs) _ExploreGrid(key: PageStorageKey('explore-${t.key}'), tab: t.key)],
        ),
      );
}

/// One pill's page: "Recommended for you" and the poster grid, loading more as you scroll. Kept alive, so
/// going back to a pill shows what was there.
class _ExploreGrid extends StatefulWidget {
  const _ExploreGrid({super.key, required this.tab});
  final String tab;
  @override
  State<_ExploreGrid> createState() => _ExploreGridState();
}

class _ExploreGridState extends State<_ExploreGrid> with AutomaticKeepAliveClientMixin {
  final _posts = <Json>[];
  bool _loading = true, _more = true, _error = false;
  String? _accessKey;

  // Paging: rows the server has sent so far (blocked channels included), the next page's offset.
  int _offset = 0;

  // Counts reloads (pull to refresh, access change): an answer to an older one is dropped. Each pill has its
  // own page and state, so pills cannot mix; this keeps a reload apart from a "load more" still on its way.
  int _gen = 0;

  /// A page can be all blocked channels: ask for the next one straight away, at most this many times in a row.
  static const _maxEmptyPages = 4;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _reload());
  }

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
      // Flixvault videos only; the server decides what this user may see (ads / organic). "For you" passes this
      // launch's seed, so the grid reshuffles on each cold start but stays consistent across this launch's pages.
      final app = AppScope.read(context);
      final api = app.api;
      final seed = widget.tab == 'for_you' ? app.forYouSeed : null;
      for (var empty = 0; empty < _maxEmptyPages; empty++) {
        final page = await api.fvExplorePage(tab: widget.tab, offset: _offset, seed: seed);
        if (stale()) return;
        final seen = {for (final p in _posts) p['id']};
        final fresh = page.rows.where((p) => !seen.contains(p['id'])).toList();
        // the offset and "more" count what the server sent, not what is left after blocked channels
        final more = page.raw >= fvPageSize;
        _offset += page.raw;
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
    super.build(context);
    final app = AppScope.of(context);
    return RefreshIndicator(
      onRefresh: () async { await app.refresh(); await _reload(); },
      child: NotificationListener<ScrollNotification>(
        onNotification: (n) {
          if (n.metrics.axis == Axis.vertical && n.metrics.pixels > n.metrics.maxScrollExtent - 400) _load();
          return false;
        },
        child: LayoutBuilder(builder: (context, box) {
          final List<Widget> grid;
          if (_error && _posts.isEmpty) {
            grid = [SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.fromLTRB(16, 48, 16, 24), child: Column(children: [
              const Icon(Icons.cloud_off_rounded, color: C.danger, size: 32),
              const SizedBox(height: 8),
              Text('Could not load videos.', style: TextStyle(color: context.sky.muted)),
              TextButton(onPressed: _reload, child: const Text('Retry')),
            ])))];
          } else if (_loading && _posts.isEmpty) {
            grid = [PosterSkeletonRow(width: box.maxWidth, rows: 3)];
          } else if (_posts.isEmpty) {
            grid = [SliverToBoxAdapter(child: Padding(padding: EdgeInsets.symmetric(vertical: 64, horizontal: 16), child: Column(children: [
              Icon(Icons.explore_outlined, size: 44, color: context.sky.link),
              SizedBox(height: 10),
              Text('Nothing here yet', style: TextStyle(fontWeight: FontWeight.w700, color: context.sky.text)),
              SizedBox(height: 2),
              Text('New videos from channels show up here.', textAlign: TextAlign.center, style: TextStyle(color: context.sky.muted)),
            ])))];
          } else {
            grid = [
              PosterSliverGrid(posts: _posts, width: box.maxWidth),
              if (_more) PosterSkeletonRow(width: box.maxWidth),
            ];
          }
          final forYou = widget.tab == 'for_you';
          return CustomScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: [
              SliverToBoxAdapter(child: SectionTitle(forYou ? 'Fresh picks for you' : 'Recommended for you',
                  padding: const EdgeInsets.fromLTRB(16, 15, 16, 16), trailing: forYou ? const _ShuffledChip() : null)),
              ...grid,
              const SliverToBoxAdapter(child: SizedBox(height: 12)),
            ],
          );
        }),
      ),
    );
  }
}

/// Explore's tab pills (For you · All · Latest · Popular · Most watched): solid brand blue when picked, tonal
/// otherwise. An optional [icon] sits before the label (the "For you" sparkle).
class TabPill extends StatelessWidget {
  const TabPill({super.key, required this.label, required this.selected, required this.onSelected, this.icon});
  final String label;
  final bool selected;
  final VoidCallback onSelected;
  final IconData? icon;
  @override
  Widget build(BuildContext context) => ChoiceChip(
        avatar: icon == null ? null : Icon(icon, size: 16, color: selected ? Colors.white : context.sky.link),
        label: Text(label),
        selected: selected,
        showCheckmark: false,
        onSelected: (_) => onSelected(),
        color: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? C.primary : context.sky.surface2),
        side: BorderSide.none,
        shape: const StadiumBorder(),
        padding: const EdgeInsets.symmetric(horizontal: 5),
        materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
        labelStyle: TextStyle(fontSize: 13, fontWeight: selected ? FontWeight.w700 : FontWeight.w500, color: selected ? Colors.white : context.sky.text),
      );
}

/// The little "Shuffled" chip beside the For-you heading: tells the user this grid reshuffles each time they open
/// the app. SkyKeep's soft-blue fill with the accent-blue label and shuffle glyph.
class _ShuffledChip extends StatelessWidget {
  const _ShuffledChip();
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: ShapeDecoration(color: context.sky.primarySoft, shape: StadiumBorder()),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.shuffle_rounded, size: 15, color: context.sky.link),
          SizedBox(width: 4),
          Text('Shuffled', style: TextStyle(color: context.sky.link, fontSize: 11.5, fontWeight: FontWeight.w600)),
        ]),
      );
}

/// Search Flixvault videos and channels (opened from Explore and Feed).
Future<void> openSearch(BuildContext context) async {
  final q = await showSearch<String?>(context: context, delegate: _Search());
  if (q == null || q.isEmpty || !context.mounted) return;
  AppScope.read(context).measurement.track('SearchUsed');
  await Navigator.push(context, MaterialPageRoute(builder: (_) => SearchResultsScreen(query: q)));
}

class SearchResultsScreen extends StatefulWidget {
  const SearchResultsScreen({super.key, required this.query});
  final String query;
  @override
  State<SearchResultsScreen> createState() => _SearchResultsScreenState();
}

class _SearchResultsScreenState extends State<SearchResultsScreen> {
  int _tab = 0; // Videos | Channels
  Future<List<Json>>? _videos, _channels;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final api = AppScope.read(context).api;
    _videos ??= api.fvExplore(search: widget.query);
    _channels ??= api.fvChannels(search: widget.query);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text('“${widget.query}”', overflow: TextOverflow.ellipsis)),
        body: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: PillTabs(labels: const ['Videos', 'Channels'], index: _tab, onChanged: (i) => setState(() => _tab = i)),
          ),
          Expanded(child: FutureBuilder<List<Json>>(
            key: ValueKey(_tab),
            future: _tab == 0 ? _videos : _channels,
            builder: (_, s) {
              if (s.hasError) return const EmptyState(icon: Icons.cloud_off, title: 'Search failed');
              if (!s.hasData) {
                return _tab == 1 ? const SkeletonList(count: 8, tiles: true)
                    : LayoutBuilder(builder: (context, box) => CustomScrollView(slivers: [
                        const SliverToBoxAdapter(child: SizedBox(height: 8)),
                        PosterSkeletonRow(width: box.maxWidth, rows: 3),
                      ]));
              }
              if (s.data!.isEmpty) {
                return EmptyState(icon: Icons.search_off_rounded, title: _tab == 0 ? 'No matching videos' : 'No matching channels',
                    message: 'Try a different word.');
              }
              final rows = s.data!;
              if (_tab == 0) {
                return LayoutBuilder(builder: (context, box) => CustomScrollView(slivers: [
                  const SliverToBoxAdapter(child: SizedBox(height: 8)),
                  PosterSliverGrid(posts: rows, width: box.maxWidth),
                ]));
              }
              return ListView.separated(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
                itemCount: rows.length,
                separatorBuilder: (_, _) => const SizedBox(height: 10),
                itemBuilder: (_, i) => ChannelTile(channel: rows[i]),
              );
            },
          )),
        ]),
      );
}

class _Search extends SearchDelegate<String?> {
  _Search() : super(searchFieldLabel: 'Search videos and channels');
  @override
  List<Widget> buildActions(BuildContext context) => [IconButton(tooltip: 'Clear', icon: const Icon(Icons.clear), onPressed: () => query = '')];
  @override
  Widget buildLeading(BuildContext context) => BackButton(onPressed: () => close(context, null));
  @override
  Widget buildResults(BuildContext context) {
    WidgetsBinding.instance.addPostFrameCallback((_) => close(context, query.trim()));
    return const SizedBox();
  }
  @override
  Widget buildSuggestions(BuildContext context) => const SizedBox();
}
