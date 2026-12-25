import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../config.dart';
import '../theme.dart';

/// Policies readable inside the app (Settings, first-run consent, plans, community rules). The same texts as the
/// website pages (admin/app/(site)/privacy, terms, refund); keep them in sync when those pages change.
enum Policy {
  privacy('Privacy Policy', '/privacy'),
  terms('Terms & Conditions', '/terms'),
  community('Community Guidelines', '/terms#community'),
  refund('Refund Policy', '/refund');

  const Policy(this.title, this.path);
  final String title, path;
}

void openPolicy(BuildContext context, Policy p) =>
    Navigator.push(context, MaterialPageRoute(builder: (_) => PolicyScreen(policy: p)));

const _app = Config.appName;
const _mail = Config.supportEmail;
const _web = Config.websiteUrl;

/// (heading, paragraphs). A paragraph starting with "• " is a bullet.
typedef _Section = (String?, List<String>);

const Map<Policy, List<_Section>> _texts = {
  Policy.privacy: [
    (null, ['Last updated: 25 November 2026. This policy explains what $_app collects through the Android app and the website, why, '
        'who we share it with, and the choices you have.']),
    ('Who we are', ['$_app provides an Android app with private cloud storage and creator channels, and a website. '
        'For any privacy question, write to $_mail.']),
    ('Information needed to run $_app', [
      '• Account: an anonymous user id when you start as a guest; your email address and password if you create an account (the '
          'password is handled by our sign-in provider and never shared), or your Google account\'s email if you log in with Google; '
          'a display name and avatar if you add them.',
      '• Your files: photos, videos and documents you upload. They are stored privately and only you can open them, through '
          'short-lived signed links. We never use your files for advertising.',
      '• Channels and videos: channels you create or follow, posts you publish, channels you block and reports you send. Some '
          'channels and videos come from our content partner Flixvault; your follows, blocks and reports for them are kept by $_app '
          'and are not sent to Flixvault.',
      '• Payments: plan, amount, order reference, payment status and dates, and the UPI transaction id or UTR returned by your UPI '
          'app or typed by you, plus a payment screenshot only if you choose to upload one. We never see or store your bank account, '
          'card or UPI PIN.',
      '• Install source: a random install id and whether the app was installed from one of our ad links (including campaign labels '
          'such as utm_source), used to show the right content and plans and to measure our ads.',
      '• Device check (Google Play version): a Google Play Integrity result confirming the app is genuine, used to give free storage '
          'and prevent abuse.',
      '• Support and safety: requests you send us, and technical and security logs (which can include IP address and browser or '
          'device information).',
      'We do not collect your contacts, messages, call logs or precise location.',
    ]),
    ('Push notifications', [
      'If you allow notifications, the app registers a notification token from Google Firebase Cloud Messaging and stores it with '
          'your account, and records whether notifications are allowed on your phone. We use it to send:',
      '• messages we send to all users or a group of users (for example everyone, ads or organic installs, paid or free users), '
          'such as new videos or offers;',
      '• automatic messages: a welcome message, new-video announcements, daily suggestions in your first days, a reminder if you '
          'have not opened the app for a while, payment reminders for an unfinished payment, payment failed or plan activated, and '
          'notices before and after your plan ends.',
      'Messages only show content you are allowed to see. We do not send automatic messages during quiet hours (India time) and we '
          'limit how many you receive. We record whether each message was delivered and whether it was tapped, to improve them. You '
          'can turn notifications off at any time in your phone\'s settings; deleting your account deletes your tokens.',
    ]),
    ('Measurement with Meta (Facebook and Instagram)', [
      'We advertise $_app on Meta and measure which ads lead to downloads, installs, sign-ups and purchases.',
      '• Website: when measurement is on, our download pages load the Meta Pixel. It records a page view and a tap on the Download '
          'button, and Meta may set its cookies (_fbp, _fbc). Our server also sends the same Download event to Meta (Conversions API) '
          'with your IP address, browser user agent, Meta click id, _fbp and campaign labels. A Download tap does not prove that the '
          'app was installed.',
      '• App: only for installs that came from one of our Meta ads, we may send Meta events such as first open, registration, '
          'starting a payment and a verified purchase (plan and amount in INR), with a hashed (SHA-256) email address and a hashed '
          'user id. If you allow advertising measurement in the app, we may also send your device\'s advertising ID (only while ad '
          'personalisation is not turned off on your phone) and Meta\'s anonymous app id. Users who did not come from such an ad are '
          'not reported to Meta.',
      '• Never shared: your files, file names, passwords, UPI PIN, bank details, payment screenshots or UPI replies.',
      'Hashed identifiers are pseudonymised, not anonymous: Meta may match them with information it already has to attribute and '
          'improve ads, under Meta\'s Privacy Policy. Purchases are only sent after the payment is verified. You can reset or delete '
          'your advertising ID in your phone\'s settings, or ask us to stop at $_mail. Refusing measurement never changes your plan, '
          'storage or the content you can see.',
    ]),
    ('Service providers', [
      '• Supabase: sign-in, database, file storage and server functions.',
      '• Vercel: website hosting.',
      '• Google: Firebase Cloud Messaging for push notifications, and Google sign-in if you choose it.',
      '• Meta: ad measurement as described above.',
      '• Flixvault: supplies partner channels and videos; we do not send it your personal data.',
      '• UPI apps, banks and Google Play: when you pay or install through them, under their own policies.',
      'We do not sell your data. We may disclose data when the law requires it, to prevent fraud or abuse, or to protect people. '
          'Providers may process data outside India under their own safeguards.',
    ]),
    ('Security', ['All connections use HTTPS. Files are private by default and access rules are enforced on our servers. No system is '
        'perfectly secure, so keep a copy of important files and keep your password private.']),
    ('Retention and deletion', [
      '• Account, files and channels: until you delete them or your account.',
      '• Notification tokens: until they stop working, you log out, or you delete your account. Message delivery statistics are '
          'kept in summary form.',
      '• Ad-click and measurement records: only as long as needed to measure our ads.',
      '• Payment records (amount, date, reference, transaction id): 8 years as required by Indian tax law, without your name or files.',
      'You can delete your account in the app (profile icon › Settings › Delete Account) or at $_web/delete-account.',
    ]),
    ('Children', ['$_app is for people aged 18 and over. We do not knowingly collect data from children; if you believe a child has '
        'an account, contact us and we will delete it.']),
    ('Your rights', ['Ask for a copy, correction or deletion of your data, or for us to stop ad measurement, at $_mail with the '
        'subject "Privacy request". We may need to confirm the account is yours first. You can change your display name in your '
        'profile at any time.']),
    ('Changes', ['We will update this policy and its date when it changes, and tell you in the app about important changes.']),
  ],
  Policy.terms: [
    (null, ['Last updated: 25 November 2026. These terms are an agreement between you and $_app ("we", "us"). By installing or '
        'using the app or the website you agree to them. Please also read our Privacy Policy and Refund Policy.']),
    ('1. Who can use $_app', [
      '• You must be 18 or older.',
      '• You must follow the laws that apply to you, and not be barred from using online services.',
      '• We may suspend or close accounts that break these terms.',
    ]),
    ('2. Your account', [
      '• You can start as a guest and add an email (or Google) login to the same account later. Some features (uploading, creating '
          'channels) need a saved account.',
      '• Keep your password safe; you are responsible for activity on your account. Tell us if you think someone else is using it.',
      '• Give us accurate information.',
    ]),
    ('3. Your content', ['You keep ownership of what you upload. You give us a limited, non-exclusive licence to store, process and '
        'show it only as needed to run $_app (for example to show your channel to other users). You are responsible for what you '
        'upload and confirm you have the right to share it. We do not review everything, but we act on reports.']),
    ('4. Channels and partner content', [
      '• New channels are reviewed before they go live. We choose whether channels and videos are shown to everyone, to ads installs '
          'or to organic installs; a paid plan does not override these rules.',
      '• Some channels and videos are supplied by our content partner Flixvault. We may hide any of them in $_app; you can follow, '
          'block or report them like other channels.',
      '• Channel owners are responsible for their channels. We may hide, restrict or remove a channel, or suspend its owner, when '
          'the rules are broken.',
    ]),
    ('5. Cloud storage', ['Free accounts get a limited quota; paid plans raise it. If a plan ends, your existing files stay, but you '
        'may not be able to add files above the free quota. Keep your own copy of important files.']),
    ('6. Plans and payments', ['Plans are paid in Indian rupees through UPI. A plan starts when your payment is confirmed and runs '
        'for the duration shown at purchase. Plans do not renew automatically. A new purchase is added after your current end date. '
        'The price and duration shown at the time of purchase apply to that order. We may end a plan if the account breaks these terms.']),
    ('7. Refunds', ['If money left your account but the plan did not activate within 24 hours, email $_mail with the reference shown '
        'in the app and we will activate it or refund in full within 7 working days. Other refunds are given if you ask within 48 '
        'hours of purchase and have not used more than 15 GB of storage. See the Refund Policy.']),
    ('8. Notifications and measurement', ['If you allow notifications, we send messages about new videos, your payments and your '
        'plan, and occasional offers, as described in the Privacy Policy. You can turn them off in your phone\'s settings at any '
        'time. We measure our Meta ads as described there; this never changes what your plan includes.']),
    ('9. Community rules', [
      '• No sexual or nude content, no content involving minors — ever.',
      '• No violence, hate, harassment, scams or spam.',
      '• Only upload content you own or have the rights to.',
      '• We review new channels and may hide content or close accounts that break these rules.',
    ]),
    ('10. Acceptable use', ['Do not break the law, hack, overload or disrupt the service, get around its limits, tamper with the app, '
        'fake payments or use $_app for fraud. Do not misuse other people\'s information or send spam.']),
    ('11. Copyright', ['To report copyright infringement, use the report button in the app or $_web/report-content, with proof of '
        'ownership. We remove infringing content and close repeat-infringer accounts. Watching or downloading content does not give '
        'you ownership of it.']),
    ('12. Third-party services', ['$_app relies on third-party services (listed in the Privacy Policy) and may link to other '
        'websites. We do not control them and are not responsible for their content or policies.']),
    ('13. Ending your use', ['You can delete your account at any time (Settings › Delete Account, or $_web/delete-account). Some '
        'records are kept as explained in the Privacy Policy.']),
    ('14. Liability', ['$_app is provided "as is". We work to keep it running but cannot promise it will be uninterrupted or '
        'error-free. Keep a copy of important files. To the extent the law allows, our liability is limited to the amount you paid '
        'in the last 12 months. Nothing here limits rights that cannot be excluded by law.']),
    ('15. Changes', ['We may update these terms; the date above shows the latest version. Continuing to use $_app after a change '
        'means you accept it.']),
    (null, ['Contact: $_mail']),
  ],
  Policy.community: [
    (null, ['Keep $_app safe and respectful. These rules apply to every channel, video, name and report.']),
    ('The rules', [
      '• No sexual or nude content, no content involving minors — ever.',
      '• No violence, hate, harassment, scams or spam.',
      '• Only upload content you own or have the rights to.',
      '• No misleading titles, thumbnails or trailers.',
    ]),
    ('What we do', ['New channels are reviewed before they go live. We may hide posts or channels, and limit, suspend or close '
        'accounts that break these rules.']),
    ('Report content', ['Use Report on a video or a channel (the ⋮ menu) and tell us what is wrong. You can also block a channel to '
        'stop seeing it. Reports are private: the channel is not told who reported it.']),
    ('Copyright', ['If your work was posted without permission, report it in the app, at $_web/report-content or by email to $_mail '
        'with a link to the content and proof that you own it. We remove infringing content promptly and close repeat infringers\' '
        'accounts.']),
  ],
  Policy.refund: [
    (null, ['$_app plans are paid once through UPI and never renew automatically.']),
    ('Payment taken but plan not active', ['If money left your account but your plan did not turn on within 24 hours, email $_mail '
        'with the order reference shown in the app (and your UTR if you have it). We will activate the plan or refund the full '
        'amount within 7 working days. Don\'t pay again.']),
    ('Changed your mind', ['Ask within 48 hours of purchase and before using more than 15 GB of storage, and we refund the full '
        'amount to the UPI account that paid.']),
    ('Not refundable', ['Plans that have ended, or accounts closed for breaking our terms.']),
    (null, ['Contact: $_mail']),
  ],
};

class PolicyScreen extends StatelessWidget {
  const PolicyScreen({super.key, required this.policy});
  final Policy policy;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(policy.title)),
        body: SafeArea(child: ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 24), children: [
          for (final (heading, paras) in _texts[policy]!) ...[
            if (heading != null)
              Padding(padding: const EdgeInsets.only(top: 24, bottom: 8),
                  child: Text(heading, style: TextStyle(fontSize: 19, letterSpacing: -.4, fontWeight: FontWeight.w800, color: context.sky.text))),
            for (final p in paras)
              p.startsWith('• ')
                  ? Padding(padding: const EdgeInsets.only(bottom: 6), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Container(width: 6, height: 6, margin: const EdgeInsets.only(top: 9, right: 10),
                          decoration: BoxDecoration(color: context.sky.link, shape: BoxShape.circle)),
                      Expanded(child: Text(p.substring(2), style: TextStyle(color: context.sky.text, fontSize: 15, height: 1.6))),
                    ]))
                  : Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(p, style: TextStyle(color: context.sky.text, fontSize: 15, height: 1.6))),
          ],
          const SizedBox(height: 12),
          Center(child: TextButton(
            onPressed: () => launchUrl(Uri.parse('$_web${policy.path}'), mode: LaunchMode.externalApplication),
            child: const Text('Open on the website'),
          )),
        ])),
      );
}
