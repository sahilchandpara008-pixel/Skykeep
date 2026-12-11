package com.skykeep.app

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.os.Build
import java.net.HttpURLConnection
import java.net.URL

/**
 * Push messages that arrive while SkyKeep is open (Android shows nothing by itself then): shown in the
 * notification bar like a background push, with the message's picture. Tapping one opens the app and hands the
 * message data to Dart (MainActivity: "tapped" / "initialTap"), which opens the video, channel or page.
 */
object PushNotify {
    const val EXTRA_PUSH = "skykeep_push"
    private const val CHANNEL_ID = "skykeep_updates"

    fun createChannel(context: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, "New videos & updates", NotificationManager.IMPORTANCE_HIGH))
    }

    /** "allowed" or "denied": whether this app may show notifications right now. */
    fun status(context: Context): String {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val on = if (Build.VERSION.SDK_INT >= 24) nm.areNotificationsEnabled() else true
        return if (on) "allowed" else "denied"
    }

    fun show(activity: Activity, title: String, body: String, image: String?, data: String) {
        if (title.isEmpty()) return
        val context = activity.applicationContext
        Thread {
            // Optional picture (https, up to ~1.5 MB); the text shows without it.
            val picture = try {
                if (image != null && image.startsWith("https://")) {
                    val c = URL(image).openConnection() as HttpURLConnection
                    c.connectTimeout = 5000
                    c.readTimeout = 5000
                    c.inputStream.use { input ->
                        val bytes = input.readBytes()
                        if (bytes.size <= 1_600_000) BitmapFactory.decodeByteArray(bytes, 0, bytes.size) else null
                    }
                } else null
            } catch (e: Exception) {
                null
            }
            val open = Intent(context, MainActivity::class.java)
                .putExtra(EXTRA_PUSH, data)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            val id = (System.currentTimeMillis() and 0x7fffffff).toInt()
            val tap = PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            @Suppress("DEPRECATION")
            val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL_ID)
                else Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH)
            b.setSmallIcon(R.drawable.ic_launcher_monochrome)
                .setColor(0xFF2563EB.toInt())
                .setContentTitle(title)
                .setAutoCancel(true)
                .setContentIntent(tap)
            if (body.isNotEmpty()) b.setContentText(body)
            if (picture != null) {
                b.setLargeIcon(picture)
                b.setStyle(Notification.BigPictureStyle().bigPicture(picture).setSummaryText(body))
            } else if (body.isNotEmpty()) {
                b.setStyle(Notification.BigTextStyle().bigText(body))
            }
            try {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                nm.notify(id, b.build())
            } catch (e: Exception) {
                // notifications turned off for the app
            }
        }.start()
    }
}
