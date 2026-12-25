import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show AuthChangeEvent, AuthException, AuthState;

import '../app_state.dart';
import '../config.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'policies.dart';

/// Returns true when the user is a member (logged in) after the sheet closes.
Future<bool> requireMember(BuildContext context, {String reason = 'Log in to continue', bool signUp = false}) async {
  final app = AppScope.read(context);
  if (!app.api.isGuest) return true;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: context.sky.surface,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
    builder: (_) => LoginSheet(reason: reason, signUp: signUp),
  );
  await app.refresh();
  return !app.api.isGuest;
}

/// Community rules before the first upload/post.
Future<bool> requireConsent(BuildContext context) async {
  final api = AppScope.read(context).api;
  if (await api.hasConsent()) return true;
  if (!context.mounted) return false;
  final ok = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      title: const Text('Community rules'),
      content: const SingleChildScrollView(
        child: Text('Before you post:\n\n'
            '• No sexual or nude content, and nothing involving minors — ever.\n'
            '• No violence, hate, harassment, scams or spam.\n'
            '• Only upload what you own or have rights to.\n'
            '• We review channels and remove content that breaks these rules.\n\n'
            'Full rules: Settings › Community Guidelines, or ${Config.websiteUrl}/terms#community'),
      ),
      actions: [
        TextButton(onPressed: () => openPolicy(c, Policy.community), child: const Text('Read the guidelines')),
        TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('I agree')),
      ],
    ),
  );
  if (ok != true) return false;
  await api.giveConsent();
  return true;
}

class LoginSheet extends StatefulWidget {
  const LoginSheet({super.key, required this.reason, this.signUp = false});
  final String reason;
  final bool signUp;
  @override
  State<LoginSheet> createState() => _LoginSheetState();
}

class _LoginSheetState extends State<LoginSheet> with WidgetsBindingObserver {
  final _email = TextEditingController();
  final _password = TextEditingController();
  late bool _signUp = widget.signUp;
  bool _busy = false, _googleBusy = false, _retried = false, _closed = false;

  /// A Google login was started from this sheet (the browser's answer is still listened for). Unlike
  /// [_googleBusy], which only drives the button, it stays set when the user comes back without finishing.
  bool _googleStarted = false;
  String? _error, _info;
  StreamSubscription<AuthState>? _auth;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Google login finishes in the browser and comes back through the login-callback link: close the sheet as
    // soon as a real (non-guest) session arrives.
    try {
      _auth = AppScope.read(context).api.authChanges.listen((s) {
        final u = s.session?.user;
        final event = s.event == AuthChangeEvent.signedIn || s.event == AuthChangeEvent.userUpdated || s.event == AuthChangeEvent.tokenRefreshed;
        if (u != null && !u.isAnonymous && _googleStarted && event) _signedIn();
      }, onError: _googleError);
    } catch (_) {/* no auth client (tests) */}
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _auth?.cancel();
    super.dispose();
  }

  /// Back from the browser and still a guest (closed it, pressed back): the Google button works again instead of
  /// staying on "Opening Google…". A login that is still finishing closes the sheet as before.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed || !_googleBusy || _closed || !mounted) return;
    if (AppScope.read(context).api.isGuest) setState(() => _googleBusy = false);
  }

  /// Google login finished (linked to the guest account, or logged in to an existing account): the install is
  /// recorded for this account and status, plans and the pending order are read again, so a plan bought as a
  /// guest on this phone shows at once.
  void _signedIn() {
    unawaited(AppScope.read(context).refresh());
    _closeOnce();
  }

  void _closeOnce() {
    if (_closed || !mounted) return;
    _closed = true;
    Navigator.pop(context);
  }

  Future<void> _google({bool linkGuest = true}) async {
    setState(() { _googleBusy = true; _googleStarted = true; _error = null; _info = null; });
    try {
      await AppScope.read(context).api.signInWithGoogle(linkGuest: linkGuest);
    } catch (e) {
      if (mounted) setState(() { _googleBusy = false; _googleStarted = false; _error = friendlyError(e); });
    }
  }

  /// The browser came back with an error. When this Google account already has a SkyKeep account, adding it to
  /// the guest account fails: log in to that account instead (once).
  void _googleError(Object e) {
    if (_closed || !mounted || !_googleStarted) return;
    final text = (e is AuthException ? '${e.code} ${e.statusCode} ${e.message}' : '$e').toLowerCase();
    final existing = ['already linked', 'identity_already_exists', 'already been registered', 'already registered', 'email_exists']
        .any(text.contains);
    if (existing && !_retried) {
      _retried = true;
      unawaited(_google(linkGuest: false));
      return;
    }
    setState(() { _googleBusy = false; _googleStarted = false; _error = "Google login didn't finish. Please try again."; });
  }

  Future<void> _run(Future<void> Function() f, {String? info, bool close = false}) async {
    setState(() { _busy = true; _error = null; _info = null; });
    try {
      await f();
      if (!mounted) return;
      if (close) return _closeOnce(); // a sign-in event may have closed the sheet already: never pop twice
      setState(() => _info = info);
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  bool _show = false;

  void _close() => _closeOnce();

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final api = app.api;
    final valid = _email.text.contains('@') && (_password.text.length >= 8);
    return Padding(
      padding: EdgeInsets.fromLTRB(24, 12, 24, 24 + MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Center(child: Container(width: 40, height: 4, decoration: BoxDecoration(color: context.sky.border, borderRadius: BorderRadius.circular(4)))),
          const SizedBox(height: 16),
          const Center(child: CloudMark(size: 64)),
          const SizedBox(height: 8),
          Text(_signUp ? 'Create account' : 'Log in', textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 26, letterSpacing: -.7, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Text(widget.reason, textAlign: TextAlign.center, style: TextStyle(color: context.sky.muted)),
          const SizedBox(height: 16),
          if (app.googleLogin) ...[
            OutlinedButton.icon(
              key: const Key('google-login'),
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50)),
              onPressed: _googleBusy || _busy ? null : () { _retried = false; _google(); },
              icon: const GoogleLogo(size: 20),
              label: Text(_googleBusy ? 'Opening Google…' : 'Continue with Google'),
            ),
            const SizedBox(height: 6),
            Text('Your plan, files and channels from this phone stay with your account.', textAlign: TextAlign.center,
                style: TextStyle(color: context.sky.muted, fontSize: 12)),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(child: Divider()),
              Padding(padding: EdgeInsets.symmetric(horizontal: 10), child: Text('or with email', style: TextStyle(color: context.sky.muted, fontSize: 12))),
              Expanded(child: Divider()),
            ]),
            const SizedBox(height: 12),
          ],
          PillTabs(labels: const ['Log in', 'Create account'], index: _signUp ? 1 : 0,
              onChanged: (i) => setState(() { _signUp = i == 1; _error = null; _info = null; })),
          const SizedBox(height: 16),
          TextField(controller: _email, keyboardType: TextInputType.emailAddress, autofillHints: const [AutofillHints.email],
              decoration: const InputDecoration(labelText: 'Email', hintText: 'you@example.com', prefixIcon: Icon(Icons.mail_outline)),
              onChanged: (_) => setState(() {})),
          const SizedBox(height: 12),
          TextField(controller: _password, obscureText: !_show,
              autofillHints: [_signUp ? AutofillHints.newPassword : AutofillHints.password],
              decoration: InputDecoration(labelText: 'Password (8+ characters)', prefixIcon: const Icon(Icons.lock_outline),
                  suffixIcon: IconButton(tooltip: _show ? 'Hide password' : 'Show password',
                      icon: Icon(_show ? Icons.visibility_off_outlined : Icons.visibility_outlined), onPressed: () => setState(() => _show = !_show))),
              onChanged: (_) => setState(() {})),
          if (!_signUp)
            Align(alignment: Alignment.centerRight, child: TextButton(
              onPressed: _busy || !_email.text.contains('@') ? null
                  : () => _run(() => api.resetPassword(_email.text.trim()), info: 'Password reset link sent. Open it on this phone.'),
              child: const Text('Forgot password?'),
            )),
          if (_signUp) Padding(padding: EdgeInsets.only(top: 8),
              child: Text('Your plan, files and channels from this phone stay with your account.', style: TextStyle(color: context.sky.muted, fontSize: 13))),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_error!, style: TextStyle(color: context.sky.dangerText))),
          if (_info != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_info!, style: TextStyle(color: context.sky.successText))),
          const SizedBox(height: 16),
          GradientButton(
            label: _busy ? 'Please wait…' : (_signUp ? 'Create account' : 'Log in'),
            onPressed: _busy || !valid ? null : () => _signUp
                ? _run(() async {
                    await api.signUp(_email.text.trim(), _password.text);
                    await app.refresh();
                    if (!api.isGuest) _close(); // account ready at once
                  }, info: 'Check your email to confirm, then come back.')
                : _run(() async {
                    await api.signIn(_email.text.trim(), _password.text);
                    // record_install for this account (moves a plan bought as a guest on this phone to it),
                    // then status, plans and the pending order
                    await app.refresh();
                  }, close: true),
          ),
          const SizedBox(height: 4),
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Not now')),
        ]),
      ),
    );
  }
}

/// After a password-recovery link opens the app.
Future<void> showSetPassword(BuildContext context) async {
  final c = TextEditingController();
  await showDialog<void>(
    context: context,
    builder: (d) => AlertDialog(
      title: const Text('Set a new password'),
      content: TextField(controller: c, obscureText: true, decoration: const InputDecoration(labelText: 'New password')),
      actions: [
        FilledButton(
          onPressed: () async {
            if (c.text.length < 8) return;
            await AppScope.read(context).api.setPassword(c.text);
            if (d.mounted) Navigator.pop(d);
          },
          child: const Text('Save'),
        ),
      ],
    ),
  );
}

/// The multi-colour Google "G" (Google's sign-in button mark), drawn so no image file is needed.
class GoogleLogo extends StatelessWidget {
  const GoogleLogo({super.key, this.size = 24});
  final double size;
  @override
  Widget build(BuildContext context) => CustomPaint(size: Size.square(size), painter: _GooglePainter());
}

class _GooglePainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width;
    final stroke = s * 0.2;
    final rect = Rect.fromLTWH(stroke / 2, stroke / 2, s - stroke, s - stroke);
    Paint p(Color c) => Paint()
      ..color = c
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke;
    const deg = math.pi / 180;
    canvas.drawArc(rect, -40 * deg, -100 * deg, false, p(const Color(0xFFEA4335)));
    canvas.drawArc(rect, -140 * deg, -80 * deg, false, p(const Color(0xFFFBBC05)));
    canvas.drawArc(rect, 140 * deg, -95 * deg, false, p(const Color(0xFF34A853)));
    canvas.drawArc(rect, 45 * deg, -45 * deg, false, p(const Color(0xFF4285F4)));
    canvas.drawRect(Rect.fromLTWH(s / 2, s / 2 - stroke / 2, s / 2 - stroke / 4, stroke), Paint()..color = const Color(0xFF4285F4));
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
