import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../app_state.dart';
import '../config.dart';
import '../services/status.dart';
import '../theme.dart';
import '../version.dart';
import '../widgets/common.dart';
import 'channels.dart';
import 'home.dart' show HomeShellState;
import 'checkout.dart';
import 'login_sheet.dart';
import 'measurement_preferences.dart';
import 'policies.dart';
import 'premium.dart';

/// Rounded-square avatar in the top-right corner of every tab → opens the Profile page.
class ProfileButton extends StatelessWidget {
  const ProfileButton({super.key});
  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final name = app.api.isGuest ? null : (app.status.displayName ?? app.api.user?.email);
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: IconButton(
        tooltip: 'Profile',
        onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ProfileScreen())),
        icon: Container(
          width: 40,
          height: 40,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: C.surface, borderRadius: BorderRadius.circular(13), border: Border.all(color: C.border)),
          child: name == null || name.isEmpty
              ? const Icon(Icons.person_outline_rounded, color: C.primary, size: 22)
              : Text(name.substring(0, 1).toUpperCase(), textScaler: TextScaler.noScaling,
                  style: const TextStyle(color: C.primary, fontWeight: FontWeight.w800, fontSize: 16)),
        ),
      ),
    );
  }
}

/// Profile page: gradient header (avatar, name, Premium badge), account card, "Link your email" (guests),
/// Go Premium / My cloud, payment history, joined / blocked channels.
class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final s = app.status;
    final guest = app.api.isGuest;
    final sellsHere = Config.sellsPlans && !s.freeMode && s.plansVisible;
    void openPremium() => Navigator.push(context, MaterialPageRoute(builder: (_) => const PremiumScreen()));
    void openCloud() {
      Navigator.popUntil(context, (r) => r.isFirst);
      HomeShellState.current?.go(HomeShellState.cloudTab);
    }

    final rawEmail = app.api.user?.email;
    final email = (rawEmail == null || rawEmail.isEmpty) ? null : rawEmail; // guests have an empty email
    final name = guest ? 'Guest' : nonEmpty(s.displayName) ?? email ?? 'Your account';
    final t = MediaQuery.textScalerOf(context);
    final nameBlock = t.scale(21) * 1.25 + (s.isPremium && s.hasPlan ? 30 : 0);
    final headerHeight = kToolbarHeight + 104 + (nameBlock > 70 ? nameBlock - 70 : 0);

    return Scaffold(
      body: RefreshIndicator(
        onRefresh: app.refresh,
        child: CustomScrollView(slivers: [
          SliverAppBar(
            pinned: true,
            expandedHeight: headerHeight,
            backgroundColor: C.primary,
            foregroundColor: Colors.white,
            title: const Text('Profile', style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w700)),
            actions: [
              IconButton(tooltip: 'Settings', icon: const Icon(Icons.settings_outlined),
                  onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const SettingsScreen()))),
              const SizedBox(width: 4),
            ],
            flexibleSpace: FlexibleSpaceBar(
              collapseMode: CollapseMode.pin,
              background: DecoratedBox(
                decoration: const BoxDecoration(gradient: LinearGradient(
                    begin: Alignment.topRight, end: Alignment.bottomLeft, colors: [C.accent, C.primary, C.primaryDark])),
                child: Align(
                  alignment: Alignment.bottomLeft,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 0, 8, 18),
                    child: Row(children: [
                      Container(
                        padding: const EdgeInsets.all(3),
                        decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
                        child: CircleAvatar(radius: 32, backgroundColor: C.primarySoft,
                            child: Text(avatarInitial(guest ? null : s.displayName, guest ? null : email),
                                style: const TextStyle(fontSize: 26, color: C.primary, fontWeight: FontWeight.w800))),
                      ),
                      const SizedBox(width: 14),
                      Expanded(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(name, maxLines: 1, overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: Colors.white, fontSize: 21, fontWeight: FontWeight.w800, letterSpacing: -.3)),
                        if (s.isPremium && s.hasPlan) ...[const SizedBox(height: 6), const PremiumBadge()],
                      ])),
                      if (!guest)
                        IconButton(
                          tooltip: 'Edit name',
                          icon: const Icon(Icons.edit_outlined, color: Colors.white),
                          onPressed: () => editDisplayName(context, s.displayName ?? ''),
                        ),
                    ]),
                  ),
                ),
              ),
            ),
          ),
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            sliver: SliverList.list(children: [
              AccountCard(status: s, isGuest: guest, email: email),
              if (guest) ...[
                const SizedBox(height: 12),
                Material(
                  color: C.primarySoft,
                  borderRadius: BorderRadius.circular(16),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(16),
                    onTap: () => requireMember(context, reason: 'Keep your plan and files if you change phones', signUp: true),
                    child: const Padding(padding: EdgeInsets.all(16), child: Row(children: [
                      Icon(Icons.mail_outline_rounded, color: C.primary),
                      SizedBox(width: 12),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('Link your email', style: TextStyle(fontWeight: FontWeight.w700, color: C.primary)),
                        Text('Keep your plan and files if you change phones', style: TextStyle(color: C.text)),
                      ])),
                      Icon(Icons.chevron_right_rounded, color: C.primary),
                    ])),
                  ),
                ),
              ],
              const SizedBox(height: 12),
              IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (sellsHere || s.hasPlan) ...[
                  Expanded(child: _Tile(
                    icon: Icons.workspace_premium_rounded, label: s.hasPlan ? 'My plan' : 'Go Premium', highlighted: !s.hasPlan, onTap: openPremium)),
                  const SizedBox(width: 12),
                ],
                Expanded(child: _Tile(icon: Icons.cloud_outlined, label: 'My cloud', onTap: openCloud)),
              ])),
              if (s.hasPlan || sellsHere) ...[
                const SizedBox(height: 12),
                Card(clipBehavior: Clip.antiAlias, child: ListTile(
                  leading: const Icon(Icons.receipt_long_rounded, color: C.primary),
                  title: const Text('Payment history', style: TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: const Text('Your plans and receipts', style: TextStyle(color: C.muted)),
                  trailing: const Icon(Icons.chevron_right_rounded, color: C.muted),
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PaymentHistoryScreen())),
                )),
              ],
              const Padding(
                padding: EdgeInsets.fromLTRB(4, 22, 4, 10),
                child: Text('My Channels', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: C.text, letterSpacing: -.3)),
              ),
              Card(clipBehavior: Clip.antiAlias, child: Column(children: [
                ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                  leading: const _RoundIcon(Icons.hub_outlined),
                  title: const Text('Joined channels', style: TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: const Text('Channels you follow', style: TextStyle(color: C.muted)),
                  trailing: const Icon(Icons.chevron_right_rounded, color: C.muted),
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ChannelsScreen(joinedOnly: true))),
                ),
                const Divider(height: 1, indent: 16, endIndent: 16, color: C.border),
                ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                  leading: const _RoundIcon(Icons.block_rounded),
                  title: const Text('Blocked channels', style: TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: const Text('Unblock to see their videos again', style: TextStyle(color: C.muted)),
                  trailing: const Icon(Icons.chevron_right_rounded, color: C.muted),
                  onTap: () => openBlockedChannels(context),
                ),
              ])),
            ]),
          ),
        ]),
      ),
    );
  }
}

/// Icon on a soft blue circle (Profile's channel rows).
class _RoundIcon extends StatelessWidget {
  const _RoundIcon(this.icon);
  final IconData icon;
  @override
  Widget build(BuildContext context) => Container(
        width: 44,
        height: 44,
        decoration: const BoxDecoration(color: C.primarySoft, shape: BoxShape.circle),
        child: Icon(icon, color: C.primary, size: 22),
      );
}

class _Tile extends StatelessWidget {
  const _Tile({required this.icon, required this.label, required this.onTap, this.highlighted = false});
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool highlighted;
  @override
  Widget build(BuildContext context) => Material(
        color: highlighted ? null : C.surface,
        borderRadius: BorderRadius.circular(20),
        child: Ink(
          decoration: BoxDecoration(
            gradient: highlighted ? C.gradient : null,
            borderRadius: BorderRadius.circular(20),
            border: highlighted ? null : Border.all(color: C.border),
          ),
          child: InkWell(
            borderRadius: BorderRadius.circular(20),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 18, 16, 18),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(icon, color: highlighted ? Colors.white : C.primary, size: 28),
                const SizedBox(height: 18),
                Text(label, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: highlighted ? Colors.white : C.text)),
              ]),
            ),
          ),
        ),
      );
}

class PremiumTile extends StatelessWidget {
  const PremiumTile({super.key});
  @override
  Widget build(BuildContext context) => DecoratedBox(
        decoration: BoxDecoration(gradient: C.navyGradient, borderRadius: BorderRadius.circular(16)),
        child: ListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          leading: const Icon(Icons.workspace_premium, color: C.gold, size: 36),
          title: const Text('Go Premium', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
          subtitle: const Text('2 TB storage · full videos · downloads', style: TextStyle(color: Color(0xFFCBD5E1))),
          trailing: const Icon(Icons.chevron_right, color: Colors.white),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PremiumScreen())),
        ),
      );
}

/// First letter for the round avatar; never fails on empty names ("G" for guests).
String avatarInitial(String? name, String? email) {
  final v = nonEmpty(name?.trim()) ?? nonEmpty(email?.trim());
  return v == null ? 'G' : v.substring(0, 1).toUpperCase();
}

String? nonEmpty(String? v) => v == null || v.isEmpty ? null : v;

/// Under the profile header: email, plan line and storage (members), or the log-in button (guests).
class AccountCard extends StatelessWidget {
  const AccountCard({super.key, required this.status, required this.isGuest, this.email});
  final AppStatus status;
  final bool isGuest;
  final String? email;
  @override
  Widget build(BuildContext context) {
    final String? planLine;
    if (!status.loaded) {
      planLine = null; // status not loaded yet: no "Free account" before the server said so
    } else if (status.hasPlan) {
      planLine = '${status.planName ?? 'Premium'} active until ${formatPlanEnd(status.planEndsAt)}'; // guests can hold a plan too
    } else if (isGuest) {
      planLine = 'Not logged in';
    } else {
      planLine = 'Free account';
    }
    final premium = status.isPremium && status.hasPlan;
    Widget row(IconData icon, Color color, String text) => Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Row(children: [
            Icon(icon, color: color, size: 22),
            const SizedBox(width: 10),
            Expanded(child: Text(text, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15, color: C.text))),
          ]),
        );
    return Card(child: Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (isGuest && !status.hasPlan) ...[
        Text("You're using ${Config.appName} as a guest.", style: const TextStyle(fontSize: 15, color: C.muted)),
        const SizedBox(height: 10),
      ],
      if (!isGuest && email != null) row(Icons.mail_outline_rounded, C.muted, email!),
      if (planLine != null)
        row(premium ? Icons.workspace_premium_rounded : Icons.person_outline_rounded, premium ? C.goldText : C.muted, planLine),
      const SizedBox(height: 4),
      if (isGuest)
        GradientButton(label: 'Log in or create account', onPressed: () => requireMember(context, reason: 'Log in to your account'))
      else
        StorageMeter(used: status.usedBytes, quota: status.quotaBytes),
    ])));
  }
}

/// Profile › edit name: the name shown on the profile (2–40 characters).
Future<void> editDisplayName(BuildContext context, String current) async {
  final app = AppScope.read(context);
  final c = TextEditingController(text: current);
  final name = await showDialog<String>(context: context, builder: (d) => StatefulBuilder(builder: (d, setState) {
    final v = c.text.trim();
    final ok = v.length >= 2 && v.length <= 40 && v != current.trim();
    return AlertDialog(
      title: const Text('Your name'),
      content: TextField(
        controller: c,
        autofocus: true,
        maxLength: 40,
        textCapitalization: TextCapitalization.words,
        decoration: const InputDecoration(labelText: 'Name', hintText: 'How should we call you?'),
        onChanged: (_) => setState(() {}),
        onSubmitted: (_) { if (ok) Navigator.pop(d, v); },
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(d), child: const Text('Cancel')),
        FilledButton(onPressed: ok ? () => Navigator.pop(d, v) : null, child: const Text('Save')),
      ],
    );
  }));
  if (name == null) return;
  try {
    await app.api.updateDisplayName(name);
    await app.refresh();
    if (context.mounted) toast(context, 'Name saved');
  } catch (e) {
    if (context.mounted) toast(context, friendlyError(e));
  }
}

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  Future<void> _delete(BuildContext context) async {
    final app = AppScope.read(context);
    final ok = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
      title: const Text('Delete account?'),
      content: const Text('Your account, channels and cloud files are deleted permanently. Payment records are kept for tax law without your name. This cannot be undone.'),
      actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
        FilledButton(style: FilledButton.styleFrom(backgroundColor: C.danger), onPressed: () => Navigator.pop(c, true), child: const Text('Delete'))]));
    if (ok != true) return;
    try {
      await app.api.deleteAccount();
      await app.refresh();
      if (context.mounted) { toast(context, 'Account deleted'); Navigator.pop(context); }
    } catch (e) {
      if (context.mounted) toast(context, friendlyError(e));
    }
  }

  static const _policyIcons = {
    Policy.privacy: Icons.lock_outline_rounded,
    Policy.terms: Icons.description_outlined,
    Policy.community: Icons.groups_outlined,
    Policy.refund: Icons.currency_rupee_rounded,
  };

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: SafeArea(child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
        children: [
          SettingsGroup(title: 'Policies', children: [
            for (final p in Policy.values)
              SettingsTile(icon: _policyIcons[p]!, title: p.title, onTap: () => openPolicy(context, p)),
          ]),
          SettingsGroup(title: 'Privacy', children: [
            SettingsTile(
              icon: Icons.privacy_tip_outlined,
              title: 'Measurement preferences',
              subtitle: 'Optional analytics and Meta ad measurement',
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const MeasurementPreferencesScreen())),
            ),
          ]),
          SettingsGroup(title: 'Help', children: [
            SettingsTile(
              icon: Icons.support_agent_rounded,
              title: 'Contact support',
              subtitle: Config.supportEmail,
              trailing: Icons.mail_outline,
              onTap: () => launchUrl(Uri.parse('mailto:${Config.supportEmail}')),
            ),
            SettingsTile(
              icon: Icons.flag_outlined,
              title: 'Report content',
              trailing: Icons.open_in_new_rounded,
              onTap: () => launchUrl(Uri.parse('${Config.websiteUrl}/report-content'), mode: LaunchMode.externalApplication),
            ),
          ]),
          const Padding(
            padding: EdgeInsets.only(top: 8, bottom: 12),
            child: Text('Version $appVersion', key: Key('version-label'), textAlign: TextAlign.center, style: TextStyle(color: C.muted, fontSize: 12)),
          ),
          if (!app.api.isGuest) ...[
            FilledButton(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
              onPressed: () async {
                await app.api.signOut();
                await app.refresh();
                if (context.mounted) Navigator.popUntil(context, (r) => r.isFirst);
              },
              child: const Text('Logout'),
            ),
            const SizedBox(height: 12),
          ],
          OutlinedButton(
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52), foregroundColor: C.dangerText,
                side: BorderSide(color: C.danger.withValues(alpha: .4))),
            onPressed: () => _delete(context),
            child: const Text('Delete Account'),
          ),
        ],
      )),
    );
  }
}
