package com.example.android_queen

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts

class ScreenCaptureActivity : ComponentActivity() {

    companion object {
        private const val TAG = "ScreenCaptureActivity"
    }

    private lateinit var launcher: ActivityResultLauncher<Intent>

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Log.d(TAG, "onCreate")

        launcher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { result ->
            val resultCode = result.resultCode
            val data = result.data
            Log.d(TAG, "ActivityResult received: resultCode=$resultCode data=${if (data != null) "present" else "NULL"}")

            if (resultCode == Activity.RESULT_OK && data != null) {
                Log.d(TAG, "✅ Screen capture permission GRANTED — storing in static variables + starting service")
                WebViewActivity.pendingProjectionResultCode = resultCode
                WebViewActivity.pendingProjectionData = data

                try {
                    val svcIntent = Intent(this, ScreenStreamService::class.java).apply {
                        action = "START"
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        startForegroundService(svcIntent)
                    } else {
                        startService(svcIntent)
                    }
                    Log.d(TAG, "ScreenStreamService started successfully from ScreenCaptureActivity")
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to start ScreenStreamService: ${e.message}", e)
                    WebViewActivity.pendingProjectionResultCode = -1
                    WebViewActivity.pendingProjectionData = null
                }
            } else {
                Log.w(TAG, "❌ Screen capture permission DENIED or cancelled (code=$resultCode)")
            }
            finish()
            overridePendingTransition(0, 0)
        }

        try {
            val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            Log.d(TAG, "Launching screen capture permission intent")
            launcher.launch(mgr.createScreenCaptureIntent())
        } catch (e: Exception) {
            Log.e(TAG, "Failed to launch screen capture intent: ${e.message}", e)
            finish()
            overridePendingTransition(0, 0)
        }
    }
}
