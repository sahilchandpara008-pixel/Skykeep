package com.skykeep.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Fires the "Continue watching" reminder that MainActivity ("remind") scheduled with AlarmManager. It runs even
 * though the app is closed, and shows the same kind of notification as a push (PushNotify). A tap carries the
 * video data (EXTRA_PUSH) into MainActivity, which hands it to Dart to open that post.
 */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val title = intent.getStringExtra("title") ?: return
        val body = intent.getStringExtra("body") ?: ""
        val data = intent.getStringExtra("data") ?: "{}"
        val image = intent.getStringExtra("image")
        PushNotify.show(context.applicationContext, title, body, image, data)
    }
}
