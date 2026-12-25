import 'package:flutter/material.dart';

import '../app_state.dart';
import '../services/api.dart';
import '../services/flixvault.dart';
import '../theme.dart';
import 'common.dart';
import '../screens/post.dart';

/// Shared video widgets (Flixvault's layout, SkyKeep's colours): the thumbnail, the 2:3 poster used by every
/// video grid (Explore, Feed, search, More to watch) and the grid sizing they all share.

/// First item, premium flag and part count of a post row (see fvPostRow).
({String? thumb, bool premium, int parts}) postCover(Json post) {
  final items = (post['post_items'] as List?) ?? const [];
  final first = items.isEmpty ? null : items.first as Map;
  return (
    thumb: first?['thumbnail_key'] as String?,
    premium: items.any((e) => (e as Map)['is_premium'] == true),
    parts: items.length,
  );
}

/// A post's or item's picture: a Flixvault image URL (https) or a key in the `media` bucket, on a soft
/// placeholder. Optional Premium badge at top left.
class MediaThumb extends StatelessWidget {
  const MediaThumb({super.key, required this.keyName, this.premium = false, this.iconSize = 40});
  final String? keyName;
  final bool premium;
  final double iconSize;
  @override
  Widget build(BuildContext context) {
    final api = AppScope.read(context).api;
    final direct = fvImage(keyName);
    return Stack(fit: StackFit.expand, children: [
      DecoratedBox(
        decoration: BoxDecoration(gradient: context.sky.wash),
        child: Center(child: CloudMark(size: iconSize * 1.15)),
      ),
      if (direct != null)
        Image.network(direct, fit: BoxFit.cover, errorBuilder: (_, _, _) => const SizedBox())
      else if (keyName != null)
        FutureBuilder<String?>(
          future: api.signedUrl('media', keyName),
          builder: (_, s) => s.data == null ? const SizedBox() : Image.network(s.data!, fit: BoxFit.cover, errorBuilder: (_, _, _) => const SizedBox()),
        ),
      if (premium) const Positioned(top: 10, left: 10, child: PremiumBadge()),
    ]);
  }
}

/// Columns for a poster grid: 3 on phones, more on wide screens.
int posterColumns(double width) => (width / 150).floor().clamp(3, 7);

/// Gaps and side padding of every poster grid.
const posterGap = 11.0;
const posterPad = 16.0;
const posterRunGap = 16.0;

/// Height of one grid row for [width] (the whole grid's width, padding included): the 2:3 poster plus the
/// title (2 lines) and, when shown, the channel name. Grows with the phone's text size.
double posterRowExtent(BuildContext context, double width, {bool showChannel = false}) {
  final t = MediaQuery.textScalerOf(context);
  final cols = posterColumns(width);
  final cardW = (width - posterPad * 2 - posterGap * (cols - 1)) / cols;
  return cardW * 3 / 2 + 9 + t.scale(13) * 1.25 * 2 + (showChannel ? 2 + t.scale(11) * 1.4 : 0) + 4;
}

/// Grid layout shared by Explore, Feed, search and More to watch.
SliverGridDelegate posterGridDelegate(BuildContext context, double width, {bool showChannel = false}) =>
    SliverGridDelegateWithFixedCrossAxisCount(
      crossAxisCount: posterColumns(width),
      mainAxisSpacing: posterRunGap,
      crossAxisSpacing: posterGap,
      mainAxisExtent: posterRowExtent(context, width, showChannel: showChannel),
    );

/// Netflix-style portrait poster: the thumbnail fills a 2:3 card (Premium crown top left, part
/// count top right), the title (and channel) below. Tapping opens the post.
class PosterTile extends StatelessWidget {
  const PosterTile({super.key, required this.post, this.queue = const [], this.showChannel = false, this.replace = false});
  final Json post;

  /// Posts in the order they are listed (the player's previous / next buttons).
  final List<String> queue;
  final bool showChannel;

  /// Open in place of the current page (More to watch on a post page).
  final bool replace;

  static const aspect = 2 / 3;

  @override
  Widget build(BuildContext context) {
    final c = postCover(post);
    final title = post['title'] as String? ?? '';
    final channel = (post['channels'] as Map?)?['name'] as String?;
    void open() {
      final route = MaterialPageRoute<void>(builder: (_) => PostScreen(postId: post['id'] as String, queue: queue));
      replace ? Navigator.pushReplacement(context, route) : Navigator.push(context, route);
    }

    return Semantics(
      label: title,
      button: true,
      excludeSemantics: true,
      child: PressScale(child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: open,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          AspectRatio(
            aspectRatio: aspect,
            child: DecoratedBox(
              decoration: BoxDecoration(borderRadius: BorderRadius.circular(17), boxShadow: C.lift),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(17),
                child: Stack(fit: StackFit.expand, children: [
                  MediaThumb(keyName: c.thumb, iconSize: 30),
                  if (c.premium) const Positioned(top: 7, left: 7, child: PremiumBadge(compact: true)),
                  if (c.parts > 1)
                    Positioned(bottom: 7, right: 7, child: ThumbPill('${c.parts}', icon: Icons.collections_outlined)),
                ]),
              ),
            ),
          ),
          const SizedBox(height: 9),
          Text(title, maxLines: 2, overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 13, letterSpacing: -.15, fontWeight: FontWeight.w700, height: 1.25, color: context.sky.text)),
          if (showChannel && channel != null && channel.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(channel, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: context.sky.muted, fontSize: 11)),
            ),
        ]),
      )),
    );
  }
}

/// A poster grid as a sliver (inside a CustomScrollView), with the shared sizing.
class PosterSliverGrid extends StatelessWidget {
  const PosterSliverGrid({super.key, required this.posts, required this.width, this.showChannel = false, this.replace = false,
      this.padding = const EdgeInsets.fromLTRB(posterPad, 0, posterPad, 16)});
  final List<Json> posts;
  final double width;
  final bool showChannel, replace;
  final EdgeInsets padding;
  @override
  Widget build(BuildContext context) {
    final queue = [for (final x in posts) x['id'] as String];
    return SliverPadding(
      padding: padding,
      sliver: SliverGrid(
        gridDelegate: posterGridDelegate(context, width, showChannel: showChannel),
        delegate: SliverChildBuilderDelegate(
          (_, i) => PosterTile(post: posts[i], queue: queue, showChannel: showChannel, replace: replace),
          childCount: posts.length,
        ),
      ),
    );
  }
}

/// One row of grey posters while the next page loads.
class PosterSkeletonRow extends StatelessWidget {
  const PosterSkeletonRow({super.key, required this.width, this.rows = 1});
  final double width;
  final int rows;
  @override
  Widget build(BuildContext context) {
    final cols = posterColumns(width);
    return SliverPadding(
      padding: const EdgeInsets.fromLTRB(posterPad, 0, posterPad, 24),
      sliver: SliverGrid(
        gridDelegate: posterGridDelegate(context, width),
        delegate: SliverChildBuilderDelegate(
          (_, _) => const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            AspectRatio(aspectRatio: PosterTile.aspect, child: Skeleton(radius: 17, margin: EdgeInsets.zero)),
            SizedBox(height: 8),
            Skeleton(height: 10, radius: 6, margin: EdgeInsets.only(right: 16)),
          ]),
          childCount: cols * rows,
        ),
      ),
    );
  }
}
