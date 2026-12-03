package com.ammar.keeptabs

import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    KeepTabsPushBridge.attachActivity(this)
    KeepTabsPushBridge.createNotificationChannel(this)
    KeepTabsPushBridge.handleNotificationIntent(intent, dispatchToWebView = false)
    KeepTabsPushBridge.requestCurrentToken(this)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    KeepTabsPushBridge.attachWebView(webView)
    webView.addJavascriptInterface(KeepTabsPushJsInterface(this), "KeepTabsPush")
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    KeepTabsPushBridge.handleNotificationIntent(intent, dispatchToWebView = true)
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == KeepTabsPushBridge.PERMISSION_REQUEST_CODE) {
      KeepTabsPushBridge.dispatchEvent("keeptabs:push-permission")
      val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
      if (granted) {
        KeepTabsPushBridge.requestCurrentToken(this)
      }
    }
  }

  override fun onDestroy() {
    KeepTabsPushBridge.detach(this)
    super.onDestroy()
  }
}
