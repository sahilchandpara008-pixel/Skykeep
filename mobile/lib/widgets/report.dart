import 'package:flutter/material.dart';

import '../app_state.dart';
import '../screens/login_sheet.dart';
import '../theme.dart';
import 'common.dart';

/// Report reasons: the value the admin panel receives, and the wording shown in the popup.
const reportReasons = [
  ('Sexual/nude', 'Sexual or nude content'),
  ('Violence', 'Violence or dangerous content'),
  ('Hate/harassment', 'Hate speech or harassment'),
  ('Copyright', 'Copyright — this is my content'),
  ('Spam/scam', 'Spam, scam or misleading'),
  ('Other', 'Other'),
];

/// Report a video ([postId]) or a whole channel ([channelId]): a reason and optional details. Reports reach the
/// owner's admin panel (flixvault_reports).
Future<void> reportContent(BuildContext context, {String? postId, String? channelId, required String what}) async {
  if (!await requireMember(context, reason: 'Log in to report')) return;
  if (!context.mounted) return;
  String? reason;
  final details = TextEditingController();
  final send = await showDialog<bool>(
    context: context,
    builder: (c) => StatefulBuilder(builder: (c, setState) => AlertDialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24), side: const BorderSide(color: C.border)),
      titleTextStyle: Theme.of(c).textTheme.titleLarge?.copyWith(fontSize: 20, fontWeight: FontWeight.w700, color: C.text),
      title: Text('Report $what'),
      content: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        for (final (value, label) in reportReasons)
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            leading: Icon(reason == value ? Icons.radio_button_checked : Icons.radio_button_unchecked,
                color: reason == value ? C.primary : C.muted),
            title: Text(label, style: const TextStyle(fontSize: 14.5, color: C.text)),
            onTap: () => setState(() => reason = value),
          ),
        const SizedBox(height: 8),
        TextField(
          controller: details,
          maxLines: 3,
          maxLength: 500,
          decoration: const InputDecoration(hintText: 'More details (optional)'),
        ),
      ])),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
        FilledButton(onPressed: reason == null ? null : () => Navigator.pop(c, true), child: const Text('Send report')),
      ],
    )),
  );
  final text = details.text;
  if (send != true || reason == null || !context.mounted) return;
  try {
    await AppScope.read(context).api.fvReport(postId, reason!, channelId: channelId, details: text);
    if (context.mounted) toast(context, 'Thanks — our team will review this report.');
  } catch (_) {
    if (context.mounted) toast(context, 'Could not send the report. Please try again later.');
  }
}
