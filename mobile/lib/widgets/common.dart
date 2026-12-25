import 'package:flutter/material.dart';

import '../config.dart';
import '../services/status.dart';
import '../theme.dart';

class Logo extends StatelessWidget {
  const Logo({super.key, this.size = 32, this.wordmark = false});
  final double size;
  final bool wordmark;
  @override
  Widget build(BuildContext context) => Semantics(
        label: '${Config.appName} logo',
        excludeSemantics: true,
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          CloudMark(size: size),
          if (wordmark) ...[
            const SizedBox(width: 6),
            Text(Config.appName, style: TextStyle(fontSize: size * .65, fontWeight: FontWeight.w800, color: context.sky.text, letterSpacing: -.8)),
          ],
        ]),
      );
}

/// Tonal placeholder with a single soft reveal.
class Skeleton extends StatelessWidget {
  const Skeleton({super.key, this.height = 72, this.width, this.radius = 16, this.margin = const EdgeInsets.only(bottom: 12)});
  final double height;
  final double? width;
  final double radius;
  final EdgeInsets margin;
  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: .55, end: 1),
        duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 340),
        builder: (_, value, child) => Opacity(opacity: value, child: child),
        child: Container(
          height: height,
          width: width,
          margin: margin,
          decoration: BoxDecoration(gradient: context.sky.wash, borderRadius: BorderRadius.circular(radius)),
          foregroundDecoration: BoxDecoration(color: context.sky.surface2.withValues(alpha: .38), borderRadius: BorderRadius.circular(radius)),
        ),
      );
}

/// Loading placeholder shaped like the list that is coming: video cards (16:9 + two lines) or, with
/// [tiles], channel rows (round avatar + two lines), so the screen doesn't jump when it arrives.
class SkeletonList extends StatelessWidget {
  const SkeletonList({super.key, this.count = 6, this.tiles = false});
  final int count;
  final bool tiles;
  @override
  Widget build(BuildContext context) => Semantics(
        label: 'Loading',
        child: ListView.separated(
          padding: const EdgeInsets.all(16),
          physics: const AlwaysScrollableScrollPhysics(),
          itemCount: tiles ? count : (count / 2).ceil().clamp(1, 4),
          separatorBuilder: (_, _) => SizedBox(height: tiles ? 16 : 24),
          itemBuilder: (_, _) => tiles
              ? const Row(children: [
                  Skeleton(width: 52, height: 52, radius: 26, margin: EdgeInsets.zero),
                  SizedBox(width: 12),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Skeleton(width: 160, height: 14, radius: 8, margin: EdgeInsets.only(bottom: 8)),
                    Skeleton(width: 100, height: 11, radius: 8, margin: EdgeInsets.zero),
                  ])),
                ])
              : const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  AspectRatio(aspectRatio: 16 / 9, child: Skeleton(radius: 18, margin: EdgeInsets.zero)),
                  SizedBox(height: 12),
                  Skeleton(width: 220, height: 15, radius: 8, margin: EdgeInsets.only(bottom: 8)),
                  Skeleton(width: 140, height: 12, radius: 8, margin: EdgeInsets.zero),
                ]),
        ),
      );
}

/// Empty list: icon in a soft rounded square, a title and a muted line under it.
class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.message, this.action});
  final IconData icon;
  final String title;
  final String? message;
  final Widget? action;
  @override
  Widget build(BuildContext context) => ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(32, 56, 32, 32),
        children: [
          Center(child: Container(
            width: 88,
            height: 88,
            decoration: BoxDecoration(gradient: context.sky.wash, borderRadius: BorderRadius.circular(30), boxShadow: C.lift),
            child: Icon(icon, size: 40, color: context.sky.link),
          )),
          const SizedBox(height: 20),
          Text(title, textAlign: TextAlign.center, style: TextStyle(fontSize: 19, letterSpacing: -.4, fontWeight: FontWeight.w800, color: context.sky.text)),
          if (message != null) ...[
            const SizedBox(height: 6),
            Text(message!, textAlign: TextAlign.center, style: TextStyle(fontSize: 14.5, height: 1.5, color: context.sky.muted)),
          ],
          if (action != null) ...[const SizedBox(height: 20), Center(child: action!)],
        ],
      );
}

/// Load failed: red-tinted circle, the message and a "Retry" button.
class ErrorRetry extends StatelessWidget {
  const ErrorRetry({super.key, required this.onRetry, this.message = 'Something went wrong.'});
  final VoidCallback onRetry;
  final String message;
  @override
  Widget build(BuildContext context) => ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(32, 56, 32, 32),
        children: [
          Center(child: Container(
            width: 80,
            height: 80,
            decoration: BoxDecoration(color: C.danger.withValues(alpha: .1), shape: BoxShape.circle),
            child: const Icon(Icons.cloud_off_rounded, size: 38, color: C.danger),
          )),
          const SizedBox(height: 18),
          Text(message, textAlign: TextAlign.center, style: TextStyle(fontSize: 15, color: context.sky.muted)),
          const SizedBox(height: 18),
          Center(child: FilledButton.icon(onPressed: onRetry, icon: const Icon(Icons.refresh_rounded), label: const Text('Retry'))),
        ],
      );
}

class StorageMeter extends StatelessWidget {
  const StorageMeter({super.key, required this.used, required this.quota});
  final int used, quota;
  @override
  Widget build(BuildContext context) {
    final pct = quota == 0 ? 0.0 : (used / quota).clamp(0.0, 1.0);
    return Semantics(
      label: 'Storage ${formatBytes(used)} of ${formatBytes(quota)} used',
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Icon(Icons.cloud, color: context.sky.link, size: 20),
          const SizedBox(width: 8),
          Expanded(child: Text('${formatBytes(used)} of ${formatBytes(quota)} used', style: const TextStyle(fontWeight: FontWeight.w500))),
        ]),
        const SizedBox(height: 8),
        ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: LinearProgressIndicator(value: pct, minHeight: 8, backgroundColor: context.sky.surface2,
              color: pct > 0.9 ? C.danger : context.sky.link),
        ),
      ]),
    );
  }
}

/// Circular "8%" storage ring (Cloud tab).
class StorageRing extends StatelessWidget {
  const StorageRing({super.key, required this.used, required this.quota, this.size = 72});
  final int used, quota;
  final double size;
  @override
  Widget build(BuildContext context) {
    final pct = quota == 0 ? 0.0 : (used / quota).clamp(0.0, 1.0);
    final label = quota == 0 ? '0%' : pct > 0 && pct < .01 ? '<1%' : '${(pct * 100).round()}%';
    return SizedBox(width: size, height: size, child: Stack(fit: StackFit.expand, children: [
      CircularProgressIndicator(value: pct, strokeWidth: 9, backgroundColor: context.sky.primarySoft, strokeCap: StrokeCap.round,
          color: pct > .9 ? C.danger : context.sky.link),
      Center(child: Text(label, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: context.sky.text))),
    ]));
  }
}

/// The Premium mark (Flixvault's shape in SkyKeep's gold): a small rounded tag with a crown and PREMIUM.
/// [compact] is the crown alone, for thumbnails and poster corners. Used everywhere premium content is shown.
class PremiumBadge extends StatelessWidget {
  const PremiumBadge({super.key, this.compact = false});
  final bool compact;
  @override
  Widget build(BuildContext context) => Semantics(
        label: 'Premium',
        excludeSemantics: true,
        child: Container(
          padding: EdgeInsets.symmetric(horizontal: compact ? 4 : 7, vertical: 4),
          decoration: BoxDecoration(
            color: C.gold,
            borderRadius: BorderRadius.circular(compact ? 8 : 7),
            boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 6, offset: Offset(0, 2))],
          ),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Icon(Icons.workspace_premium_rounded, size: compact ? 13 : 12, color: C.navy),
            if (!compact) ...[
              const SizedBox(width: 3),
              const Text('PREMIUM', textScaler: TextScaler.noScaling,
                  style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, letterSpacing: .3, color: C.navy, height: 1.1)),
            ],
          ]),
        ),
      );
}

/// Part count on multi-item thumbnails.
class ThumbPill extends StatelessWidget {
  const ThumbPill(this.text, {super.key, this.icon});
  final String text;
  final IconData? icon;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
        decoration: BoxDecoration(color: C.navy.withValues(alpha: .78), borderRadius: BorderRadius.circular(6)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (icon != null) ...[Icon(icon, size: 12, color: Colors.white), const SizedBox(width: 3)],
          Text(text, textScaler: TextScaler.noScaling,
              style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w600)),
        ]),
      );
}

/// Round play button over video thumbnails.
class PlayOverlay extends StatelessWidget {
  const PlayOverlay({super.key, this.size = 44, this.filled = false});
  final double size;

  /// Brand-blue disc with a glow (the post page's big play button).
  final bool filled;
  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: filled ? C.primary : C.navy.withValues(alpha: .6),
          shape: BoxShape.circle,
          border: filled ? null : Border.all(color: const Color(0x33FFFFFF)),
          boxShadow: filled ? const [BoxShadow(color: Color(0x732563EB), blurRadius: 30, offset: Offset(0, 8))] : null,
        ),
        child: Icon(Icons.play_arrow_rounded, color: Colors.white, size: size * .62),
      );
}

/// Bottom fade over thumbnails so overlay text stays readable.
const thumbScrim = LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0x000B1220), Color(0x990B1220)]);

/// Slight shrink while pressed, for cards and tiles. Does not change taps.
class PressScale extends StatefulWidget {
  const PressScale({super.key, required this.child});
  final Widget child;
  @override
  State<PressScale> createState() => _PressScaleState();
}

class _PressScaleState extends State<PressScale> {
  bool _down = false;
  @override
  Widget build(BuildContext context) => Listener(
        onPointerDown: (_) => setState(() => _down = true),
        onPointerUp: (_) => setState(() => _down = false),
        onPointerCancel: (_) => setState(() => _down = false),
        child: AnimatedScale(scale: _down && !MediaQuery.disableAnimationsOf(context) ? .965 : 1, duration: const Duration(milliseconds: 120), curve: Curves.easeOut, child: widget.child),
      );
}

/// A description: the first few words, then "… see more" (tap to show all, "see less" to fold it again).
class ExpandableCaption extends StatefulWidget {
  const ExpandableCaption({super.key, required this.text, required this.style, this.words = 24});
  final String text;
  final TextStyle style;
  final int words;
  @override
  State<ExpandableCaption> createState() => _ExpandableCaptionState();
}

class _ExpandableCaptionState extends State<ExpandableCaption> {
  bool _open = false;
  @override
  Widget build(BuildContext context) {
    final text = widget.text.trim();
    final parts = text.split(RegExp(r'\s+'));
    if (parts.length <= widget.words) return Text(text, style: widget.style);
    return GestureDetector(
      onTap: () => setState(() => _open = !_open),
      child: Text.rich(TextSpan(style: widget.style, children: [
        TextSpan(text: _open ? '$text ' : '${parts.take(widget.words).join(' ')}… '),
        TextSpan(text: _open ? 'see less' : 'see more', style: TextStyle(color: context.sky.link, fontWeight: FontWeight.w600)),
      ])),
    );
  }
}

/// "More to watch" style heading: title, an optional muted line.
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.text, {super.key, this.subtitle, this.trailing, this.padding = const EdgeInsets.fromLTRB(16, 20, 12, 12)});
  final String text;
  final String? subtitle;
  final Widget? trailing;
  final EdgeInsets padding;
  @override
  Widget build(BuildContext context) => Padding(
        padding: padding,
        child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Semantics(header: true, child: Text(text,
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: context.sky.text, letterSpacing: -.6))),
            if (subtitle != null) ...[
              const SizedBox(height: 4),
              Text(subtitle!, style: TextStyle(color: context.sky.muted, fontSize: 12.5)),
            ],
          ])),
          ?trailing,
        ]),
      );
}

void toast(BuildContext context, String msg) =>
    ScaffoldMessenger.of(context)..hideCurrentSnackBar()..showSnackBar(SnackBar(content: Text(msg)));

String friendlyError(Object e) {
  final s = e.toString();
  final m = RegExp(r'message: ([^,)]+)').firstMatch(s);
  return (m?.group(1) ?? s).replaceFirst('Exception: ', '');
}

// ---- Popups and settings sections (Flixvault's layout, SkyKeep's colours) ----

/// The card every SkyKeep popup sits on: 24 px rounded, thin border, clipped.
class PopupCard extends StatelessWidget {
  const PopupCard({super.key, required this.child, this.radius = 24, this.inset = const EdgeInsets.symmetric(horizontal: 20, vertical: 24)});
  final Widget child;
  final double radius;
  final EdgeInsets inset;
  @override
  Widget build(BuildContext context) => Dialog(
        insetPadding: inset,
        clipBehavior: Clip.antiAlias,
        backgroundColor: context.sky.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(radius), side: BorderSide(color: context.sky.border)),
        child: child,
      );
}

/// Rounded square with the brand gradient: "18+" on the disclaimer, an icon on the other popups.
class IconBadge extends StatelessWidget {
  const IconBadge({super.key, this.icon, this.label, this.size = 52, this.radius = 16});
  final IconData? icon;
  final String? label;
  final double size, radius;
  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(gradient: C.gradient, borderRadius: BorderRadius.circular(radius)),
        child: label != null
            ? Text(label!, style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800))
            : Icon(icon, color: Colors.white, size: size * .5),
      );
}

/// Badge, title and a muted line under it (popup and page headers).
class PopupHeader extends StatelessWidget {
  const PopupHeader({super.key, required this.badge, required this.title, this.subtitle, this.trailing, this.titleSize = 24});
  final Widget badge;
  final String title;
  final String? subtitle;
  final Widget? trailing;
  final double titleSize;
  @override
  Widget build(BuildContext context) => Row(children: [
        badge,
        const SizedBox(width: 14),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: TextStyle(fontSize: titleSize, fontWeight: FontWeight.w800, color: context.sky.text, letterSpacing: -.4)),
          if (subtitle != null) ...[
            const SizedBox(height: 2),
            Text(subtitle!, style: TextStyle(fontSize: 13, color: context.sky.muted)),
          ],
        ])),
        if (trailing != null) ...[const SizedBox(width: 8), trailing!],
      ]);
}

/// One point of a list with a small brand-blue dot.
class DotPoint extends StatelessWidget {
  const DotPoint(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(width: 6, height: 6, margin: const EdgeInsets.only(top: 8, right: 12),
              decoration: BoxDecoration(color: context.sky.link, shape: BoxShape.circle)),
          Expanded(child: Text(text, style: TextStyle(fontSize: 14.5, height: 1.5, color: context.sky.text))),
        ]),
      );
}

/// "✓ 2 TB cloud storage" row.
class TickRow extends StatelessWidget {
  const TickRow(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(children: [
          const Icon(Icons.check_circle_rounded, size: 18, color: C.success),
          const SizedBox(width: 10),
          Expanded(child: Text(text, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: context.sky.text))),
        ]),
      );
}

/// Small bold blue link inside fine print ("Terms · Privacy · Guidelines").
class MiniLink extends StatelessWidget {
  const MiniLink(this.text, this.onTap, {super.key, this.fontSize = 13});
  final String text;
  final VoidCallback onTap;
  final double fontSize;
  @override
  Widget build(BuildContext context) => Semantics(
        link: true,
        child: InkWell(
          borderRadius: BorderRadius.circular(6),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
            child: Text(text, style: TextStyle(fontSize: fontSize, fontWeight: FontWeight.w600, color: context.sky.link)),
          ),
        ),
      );
}

/// Links separated by dots: Terms · Privacy · Guidelines.
class DotLinks extends StatelessWidget {
  const DotLinks(this.links, {super.key, this.alignment = WrapAlignment.start});
  final List<(String, VoidCallback)> links;
  final WrapAlignment alignment;
  @override
  Widget build(BuildContext context) => Wrap(
        spacing: 6,
        runSpacing: 2,
        alignment: alignment,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          for (final (i, l) in links.indexed) ...[
            if (i > 0) Text('·', style: TextStyle(color: context.sky.muted)),
            MiniLink(l.$1, l.$2),
          ],
        ],
      );
}

/// A settings group: small muted heading and a card holding its rows (separated by thin lines).
class SettingsGroup extends StatelessWidget {
  const SettingsGroup({super.key, required this.title, required this.children});
  final String title;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 0, 4, 8),
            child: Semantics(header: true,
                child: Text(title.toUpperCase(), style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: context.sky.muted, letterSpacing: .6))),
          ),
          Card(clipBehavior: Clip.antiAlias, child: Column(children: [
            for (final (i, c) in children.indexed) ...[
              if (i > 0) Divider(height: 1, indent: 16, endIndent: 16, color: context.sky.border),
              c,
            ],
          ])),
        ]),
      );
}

/// A settings row: icon, title, optional subtitle, chevron (or another trailing icon).
class SettingsTile extends StatelessWidget {
  const SettingsTile({super.key, required this.icon, required this.title, this.subtitle, this.trailing = Icons.chevron_right, required this.onTap});
  final IconData icon;
  final String title;
  final String? subtitle;
  final IconData trailing;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => ListTile(
        minVerticalPadding: 10,
        leading: Container(width: 38, height: 38, alignment: Alignment.center,
            decoration: BoxDecoration(color: context.sky.primarySoft, borderRadius: BorderRadius.circular(13)),
            child: Icon(icon, color: context.sky.link, size: 21)),
        title: Text(title, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500, color: context.sky.text)),
        subtitle: subtitle == null ? null : Text(subtitle!, style: TextStyle(color: context.sky.muted)),
        trailing: Icon(trailing, color: context.sky.muted),
        onTap: onTap,
      );
}

/// Primary popup button (54 px, 16 px corners), optionally with an icon.
class PopupPrimaryButton extends StatelessWidget {
  const PopupPrimaryButton({super.key, required this.label, required this.onPressed, this.icon});
  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  @override
  Widget build(BuildContext context) {
    final style = FilledButton.styleFrom(
      minimumSize: const Size.fromHeight(54),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      textStyle: const TextStyle(fontFamily: 'Roboto', fontSize: 16, fontWeight: FontWeight.w700, letterSpacing: .1),
    );
    final text = Text(label, textAlign: TextAlign.center);
    return icon == null
        ? FilledButton(style: style, onPressed: onPressed, child: text)
        : FilledButton.icon(style: style, onPressed: onPressed, icon: Icon(icon, size: 20), label: text);
  }
}
