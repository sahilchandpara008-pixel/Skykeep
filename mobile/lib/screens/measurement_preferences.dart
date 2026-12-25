import 'package:flutter/material.dart';

import '../app_state.dart';
import '../config.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'checkout.dart' show emailSupport;
import 'policies.dart';

/// Profile › Settings › Measurement preferences: the optional sharing choices from the first-run consent.
class MeasurementPreferencesScreen extends StatefulWidget {
  const MeasurementPreferencesScreen({super.key});
  @override
  State<MeasurementPreferencesScreen> createState() => _MeasurementPreferencesScreenState();
}

class _MeasurementPreferencesScreenState extends State<MeasurementPreferencesScreen> {
  late final _m = AppScope.read(context).measurement;
  late bool _usage = _m.analytics, _ads = _m.advertising;
  bool _saving = false;

  Future<void> _save(bool usage, bool ads) async {
    setState(() => _saving = true);
    await _m.save(analytics: usage, advertising: ads);
    if (!mounted) return;
    toast(context, 'Choices saved');
    Navigator.pop(context);
  }

  TextStyle get _sub => TextStyle(color: context.sky.muted, height: 1.5);

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Measurement preferences')),
        body: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
          Container(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 2),
            decoration: BoxDecoration(gradient: context.sky.wash, borderRadius: BorderRadius.circular(24), border: Border.all(color: context.sky.border)),
            child: const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              PopupHeader(badge: IconBadge(icon: Icons.privacy_tip_rounded), title: 'Your choice, your privacy',
                  subtitle: 'Analytics and Meta ad measurement', titleSize: 20),
              SizedBox(height: 14),
              DotPoint('These choices are optional. Your account, plan, storage, videos and payments work the same when they are off.'),
              DotPoint('Turning sharing off stops future events. It cannot recall events Meta has already received.'),
            ]),
          ),
          const SizedBox(height: 20),
          SettingsGroup(title: 'Optional sharing', children: [
            SwitchListTile(
              title: const Text('App analytics', style: TextStyle(fontWeight: FontWeight.w600)),
              subtitle: Text('Share basic app activity with ${Config.appName} to understand use, sessions and returning users.', style: _sub),
              value: _usage,
              onChanged: _saving ? null : (v) => setState(() => _usage = v),
            ),
            SwitchListTile(
              title: const Text('Advertising measurement with Meta', style: TextStyle(fontWeight: FontWeight.w600)),
              subtitle: Text('Share app activity and verified purchases with Meta to measure and improve our ads. This uses the Meta SDK, '
                  'a random install ID, the advertising ID (unless you turned off ad personalisation on your phone), IP address and '
                  'basic device information. No passwords, search text or private files are shared.', style: _sub),
              value: _ads,
              onChanged: _saving ? null : (v) => setState(() => _ads = v),
            ),
          ]),
          DotLinks(alignment: WrapAlignment.center, [
            ('Read the privacy policy', () => openPolicy(context, Policy.privacy)),
            ('Contact: ${Config.supportEmail}', () => emailSupport(subject: '${Config.appName} privacy question')),
          ]),
          const SizedBox(height: 12),
          PopupPrimaryButton(label: _saving ? 'Saving…' : 'Save choices', onPressed: _saving ? null : () => _save(_usage, _ads)),
          const SizedBox(height: 8),
          OutlinedButton(
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
            onPressed: _saving ? null : () => _save(false, false),
            child: const Text('Essential only'),
          ),
        ]),
      );
}
