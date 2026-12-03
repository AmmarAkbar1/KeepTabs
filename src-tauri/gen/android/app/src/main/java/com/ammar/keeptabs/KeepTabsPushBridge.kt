package com.ammar.keeptabs

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject
import java.lang.ref.WeakReference

object KeepTabsPushBridge {
    private const val TAG = "KeepTabsPush"
    const val NOTIFICATION_CHANNEL_ID = "keeptabs_tab_requests"
    private const val NOTIFICATION_CHANNEL_NAME = "Tab Requests & Updates"
    const val PERMISSION_REQUEST_CODE = 1001
    private const val PREFS_NAME = "keeptabs_push_prefs"
    private const val KEY_FCM_TOKEN = "fcm_token"

    private var activityRef: WeakReference<MainActivity>? = null
    private var webViewRef: WeakReference<WebView>? = null

    @Volatile
    private var pendingNavigationJson: String? = null

    @Volatile
    private var pendingForegroundPushJson: String? = null

    fun attachActivity(activity: MainActivity) {
        activityRef = WeakReference(activity)
    }

    fun attachWebView(webView: WebView) {
        webViewRef = WeakReference(webView)
    }

    fun detach(activity: MainActivity) {
        if (activityRef?.get() === activity) {
            activityRef = null
            webViewRef = null
        }
    }

    fun createNotificationChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return
        }

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return
        val channel = NotificationChannel(
            NOTIFICATION_CHANNEL_ID,
            NOTIFICATION_CHANNEL_NAME,
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Notifications for new tab requests, approvals, and declines"
        }
        manager.createNotificationChannel(channel)
    }

    fun isFirebaseInitialized(context: Context): Boolean {
        return try {
            FirebaseApp.getApps(context).isNotEmpty()
        } catch (t: Throwable) {
            Log.w(TAG, "Firebase initialization check failed", t)
            false
        }
    }

    fun getStoredToken(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_FCM_TOKEN, "") ?: ""
    }

    private fun saveToken(context: Context, token: String) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_FCM_TOKEN, token)
            .apply()
    }

    fun requestCurrentToken(context: Context) {
        if (!isFirebaseInitialized(context)) {
            return
        }

        try {
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                if (!task.isSuccessful) {
                    Log.w(TAG, "Failed to retrieve FCM token", task.exception)
                    return@addOnCompleteListener
                }
                val token = task.result?.trim().orEmpty()
                if (token.isNotEmpty()) {
                    saveToken(context.applicationContext, token)
                    dispatchEvent("keeptabs:fcm-token")
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "Unable to query FirebaseMessaging token", t)
        }
    }

    fun onTokenRefreshed(context: Context, token: String) {
        val trimmed = token.trim()
        if (trimmed.isEmpty()) {
            return
        }
        saveToken(context.applicationContext, trimmed)
        dispatchEvent("keeptabs:fcm-token")
    }

    fun handleNotificationIntent(intent: Intent?, dispatchToWebView: Boolean) {
        val partnerId = intent?.getStringExtra("partnerId")?.trim().orEmpty()
        if (partnerId.isEmpty()) {
            return
        }

        val payload = JSONObject().apply {
            put("partnerId", partnerId)
            put("partnerName", intent?.getStringExtra("partnerName")?.trim().orEmpty())
            put("transactionId", intent?.getStringExtra("transactionId")?.trim().orEmpty())
            put("type", intent?.getStringExtra("type")?.trim().orEmpty())
        }

        pendingNavigationJson = payload.toString()
        if (dispatchToWebView) {
            dispatchEvent("keeptabs:push-open")
        }
    }

    fun onForegroundPush(title: String?, body: String?, data: Map<String, String>) {
        val payload = JSONObject().apply {
            put("title", title.orEmpty())
            put("body", body.orEmpty())
            put("type", data["type"].orEmpty())
            put("transactionId", data["transactionId"].orEmpty())
            put("partnerId", data["partnerId"].orEmpty())
            put("partnerName", data["partnerName"].orEmpty())
        }

        pendingForegroundPushJson = payload.toString()
        dispatchEvent("keeptabs:foreground-push")
    }

    @Synchronized
    fun consumePendingNavigation(): String {
        val value = pendingNavigationJson.orEmpty()
        pendingNavigationJson = null
        return value
    }

    @Synchronized
    fun consumePendingForegroundPush(): String {
        val value = pendingForegroundPushJson.orEmpty()
        pendingForegroundPushJson = null
        return value
    }

    fun dispatchEvent(eventName: String) {
        val activity = activityRef?.get() ?: return
        val webView = webViewRef?.get() ?: return
        activity.runOnUiThread {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('$eventName'));",
                null
            )
        }
    }
}

class KeepTabsPushJsInterface(private val activity: MainActivity) {
    @JavascriptInterface
    fun isAvailable(): Boolean {
        return KeepTabsPushBridge.isFirebaseInitialized(activity)
    }

    @JavascriptInterface
    fun getToken(): String {
        val stored = KeepTabsPushBridge.getStoredToken(activity)
        if (stored.isEmpty() && KeepTabsPushBridge.isFirebaseInitialized(activity)) {
            KeepTabsPushBridge.requestCurrentToken(activity)
        }
        return stored
    }

    @JavascriptInterface
    fun requestPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true
        }

        val granted = ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED

        if (granted) {
            return true
        }

        activity.runOnUiThread {
            ActivityCompat.requestPermissions(
                activity,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                KeepTabsPushBridge.PERMISSION_REQUEST_CODE
            )
        }
        return false
    }

    @JavascriptInterface
    fun consumePendingNavigation(): String {
        return KeepTabsPushBridge.consumePendingNavigation()
    }

    @JavascriptInterface
    fun consumePendingForegroundPush(): String {
        return KeepTabsPushBridge.consumePendingForegroundPush()
    }
}
