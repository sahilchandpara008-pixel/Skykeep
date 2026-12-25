import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app_state.dart';
import '../config.dart';
import '../services/push.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'policies.dart';

/// First launch: the 18+ disclaimer popup over the app (Terms & Privacy consent and the optional measurement choice:
/// analytics and Meta ad measurement), then Android's notification permission prompt. Shown once per install (and
/// once more for people who agreed before the 18+ confirmation existed); it cannot be dismissed, and "I don't
/// agree — Exit" closes the app. The guest account is already created in the background. The measurement choice can
/// be changed in Profile › Settings › Measurement preferences.
class WelcomeGate extends StatefulWidget {
  const WelcomeGate({super.key, required this.child});
  final Widget child;
  static const prefKey = 'terms_accepted_v1';
  static const ageKey = 'age_confirmed_v1';
  static const _perm = MethodChannel('app/perm');

  /// Android 13+ shows "Allow SkyKeep to send you notifications?"; older versions allow by default.
  /// The answer (allowed / denied) is reported to the server for the admin's numbers.
  static Future<void> askNotifications() async {
    String? status;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(Push.askedKey, true);
      status = await _perm.invokeMethod<String>('notifications');
    } catch (_) {/* not on Android / tests */}
    unawaited(Push.reportPermission(status: status));
  }

  @override
  State<WelcomeGate> createState() => _WelcomeGateState();
}

class _WelcomeGateState extends State<WelcomeGate> {
  bool? _accepted;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final prefs = AppScope.read(context).prefs;
    _accepted ??= (prefs.getBool(WelcomeGate.prefKey) ?? false) && (prefs.getBool(WelcomeGate.ageKey) ?? false);
  }

  Future<void> _agree(bool allowMeasurement) async {
    final app = AppScope.read(context);
    await app.prefs.setBool(WelcomeGate.prefKey, true);
    await app.prefs.setBool(WelcomeGate.ageKey, true);
    if (!mounted) return;
    setState(() => _accepted = true);
    unawaited(app.measurement.save(analytics: allowMeasurement, advertising: allowMeasurement));
    await WelcomeGate.askNotifications();
    unawaited(Push.register());
  }

  @override
  Widget build(BuildContext context) {
    final open = _accepted != true;
    // The app stays underneath (same element before and after agreeing); until then the popup blocks it.
    return Stack(fit: StackFit.expand, children: [
      ExcludeSemantics(excluding: open, child: widget.child),
      if (open) ...[
        ModalBarrier(dismissible: false, color: C.navy.withValues(alpha: .55)),
        SafeArea(child: ConsentDialog(onAgree: _agree)),
      ],
    ]);
  }
}

/// The first-run disclaimer popup: "18+" badge, the points to read, contact and policy links, then the choice.
class ConsentDialog extends StatelessWidget {
  const ConsentDialog({super.key, required this.onAgree});

  /// true: "Agree and continue" (also allows optional measurement); false: terms only.
  final void Function(bool allowMeasurement) onAgree;

  static const points = [
    'You must be at least 18 years old to install and use ${Config.appName}.',
    'You are responsible for everything done with your account.',
    'Follow our Community Guidelines. If you don\'t, your content may be removed and your account may be limited or suspended.',
    'Videos are posted by channels on ${Config.appName}. Copyrights belong to their owners. If you own content that was '
        'posted without your permission, use Report in the app or email us with proof of ownership and we will remove it.',
  ];

  @override
  Widget build(BuildContext context) {
    const header = Padding(
      padding: EdgeInsets.fromLTRB(22, 22, 22, 0),
      child: PopupHeader(badge: IconBadge(label: '18+'), title: 'Disclaimer', subtitle: 'Please read before you continue'),
    );
    final body = Padding(
      padding: const EdgeInsets.fromLTRB(22, 20, 22, 6),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        for (final p in points) DotPoint(p),
        const _OptionalSharing(),
        const SizedBox(height: 14),
        Text('Contact: ${Config.supportEmail}', style: TextStyle(fontSize: 13, color: context.sky.muted)),
        const SizedBox(height: 8),
        DotLinks([
          ('Terms', () => openPolicy(context, Policy.terms)),
          ('Privacy', () => openPolicy(context, Policy.privacy)),
          ('Guidelines', () => openPolicy(context, Policy.community)),
        ]),
      ]),
    );
    final footer = Container(
      padding: const EdgeInsets.fromLTRB(22, 14, 22, 18),
      decoration: BoxDecoration(border: Border(top: BorderSide(color: context.sky.border))),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        PopupPrimaryButton(icon: Icons.verified_user_rounded, label: 'Agree and continue', onPressed: () => onAgree(true)),
        const SizedBox(height: 8),
        OutlinedButton(
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(46),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
          onPressed: () => onAgree(false),
          child: const Text('Continue without optional sharing', textAlign: TextAlign.center),
        ),
        const SizedBox(height: 4),
        // Under 18 or doesn't accept: leave the app.
        TextButton(
          style: TextButton.styleFrom(foregroundColor: context.sky.muted, minimumSize: const Size.fromHeight(46),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              textStyle: const TextStyle(fontFamily: 'Roboto', fontSize: 15, fontWeight: FontWeight.w600)),
          onPressed: () => SystemNavigator.pop(),
          child: const Text("I don't agree — Exit"),
        ),
        const SizedBox(height: 4),
        Text('Either "Agree" button confirms you are 18 or older and accept the Terms and Privacy Policy.',
            textAlign: TextAlign.center, style: TextStyle(fontSize: 11.5, height: 1.4, color: context.sky.muted)),
      ]),
    );
    // Buttons stay fixed under the scrolling points; with very large text or a short screen everything scrolls.
    final roomy = MediaQuery.textScalerOf(context).scale(10) <= 13 && MediaQuery.sizeOf(context).height >= 600;
    return PopupCard(
      child: roomy
          ? Column(mainAxisSize: MainAxisSize.min, children: [header, Flexible(child: SingleChildScrollView(child: body)), footer])
          : SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [header, body, footer])),
    );
  }
}

/// The optional measurement choice, explained inside the disclaimer (the two Agree buttons below set it).
class _OptionalSharing extends StatelessWidget {
  const _OptionalSharing();
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(gradient: context.sky.wash, borderRadius: BorderRadius.circular(18), border: Border.all(color: context.sky.border)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(Icons.insights_rounded, color: context.sky.link, size: 20),
          SizedBox(width: 10),
          Expanded(child: Text.rich(TextSpan(
            text: 'Optional sharing\n',
            style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5, color: context.sky.text),
            children: [
              TextSpan(
                text: '"Agree and continue" also allows app analytics and ad measurement with Meta (app activity, a random '
                    'install ID, the advertising ID and basic device information). You can change this anytime in '
                    'Profile › Settings › Measurement preferences.',
                style: TextStyle(fontWeight: FontWeight.w400, fontSize: 12.5, height: 1.45, color: context.sky.muted),
              ),
            ],
          ))),
        ]),
      );
}
