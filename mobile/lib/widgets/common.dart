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
            Text(Config.appName, style: TextStyle(fontSize: size * .62, fontWeight: FontWeight.w800, color: C.text, letterSpacing: -.3)),
          ],
        ]),
      );
}

class Skeleton extends StatelessWidget {
  const Skeleton({super.key, this.height = 72});
  final double height;
  @override
  Widget build(BuildContext context) => Container(
        height: height,
        margin: const EdgeInsets.only(bottom: 12),
        decoration: BoxDecoration(color: C.surface2, borderRadius: BorderRadius.circular(16)),
      );
}

class SkeletonList extends StatelessWidget {
  const SkeletonList({super.key, this.count = 6});
  final int count;
  @override
  Widget build(BuildContext context) => ListView(
        padding: const EdgeInsets.all(16),
        physics: const AlwaysScrollableScrollPhysics(),
        children: [for (var i = 0; i < count; i++) const Skeleton()],
      );
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.message, this.action});
  final IconData icon;
  final String title;
  final String? message;
  final Widget? action;
  @override
  Widget build(BuildContext context) => ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(32),
        children: [
          const SizedBox(height: 48),
          Icon(icon, size: 56, color: C.muted),
          const SizedBox(height: 12),
          Text(title, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium),
          if (message != null) ...[
            const SizedBox(height: 6),
            Text(message!, textAlign: TextAlign.center, style: const TextStyle(color: C.muted)),
          ],
          if (action != null) ...[const SizedBox(height: 16), Center(child: action!)],
        ],
      );
}

class ErrorRetry extends StatelessWidget {
  const ErrorRetry({super.key, required this.onRetry, this.message = 'Something went wrong.'});
  final VoidCallback onRetry;
  final String message;
  @override
  Widget build(BuildContext context) => EmptyState(
        icon: Icons.cloud_off, title: message,
        action: OutlinedButton(onPressed: onRetry, child: const Text('Retry')),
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
          const Icon(Icons.cloud, color: C.primary, size: 20),
          const SizedBox(width: 8),
          Expanded(child: Text('${formatBytes(used)} of ${formatBytes(quota)} used', style: const TextStyle(fontWeight: FontWeight.w500))),
        ]),
        const SizedBox(height: 8),
        ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: LinearProgressIndicator(value: pct, minHeight: 8, backgroundColor: C.surface2,
              color: pct > 0.9 ? C.danger : C.primary),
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
      CircularProgressIndicator(value: pct, strokeWidth: 7, backgroundColor: C.primarySoft, strokeCap: StrokeCap.round,
          color: pct > .9 ? C.danger : C.primary),
      Center(child: Text(label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: C.text))),
    ]));
  }
}

class PremiumBadge extends StatelessWidget {
  const PremiumBadge({super.key});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        decoration: BoxDecoration(color: C.gold, borderRadius: BorderRadius.circular(20)),
        child: const Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.workspace_premium, color: C.navy, size: 14),
          SizedBox(width: 4),
          Text('Premium', style: TextStyle(color: C.navy, fontSize: 12, fontWeight: FontWeight.w700)),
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
        backgroundColor: C.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(radius), side: const BorderSide(color: C.border)),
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
          Text(title, style: TextStyle(fontSize: titleSize, fontWeight: FontWeight.w800, color: C.text, letterSpacing: -.4)),
          if (subtitle != null) ...[
            const SizedBox(height: 2),
            Text(subtitle!, style: const TextStyle(fontSize: 13, color: C.muted)),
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
              decoration: const BoxDecoration(color: C.primary, shape: BoxShape.circle)),
          Expanded(child: Text(text, style: const TextStyle(fontSize: 14.5, height: 1.5, color: C.text))),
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
          Expanded(child: Text(text, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: C.text))),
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
            child: Text(text, style: TextStyle(fontSize: fontSize, fontWeight: FontWeight.w600, color: C.primary)),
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
            if (i > 0) const Text('·', style: TextStyle(color: C.muted)),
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
                child: Text(title.toUpperCase(), style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: C.muted, letterSpacing: .6))),
          ),
          Card(clipBehavior: Clip.antiAlias, child: Column(children: [
            for (final (i, c) in children.indexed) ...[
              if (i > 0) const Divider(height: 1, indent: 16, endIndent: 16, color: C.border),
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
        leading: Icon(icon, color: C.primary),
        title: Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w500, color: C.text)),
        subtitle: subtitle == null ? null : Text(subtitle!, style: const TextStyle(color: C.muted)),
        trailing: Icon(trailing, color: C.muted),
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
