import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';

import '../app_state.dart';
import '../config.dart';
import '../services/api.dart';
import '../services/flixvault.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../services/play_queue.dart';
import '../widgets/pro_player.dart';
import '../widgets/media.dart';
import '../widgets/report.dart';
import 'channels.dart' show ChannelAvatar, ChannelPage, confirmBlock;
import 'login_sheet.dart';
import 'premium.dart';

/// Share text for a video: SkyKeep's website (Flixvault videos have no public page of their own).
String shareText(Json? post) => '${post?['title'] ?? Config.appName} · Watch on ${Config.appName}: ${Config.websiteUrl}';

/// "2h 19m", "45m", "50s".
String longDuration(int s) {
  final h = s ~/ 3600, m = (s % 3600) ~/ 60;
  if (h > 0) return m > 0 ? '${h}h ${m}m' : '${h}h';
  if (m > 0) return '${m}m';
  return '${s}s';
}

/// One Flixvault video. Premium users get the full video, free users the preview (the server decides
/// with every play link); organic guests log in first. A post with several videos shows a part picker.
class PostScreen extends StatefulWidget {
  const PostScreen({super.key, required this.postId, this.queue = const [], this.autoPlay = false});
  final String postId;

  /// Posts in the order they were listed: the player's previous / next buttons go through them first, then
  /// continue in this channel and on into the next channels (see PlayQueue).
  final List<String> queue;

  /// Opened with the player's previous / next buttons: keep playing.
  final bool autoPlay;
  @override
  State<PostScreen> createState() => _PostScreenState();
}

class _PostScreenState extends State<PostScreen> {
  Json? _post;
  List<Json> _more = const [];
  bool _loading = true, _finding = false, _error = false;
  int _part = 0;
  bool _partPicked = false;

  // More to watch, past the first screenful: popular videos fetched but not shown yet, and the next page.
  final _pool = <Json>[];
  int _popularOffset = 0;
  bool _popularDone = true, _moreBusy = false;

  /// How many more posters each "load more" adds (two rows on a phone).
  static const _moreStep = 6;

  bool get _hasMore => _pool.isNotEmpty || !_popularDone;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final app = AppScope.read(context);
    final api = app.api;
    var failed = false;
    try {
      _post = await api.fvPost(widget.postId);
    } catch (_) {
      failed = true; // network / server error: not the same as "the server has no such video"
    }
    if (!mounted) return;
    setState(() { _loading = false; _error = failed; });
    final p = _post;
    if (p == null || failed) return;
    app.measurement.track('ViewContent', {'screen': 'Post'});
    try {
      // "More to watch": newer videos from this channel first, then popular videos from other channels.
      final channelId = p['channel_id'] as String?;
      final same = channelId == null
          ? const <Json>[]
          : ((await api.fvChannelPage(channelId))?.posts ?? const <Json>[]).where((x) => x['id'] != widget.postId).take(6).toList();
      final page = await api.fvExplorePage(tab: 'popular');
      final other = page.rows.where((x) => x['channel_id'] != channelId && x['id'] != widget.postId).toList();
      // paging counts what the server sent, not what is left after blocked channels
      _popularOffset = page.raw;
      _popularDone = page.raw < fvPageSize;
      _pool..clear()..addAll(other.skip(6));
      if (mounted) setState(() => _more = [...same, ...other.take(6)]);
    } catch (_) {
      /* suggestions never block playback */
    }
  }

  /// Scrolled near the end of More to watch: show the next posters (the rest of the popular page first,
  /// then the next page of the same list Explore's Popular tab uses).
  Future<void> _loadMore() async {
    final p = _post;
    if (_moreBusy || !_hasMore || p == null || _more.isEmpty) return;
    _moreBusy = true;
    try {
      if (_pool.length < _moreStep && !_popularDone) {
        final page = await AppScope.read(context).api.fvExplorePage(tab: 'popular', offset: _popularOffset);
        _popularOffset += page.raw;
        _popularDone = page.raw < fvPageSize;
        final seen = {widget.postId, for (final x in _more) x['id'], for (final x in _pool) x['id']};
        _pool.addAll(page.rows.where((x) => x['channel_id'] != p['channel_id'] && !seen.contains(x['id'])));
      }
      if (!mounted) return;
      final next = _pool.take(_moreStep).toList();
      _pool.removeRange(0, next.length);
      setState(() => _more = [..._more, ...next]);
    } catch (_) {
      if (mounted) setState(() { _pool.clear(); _popularDone = true; });
    } finally {
      _moreBusy = false;
    }
  }

  int get _at => widget.queue.indexOf(widget.postId);

  void _open(String id, List<String> queue) => Navigator.pushReplacement(
    context,
    MaterialPageRoute(
      builder: (_) => PostScreen(postId: id, queue: queue, autoPlay: true),
    ),
  );

  /// Next (dir 1) / previous (dir -1): the list this post was opened from, then this channel and the next
  /// channels, skipping blocked channels and videos this viewer can't play.
  Future<void> _go(int dir) async {
    final i = _at + dir;
    if (_at >= 0 && i >= 0 && i < widget.queue.length) return _open(widget.queue[i], widget.queue);
    final p = _post;
    if (p == null || _finding) return;
    final app = AppScope.read(context);
    setState(() => _finding = true);
    Json? found;
    try {
      found = await PlayQueue.neighbor(app.api, p, dir, (x) => playableInQueue(x, app.status, guest: app.api.isGuest));
    } catch (_) {}
    if (!mounted) return;
    setState(() => _finding = false);
    if (found == null) return toast(context, dir > 0 ? 'No more videos' : 'No earlier videos');
    _open(found['id'] as String, const []);
  }

  Future<void> _block() async {
    final ch = _post?['channels'] as Map?;
    final id = _post?['channel_id'] as String?;
    if (ch == null || id == null || !await requireMember(context, reason: 'Log in to block channels')) return;
    if (!mounted) return;
    final ok = await confirmBlock(context, ch['name'] as String? ?? '');
    if (ok != true || !mounted) return;
    try {
      await AppScope.read(context).api.fvBlock(id);
      if (mounted) {
        toast(context, 'Channel blocked. You can unblock it from Channels.');
        Navigator.pop(context);
      }
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    }
  }

  void _openChannel(String channelId, Map? ch) => Navigator.push(
    context,
    MaterialPageRoute(builder: (_) => ChannelPage(channelId: channelId, name: ch?['name'] as String?)),
  );

  @override
  Widget build(BuildContext context) {
    final p = _post;
    final items = [for (final it in ((p?['post_items'] as List?) ?? const [])) Json.from(it as Map)];
    if (_part >= items.length) _part = 0;
    final item = items.isEmpty ? null : items[_part];
    final ch = p?['channels'] as Map?;
    final channelId = p?['channel_id'] as String?;
    return Scaffold(
      appBar: AppBar(
        actions: [
          PopupMenuButton<String>(
            tooltip: 'More',
            enabled: p != null,
            onSelected: (v) => v == 'report' ? reportContent(context, postId: widget.postId, what: 'video') : _block(),
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'report', child: Text('Report')),
              PopupMenuItem(value: 'block', child: Text('Block channel')),
            ],
          ),
        ],
      ),
      body: _loading
          ? const SkeletonList(count: 3)
          : _error
          ? ErrorRetry(message: 'Could not load this video.', onRetry: () {
              setState(() { _loading = true; _error = false; });
              _load();
            })
          : p == null
          ? const EmptyState(icon: Icons.lock_outline_rounded, title: 'This video is not available', message: 'It may have been removed.')
          : NotificationListener<ScrollNotification>(
              onNotification: (n) {
                if (n.metrics.axis == Axis.vertical && n.metrics.pixels > n.metrics.maxScrollExtent - 400) _loadMore();
                return false;
              },
              child: LayoutBuilder(builder: (context, box) => CustomScrollView(slivers: [
                SliverToBoxAdapter(
                  child: item != null
                      ? MediaItem(
                          autoPlay: widget.autoPlay || _partPicked,
                          key: ValueKey(item['id']),
                          item: item,
                          title: p['title'] as String?,
                          postId: widget.postId,
                          bleed: true,
                          onNext: _finding ? null : () => _go(1),
                          onPrevious: _finding ? null : () => _go(-1),
                        )
                      : const AspectRatio(aspectRatio: 16 / 9, child: ColoredBox(color: C.surface2, child: Center(child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.hourglass_empty_rounded, color: C.muted, size: 36),
                            SizedBox(height: 8),
                            Text('No video yet', style: TextStyle(color: C.muted, fontWeight: FontWeight.w600)),
                          ],
                        )))),
                ),
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                  sliver: SliverList.list(children: [
                    Text(p['title'] as String? ?? '',
                        style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: C.text, letterSpacing: -.4, height: 1.2)),
                    if (item != null) Padding(padding: const EdgeInsets.only(top: 8), child: PostInfoLine(item: item)),
                    if (items.length > 1)
                      Padding(
                        padding: const EdgeInsets.only(top: 18),
                        child: PartsStrip(
                          items: items,
                          selected: _part,
                          onSelect: (i) => setState(() { _part = i; _partPicked = true; }),
                        ),
                      ),
                    if ((p['description'] as String?)?.trim().isNotEmpty == true)
                      Padding(
                        padding: const EdgeInsets.only(top: 16),
                        child: ExpandableCaption(
                          text: p['description'] as String,
                          style: const TextStyle(fontSize: 14.5, height: 1.45, color: C.text),
                        ),
                      ),
                    if (ch != null && channelId != null) ...[
                      const SizedBox(height: 16),
                      _Uploader(channel: ch, onTap: () => _openChannel(channelId, ch)),
                    ],
                    const SizedBox(height: 6),
                    Row(children: [
                      if (ch != null && channelId != null)
                        _ActionIcon(icon: Icons.video_library_outlined, label: 'Channel', onTap: () => _openChannel(channelId, ch)),
                      _ActionIcon(
                        icon: Icons.share_outlined,
                        label: 'Share',
                        onTap: () => SharePlus.instance.share(ShareParams(text: shareText(p))),
                      ),
                    ]),
                  ]),
                ),
                if (_more.isNotEmpty) ...[
                  const SliverToBoxAdapter(child: SectionTitle('More to watch', subtitle: 'More from this channel, then popular videos')),
                  PosterSliverGrid(posts: _more, width: box.maxWidth, replace: true),
                  if (_hasMore) PosterSkeletonRow(width: box.maxWidth),
                ],
                const SliverToBoxAdapter(child: SizedBox(height: 28)),
              ])),
            ),
    );
  }
}

/// "Uploaded by · Channel name ›" under the description.
class _Uploader extends StatelessWidget {
  const _Uploader({required this.channel, required this.onTap});
  final Map channel;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(children: [
            ChannelAvatar(keyName: channel['icon_url'] as String?, name: channel['name'] as String? ?? '', size: 40),
            const SizedBox(width: 10),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Uploaded by', style: TextStyle(color: C.muted, fontSize: 12)),
              Text(channel['name'] as String? ?? '', maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: C.text)),
            ])),
            const Icon(Icons.chevron_right_rounded, color: C.muted),
          ]),
        ),
      );
}

/// Icon with a small label under it (Channel · Share).
class _ActionIcon extends StatelessWidget {
  const _ActionIcon({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: label,
        excludeSemantics: true,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(10),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(4, 8, 22, 8),
            child: Column(children: [
              Icon(icon, size: 24, color: C.text),
              const SizedBox(height: 4),
              Text(label, style: const TextStyle(fontSize: 12, color: C.muted)),
            ]),
          ),
        ),
      );
}

/// "Premium · 2h 19m · HD" under the title (for the selected part).
class PostInfoLine extends StatelessWidget {
  const PostInfoLine({super.key, required this.item});
  final Json item;
  @override
  Widget build(BuildContext context) {
    final seconds = item['duration_s'] as int?;
    final video = item['kind'] != 'image' && !((item['mime'] as String?) ?? '').startsWith('image/');
    const dot = Text('·', style: TextStyle(color: C.muted));
    return Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
      if (item['is_premium'] == true) ...[const PremiumBadge(), if ((seconds ?? 0) > 0 || video) dot],
      if (seconds != null && seconds > 0) ...[
        Text(longDuration(seconds), style: const TextStyle(color: C.muted, fontSize: 13.5)),
        if (video) dot,
      ],
      if (video)
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
          decoration: BoxDecoration(border: Border.all(color: C.muted), borderRadius: BorderRadius.circular(4)),
          child: const Text('HD', style: TextStyle(color: C.muted, fontSize: 10.5, fontWeight: FontWeight.w700)),
        ),
    ]);
  }
}

/// "In this post (3)": one thumbnail per part; the selected one is outlined.
class PartsStrip extends StatelessWidget {
  const PartsStrip({super.key, required this.items, required this.selected, required this.onSelect});
  final List<Json> items;
  final int selected;
  final ValueChanged<int> onSelect;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('In this post (${items.length})', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        SizedBox(
          height: 78,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: items.length,
            separatorBuilder: (_, _) => const SizedBox(width: 8),
            itemBuilder: (_, i) {
              final on = i == selected;
              final it = items[i];
              return Semantics(
                button: true,
                selected: on,
                label: 'Part ${i + 1}',
                child: InkWell(
                  key: Key('part-$i'),
                  borderRadius: BorderRadius.circular(12),
                  onTap: () => onSelect(i),
                  child: Container(
                    width: 124,
                    clipBehavior: Clip.antiAlias,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: on ? C.primary : C.border, width: on ? 2 : 1),
                    ),
                    child: Stack(fit: StackFit.expand, children: [
                      MediaThumb(keyName: it['thumbnail_key'] as String?, seconds: it['duration_s'] as int?),
                      Positioned(left: 6, bottom: 4, child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(color: C.navy.withValues(alpha: .8), borderRadius: BorderRadius.circular(6)),
                        child: Text('Part ${i + 1}', style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w600)),
                      )),
                    ]),
                  ),
                ),
              );
            },
          ),
        ),
      ]);
}

/// One media item of a Flixvault post. Images show directly; videos play through the flixvault-feed link
/// (full for Premium, the preview otherwise).
class MediaItem extends StatefulWidget {
  const MediaItem({super.key, required this.item, this.title, this.postId, this.onNext, this.onPrevious, this.autoPlay = false, this.bleed = false});
  final Json item;
  final String? title;

  /// The post this media belongs to, passed on to the player for the "Continue watching" reminder.
  final String? postId;
  final VoidCallback? onNext, onPrevious;
  final bool autoPlay;

  /// Edge to edge at the top of the post page (no rounded corners).
  final bool bleed;
  @override
  State<MediaItem> createState() => _MediaItemState();
}

class _MediaItemState extends State<MediaItem> {
  bool? _preview; // null until decided from the user's status
  bool _locked = false, _started = false;
  late bool _play = widget.autoPlay;

  // What the status allowed the last time this was built. When it changes (the plan became active, login,
  // ads / organic) the preview / lock decisions are made again and the player reloads with the right video.
  PlaybackAccess? _access;
  int _accessVersion = 0;

  bool get _hasPreview => widget.item['has_preview'] == true;
  bool get _premium => widget.item['is_premium'] == true;

  void _openPlans() => Navigator.push(context, MaterialPageRoute(builder: (_) => const PremiumScreen()));

  Future<String?> _resolve(String itemId, {required bool refresh}) async {
    final app = AppScope.read(context);
    try {
      final url = await app.api.fvPlay(itemId, kind: _preview == true ? 'preview' : 'video');
      if (!_started) {
        _started = true;
        app.measurement.track('VideoStart', {'premium': _premium, 'preview': _preview == true});
      }
      return url;
    } on FlixvaultError catch (e) {
      // The server knows best: Premium ended or not active yet → fall back to the preview.
      if (_preview != true && e.code == 'premium_required' && _hasPreview) {
        if (mounted) setState(() => _preview = true);
        return app.api.fvPlay(itemId, kind: 'preview');
      }
      if (e.code == 'premium_required' && mounted) setState(() => _locked = true);
      rethrow;
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final s = app.status;
    final plans = s.plansVisible && Config.sellsPlans;
    final thumb = widget.item['thumbnail_key'] as String?;
    final radius = widget.bleed ? 0.0 : 12.0;
    if ((widget.item['mime'] as String? ?? '').startsWith('image/') || widget.item['kind'] == 'image') {
      return ClipRRect(
        borderRadius: BorderRadius.circular(radius),
        child: AspectRatio(
          aspectRatio: 16 / 9,
          child: MediaThumb(keyName: thumb),
        ),
      );
    }
    if (!s.loaded) {
      // Nothing is known about this user yet (status still loading): no login or Premium wall, just wait.
      return _Gate(thumb: thumb, radius: radius, loading: true);
    }
    final access = playbackAccess(
      guest: app.api.isGuest,
      ads: s.hasAdsAccess,
      canPlayPremium: s.canPlayPremium,
      premium: _premium,
      hasPreview: _hasPreview,
    );
    if (access != _access) {
      if (_access != null) _accessVersion++;
      _access = access;
      _preview = null;
      _locked = false;
      _started = false;
    }
    if (access == PlaybackAccess.login) {
      return _Gate(
        thumb: thumb,
        radius: radius,
        icon: Icons.login_rounded,
        title: 'Log in to watch',
        action: FilledButton(
          onPressed: () => requireMember(context, reason: 'Log in to watch videos'),
          child: const Text('Log in'),
        ),
      );
    }
    if (access == PlaybackAccess.subscribe || _locked) {
      return _Gate(
        thumb: thumb,
        radius: radius,
        icon: Icons.lock_rounded,
        gold: true,
        title: 'For Premium members',
        action: plans ? FilledButton.icon(
          style: FilledButton.styleFrom(backgroundColor: C.gold, foregroundColor: C.navy),
          onPressed: _openPlans,
          icon: const Icon(Icons.workspace_premium_rounded, size: 20),
          label: const Text('Get Premium'),
        ) : null,
      );
    }
    _preview ??= access == PlaybackAccess.preview;
    final seconds = widget.item['duration_s'] as int?;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!_play)
          // Tap to play: the short-lived link is only asked for when the user wants to watch.
          Semantics(
            button: true,
            label: 'Play video',
            child: InkWell(
              key: const Key('play-video'),
              borderRadius: BorderRadius.circular(radius),
              onTap: () => setState(() => _play = true),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(radius),
                child: AspectRatio(
                  aspectRatio: 16 / 9,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      MediaThumb(keyName: thumb),
                      const IgnorePointer(child: DecoratedBox(decoration: BoxDecoration(gradient: thumbScrim))),
                      if (_premium) const Positioned(top: 10, left: 10, child: PremiumBadge()),
                      if (seconds != null && seconds > 0)
                        Positioned(right: 10, bottom: 10, child: ThumbPill(clock(Duration(seconds: seconds)))),
                      const Center(child: PlayOverlay(size: 66, filled: true)),
                    ],
                  ),
                ),
              ),
            ),
          )
        else
          ProPlayer(
            key: ValueKey('player-${widget.item['id']}-$_accessVersion'),
            autoPlay: true,
            itemId: widget.item['id'] as String,
            storageKey: widget.item['id'] as String,
            title: widget.title,
            postId: widget.postId,
            thumbKey: thumb,
            fullDurationS: widget.item['duration_s'] as int?,
            trailerOnly: _preview!,
            hls: true,
            resolveUrl: _resolve,
            onNext: widget.onNext,
            onPrevious: widget.onPrevious,
            onUpgrade: plans ? _openPlans : null,
            radius: radius,
          ),
        if (_preview!)
          Container(
            margin: EdgeInsets.fromLTRB(widget.bleed ? 16 : 0, 10, widget.bleed ? 16 : 0, 0),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            decoration: BoxDecoration(
              color: C.gold.withValues(alpha: .16),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: C.gold.withValues(alpha: .5)),
            ),
            child: Row(children: [
              const Icon(Icons.workspace_premium_rounded, color: C.goldText, size: 18),
              const SizedBox(width: 8),
              Expanded(child: Text(
                plans ? 'Preview · Get Premium to watch the full video' : 'Preview · Full video for Premium members',
                style: const TextStyle(color: C.goldText, fontWeight: FontWeight.w600),
              )),
            ]),
          ),
      ],
    );
  }
}

class _Gate extends StatelessWidget {
  const _Gate({required this.thumb, this.icon = Icons.hourglass_empty_rounded, this.title = '', this.action, this.gold = false,
      this.radius = 12, this.loading = false});
  final String? thumb;
  final IconData icon;
  final bool gold;
  final String title;

  /// Status not loaded yet: only a spinner over the thumbnail (no wall, no wording).
  final bool loading;
  final Widget? action;
  final double radius;
  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(radius),
    child: AspectRatio(
      aspectRatio: 16 / 9,
      child: Stack(
        fit: StackFit.expand,
        children: [
          MediaThumb(keyName: thumb),
          ColoredBox(
            color: C.navy.withValues(alpha: .72),
            child: loading ? const Center(child: SizedBox(width: 28, height: 28,
                child: CircularProgressIndicator(key: Key('status-loading'), strokeWidth: 2.5, color: Colors.white))) : Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Container(
                  width: 58,
                  height: 58,
                  decoration: BoxDecoration(
                    color: const Color(0x66000000),
                    shape: BoxShape.circle,
                    border: Border.all(color: (gold ? C.gold : Colors.white).withValues(alpha: .6), width: 1.5),
                  ),
                  child: Icon(icon, color: gold ? C.gold : Colors.white, size: 28),
                ),
                const SizedBox(height: 10),
                Text(title, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 15)),
                if (action != null) Padding(padding: const EdgeInsets.only(top: 10), child: action!),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}
