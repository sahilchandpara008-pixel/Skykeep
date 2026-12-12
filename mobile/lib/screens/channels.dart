import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../app_state.dart';
import '../config.dart';
import '../services/api.dart';
import '../services/flixvault.dart';
import '../services/status.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/media.dart';
import '../widgets/pro_player.dart' show clock;
import '../widgets/report.dart';
import 'explore.dart' show TabPill;
import 'home.dart' show HomeShellState;
import 'login_sheet.dart';
import 'post.dart';
import 'profile.dart' show ProfileButton;
import 'premium.dart';

/// Channels tab: Flixvault channels only (Discover / Joined), sort, search and the blocked-channels list.
/// Following, blocking and reporting are SkyKeep's own data (flixvault_follows / flixvault_blocks / flixvault_reports).
class ChannelsScreen extends StatefulWidget {
  const ChannelsScreen({super.key, this.joinedOnly = false});

  /// Opened from Profile › My channels: only joined channels, with a back button.
  final bool joinedOnly;
  @override
  State<ChannelsScreen> createState() => _ChannelsScreenState();
}

class _ChannelsScreenState extends State<ChannelsScreen> {
  late int _tab = widget.joinedOnly ? 1 : 0; // Discover | Joined
  String _sort = 'trending';
  String _query = '';
  List<Json> _rows = const [];
  Set<String> _joined = {};
  bool _loading = true, _error = false;
  int _gen = 0;
  String? _accessKey;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Ads / organic or login changed: the server shows different channels, so load again.
    final key = AppScope.of(context).accessKey;
    final previous = _accessKey;
    _accessKey = key;
    if (previous == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    } else if (previous != key) {
      WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted && _accessKey == key) _load(); });
    }
  }

  Future<void> _load() async {
    if (!mounted) return;
    final gen = ++_gen;
    final api = AppScope.read(context).api;
    try {
      final r = await Future.wait([api.fvChannels(sort: _sort), api.fvFollowedIds()]);
      if (!mounted || gen != _gen) return;
      setState(() { _rows = r[0] as List<Json>; _joined = r[1] as Set<String>; _error = false; _loading = false; });
    } catch (_) {
      if (mounted && gen == _gen) setState(() { _error = true; _loading = false; });
    }
  }

  Future<void> _showBlocked() async {
    final changed = await openBlockedChannels(context);
    if (changed && mounted) await _load();
  }

  Future<void> _pickSort(String v) async {
    if (v == _sort) return;
    setState(() { _sort = v; _loading = true; });
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    // The search box filters the channels already loaded (by name), as the search page did before.
    final term = _query.trim().toLowerCase();
    final rows = (_tab == 1 ? _rows.where((r) => _joined.contains(r['id'])) : _rows)
        .where((r) => term.isEmpty || (r['name'] as String? ?? '').toLowerCase().contains(term))
        .toList();
    Widget body;
    if (_loading) {
      body = const SkeletonList(count: 8, tiles: true);
    } else if (_error && _rows.isEmpty) {
      body = ErrorRetry(onRetry: _load);
    } else if (rows.isEmpty) {
      body = term.isNotEmpty
          ? EmptyState(icon: Icons.search_off_rounded, title: 'No channels match “${_query.trim()}”',
              message: 'Looking for a video? Search on Explore.')
          : EmptyState(icon: Icons.live_tv_outlined,
              title: _tab == 1 ? 'You have not joined any channels' : 'No channels yet',
              message: _tab == 1 ? 'Channels you join show up here.' : 'Check back soon.',
              action: _tab == 1 && !widget.joinedOnly
                  ? FilledButton(onPressed: () => setState(() => _tab = 0), child: const Text('Discover channels')) : null);
    } else {
      body = ListView.separated(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 6, 16, 24),
        itemCount: rows.length,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (_, i) => ChannelTile(channel: rows[i], joined: _joined.contains(rows[i]['id']), onChanged: _load),
      );
    }
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.joinedOnly ? 'My channels' : 'Channels'),
        actions: [
          PopupMenuButton<String>(
            tooltip: 'More',
            onSelected: (v) => _showBlocked(),
            itemBuilder: (_) => const [PopupMenuItem(value: 'blocked', child: Text('Blocked channels'))],
          ),
          if (!widget.joinedOnly) const ProfileButton(),
        ],
      ),
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
          child: TextField(
            key: const Key('channel-search'),
            onChanged: (v) => setState(() => _query = v),
            textInputAction: TextInputAction.search,
            decoration: InputDecoration(
              hintText: widget.joinedOnly || _tab == 1 ? 'Search joined channels' : 'Search channels by name',
              prefixIcon: const Icon(Icons.search_rounded),
              isDense: true,
              contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
            ),
          ),
        ),
        if (!widget.joinedOnly)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
            child: PillTabs(labels: const ['Discover', 'Joined'], index: _tab, onChanged: (i) => setState(() => _tab = i)),
          ),
        if (_tab == 0)
          SizedBox(height: 50, child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
            children: [
              for (final e in fvChannelSorts.entries)
                Padding(padding: const EdgeInsets.only(right: 8),
                    child: TabPill(label: e.value, selected: _sort == e.key, onSelected: () => _pickSort(e.key))),
            ],
          )),
        Expanded(child: RefreshIndicator(onRefresh: _load, child: body)),
      ]),
    );
  }
}

/// Blocked channels with Unblock buttons. Returns true when something changed.
Future<bool> openBlockedChannels(BuildContext context) async {
  final changed = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: C.surface,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
    builder: (_) => const BlockedChannelsSheet(),
  );
  return changed == true;
}

class BlockedChannelsSheet extends StatefulWidget {
  const BlockedChannelsSheet({super.key});
  @override
  State<BlockedChannelsSheet> createState() => _BlockedChannelsSheetState();
}

class _BlockedChannelsSheetState extends State<BlockedChannelsSheet> {
  Future<List<Json>>? _rows;
  bool _changed = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _rows ??= AppScope.read(context).api.fvBlockedChannels();
  }

  Future<void> _unblock(String id) async {
    final api = AppScope.read(context).api;
    try {
      await api.fvUnblock(id);
      _changed = true;
      if (mounted) setState(() => _rows = api.fvBlockedChannels());
    } catch (_) {
      if (mounted) toast(context, 'Could not unblock. Please try again.');
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) { if (!didPop) Navigator.pop(context, _changed); },
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Center(child: Container(width: 40, height: 4, decoration: BoxDecoration(color: C.border, borderRadius: BorderRadius.circular(4)))),
            const SizedBox(height: 12),
            const Text('Blocked channels', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            FutureBuilder<List<Json>>(
              future: _rows,
              builder: (_, s) {
                if (s.connectionState != ConnectionState.done) {
                  return const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));
                }
                final rows = s.data ?? const [];
                if (rows.isEmpty) {
                  return const Padding(padding: EdgeInsets.all(24),
                      child: Text('You have not blocked any channels.', textAlign: TextAlign.center, style: TextStyle(color: C.muted)));
                }
                return ConstrainedBox(
                  constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * .6),
                  child: ListView(shrinkWrap: true, children: [
                    for (final r in rows)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: ChannelAvatar(keyName: r['icon_url'] as String?, name: r['name'] as String? ?? '', size: 40),
                        title: Text(r['name'] as String? ?? '', maxLines: 1, overflow: TextOverflow.ellipsis),
                        trailing: OutlinedButton(onPressed: () => _unblock(r['id'] as String), child: const Text('Unblock')),
                      ),
                  ]),
                );
              },
            ),
            const SizedBox(height: 8),
            TextButton(onPressed: () => Navigator.pop(context, _changed), child: const Text('Done')),
          ]),
        ),
      );
}

class ChannelIcon extends StatelessWidget {
  const ChannelIcon({super.key, required this.keyName, this.size = 48, this.name});
  /// A Flixvault image URL (https) or a key in the `channel-icons` bucket.
  final String? keyName;
  final double size;

  /// Shown as a first letter on the brand gradient when there is no picture.
  final String? name;
  @override
  Widget build(BuildContext context) {
    final direct = fvImage(keyName);
    final letter = (name ?? '').trim();
    final Widget fallback = letter.isEmpty
        ? const Icon(Icons.tag, color: C.muted)
        : DecoratedBox(
            decoration: const BoxDecoration(gradient: C.gradient),
            child: Center(child: Text(letter.characters.first.toUpperCase(), textScaler: TextScaler.noScaling,
                style: TextStyle(fontSize: size * .4, fontWeight: FontWeight.w700, color: Colors.white))),
          );
    return ClipRRect(
      borderRadius: BorderRadius.circular(size / 4),
      child: SizedBox(width: size, height: size, child: Container(
        color: C.surface2,
        child: keyName == null ? fallback
            : direct != null ? Image.network(direct, fit: BoxFit.cover, errorBuilder: (_, _, _) => fallback)
            : FutureBuilder<String?>(
                future: AppScope.read(context).api.signedUrl('channel-icons', keyName),
                builder: (_, s) => s.data == null ? fallback : Image.network(s.data!, fit: BoxFit.cover, errorBuilder: (_, _, _) => fallback),
              ),
      )),
    );
  }
}

/// Round channel picture (first letter on the brand gradient when there is none); [ring] adds a thin
/// brand-blue ring, as on the channel page and post headers.
class ChannelAvatar extends StatelessWidget {
  const ChannelAvatar({super.key, required this.keyName, required this.name, this.size = 48, this.ring = false});
  final String? keyName;
  final String name;
  final double size;
  final bool ring;
  @override
  Widget build(BuildContext context) {
    final pic = ClipOval(child: ChannelIcon(keyName: keyName, size: size, name: name.isEmpty ? '?' : name));
    if (!ring) return pic;
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: const BoxDecoration(gradient: C.gradient, shape: BoxShape.circle),
      child: Container(padding: const EdgeInsets.all(1.5), decoration: const BoxDecoration(color: C.surface, shape: BoxShape.circle), child: pic),
    );
  }
}

/// Follow / unfollow a Flixvault channel (members only). Returns the new state, or null when nothing changed.
Future<bool?> toggleFollow(BuildContext context, String channelId, bool following) async {
  if (!await requireMember(context, reason: 'Log in to join channels')) return null;
  if (!context.mounted) return null;
  final app = AppScope.read(context);
  try {
    await app.api.fvSetFollowing(channelId, !following);
    if (!following) app.measurement.track('ChannelJoined');
    return !following;
  } catch (_) {
    if (context.mounted) toast(context, 'Could not update. Please try again.');
    return null;
  }
}

class ChannelTile extends StatefulWidget {
  const ChannelTile({super.key, required this.channel, this.onChanged, this.joined});
  final Json channel;
  final VoidCallback? onChanged;
  /// null = no Join button
  final bool? joined;
  @override
  State<ChannelTile> createState() => _ChannelTileState();
}

class _ChannelTileState extends State<ChannelTile> {
  late bool? _joined = widget.joined;
  bool _busy = false;

  @override
  void didUpdateWidget(ChannelTile old) {
    super.didUpdateWidget(old);
    if (old.joined != widget.joined) _joined = widget.joined;
  }

  Future<void> _toggle() async {
    setState(() => _busy = true);
    final now = await toggleFollow(context, widget.channel['id'] as String, _joined ?? false);
    if (!mounted) return;
    setState(() { _busy = false; if (now != null) _joined = now; });
    if (now != null) widget.onChanged?.call();
  }

  @override
  Widget build(BuildContext context) {
    final channel = widget.channel;
    final category = channel['category'] as String?;
    final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(10));
    return Material(
      color: C.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: C.border)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () async {
          await Navigator.push(context, MaterialPageRoute(builder: (_) => ChannelPage(channelId: channel['id'] as String, name: channel['name'] as String?)));
          widget.onChanged?.call();
        },
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(children: [
            ChannelAvatar(keyName: channel['icon_url'] as String?, name: channel['name'] as String? ?? '', size: 52),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(channel['name'] as String? ?? '', maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15, color: C.text)),
              const SizedBox(height: 3),
              Text('${compactCount(channel['members_count'] as num? ?? 0)} members${category == null || category.isEmpty ? '' : ' · $category'}',
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, color: C.muted)),
            ])),
            if (_joined != null) ...[
              const SizedBox(width: 8),
              _joined!
                  ? OutlinedButton(onPressed: _busy ? null : _toggle,
                      style: OutlinedButton.styleFrom(minimumSize: const Size(80, 38), shape: shape, foregroundColor: C.muted,
                          padding: const EdgeInsets.symmetric(horizontal: 14), tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          textStyle: const TextStyle(fontFamily: 'Roboto', fontSize: 13, fontWeight: FontWeight.w600)),
                      child: const Text('Joined'))
                  : FilledButton(onPressed: _busy ? null : _toggle,
                      style: FilledButton.styleFrom(minimumSize: const Size(72, 38), shape: shape,
                          padding: const EdgeInsets.symmetric(horizontal: 16), tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          textStyle: const TextStyle(fontFamily: 'Roboto', fontSize: 13, fontWeight: FontWeight.w700)),
                      child: const Text('Join')),
            ],
          ]),
        ),
      ),
    );
  }
}

/// One Flixvault channel: details, join / leave, block, folders and its videos (50 at a time).
class ChannelPage extends StatefulWidget {
  const ChannelPage({super.key, required this.channelId, this.name});
  final String channelId;
  final String? name;
  @override
  State<ChannelPage> createState() => _ChannelPageState();
}

class _ChannelPageState extends State<ChannelPage> {
  Json? _ch;
  final _posts = <Json>[];
  List<Json> _folders = const [];
  String? _folder;
  bool _member = false, _loading = true, _busy = false, _more = false, _fetching = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (!mounted) return;
    final api = AppScope.read(context).api;
    try {
      final r = await Future.wait<Object?>([api.fvChannelPage(widget.channelId), api.fvFollowedIds()]);
      final page = r[0] as FvChannelPage?;
      _ch = page?.channel;
      _folders = page?.folders ?? const [];
      _posts..clear()..addAll(page?.posts ?? const []);
      _more = (page?.posts.length ?? 0) >= fvChannelPageSize;
      _member = (r[1] as Set<String>).contains(widget.channelId);
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _loadMore() async {
    if (_fetching || !_more || _posts.isEmpty) return;
    _fetching = true;
    try {
      final page = await AppScope.read(context).api.fvChannelPage(widget.channelId, before: _posts.last['published_at'] as String?);
      final xs = page?.posts ?? const <Json>[];
      if (mounted) setState(() { _posts.addAll(xs); _more = xs.length >= fvChannelPageSize; });
    } catch (_) {
      if (mounted) setState(() => _more = false);
    }
    _fetching = false;
  }

  Future<void> _toggle() async {
    setState(() => _busy = true);
    final now = await toggleFollow(context, widget.channelId, _member);
    if (mounted) setState(() { _busy = false; if (now != null) _member = now; });
  }

  Future<void> _block() async {
    final ch = _ch;
    if (ch == null || !await requireMember(context, reason: 'Log in to block channels')) return;
    if (!mounted) return;
    final ok = await confirmBlock(context, ch['name'] as String? ?? '');
    if (ok != true || !mounted) return;
    try {
      await AppScope.read(context).api.fvBlock(widget.channelId);
      if (mounted) { toast(context, 'Channel blocked. You can unblock it from Channels.'); Navigator.pop(context); }
    } catch (_) {
      if (mounted) toast(context, 'Could not block this channel. Please try again.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final ch = _ch;
    final posts = _folder == null ? _posts : _posts.where((p) => p['folder_id'] == _folder).toList();
    final queue = [for (final x in posts) x['id'] as String];
    final name = ch?['name'] as String? ?? widget.name ?? '';
    final about = (ch?['description'] as String?)?.trim() ?? '';
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        toolbarHeight: 68,
        title: ch == null
            ? Text(name, maxLines: 1, overflow: TextOverflow.ellipsis)
            : Row(children: [
                ChannelAvatar(keyName: ch['icon_url'] as String?, name: name, size: 42, ring: true),
                const SizedBox(width: 12),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(name, maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: C.text, letterSpacing: -.3)),
                  const SizedBox(height: 1),
                  Text('${compactCount(ch['members_count'] as num? ?? 0)} members', maxLines: 1,
                      style: const TextStyle(fontSize: 13, color: C.muted, fontWeight: FontWeight.w400)),
                ])),
              ]),
        actions: [
          if (app.status.plansVisible && Config.sellsPlans)
            IconButton(tooltip: 'Premium', icon: const Icon(Icons.workspace_premium_rounded, color: C.gold),
                onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PremiumScreen()))),
          if (ch != null)
            PopupMenuButton<String>(
              tooltip: 'More',
              onSelected: (v) => switch (v) {
                'report' => reportContent(context, channelId: widget.channelId, what: ch['name'] as String? ?? 'channel'),
                'leave' => _toggle(),
                _ => _block(),
              },
              itemBuilder: (_) => [
                if (_member) const PopupMenuItem(value: 'leave', child: Text('Leave channel')),
                const PopupMenuItem(value: 'report', child: Text('Report channel')),
                const PopupMenuItem(value: 'block', child: Text('Block channel')),
              ],
            ),
        ],
      ),
      body: _loading
          ? const SkeletonList(count: 4)
          : ch == null
              ? const EmptyState(icon: Icons.lock_outline_rounded, title: 'Channel not available', message: 'It may have been removed.')
              : Column(children: [
                  if (_folders.isNotEmpty)
                    SizedBox(height: 52, child: ListView(
                      scrollDirection: Axis.horizontal,
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 7),
                      children: [
                        for (final f in [null, ..._folders])
                          Padding(padding: const EdgeInsets.only(right: 8), child: TabPill(
                            label: f == null ? 'All' : f['name'] as String? ?? '',
                            selected: _folder == f?['id'],
                            onSelected: () => setState(() => _folder = f?['id'] as String?),
                          )),
                      ],
                    )),
                  Expanded(child: RefreshIndicator(
                    onRefresh: _load,
                    child: NotificationListener<ScrollNotification>(
                      onNotification: (n) {
                        if (n.metrics.pixels > n.metrics.maxScrollExtent - 400) _loadMore();
                        return false;
                      },
                      child: ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
                        children: [
                          if (about.isNotEmpty)
                            Container(
                              margin: const EdgeInsets.only(bottom: 14),
                              padding: const EdgeInsets.all(14),
                              decoration: BoxDecoration(color: C.primarySoft, borderRadius: BorderRadius.circular(16)),
                              child: ExpandableCaption(text: about, style: const TextStyle(fontSize: 14, height: 1.45, color: C.text)),
                            ),
                          if (posts.isEmpty)
                            const Padding(
                              padding: EdgeInsets.symmetric(vertical: 40),
                              child: Column(children: [
                                Icon(Icons.video_library_outlined, size: 40, color: C.primary),
                                SizedBox(height: 10),
                                Text('No videos yet.', textAlign: TextAlign.center, style: TextStyle(color: C.muted)),
                              ]),
                            ),
                          for (final p in posts) PostBubble(post: p, queue: queue),
                          if (_more) const Skeleton(height: 220, radius: 20),
                        ],
                      ),
                    ),
                  )),
                  if (!_member)
                    DecoratedBox(
                      decoration: const BoxDecoration(color: C.surface, border: Border(top: BorderSide(color: C.border))),
                      child: SafeArea(top: false, child: Padding(
                        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                        child: SizedBox(width: double.infinity, child: FilledButton.icon(
                          key: const Key('join-channel'),
                          style: FilledButton.styleFrom(minimumSize: const Size(0, 52)),
                          onPressed: _busy ? null : _toggle,
                          icon: const Icon(Icons.add_rounded),
                          label: const Text('Join channel'),
                        )),
                      )),
                    ),
                ]),
    );
  }
}

/// One video on a channel page: a card with the title, the 16:9 picture (play button, Premium badge, length
/// or part count) and the description. Tapping opens the post.
class PostBubble extends StatelessWidget {
  const PostBubble({super.key, required this.post, this.queue = const []});
  final Json post;
  final List<String> queue;
  @override
  Widget build(BuildContext context) {
    final c = postCover(post);
    final channel = post['channels'] as Map?;
    final caption = (post['description'] as String?)?.trim() ?? '';
    void open() => Navigator.push(context, MaterialPageRoute(builder: (_) => PostScreen(postId: post['id'] as String, queue: queue)));
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Material(
        color: C.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: const BorderSide(color: C.border)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: open,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
              child: Row(children: [
                ChannelAvatar(keyName: channel?['icon_url'] as String?, name: channel?['name'] as String? ?? '', size: 35, ring: true),
                const SizedBox(width: 10),
                Expanded(child: Text(post['title'] as String? ?? '', maxLines: 2, overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14.5, color: C.text, height: 1.3))),
              ]),
            ),
            DecoratedBox(
              decoration: const BoxDecoration(border: Border.symmetric(horizontal: BorderSide(color: C.border))),
              child: AspectRatio(aspectRatio: 16 / 9, child: Stack(fit: StackFit.expand, children: [
                MediaThumb(keyName: c.thumb),
                const DecoratedBox(decoration: BoxDecoration(gradient: thumbScrim)),
                const Center(child: PlayOverlay(size: 56)),
                if (c.premium) const Positioned(top: 10, left: 10, child: PremiumBadge()),
                if (c.parts > 1)
                  Positioned(bottom: 8, right: 8, child: ThumbPill('+${c.parts - 1} more', icon: Icons.collections_outlined))
                else if ((c.seconds ?? 0) > 0)
                  Positioned(bottom: 8, right: 8, child: ThumbPill(clock(Duration(seconds: c.seconds!)))),
              ])),
            ),
            if (caption.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 0),
                child: ExpandableCaption(text: caption, style: const TextStyle(fontSize: 13.5, color: C.muted, height: 1.45)),
              ),
            const SizedBox(height: 12),
          ]),
        ),
      ),
    );
  }
}

Future<bool?> confirmBlock(BuildContext context, String name) => showDialog<bool>(context: context, builder: (c) => AlertDialog(
      title: Text('Block $name?'), content: const Text('You will no longer see videos from this channel. You can unblock it from Channels.'),
      actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Block'))]));

/// SkyKeep's own creator channels are no longer shown to users (only Flixvault channels are);
/// the creator form below is kept but no longer linked from the app.
Future<void> openChannelForm(BuildContext context, {Json? channel}) async {
  if (!await requireMember(context, reason: 'Log in to create a channel')) return;
  if (!context.mounted || !await requireConsent(context)) return;
  if (!context.mounted) return;
  if (!AppScope.read(context).status.isPremium) {
    toast(context, 'Creating channels and uploading content is for Premium members');
    if (Config.sellsPlans) { Navigator.of(context).popUntil((r) => r.isFirst); HomeShellState.current?.go(HomeShellState.premiumTab); }
    return;
  }
  await Navigator.push(context, MaterialPageRoute(builder: (_) => ChannelForm(channel: channel)));
}

String? _mime(String? ext) => switch ((ext ?? '').toLowerCase()) {
      'mp4' => 'video/mp4', 'mov' => 'video/quicktime', 'mkv' => 'video/x-matroska', 'webm' => 'video/webm',
      'jpg' || 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'gif' => 'image/gif', 'webp' => 'image/webp',
      'pdf' => 'application/pdf', _ => null,
    };
String? mimeFor(String? ext) => _mime(ext);

Future<String?> _ask(BuildContext context, String title, String initial) {
  final c = TextEditingController(text: initial);
  return showDialog<String>(context: context, builder: (d) => AlertDialog(
    title: Text(title), content: TextField(controller: c, autofocus: true),
    actions: [TextButton(onPressed: () => Navigator.pop(d), child: const Text('Cancel')),
      FilledButton(onPressed: () => Navigator.pop(d, c.text.trim().isEmpty ? null : c.text.trim()), child: const Text('OK'))]));
}
Future<String?> askText(BuildContext context, String title, String initial) => _ask(context, title, initial);

const channelCategories = ['Entertainment', 'Music', 'Learning', 'Technology', 'Education', 'Lifestyle', 'Fitness'];

class ChannelForm extends StatefulWidget {
  const ChannelForm({super.key, this.channel});
  final Json? channel;
  @override
  State<ChannelForm> createState() => _ChannelFormState();
}

class _ChannelFormState extends State<ChannelForm> {
  late final _name = TextEditingController(text: widget.channel?['name'] as String?);
  late final _desc = TextEditingController(text: widget.channel?['description'] as String?);
  late final _cat = TextEditingController(text: widget.channel?['category'] as String?);
  late final _tags = TextEditingController(text: ((widget.channel?['tags'] as List?) ?? const []).join(', '));
  late String? _icon = widget.channel?['icon_url'] as String?;
  bool _busy = false;
  String? _nameError;

  @override
  void initState() {
    super.initState();
    // listen to the controller (not only onChanged) so paste, autofill and keyboard suggestions count too
    _name.addListener(() { if (_nameError != null && _name.text.trim().length >= 2) setState(() => _nameError = null); });
  }

  @override
  void dispose() {
    for (final c in [_name, _desc, _cat, _tags]) {
      c.dispose();
    }
    super.dispose();
  }

  void _submit() {
    if (_name.text.trim().length < 2) {
      setState(() => _nameError = 'Enter a channel name (at least 2 characters)');
      return;
    }
    _save();
  }

  Future<void> _pickIcon() async {
    final file = await FilePicker.pickFile(type: FileType.image);
    if (file == null || !mounted) return;
    setState(() => _busy = true);
    try {
      _icon = await AppScope.read(context).api.uploadIcon(file.name, await file.readAsBytes());
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      await AppScope.read(context).api.saveChannel({
        'name': _name.text.trim(), 'description': _desc.text.trim(), 'category': _cat.text.trim().isEmpty ? null : _cat.text.trim(),
        'tags': _tags.text.split(',').map((t) => t.trim()).where((t) => t.isNotEmpty).toList(), 'icon_url': _icon,
        if (widget.channel == null) 'created_by': AppScope.read(context).api.user!.id,
      }, id: widget.channel?['id'] as String?);
      if (!mounted) return;
      toast(context, widget.channel == null ? 'Channel created — it goes live after a quick review.' : 'Changes saved — they go live after a quick review.');
      Navigator.pop(context);
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.channel == null ? 'Create channel' : 'Edit channel')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Row(children: [
          ChannelIcon(keyName: _icon, size: 72),
          const SizedBox(width: 12),
          OutlinedButton.icon(onPressed: _busy ? null : _pickIcon, icon: const Icon(Icons.image), label: const Text('Choose icon')),
        ]),
        const SizedBox(height: 16),
        TextField(controller: _name, maxLength: 80, textInputAction: TextInputAction.next,
            decoration: InputDecoration(labelText: 'Channel name', errorText: _nameError)),
        TextField(controller: _desc, maxLines: 4, maxLength: 2000, decoration: const InputDecoration(labelText: 'Description (optional)')),
        const SizedBox(height: 8),
        TextField(controller: _cat, decoration: const InputDecoration(labelText: 'Category (optional)')),
        const SizedBox(height: 6),
        Wrap(spacing: 8, runSpacing: 0, children: [
          for (final c in channelCategories)
            ActionChip(label: Text(c), onPressed: () => setState(() => _cat.text = c)),
        ]),
        const Padding(padding: EdgeInsets.only(top: 4), child: Text('The category decides where your posts appear under Latest posts on Explore.', style: TextStyle(color: C.muted, fontSize: 12))),
        const SizedBox(height: 12),
        TextField(controller: _tags, decoration: const InputDecoration(labelText: 'Tags (optional, comma separated)')),
        const SizedBox(height: 8),
        const Text('New channels and changes are checked by our team before they go live.', style: TextStyle(color: C.muted)),
        const SizedBox(height: 16),
        GradientButton(
          label: _busy ? 'Saving…' : (widget.channel == null ? 'Create channel' : 'Save changes'),
          onPressed: _busy ? null : _submit,
        ),
      ]),
    );
  }
}
