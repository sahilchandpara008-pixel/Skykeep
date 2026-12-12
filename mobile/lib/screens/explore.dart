import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/api.dart';
import '../services/flixvault.dart';
import '../services/status.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/media.dart';
import 'channels.dart' show ChannelTile;
import 'home.dart';
import 'login_sheet.dart';
import 'profile.dart' show ProfileButton;

class ExploreScreen extends StatefulWidget {
  const ExploreScreen({super.key});
  @override
  State<ExploreScreen> createState() => _ExploreScreenState();
}

class _ExploreScreenState extends State<ExploreScreen> {
  final _posts = <Json>[];
  List<Json> _files = const [];
  String _tab = 'all';
  bool _loading = true, _more = true, _error = false;
  final _scroll = ScrollController();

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
    final api = AppScope.read(context).api;
    setState(() { _posts.clear(); _more = true; _error = false; _loading = true; });
    try {
      _files = await api.recentFiles();
    } catch (_) {}
    await _load(force: true);
  }

  Future<void> _load({bool force = false}) async {
    if (!mounted || (!force && (_loading || !_more))) return;
    setState(() => _loading = true);
    try {
      // Flixvault videos only; the server decides what this user may see (ads / organic).
      final xs = await AppScope.read(context).api.fvExplore(tab: _tab, offset: _posts.length);
      if (!mounted) return;
      final seen = {for (final p in _posts) p['id']};
      setState(() { _posts.addAll(xs.where((p) => !seen.contains(p['id']))); _more = xs.length >= fvPageSize; });
    } catch (_) {
      if (mounted) setState(() => _error = true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _pickTab(String t) async {
    if (t == _tab) return;
    _tab = t;
    await _reload();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final s = app.status;
    final guest = app.api.isGuest;
    final name = (s.displayName ?? app.api.user?.email?.split('@').first ?? '').trim();
    final greeting = switch (DateTime.now().hour) { < 12 => 'Good morning', < 17 => 'Good afternoon', _ => 'Good evening' };

    final header = <Widget>[
      Text(guest || name.isEmpty ? greeting : '$greeting, $name',
          style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: C.text, letterSpacing: -.4)),
      const SizedBox(height: 4),
      const Text('Your files and videos, in one place.', style: TextStyle(color: C.muted)),
      const SizedBox(height: 16),
      _CloudSummary(status: s, guest: guest),
      if (_files.isNotEmpty) ...[
        SectionHeader('Recent files', onSeeAll: () => HomeShell.of(context)?.go(HomeShellState.cloudTab)),
        Card(child: Column(children: [for (final f in _files) _RecentFile(file: f)])),
      ],
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Logo(size: 30, wordmark: true),
        actions: [
          IconButton(tooltip: 'Search', icon: const Icon(Icons.search_rounded), onPressed: () => openSearch(context)),
          const ProfileButton(),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async { await app.refresh(); await _reload(); },
        child: LayoutBuilder(builder: (context, box) {
          final List<Widget> grid;
          if (_error && _posts.isEmpty) {
            grid = [SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.fromLTRB(16, 24, 16, 24), child: Column(children: [
              const Icon(Icons.cloud_off_rounded, color: C.danger, size: 32),
              const SizedBox(height: 8),
              const Text('Could not load videos.', style: TextStyle(color: C.muted)),
              TextButton(onPressed: _reload, child: const Text('Retry')),
            ])))];
          } else if (_loading && _posts.isEmpty) {
            grid = [PosterSkeletonRow(width: box.maxWidth, rows: 2)];
          } else if (_posts.isEmpty) {
            grid = const [SliverToBoxAdapter(child: Padding(padding: EdgeInsets.symmetric(vertical: 32), child: Column(children: [
              Icon(Icons.explore_outlined, size: 44, color: C.primary),
              SizedBox(height: 10),
              Text('No videos here yet', style: TextStyle(fontWeight: FontWeight.w700, color: C.text)),
              SizedBox(height: 2),
              Text('New videos from channels show up here.', style: TextStyle(color: C.muted)),
            ])))];
          } else {
            grid = [
              PosterSliverGrid(posts: _posts, width: box.maxWidth),
              if (_more) PosterSkeletonRow(width: box.maxWidth),
            ];
          }
          return CustomScrollView(
            controller: _scroll,
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: [
              SliverPadding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 0), sliver: SliverList.list(children: header)),
              const SliverToBoxAdapter(child: SectionTitle('Recommended for you')),
              SliverToBoxAdapter(child: SizedBox(height: 38, child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  for (final t in fvExploreTabs.entries)
                    Padding(padding: const EdgeInsets.only(right: 8), child: TabPill(
                      label: t.value,
                      selected: t.key == _tab,
                      onSelected: () => _pickTab(t.key),
                    )),
                ],
              ))),
              const SliverToBoxAdapter(child: SizedBox(height: 14)),
              ...grid,
              const SliverToBoxAdapter(child: SizedBox(height: 12)),
            ],
          );
        }),
      ),
    );
  }
}

/// Explore's tab pills (All · Latest · Popular · Most watched): solid brand blue when picked, outlined otherwise.
class TabPill extends StatelessWidget {
  const TabPill({super.key, required this.label, required this.selected, required this.onSelected});
  final String label;
  final bool selected;
  final VoidCallback onSelected;
  @override
  Widget build(BuildContext context) => ChoiceChip(
        label: Text(label),
        selected: selected,
        showCheckmark: false,
        onSelected: (_) => onSelected(),
        color: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? C.primary : C.surface),
        side: BorderSide(color: selected ? C.primary : C.border),
        shape: const StadiumBorder(),
        padding: const EdgeInsets.symmetric(horizontal: 10),
        materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
        labelStyle: TextStyle(fontSize: 14, fontWeight: selected ? FontWeight.w700 : FontWeight.w500, color: selected ? Colors.white : C.text),
      );
}

/// Hero card: cloud usage + upload / log-in call to action.
class _CloudSummary extends StatelessWidget {
  const _CloudSummary({required this.status, required this.guest});
  final AppStatus status;
  final bool guest;
  @override
  Widget build(BuildContext context) {
    final hasCloud = !guest && status.quotaBytes > 0;
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(gradient: C.heroGradient, borderRadius: BorderRadius.circular(16), border: Border.all(color: C.border)),
      child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Your files.\nAlways with you.', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: C.text, height: 1.25)),
          const SizedBox(height: 6),
          Text(hasCloud ? '${formatBytes(status.usedBytes)} of ${formatBytes(status.quotaBytes)} used'
              : 'Store, sync and access your photos, videos and files from anywhere.',
              style: const TextStyle(color: C.muted, fontSize: 13)),
          if (hasCloud) ...[
            const SizedBox(height: 8),
            ClipRRect(borderRadius: BorderRadius.circular(6), child: LinearProgressIndicator(
                value: (status.usedBytes / status.quotaBytes).clamp(0.0, 1.0), minHeight: 6,
                backgroundColor: Colors.white, color: C.primary)),
          ],
          const SizedBox(height: 14),
          FilledButton.icon(
            onPressed: () async {
              if (guest && !await requireMember(context, reason: 'Log in to back up your files')) return;
              if (context.mounted) HomeShell.of(context)?.go(HomeShellState.cloudTab);
            },
            icon: Icon(guest ? Icons.login : Icons.cloud_upload_outlined, size: 20),
            label: Text(guest ? 'Get started' : 'Upload files'),
          ),
        ])),
        const SizedBox(width: 12),
        Container(
          width: 84, height: 84,
          decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle,
              boxShadow: [BoxShadow(color: Color(0x1F2563EB), blurRadius: 18, offset: Offset(0, 6))]),
          alignment: Alignment.center,
          child: const CloudMark(size: 54),
        ),
      ]),
    );
  }
}

class _RecentFile extends StatelessWidget {
  const _RecentFile({required this.file});
  final Json file;
  @override
  Widget build(BuildContext context) {
    final mime = file['mime'] as String? ?? '';
    final (IconData icon, Color color) = mime.startsWith('image/') ? (Icons.image_outlined, C.primary)
        : mime.startsWith('video/') ? (Icons.movie_outlined, C.accent)
        : mime.startsWith('audio/') ? (Icons.music_note_outlined, C.warningText) : (Icons.description_outlined, C.muted);
    return ListTile(
      leading: Container(width: 40, height: 40, decoration: BoxDecoration(color: C.surface2, borderRadius: BorderRadius.circular(10)),
          child: Icon(icon, color: color)),
      title: Text(file['name'] as String? ?? '', maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text('${formatBytes(file['size_bytes'] as num? ?? 0)} · ${timeAgo(DateTime.tryParse(file['created_at']?.toString() ?? '')?.toLocal())}',
          style: const TextStyle(color: C.muted, fontSize: 12)),
      onTap: () => HomeShell.of(context)?.go(HomeShellState.cloudTab),
    );
  }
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
