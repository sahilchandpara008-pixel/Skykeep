import 'package:flutter/material.dart';

import '../app_state.dart';
import '../screens/login_sheet.dart';
import '../theme.dart';
import 'common.dart';

const reportReasons = ['Sexual/nude', 'Violence', 'Hate/harassment', 'Copyright', 'Spam/scam', 'Other'];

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
      title: Text('Report $what'),
      content: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const Text('Why are you reporting this?', style: TextStyle(color: C.muted)),
        const SizedBox(height: 4),
        for (final r in reportReasons)
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: Icon(reason == r ? Icons.radio_button_checked : Icons.radio_button_unchecked, color: reason == r ? C.primary : C.muted),
            title: Text(r),
            onTap: () => setState(() => reason = r),
          ),
        const SizedBox(height: 4),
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
    if (context.mounted) toast(context, 'Thanks — our team will review it.');
  } catch (_) {
    if (context.mounted) toast(context, 'Could not send the report. Please try again later.');
  }
}
