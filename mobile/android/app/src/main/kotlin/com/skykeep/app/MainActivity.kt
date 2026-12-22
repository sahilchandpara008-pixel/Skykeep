package com.skykeep.app

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject

class MainActivity : FlutterActivity() {
    private var pendingUpi: MethodChannel.Result? = null
    private var pendingNotify: MethodChannel.Result? = null
    private var notifyChannel: MethodChannel? = null

    // UPI: the order id is saved before the UPI app opens and its answer the moment it arrives, so neither is
    // lost when Android kills SkyKeep while the UPI app is open (the activity is recreated and gets the result).
    // Dart picks them up ("interrupted") and deletes them ("clear") once it has them (lib/services/upi.dart).
    private val upiStore get() = getSharedPreferences(UPI_PREFS, Context.MODE_PRIVATE)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        PushNotify.createChannel(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Tap on a notification the app showed while it was open (see PushNotify.show).
        val d = intent.getStringExtra(PushNotify.EXTRA_PUSH) ?: return
        intent.removeExtra(PushNotify.EXTRA_PUSH)
        notifyChannel?.invokeMethod("tapped", d)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "app/upi").setMethodCallHandler { call, result ->
            when (call.method) {
                "qr" -> {
                    val u = call.argument<String>("uri") ?: return@setMethodCallHandler result.error("bad_uri", "missing uri", null)
                    try {
                        result.success(UpiQr.png(u, call.argument<Int>("size") ?: 600))
                    } catch (e: Exception) {
                        result.error("qr", e.message, null)
                    }
                }
                "interrupted" -> result.success(mapOf(
                    "launched" to upiStore.getString(KEY_LAUNCHED, null),
                    "answers" to upiAnswers().toString(),
                ))
                "clear" -> {
                    removeUpiAnswer(call.argument<String>("order_id") ?: "")
                    result.success(null)
                }
                "pay" -> {
                    val uri = call.argument<String>("uri") ?: return@setMethodCallHandler result.error("bad_uri", "missing uri", null)
                    if (pendingUpi != null) return@setMethodCallHandler result.error("busy", "payment already open", null)
                    val orderId = call.argument<String>("order_id")
                    if (orderId != null) upiStore.edit().putString(KEY_LAUNCHED, orderId).commit()
                    val chooser = Intent.createChooser(Intent(Intent.ACTION_VIEW, Uri.parse(uri)), "Pay with")
                    try {
                        pendingUpi = result
                        @Suppress("DEPRECATION")
                        startActivityForResult(chooser, UPI_REQUEST)
                    } catch (e: ActivityNotFoundException) {
                        // Only here do we decide there is no UPI app (never from queryIntentActivities).
                        pendingUpi = null
                        upiStore.edit().remove(KEY_LAUNCHED).commit()
                        result.success(mapOf("no_app" to true))
                    }
                }
                else -> result.notImplemented()
            }
        }
        // Google Play install referrer (first open; the server classifies Meta ad installs).
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "app/install-referrer").setMethodCallHandler { call, result ->
            if (call.method == "get") InstallReferrer.read(this, result) else result.notImplemented()
        }
        // Meta SDK + advertising ID: only after the user allowed ad measurement.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "app/meta").setMethodCallHandler { call, result ->
            MetaIds.handle(this, call.method, call.argument<String>("app_id"), call.argument<String>("client_token"), result)
        }
        PlayChannel.register(this, flutterEngine)
        ThumbChannel.register(flutterEngine)
        // Notifications permission. "notifications": Android 13+ shows the system "Allow … to send you
        // notifications?" and this answers allowed / denied after the choice; "status": the current setting.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "app/perm").setMethodCallHandler { call, result ->
            when (call.method) {
                "status" -> result.success(PushNotify.status(this))
                "notifications" -> {
                    if (Build.VERSION.SDK_INT >= 33 &&
                        checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        pendingNotify?.success(PushNotify.status(this))
                        pendingNotify = result
                        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFY_REQUEST)
                    } else {
                        result.success(PushNotify.status(this))
                    }
                }
                else -> result.notImplemented()
            }
        }
        // A push that arrives while the app is open: Android shows nothing by itself, so the app puts it in the
        // notification bar (with its picture). A tap opens the app and is passed to Dart ("tapped" / "initialTap").
        notifyChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "app/notify").apply {
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "show" -> {
                        PushNotify.show(
                            this@MainActivity,
                            call.argument<String>("title") ?: "",
                            call.argument<String>("body") ?: "",
                            call.argument<String>("image"),
                            call.argument<String>("data") ?: "{}",
                        )
                        result.success(true)
                    }
                    "initialTap" -> {
                        val d = intent?.getStringExtra(PushNotify.EXTRA_PUSH)
                        intent?.removeExtra(PushNotify.EXTRA_PUSH)
                        result.success(d)
                    }
                    // Schedule the "continue watching" reminder to fire after the app is closed (inexact, no
                    // special alarm permission). A new one replaces the previous (same request code).
                    "remind" -> {
                        scheduleReminder(
                            (call.argument<Number>("at"))?.toLong() ?: 0L,
                            call.argument<String>("title") ?: "",
                            call.argument<String>("body") ?: "",
                            call.argument<String>("data") ?: "{}",
                        )
                        result.success(true)
                    }
                    "cancelRemind" -> {
                        cancelReminder()
                        result.success(true)
                    }
                    else -> result.notImplemented()
                }
            }
        }
        // Video player: screen brightness for this window only (left-side swipe). -1 = the phone's own setting.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "app/screen").setMethodCallHandler { call, result ->
            when (call.method) {
                "brightness" -> {
                    val lp = window.attributes
                    lp.screenBrightness = (call.argument<Number>("value") ?: -1.0).toFloat()
                    window.attributes = lp
                    result.success(null)
                }
                "getBrightness" -> {
                    val own = window.attributes.screenBrightness
                    val value = if (own >= 0f) own.toDouble() else try {
                        android.provider.Settings.System.getInt(contentResolver, android.provider.Settings.System.SCREEN_BRIGHTNESS) / 255.0
                    } catch (e: Exception) {
                        0.5
                    }
                    result.success(value)
                }
                else -> result.notImplemented()
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == NOTIFY_REQUEST) {
            pendingNotify?.success(PushNotify.status(this))
            pendingNotify = null
        }
    }

    @Deprecated("startActivityForResult is required by UPI intent apps")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != UPI_REQUEST) return
        val raw = data?.getStringExtra("response") ?: data?.getStringExtra("Status")?.let { "Status=$it" }
        val cancelled = resultCode != Activity.RESULT_OK && raw == null
        // Saved first: survives the app being killed right now; Dart clears it once reported or queued.
        val orderId = upiStore.getString(KEY_LAUNCHED, null)
        if (orderId != null) {
            saveUpiAnswer(orderId, raw ?: if (cancelled) "Status=CANCELLED" else "Status=NO_RESPONSE")
            upiStore.edit().remove(KEY_LAUNCHED).commit()
        }
        val r = pendingUpi ?: return
        pendingUpi = null
        r.success(mapOf(
            "response" to raw,
            "cancelled" to cancelled,
            "parsed" to UpiResponse.parse(raw).toMap(),
        ))
    }

    private fun upiAnswers(): JSONObject =
        try { JSONObject(upiStore.getString(KEY_ANSWERS, "{}") ?: "{}") } catch (e: Exception) { JSONObject() }

    @Synchronized
    private fun saveUpiAnswer(orderId: String, raw: String) {
        val all = upiAnswers()
        all.put(orderId, JSONObject().put("raw", raw).put("at", System.currentTimeMillis()))
        upiStore.edit().putString(KEY_ANSWERS, all.toString()).commit()
    }

    @Synchronized
    private fun removeUpiAnswer(orderId: String) {
        val all = upiAnswers()
        all.remove(orderId)
        val e = upiStore.edit().putString(KEY_ANSWERS, all.toString())
        if (upiStore.getString(KEY_LAUNCHED, null) == orderId) e.remove(KEY_LAUNCHED)
        e.commit()
    }

    // "Continue watching": schedule / cancel the reminder with AlarmManager (fires ReminderReceiver when due).
    private fun scheduleReminder(at: Long, title: String, body: String, data: String) {
        if (at <= 0L || title.isEmpty()) return
        if (PushNotify.status(this) != "allowed") return // notifications off for the app: don't schedule
        val am = getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val i = Intent(this, ReminderReceiver::class.java)
            .putExtra("title", title).putExtra("body", body).putExtra("data", data)
        val pi = PendingIntent.getBroadcast(this, REMIND_RC, i,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        try {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi) // inexact: no special alarm permission needed
        } catch (e: Exception) {
        }
    }

    private fun cancelReminder() {
        val am = getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = PendingIntent.getBroadcast(this, REMIND_RC, Intent(this, ReminderReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        am.cancel(pi)
        pi.cancel()
    }

    companion object {
        private const val UPI_REQUEST = 4711
        private const val NOTIFY_REQUEST = 4712
        private const val UPI_PREFS = "upi_payments"
        private const val KEY_LAUNCHED = "launched_order"
        private const val KEY_ANSWERS = "answers"
        private const val REMIND_RC = 4713 // one pending "continue watching" reminder; a new one replaces it
    }
}
