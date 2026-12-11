import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app_state.dart';
import '../config.dart';
import '../services/push.dart';
import '../theme.dart';
import 'policies.dart';

/// First launch: 18+ disclaimer with Terms & Privacy consent and the optional measurement choice (analytics and
/// Meta ad measurement), then Android's notification permission prompt. Shown once per install (and once more
/// for people who agreed before the 18+ confirmation existed); "I don't agree — Exit" closes the app. The guest
/// account is already created in the background. The measurement choice can be changed in Profile › Settings ›
/// Measurement preferences.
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
  Widget build(BuildContext context) => _accepted == true ? widget.child : ConsentScreen(onAgree: _agree);
}

class ConsentScreen extends StatelessWidget {
  const ConsentScreen({super.key, required this.onAgree});

  /// true: "Agree and continue" (also allows optional measurement); false: terms only.
  final void Function(bool allowMeasurement) onAgree;

  static const _points = [
    'You must be at least 18 years old to install and use ${Config.appName}.',
    'You are responsible for everything done with your account.',
    'Follow our Community Guidelines. If you don\'t, your content may be removed and your account may be limited or suspended.',
    'Videos are posted by channels on ${Config.appName}. Copyrights belong to their owners. If you own content that was '
        'posted without your permission, use Report in the app or email us with proof of ownership and we will remove it.',
  ];

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Container(
          decoration: const BoxDecoration(gradient: C.heroGradient),
          alignment: Alignment.center,
          padding: const EdgeInsets.all(20),
          child: SafeArea(child: Center(child: SingleChildScrollView(child: Container(
            constraints: const BoxConstraints(maxWidth: 440),
            padding: const EdgeInsets.fromLTRB(22, 28, 22, 22),
            decoration: BoxDecoration(color: C.surface, borderRadius: BorderRadius.circular(28), border: Border.all(color: C.border),
                boxShadow: const [BoxShadow(color: Color(0x1A0F172A), blurRadius: 24, offset: Offset(0, 8))]),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Center(child: CloudMark(size: 84)),
              const SizedBox(height: 18),
              const Text('Terms of Service and Privacy Policy', textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: C.text)),
              const SizedBox(height: 12),
              Row(children: [
                Container(
                  width: 44, height: 44, alignment: Alignment.center,
                  decoration: BoxDecoration(gradient: C.gradient, borderRadius: BorderRadius.circular(14)),
                  child: const Text('18+', style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800)),
                ),
                const SizedBox(width: 12),
                const Expanded(child: Text('For adults only. Please read before you continue.',
                    style: TextStyle(fontWeight: FontWeight.w700, color: C.text))),
              ]),
              const SizedBox(height: 12),
              for (final p in _points)
                Padding(padding: const EdgeInsets.only(bottom: 8), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Container(width: 6, height: 6, margin: const EdgeInsets.only(top: 7, right: 10),
                      decoration: const BoxDecoration(color: C.primary, shape: BoxShape.circle)),
                  Expanded(child: Text(p, style: const TextStyle(color: C.text, height: 1.4))),
                ])),
              const SizedBox(height: 4),
              const Text(
                  'Welcome to ${Config.appName}. By using this app, you acknowledge that you understand how we collect, use and '
                  'protect your personal data, as well as your rights and responsibilities as a user. '
                  'Please review and accept our Privacy Policy and Terms & Conditions. Either button accepts the terms. '
                  '"Agree and continue" also allows optional app analytics and ad measurement with Meta (app activity, '
                  'a random install ID, the advertising ID and basic device information). You can change this anytime in '
                  'Profile › Settings › Measurement preferences.',
                  textAlign: TextAlign.center, style: TextStyle(color: C.muted, height: 1.45)),
              Wrap(alignment: WrapAlignment.center, children: [
                TextButton(onPressed: () => openPolicy(context, Policy.privacy), child: const Text('Privacy Policy')),
                TextButton(onPressed: () => openPolicy(context, Policy.terms), child: const Text('Terms & Conditions')),
                TextButton(onPressed: () => openPolicy(context, Policy.community), child: const Text('Community Guidelines')),
              ]),
              const SizedBox(height: 8),
              GradientButton(label: 'Agree and continue', onPressed: () => onAgree(true)),
              const SizedBox(height: 8),
              OutlinedButton(onPressed: () => onAgree(false), child: const Text('Continue without optional sharing')),
              const SizedBox(height: 4),
              // Under 18 or doesn't accept: leave the app.
              TextButton(
                style: TextButton.styleFrom(foregroundColor: C.muted),
                onPressed: () => SystemNavigator.pop(),
                child: const Text("I don't agree — Exit"),
              ),
              const Text('Either "Agree" button confirms you are 18 or older and accept the Terms and Privacy Policy.',
                  textAlign: TextAlign.center, style: TextStyle(color: C.muted, fontSize: 12)),
            ]),
          )))),
        ),
      );
}
