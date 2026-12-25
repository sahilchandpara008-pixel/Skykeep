import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'app_state.dart';
import 'config.dart';
import 'screens/home.dart';
import 'screens/login_sheet.dart';
import 'screens/welcome.dart';
import 'services/api.dart';
import 'services/measurement.dart';
import 'services/push.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  assert(Config.supabaseUrl.isNotEmpty, 'pass --dart-define=SUPABASE_URL=... and SUPABASE_PUBLISHABLE_KEY=...');
  await Supabase.initialize(url: Config.supabaseUrl, publishableKey: Config.supabaseKey);
  final prefs = await SharedPreferences.getInstance();
  final api = Api();
  try {
    await api.ensureSession();
  } catch (e) {
    debugPrint('session start failed: $e'); // offline: app still opens; retried on every refresh
  }
  final app = AppController(api: api, prefs: prefs, measurement: Measurement(api: api, prefs: prefs),
      onUserChanged: () => unawaited(Push.register()));
  unawaited(app.start());
  runApp(SkyKeepApp(controller: app));
  unawaited(Push.start(api));
}

class SkyKeepApp extends StatefulWidget {
  const SkyKeepApp({super.key, required this.controller, this.home, this.googleFonts = true});
  final AppController controller;
  final Widget? home;
  final bool googleFonts;
  @override
  State<SkyKeepApp> createState() => _SkyKeepAppState();
}

class _SkyKeepAppState extends State<SkyKeepApp> {
  StreamSubscription<AuthState>? _auth;

  @override
  void initState() {
    super.initState();
    if (widget.home == null) {
      _auth = widget.controller.api.authChanges.listen((s) {
        widget.controller.refresh();
        if (s.event == AuthChangeEvent.passwordRecovery && Push.navigatorKey.currentContext != null) {
          showSetPassword(Push.navigatorKey.currentContext!);
        }
      });
    }
  }

  @override
  void dispose() {
    _auth?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    SystemChrome.setSystemUIOverlayStyle((MediaQuery.platformBrightnessOf(context) == Brightness.dark
        ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(statusBarColor: Colors.transparent));
    return AppScope(
      controller: widget.controller,
      child: MaterialApp(
        navigatorKey: Push.navigatorKey,
        scaffoldMessengerKey: Push.messengerKey,
        title: Config.appName,
        debugShowCheckedModeBanner: false,
        theme: buildTheme(googleFonts: widget.googleFonts),
        darkTheme: buildTheme(googleFonts: widget.googleFonts, dark: true),
        home: widget.home ?? const WelcomeGate(child: HomeShell()),
      ),
    );
  }
}
