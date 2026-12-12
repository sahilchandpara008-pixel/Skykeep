import 'api.dart';
import 'flixvault.dart';
import 'status.dart';

/// Next / previous video for the player (like Flixvault's play queue).
///
/// Order is the channel page's order (newest first): "next" is the post below the current one. At the end of a
/// channel it moves on to the next channel (and "previous" to the channel before) in the Channels › Latest order,
/// skipping blocked channels (the server lists leave them out) and videos this viewer can't play (login or
/// Premium wall), and stops after a few channels instead of looping.
class PlayQueue {
  static const maxChannels = 6;

  /// The first post in [posts] after (dir 1) or before (dir -1) [currentId] that [playable] accepts. When
  /// [currentId] is null (another channel), searching starts at the list's start (dir 1) or end (dir -1).
  static Json? pickInList(List<Json> posts, String? currentId, int dir, bool Function(Json) playable) {
    assert(dir == 1 || dir == -1);
    final at = currentId == null ? -1 : posts.indexWhere((p) => p['id'] == currentId);
    var i = at >= 0 ? at + dir : (dir == 1 ? 0 : posts.length - 1);
    for (; i >= 0 && i < posts.length; i += dir) {
      if (playable(posts[i])) return posts[i];
    }
    return null;
  }

  /// Channel ids after [current] in direction [dir], at most [limit]; [current] itself is never returned.
  static List<String> channelsAfter(List<String> order, String current, int dir, {int limit = maxChannels}) {
    final at = order.indexOf(current);
    final out = <String>[];
    var i = at >= 0 ? at + dir : (dir == 1 ? 0 : order.length - 1);
    for (; i >= 0 && i < order.length && out.length < limit; i += dir) {
      if (order[i] != current) out.add(order[i]);
    }
    return out;
  }

  /// The neighbouring playable post of [current] (a post row), or null when there is none nearby.
  static Future<Json?> neighbor(Api api, Json current, int dir, bool Function(Json) playable) async {
    final channelId = current['channel_id'] as String?;
    if (channelId == null) return null;
    final same = (await api.fvChannelPage(channelId))?.posts ?? const <Json>[];
    // Only continue inside the channel when the current post is in its newest page; otherwise go on to the next channel.
    if (same.any((p) => p['id'] == current['id'])) {
      final inChannel = pickInList(same, current['id'] as String?, dir, playable);
      if (inChannel != null) return inChannel;
    }
    final order = [for (final c in await api.fvChannels(sort: 'latest')) c['id'] as String];
    for (final id in channelsAfter(order, channelId, dir)) {
      final posts = (await api.fvChannelPage(id))?.posts ?? const <Json>[];
      final found = pickInList(posts, null, dir, playable);
      if (found != null) return found;
    }
    return null;
  }
}

/// The post's first video item, or null (images only).
Json? firstVideo(Json post) {
  for (final i in (post['post_items'] as List?) ?? const []) {
    final m = Json.from(i as Map);
    if (m['kind'] != 'image' && !((m['mime'] as String?) ?? '').startsWith('image/')) return m;
  }
  return null;
}

/// Next / previous may only land on a video this viewer can actually play (full or preview; no login or
/// Premium wall on the way). The server checks again when it plays. While the status is not loaded yet nothing
/// is known about the viewer, so every video counts as playable.
bool playableInQueue(Json post, AppStatus s, {required bool guest}) {
  final v = firstVideo(post);
  if (v == null) return false;
  if (!s.loaded) return true;
  final a = playbackAccess(guest: guest, ads: s.hasAdsAccess, canPlayPremium: s.canPlayPremium,
      premium: v['is_premium'] == true, hasPreview: v['has_preview'] == true);
  return a == PlaybackAccess.full || a == PlaybackAccess.preview;
}
