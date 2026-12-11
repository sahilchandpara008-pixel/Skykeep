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
import '../widgets/report.dart';
import 'channels.dart' show ChannelIcon, ChannelPage, confirmBlock;
import 'explore.dart';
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
  bool _loading = true, _finding = false;
  int _part = 0;
  bool _partPicked = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final app = AppScope.read(context);
    final api = app.api;
    try {
      _post = await api.fvPost(widget.postId);
    } catch (_) {}
    if (!mounted) return;
    setState(() => _loading = false);
    final p = _post;
    if (p == null) return;
    app.measurement.track('ViewContent', {'screen': 'Post'});
    try {
      // "More to watch": newer videos from this channel first, then popular videos from other channels.
      final channelId = p['channel_id'] as String?;
      final same = channelId == null
          ? const <Json>[]
          : ((await api.fvChannelPage(channelId))?.posts ?? const <Json>[]).where((x) => x['id'] != widget.postId).take(6).toList();
      final other = (await api.fvExplore(tab: 'popular'))
          .where((x) => x['channel_id'] != channelId && x['id'] != widget.postId)
          .take(6)
          .toList();
      if (mounted) setState(() => _more = [...same, ...other]);
    } catch (_) {
      /* suggestions never block playback */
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
        title: Text(p?['title'] as String? ?? ''),
        actions: [
          IconButton(
            tooltip: 'Share',
            icon: const Icon(Icons.share),
            onPressed: p == null ? null : () => SharePlus.instance.share(ShareParams(text: shareText(p))),
          ),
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
          : p == null
          ? const EmptyState(icon: Icons.lock_outline, title: 'This video is not available')
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (item != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 16),
                    child: MediaItem(
                      autoPlay: widget.autoPlay || _partPicked,
                      key: ValueKey(item['id']),
                      item: item,
                      title: p['title'] as String?,
                      onNext: _finding ? null : () => _go(1),
                      onPrevious: _finding ? null : () => _go(-1),
                    ),
                  )
                else
                  const EmptyState(icon: Icons.hourglass_empty, title: 'No video yet'),
                Text(p['title'] as String? ?? '', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                if (item != null) Padding(padding: const EdgeInsets.only(top: 6), child: PostInfoLine(item: item)),
                if (items.length > 1)
                  Padding(
                    padding: const EdgeInsets.only(top: 14),
                    child: PartsStrip(
                      items: items,
                      selected: _part,
                      onSelect: (i) => setState(() { _part = i; _partPicked = true; }),
                    ),
                  ),
                if ((p['description'] as String?)?.trim().isNotEmpty == true)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(p['description'] as String, style: const TextStyle(color: C.muted)),
                  ),
                if (ch != null && channelId != null) ...[
                  const SizedBox(height: 12),
                  Card(
                    child: ListTile(
                      leading: ClipOval(child: ChannelIcon(keyName: ch['icon_url'] as String?, size: 38)),
                      title: Text(ch['name'] as String? ?? '', maxLines: 1, overflow: TextOverflow.ellipsis),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => ChannelPage(channelId: channelId, name: ch['name'] as String?),
                        ),
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 16),
                if (_more.isNotEmpty) _MoreToWatch(posts: _more),
              ],
            ),
    );
  }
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

/// "More to watch": more videos from this channel, then popular videos from other channels.
class _MoreToWatch extends StatelessWidget {
  const _MoreToWatch({required this.posts});
  final List<Json> posts;
  @override
  Widget build(BuildContext context) {
    final queue = [for (final p in posts) p['id'] as String];
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('More to watch', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
          const SizedBox(height: 12),
          SizedBox(
            height: 190,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: posts.length,
              separatorBuilder: (_, _) => const SizedBox(width: 12),
              itemBuilder: (context, i) {
                final p = posts[i];
                final its = (p['post_items'] as List?) ?? const [];
                final thumb = its.isEmpty ? null : (its.first as Map)['thumbnail_key'] as String?;
                final premium = its.any((e) => (e as Map)['is_premium'] == true);
                final channel = (p['channels'] as Map?)?['name'] as String?;
                return SizedBox(
                  width: 130,
                  child: InkWell(
                    borderRadius: BorderRadius.circular(16),
                    onTap: () => Navigator.pushReplacement(
                      context,
                      MaterialPageRoute(
                        builder: (_) => PostScreen(postId: p['id'] as String, queue: queue),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(16),
                            child: AspectRatio(
                              aspectRatio: .72,
                              child: MediaThumb(keyName: thumb, premium: premium),
                            ),
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          p['title'] as String? ?? '',
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13, height: 1.15),
                        ),
                        if (channel != null && channel.isNotEmpty)
                          Text(
                            channel,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: C.muted, fontSize: 11),
                          ),
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

/// One media item of a Flixvault post. Images show directly; videos play through the flixvault-feed link
/// (full for Premium, the preview otherwise).
class MediaItem extends StatefulWidget {
  const MediaItem({super.key, required this.item, this.title, this.onNext, this.onPrevious, this.autoPlay = false});
  final Json item;
  final String? title;
  final VoidCallback? onNext, onPrevious;
  final bool autoPlay;
  @override
  State<MediaItem> createState() => _MediaItemState();
}

class _MediaItemState extends State<MediaItem> {
  bool? _preview; // null until decided from the user's status
  bool _locked = false, _started = false;
  late bool _play = widget.autoPlay;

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
    if ((widget.item['mime'] as String? ?? '').startsWith('image/') || widget.item['kind'] == 'image') {
      return ClipRRect(
        borderRadius: BorderRadius.circular(12),
        child: AspectRatio(
          aspectRatio: 16 / 9,
          child: MediaThumb(keyName: thumb),
        ),
      );
    }
    final access = playbackAccess(
      guest: app.api.isGuest,
      source: s.source,
      canPlayPremium: s.canPlayPremium,
      premium: _premium,
      hasPreview: _hasPreview,
    );
    if (access == PlaybackAccess.login) {
      return _Gate(
        thumb: thumb,
        icon: Icons.login,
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
        icon: Icons.lock,
        iconColor: C.gold,
        title: 'For Premium members',
        action: plans ? TextButton(onPressed: _openPlans, child: const Text('Get Premium')) : null,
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
              borderRadius: BorderRadius.circular(12),
              onTap: () => setState(() => _play = true),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: AspectRatio(
                  aspectRatio: 16 / 9,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      MediaThumb(keyName: thumb, premium: _premium, seconds: seconds),
                      Center(
                        child: Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(color: C.navy.withValues(alpha: .6), shape: BoxShape.circle),
                          child: const Icon(Icons.play_arrow_rounded, size: 44, color: Colors.white),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          )
        else
          ProPlayer(
            autoPlay: true,
            itemId: widget.item['id'] as String,
            storageKey: widget.item['id'] as String,
            title: widget.title,
            trailerOnly: _preview!,
            hls: true,
            resolveUrl: _resolve,
            onNext: widget.onNext,
            onPrevious: widget.onPrevious,
            onUpgrade: plans ? _openPlans : null,
          ),
        if (_preview!)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              plans ? 'Preview · Get Premium to watch the full video' : 'Preview · Full video for Premium members',
              style: const TextStyle(color: C.goldText, fontWeight: FontWeight.w600),
            ),
          ),
      ],
    );
  }
}

class _Gate extends StatelessWidget {
  const _Gate({required this.thumb, required this.icon, required this.title, this.action, this.iconColor = Colors.white});
  final String? thumb;
  final IconData icon;
  final Color iconColor;
  final String title;
  final Widget? action;
  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(12),
    child: AspectRatio(
      aspectRatio: 16 / 9,
      child: Stack(
        fit: StackFit.expand,
        children: [
          MediaThumb(keyName: thumb),
          ColoredBox(
            color: C.navy.withValues(alpha: .72),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(icon, color: iconColor, size: 34),
                const SizedBox(height: 8),
                Text(
                  title,
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600),
                ),
                if (action != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Theme(
                      data: Theme.of(context).copyWith(
                        textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: C.gold)),
                      ),
                      child: action!,
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}
