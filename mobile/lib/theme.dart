import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// All colours live here — exact SkyKeep brand tokens (docs/brand/README.md).
class C {
  // brand
  static const primary = Color(0xFF2563EB);
  static const primaryDark = Color(0xFF1D4ED8);
  static const accent = Color(0xFF38BDF8); // sky
  static const navy = Color(0xFF080F20);
  static const navy2 = Color(0xFF111C30);
  static const darkCard = Color(0xFF142139);
  // light surfaces
  static const background = Color(0xFFF6F8FD);
  static const surface = Color(0xFFFFFFFF);
  static const surface2 = Color(0xFFE9EFF9); // tinted fills, chips, skeletons
  static const primarySoft = Color(0xFFE6EEFD);
  static const border = Color(0xFFDCE4F1);
  static const text = Color(0xFF101D38);
  static const muted = Color(0xFF53647E); // secondary copy
  // status (icons/fills use the token; text on white uses the darker *Text shade for contrast)
  static const success = Color(0xFF10B981);
  static const successText = Color(0xFF047857);
  static const warning = Color(0xFFF59E0B);
  static const warningText = Color(0xFFB45309);
  static const danger = Color(0xFFEF4444);
  static const dangerText = Color(0xFFB91C1C);
  static const gold = Color(0xFFF5C76A); // Premium only
  static const goldText = Color(0xFF9A6A00);
  static const folder = Color(0xFFF5C76A);
  static const lift = [BoxShadow(color: Color(0x18102A60), blurRadius: 14, offset: Offset(0, 5))];
  static const glow = [BoxShadow(color: Color(0x242563EB), blurRadius: 18, offset: Offset(0, 6))];
  static const skyline = LinearGradient(colors: [Color(0xFF10295A), primaryDark, primary],
      begin: Alignment.bottomLeft, end: Alignment.topRight);
  static const playerShade = LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter,
      colors: [Color(0xCC050C1C), Colors.transparent, Colors.transparent, Color(0xE6050C1C)], stops: [0, .34, .56, 1]);
  static const gradient = LinearGradient(colors: [Color(0xFF1371DF), primary, primaryDark], begin: Alignment.topLeft, end: Alignment.bottomRight);
  static const heroGradient = LinearGradient(colors: [Color(0xFFDBEAFE), Color(0xFFF0F7FF)], begin: Alignment.topLeft, end: Alignment.bottomRight);
  static const navyGradient = LinearGradient(colors: [Color(0xFF203F78), navy2, navy], begin: Alignment.topLeft, end: Alignment.bottomRight);
}

/// Semantic colours for surfaces, copy and icons. Solid brand fills stay blue in either mode.
class SkyPalette {
  const SkyPalette(this.dark);
  final bool dark;
  Color get background => dark ? C.navy : C.background;
  Color get surface => dark ? C.darkCard : C.surface;
  Color get surface2 => dark ? const Color(0xFF1C2D49) : C.surface2;
  Color get primarySoft => dark ? const Color(0xFF193662) : C.primarySoft;
  Color get border => dark ? const Color(0xFF293B59) : C.border;
  Color get text => dark ? const Color(0xFFF3F7FF) : C.text;
  Color get muted => dark ? const Color(0xFFAEBDDA) : C.muted;
  Color get link => dark ? const Color(0xFF87C6FF) : C.primaryDark;
  Color get successText => dark ? const Color(0xFF62E4C2) : C.successText;
  Color get dangerText => dark ? const Color(0xFFFFA8A8) : C.dangerText;
  Color get warningText => dark ? C.gold : C.warningText;
  Color get goldText => dark ? C.gold : C.goldText;
  LinearGradient get wash => LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight,
      colors: [primarySoft, surface, surface2]);
}

extension SkyTheme on BuildContext {
  SkyPalette get sky => SkyPalette(Theme.of(this).brightness == Brightness.dark);
}

ThemeData buildTheme({bool googleFonts = true, bool dark = false}) {
  final p = SkyPalette(dark);
  final brightness = dark ? Brightness.dark : Brightness.light;
  final base = ThemeData(
    useMaterial3: true,
    brightness: brightness,
    scaffoldBackgroundColor: p.background,
    colorScheme: ColorScheme.fromSeed(seedColor: C.primary, brightness: brightness,
      primary: p.link, secondary: p.link, surface: p.surface, error: C.danger,
      onPrimary: dark ? C.navy : Colors.white, onSurfaceVariant: p.muted, outlineVariant: p.border, onSurface: p.text, outline: p.border, primaryContainer: p.primarySoft,
    ),
    cardTheme: CardThemeData(
      color: p.surface, elevation: 1.5, surfaceTintColor: Colors.transparent, margin: EdgeInsets.zero, shadowColor: const Color(0x14153A80),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22), side: BorderSide(color: p.border)),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: p.background, foregroundColor: p.text, elevation: 0, scrolledUnderElevation: 0, centerTitle: false,
      titleTextStyle: TextStyle(fontFamily: 'Roboto', color: p.text, fontSize: 24, letterSpacing: -.7, fontWeight: FontWeight.w800),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: p.surface, elevation: 0, height: 74, indicatorColor: C.primary,
      surfaceTintColor: Colors.transparent,
      iconTheme: WidgetStateProperty.resolveWith((s) => IconThemeData(color: s.contains(WidgetState.selected) ? Colors.white : p.muted)),
      labelTextStyle: WidgetStateProperty.resolveWith((s) => TextStyle(fontFamily: 'Roboto', fontSize: 11.5,
          fontWeight: s.contains(WidgetState.selected) ? FontWeight.w600 : FontWeight.w500,
          color: s.contains(WidgetState.selected) ? p.link : p.muted)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true, fillColor: p.surface,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: p.border)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: p.border)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: C.primary, width: 1.5)),
    ),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(
      backgroundColor: C.primary, foregroundColor: Colors.white, minimumSize: const Size(64, 48),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)), textStyle: const TextStyle(fontFamily: 'Roboto', fontWeight: FontWeight.w600))),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(
      foregroundColor: p.link, minimumSize: const Size(64, 48), side: BorderSide(color: p.border),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)), textStyle: const TextStyle(fontFamily: 'Roboto', fontWeight: FontWeight.w600))),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: p.link)),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(backgroundColor: C.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(18)))),
    chipTheme: ChipThemeData(backgroundColor: p.surface, selectedColor: p.primarySoft, side: BorderSide(color: p.border),
        labelStyle: TextStyle(fontFamily: 'Roboto', color: p.text), shape: StadiumBorder()),
    listTileTheme: ListTileThemeData(iconColor: p.muted),
    bottomSheetTheme: BottomSheetThemeData(
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
        backgroundColor: p.surface, surfaceTintColor: Colors.transparent),
    dialogTheme: DialogThemeData(backgroundColor: p.surface, surfaceTintColor: Colors.transparent),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
    dividerTheme: DividerThemeData(color: p.border),
    dividerColor: p.border,
  );
  if (!googleFonts) return base;
  return base.copyWith(textTheme: base.textTheme.apply(fontFamily: GoogleFonts.inter().fontFamily));
}

/// The upward sweep of the launcher mark, repeated behind featured content.
class SkyBanner extends StatelessWidget {
  const SkyBanner({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => DecoratedBox(
        decoration: const BoxDecoration(gradient: C.skyline),
        child: CustomPaint(painter: const _SkySweep(), child: child),
      );
}

class _SkySweep extends CustomPainter {
  const _SkySweep();
  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width, h = size.height;
    for (final start in [.25, .53]) {
      final sweep = Path()
        ..moveTo(w * start, h)
        ..quadraticBezierTo(w * .88, h * .94, w, h * (start - .2))
        ..lineTo(w, h)..close();
      canvas.drawPath(sweep, Paint()..color = C.accent.withValues(alpha: .22));
    }
  }

  @override
  bool shouldRepaint(_SkySweep oldDelegate) => false;
}

/// Gradient call-to-action button.
class GradientButton extends StatelessWidget {
  const GradientButton({super.key, required this.label, required this.onPressed, this.icon});
  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      enabled: onPressed != null,
      child: AnimatedOpacity(
        duration: const Duration(milliseconds: 160),
        opacity: onPressed == null ? 0.5 : 1,
        child: DecoratedBox(
          decoration: BoxDecoration(gradient: C.gradient, borderRadius: BorderRadius.circular(18),
              boxShadow: onPressed == null ? null : C.glow),
          child: Material(
            type: MaterialType.transparency,
            child: InkWell(
              borderRadius: BorderRadius.circular(18),
              onTap: onPressed,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
                child: Row(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
                  if (icon != null) ...[Icon(icon, color: Colors.white, size: 20), const SizedBox(width: 8)],
                  Flexible(child: Text(label, textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600))),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Pill toggle used for Following/For You, Discover/Joined, Login/Sign up, Monthly/Yearly.
class PillTabs extends StatelessWidget {
  const PillTabs({super.key, required this.labels, required this.index, required this.onChanged});
  final List<String> labels;
  final int index;
  final ValueChanged<int> onChanged;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(color: context.sky.surface2, borderRadius: BorderRadius.circular(18)),
        child: Row(children: [
          for (var i = 0; i < labels.length; i++)
            Expanded(child: Semantics(
              selected: i == index, button: true,
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => onChanged(i),
                child: AnimatedContainer(
                  curve: Curves.easeOutCubic, duration: const Duration(milliseconds: 220),
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  decoration: BoxDecoration(color: i == index ? context.sky.surface : Colors.transparent,
                      boxShadow: i == index ? C.lift : null, borderRadius: BorderRadius.circular(14)),
                  child: Text(labels[i], textAlign: TextAlign.center, maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontWeight: FontWeight.w600, color: i == index ? context.sky.link : context.sky.muted)),
                ),
              ),
            )),
        ]),
      );
}

/// "Categories        See All >"
class SectionHeader extends StatelessWidget {
  const SectionHeader(this.title, {super.key, this.onSeeAll});
  final String title;
  final VoidCallback? onSeeAll;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 20, bottom: 10),
        child: Row(children: [
          Expanded(child: Text(title, style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: context.sky.text))),
          if (onSeeAll != null)
            TextButton(onPressed: onSeeAll, child: const Row(mainAxisSize: MainAxisSize.min, children: [Text('See all'), Icon(Icons.chevron_right, size: 18)])),
        ]),
      );
}

/// The SkyKeep mark: cloud shield with a play cutout (same as the launcher icon family).
class CloudMark extends StatelessWidget {
  const CloudMark({super.key, this.size = 32});
  final double size;
  @override
  Widget build(BuildContext context) => SizedBox(width: size, height: size * .84, child: CustomPaint(painter: _CloudPainter()));
}

class _CloudPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size s) {
    canvas.save();
    canvas.scale(s.width / 60);
    canvas.translate(-24, -28);
    final mark = Path()
      ..fillType = PathFillType.evenOdd
      ..moveTo(39, 69)..cubicTo(21, 69, 19, 44, 36, 41)..cubicTo(42, 23, 68, 24, 73, 43)
      ..cubicTo(89, 47, 86, 69, 70, 69)..lineTo(67, 69)..quadraticBezierTo(62, 75, 54, 79)
      ..quadraticBezierTo(46, 75, 41, 69)..close()
      ..moveTo(49, 44)..quadraticBezierTo(47, 43, 47, 46)..lineTo(47, 62)
      ..quadraticBezierTo(47, 65, 50, 63.5)..lineTo(65, 55.5)..quadraticBezierTo(67.5, 54, 65, 52.5)..close();
    canvas.drawPath(mark, Paint()..shader = C.gradient.createShader(const Rect.fromLTWH(24, 28, 60, 51)));
    canvas.clipPath(mark);
    canvas.drawPath(Path()..moveTo(39, 69)..quadraticBezierTo(58, 69, 75, 59)
        ..lineTo(86, 49)..lineTo(86, 80)..lineTo(39, 80)..close(), Paint()..color = C.accent);
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
