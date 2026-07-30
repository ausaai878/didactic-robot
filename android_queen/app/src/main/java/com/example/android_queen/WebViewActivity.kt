package com.example.android_queen

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.net.wifi.WifiManager
import android.os.IBinder
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.SslErrorHandler
import android.net.http.SslError
import android.provider.Settings
import android.net.Uri
import android.view.WindowManager
import android.graphics.PixelFormat
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

// ─────────────────────────────────────────────────────────────────────────────
// MeetingKeepAliveService — keeps the app process alive while in meeting
// Uses dataSync type which does NOT require runtime permissions at launch
// ─────────────────────────────────────────────────────────────────────────────
class MeetingKeepAliveService : Service() {

    companion object {
        private const val TAG = "KeepAliveService"
        private const val CHANNEL_ID = "MeetingKeepAliveChannel"
        private const val NOTIFICATION_ID = 2
    }

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var audioManager: android.media.AudioManager? = null
    private var audioFocusRequest: android.media.AudioFocusRequest? = null

    @SuppressLint("NewApi")
    private fun acquireAudioFocusAndVoipPriority() {
        try {
            audioManager = getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
            audioManager?.let { am ->
                am.mode = android.media.AudioManager.MODE_IN_COMMUNICATION
                Log.d(TAG, "Audio mode set to MODE_IN_COMMUNICATION")

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    val focusRequest = android.media.AudioFocusRequest.Builder(android.media.AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(
                            android.media.AudioAttributes.Builder()
                                .setUsage(android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION)
                                .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build()
                        )
                        .setOnAudioFocusChangeListener { focusChange ->
                            Log.d(TAG, "AudioFocus change in keepalive: $focusChange")
                        }
                        .build()
                    audioFocusRequest = focusRequest
                    val res = am.requestAudioFocus(focusRequest)
                    Log.d(TAG, "AudioFocus request result (API 26+): $res")
                } else {
                    @Suppress("DEPRECATION")
                    val res = am.requestAudioFocus(
                        { focusChange -> Log.d(TAG, "AudioFocus change in keepalive: $focusChange") },
                        android.media.AudioManager.STREAM_VOICE_CALL,
                        android.media.AudioManager.AUDIOFOCUS_GAIN
                    )
                    Log.d(TAG, "AudioFocus request result (Legacy): $res")
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to acquire audio focus / set VoIP priority: ${e.message}", e)
        }
    }

    private fun releaseAudioFocusAndVoipPriority() {
        try {
            audioManager?.let { am ->
                am.mode = android.media.AudioManager.MODE_NORMAL
                Log.d(TAG, "Audio mode restored to MODE_NORMAL")

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    audioFocusRequest?.let { am.abandonAudioFocusRequest(it) }
                } else {
                    @Suppress("DEPRECATION")
                    am.abandonAudioFocus(null)
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to release audio focus: ${e.message}", e)
        }
        audioManager = null
        audioFocusRequest = null
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        Log.d(TAG, "Service created")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d(TAG, "onStartCommand action=${intent?.action}")

        if (intent?.action == "STOP") {
            Log.d(TAG, "STOP requested, stopping self")
            stopSelf()
            return START_NOT_STICKY
        }

        // Acquire CPU WakeLock to keep JavaScript engine and CPU running when screen is off / app is in background
        if (wakeLock == null) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "QueenAxe:MeetingKeepAlive")
            try {
                wakeLock?.acquire()
                Log.d(TAG, "WakeLock acquired")
            } catch (e: Exception) {
                Log.e(TAG, "Failed to acquire wakeLock: ${e.message}")
            }
        }

        // Acquire WifiLock to keep Wifi active and prevent connection drops in background
        if (wifiLock == null) {
            val wm = getSystemService(Context.WIFI_SERVICE) as WifiManager
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "QueenAxe:WifiKeepAlive")
                } else {
                    @Suppress("DEPRECATION")
                    wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "QueenAxe:WifiKeepAlive")
                }
                wifiLock?.acquire()
                Log.d(TAG, "WifiLock acquired")
            } catch (e: Exception) {
                Log.e(TAG, "Failed to acquire wifiLock: ${e.message}")
            }
        }

        acquireAudioFocusAndVoipPriority()

        val hasMic = intent?.getBooleanExtra("HAS_MIC_PERMISSION", false) ?: false
        val hasCam = intent?.getBooleanExtra("HAS_CAM_PERMISSION", false) ?: false

        // Always call startForeground immediately (Android requires this within 5 seconds)
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                var type = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                if (hasMic) {
                    type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                }
                if (hasCam) {
                    type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
                }
                startForeground(
                    NOTIFICATION_ID,
                    createNotification("Meeting active"),
                    type
                )
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                @Suppress("DEPRECATION")
                startForeground(
                    NOTIFICATION_ID,
                    createNotification("Meeting active")
                )
            } else {
                startForeground(NOTIFICATION_ID, createNotification("Meeting active"))
            }
            Log.d(TAG, "startForeground called successfully with permissions: mic=$hasMic, cam=$hasCam")
        } catch (e: Exception) {
            Log.e(TAG, "startForeground failed: ${e.message}", e)
            stopSelf()
            return START_NOT_STICKY
        }

        return START_STICKY
    }

    override fun onDestroy() {
        super.onDestroy()
        releaseAudioFocusAndVoipPriority()
        try {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
                Log.d(TAG, "WakeLock released")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to release wakeLock: ${e.message}")
        }
        wakeLock = null

        try {
            if (wifiLock?.isHeld == true) {
                wifiLock?.release()
                Log.d(TAG, "WifiLock released")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to release wifiLock: ${e.message}")
        }
        wifiLock = null
        Log.d(TAG, "Service destroyed")
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Meeting Keep Alive",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps meeting connection alive in background"
                setShowBadge(false)
            }
            getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
        }
    }

    private fun createNotification(message: String): Notification {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle("QueenAxe Meeting")
            .setContentText(message)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .build()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}

// ─────────────────────────────────────────────────────────────────────────────
// WebViewActivity — loads the web platform and bridges screen sharing
// ─────────────────────────────────────────────────────────────────────────────
class WebViewActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "WebViewActivity"
        private const val PERMISSION_REQUEST_CODE = 2001
        const val EXTRA_URL = "URL"

        // Static storage for projection data — avoids intent parcel issues on API 30
        // These are set BEFORE startForegroundService is called
        var pendingProjectionResultCode: Int = -1
        var pendingProjectionData: Intent? = null
        var pendingMeetingId: String? = null
        var pendingUserId: String? = null
        var pendingIsMicOn: Boolean = false

        @Volatile
        var activeInstance: WebViewActivity? = null

        @Volatile
        var isActivityResumed = false
    }

    private lateinit var webView: WebView
    private lateinit var rootContainer: android.widget.FrameLayout
    private var pendingPermissionRequest: PermissionRequest? = null
    private var keepAliveStarted = false
    lateinit var screenCaptureLauncher: ActivityResultLauncher<Intent>
    private var uploadMessage: android.webkit.ValueCallback<Array<Uri>>? = null
    private var customView: android.view.View? = null
    private var customViewCallback: android.webkit.WebChromeClient.CustomViewCallback? = null
    private var originalSystemUiVisibility = 0
    private var originalOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    private lateinit var fileChooserLauncher: ActivityResultLauncher<Intent>
    // MeetingKeepAliveService + WakeLock keeps JS/WebSockets alive in background.
    private var isOverlayAttached = false
    private var windowManager: WindowManager? = null
    private var overlayParams: WindowManager.LayoutParams? = null

    private val backgroundKeepAliveHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private var isBackgroundKeepAliveRunning = false

    private val backgroundKeepAliveRunnable = object : Runnable {
        override fun run() {
            if (!isActivityResumed) {
                Log.d(TAG, "⏰ Native background keep-alive tick — stimulating WebView")
                evaluateJavascriptInWebView("console.log('[NativeKeepAlive] tick');")
                evaluateJavascriptInWebView("if (typeof window.pingBackground === 'function') { window.pingBackground(); }")
            }
            if (isBackgroundKeepAliveRunning) {
                backgroundKeepAliveHandler.postDelayed(this, 8000)
            }
        }
    }

    private fun startNativeKeepAliveLoop() {
        if (!isBackgroundKeepAliveRunning) {
            isBackgroundKeepAliveRunning = true
            backgroundKeepAliveHandler.post(backgroundKeepAliveRunnable)
            Log.d(TAG, "Native background keep-alive loop started")
        }
    }

    private fun stopNativeKeepAliveLoop() {
        if (isBackgroundKeepAliveRunning) {
            isBackgroundKeepAliveRunning = false
            backgroundKeepAliveHandler.removeCallbacks(backgroundKeepAliveRunnable)
            Log.d(TAG, "Native background keep-alive loop stopped")
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        activeInstance = this
        supportActionBar?.hide()

        // Keep screen awake while this activity is in the foreground
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        // Request battery optimizations bypass to maintain background WebSocket/WebRTC connections
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (!pm.isIgnoringBatteryOptimizations(packageName)) {
                try {
                    val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                        data = Uri.parse("package:$packageName")
                    }
                    startActivity(intent)
                    Log.d(TAG, "Requested to ignore battery optimizations")
                } catch (e: Exception) {
                    Log.w(TAG, "Failed to launch battery optimization request: ${e.message}")
                }
            }
        }

        screenCaptureLauncher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { result ->
            val resultCode = result.resultCode
            val data = result.data
            Log.d(TAG, "Screen capture ActivityResult received: resultCode=$resultCode data=${if (data != null) "present" else "NULL"}")

            if (resultCode == Activity.RESULT_OK && data != null) {
                Log.d(TAG, "✅ Screen capture permission GRANTED — starting service")
                pendingProjectionResultCode = resultCode
                pendingProjectionData = data

                try {
                    val svcIntent = Intent(this, ScreenStreamService::class.java).apply {
                        action = "START"
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        startForegroundService(svcIntent)
                    } else {
                        startService(svcIntent)
                    }
                    Log.d(TAG, "ScreenStreamService started successfully from WebViewActivity")
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to start ScreenStreamService: ${e.message}", e)
                    pendingProjectionResultCode = -1
                    pendingProjectionData = null
                }
            } else {
                Log.w(TAG, "❌ Screen capture permission DENIED or cancelled (code=$resultCode)")
            }
        }

        fileChooserLauncher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { result ->
            if (uploadMessage == null) return@registerForActivityResult
            val results = if (result.resultCode == Activity.RESULT_OK) {
                val data = result.data
                if (data != null) {
                    val dataString = data.dataString
                    val clipData = data.clipData
                    if (clipData != null) {
                        val count = clipData.itemCount
                        val uris = Array(count) { i -> clipData.getItemAt(i).uri }
                        uris
                    } else if (dataString != null) {
                        arrayOf(Uri.parse(dataString))
                    } else {
                        null
                    }
                } else {
                    null
                }
            } else {
                null
            }
            uploadMessage?.onReceiveValue(results)
            uploadMessage = null
        }

        initWebViewContainer()
        WebView.setWebContentsDebuggingEnabled(true)

        // Clear any stale cached JS bundles — prevents "old broken bundle served from cache" white screen
        webView.clearCache(true)
        setupWebView()
        startKeepAliveService()

        // Register back key callback
        onBackPressedDispatcher.addCallback(this, object : androidx.activity.OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (customView != null) {
                    webView.webChromeClient?.onHideCustomView()
                } else if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    showExitConfirmationDialog()
                }
            }
        })

        val url = this.intent.getStringExtra(EXTRA_URL) ?: "https://web.queenaxe.com/dashboard"
        Log.d(TAG, "Loading URL: $url")
        webView.loadUrl(url)
    }

    private fun initWebViewContainer() {
        webView = WebView(this)
        rootContainer = android.widget.FrameLayout(this).apply {
            addView(webView, android.widget.FrameLayout.LayoutParams(
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT
            ))
        }
        setContentView(rootContainer)
    }

    private fun isDownloadableOrDocument(url: String): Boolean {
        val lowercaseUrl = url.lowercase()
        if (lowercaseUrl.contains("/uploads/")) return true
        val extensions = listOf(".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".zip", ".rar", ".mp4", ".mp3", ".wav")
        for (ext in extensions) {
            if (lowercaseUrl.endsWith(ext) || lowercaseUrl.contains("$ext?")) {
                return true
            }
        }
        return false
    }

    fun downloadFileViaManager(url: String, fileName: String?) {
        try {
            val uri = Uri.parse(url)
            val guessName = fileName ?: android.webkit.URLUtil.guessFileName(url, null, null)
            val request = android.app.DownloadManager.Request(uri).apply {
                val cookies = android.webkit.CookieManager.getInstance().getCookie(url)
                if (cookies != null) {
                    addRequestHeader("cookie", cookies)
                }
                setTitle(guessName)
                setDescription("Downloading study material...")
                setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(
                    android.os.Environment.DIRECTORY_DOWNLOADS,
                    guessName
                )
            }
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
            dm.enqueue(request)
            android.widget.Toast.makeText(applicationContext, "Downloading $guessName...", android.widget.Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Log.e(TAG, "Download via bridge failed: ${e.message}", e)
            android.widget.Toast.makeText(applicationContext, "Download failed: ${e.message}", android.widget.Toast.LENGTH_LONG).show()
        }
    }

    private fun setupWebView() {
        webView.setBackgroundColor(android.graphics.Color.WHITE)
        webView.setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null)
        webView.isFocusable = true
        webView.isFocusableInTouchMode = true
        
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
            Log.d(TAG, "WebView renderer priority set to IMPORTANT, waivedWhenNotVisible = false")
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            javaScriptCanOpenWindowsAutomatically = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_NO_CACHE
            allowFileAccess = false
            allowContentAccess = true
            @Suppress("DEPRECATION")
            allowUniversalAccessFromFileURLs = false

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                isAlgorithmicDarkeningAllowed = false
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                @Suppress("DEPRECATION")
                forceDark = android.webkit.WebSettings.FORCE_DARK_OFF
            }
        }

        webView.addJavascriptInterface(AndroidBridge(this), "AndroidBridge")

        webView.setDownloadListener { url, userAgent, contentDisposition, mimetype, contentLength ->
            try {
                val request = android.app.DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimetype)
                    val cookies = android.webkit.CookieManager.getInstance().getCookie(url)
                    addRequestHeader("cookie", cookies)
                    addRequestHeader("User-Agent", userAgent)
                    setDescription("Downloading file...")
                    setTitle(android.webkit.URLUtil.guessFileName(url, contentDisposition, mimetype))
                    @Suppress("DEPRECATION")
                    allowScanningByMediaScanner()
                    setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(
                        android.os.Environment.DIRECTORY_DOWNLOADS,
                        android.webkit.URLUtil.guessFileName(url, contentDisposition, mimetype)
                    )
                }
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
                dm.enqueue(request)
                android.widget.Toast.makeText(applicationContext, "Downloading file...", android.widget.Toast.LENGTH_SHORT).show()
            } catch (e: Exception) {
                Log.e(TAG, "Download failed: ${e.message}", e)
                android.widget.Toast.makeText(applicationContext, "Download failed: ${e.message}", android.widget.Toast.LENGTH_LONG).show()
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                if (url == null) return false
                if (url.startsWith("queenaxe://share")) {
                    try {
                        val shareIntent = Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url))
                        startActivity(shareIntent)
                    } catch (e: Exception) {
                        Log.e(TAG, "Failed to handle deep link: ${e.message}")
                    }
                    return true
                }
                
                // Intercept WhatsApp URL schemes
                if (url.startsWith("whatsapp://") || url.contains("wa.me") || url.contains("api.whatsapp.com")) {
                    try {
                        val intent = Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url))
                        if (url.contains("wa.me") || url.contains("api.whatsapp.com")) {
                            intent.setPackage("com.whatsapp")
                        }
                        startActivity(intent)
                        return true
                    } catch (e: Exception) {
                        Log.d(TAG, "Native WhatsApp application not found or failed: ${e.message}")
                        try {
                            var webUrl = url
                            if (url.startsWith("whatsapp://")) {
                                webUrl = url.replace("whatsapp://", "https://api.whatsapp.com/")
                            }
                            val browserIntent = Intent(Intent.ACTION_VIEW, android.net.Uri.parse(webUrl))
                            startActivity(browserIntent)
                            return true
                        } catch (fallbackEx: Exception) {
                            Log.e(TAG, "Fallback redirect failed: ${fallbackEx.message}")
                        }
                    }
                }

                // If it is a file download or study material upload file, download it via DownloadManager
                if (isDownloadableOrDocument(url)) {
                    downloadFileViaManager(url, null)
                    return true
                }

                // External links (not our domain) should open in system browser
                try {
                    val parsedUri = Uri.parse(url)
                    val host = parsedUri.host
                    if (host != null && !host.contains("queenaxe.com") && !host.contains("localhost") && !host.contains("127.0.0.1")) {
                        val browserIntent = Intent(Intent.ACTION_VIEW, parsedUri)
                        startActivity(browserIntent)
                        return true
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Host parsing failed for URL: $url: ${e.message}")
                }

                return false
            }

            override fun onReceivedError(
                view: WebView?,
                errorCode: Int,
                description: String?,
                failingUrl: String?
            ) {
                Log.e(TAG, "WebView error $errorCode: $description at $failingUrl")
                if (failingUrl != null && (failingUrl.contains("queenaxe.com") || failingUrl.contains("localhost") || failingUrl.contains("127.0.0.1"))) {
                    showCustomErrorPage(view, failingUrl, description ?: "Connection aborted")
                }
            }

            override fun onReceivedSslError(
                view: WebView?,
                handler: SslErrorHandler?,
                error: SslError?
            ) {
                val host = Uri.parse(error?.url ?: "").host
                if (host != null && (host.contains("queenaxe.com") || host.contains("localhost") || host.contains("127.0.0.1"))) {
                    Log.w(TAG, "SSL Error on $host: ${error?.primaryError}. Proceeding anyway to support older trust stores.")
                    handler?.proceed()
                } else {
                    Log.e(TAG, "SSL Error on external domain: ${error?.url}. Cancelling load.")
                    handler?.cancel()
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {

            override fun onShowCustomView(view: android.view.View?, callback: CustomViewCallback?) {
                Log.d(TAG, "onShowCustomView called")
                if (customView != null) {
                    onHideCustomView()
                    return
                }

                customView = view
                customViewCallback = callback
                originalOrientation = requestedOrientation
                originalSystemUiVisibility = window.decorView.systemUiVisibility

                val decor = window.decorView as android.widget.FrameLayout
                val layoutParams = android.widget.FrameLayout.LayoutParams(
                    android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
                    android.widget.FrameLayout.LayoutParams.MATCH_PARENT
                )
                
                webView.visibility = android.view.View.GONE
                decor.addView(view, layoutParams)

                @Suppress("DEPRECATION")
                window.decorView.systemUiVisibility = (android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        or android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        or android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        or android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        or android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
                        or android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)

                requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
            }

            override fun onHideCustomView() {
                Log.d(TAG, "onHideCustomView called")
                val view = customView ?: return
                
                val decor = window.decorView as android.widget.FrameLayout
                decor.removeView(view)
                customView = null
                customViewCallback?.onCustomViewHidden()
                customViewCallback = null

                webView.visibility = android.view.View.VISIBLE

                @Suppress("DEPRECATION")
                window.decorView.systemUiVisibility = originalSystemUiVisibility

                requestedOrientation = originalOrientation
            }

            // ── Pipe all JS console output → logcat ──────────────────────
            override fun onConsoleMessage(msg: android.webkit.ConsoleMessage?): Boolean {
                if (msg == null) return false
                val text = "[JS:${msg.sourceId()?.substringAfterLast('/')}:${msg.lineNumber()}] ${msg.message()}"
                when (msg.messageLevel()) {
                    android.webkit.ConsoleMessage.MessageLevel.ERROR -> Log.e("WebConsole", text)
                    android.webkit.ConsoleMessage.MessageLevel.WARNING -> Log.w("WebConsole", text)
                    android.webkit.ConsoleMessage.MessageLevel.DEBUG  -> Log.d("WebConsole", text)
                    else -> Log.i("WebConsole", text)
                }
                return true
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                request ?: return
                Log.d(TAG, "WebView permission request: ${request.resources.joinToString()}")

                val neededAndroidPerms = mutableListOf<String>()
                for (res in request.resources) {
                    when (res) {
                        PermissionRequest.RESOURCE_AUDIO_CAPTURE ->
                            neededAndroidPerms.add(Manifest.permission.RECORD_AUDIO)
                        PermissionRequest.RESOURCE_VIDEO_CAPTURE ->
                            neededAndroidPerms.add(Manifest.permission.CAMERA)
                    }
                }

                val ungranted = neededAndroidPerms.filter {
                    ContextCompat.checkSelfPermission(this@WebViewActivity, it) !=
                            PackageManager.PERMISSION_GRANTED
                }

                if (ungranted.isEmpty()) {
                    // All permissions already granted — grant immediately
                    Log.d(TAG, "All permissions already granted, granting WebView request")
                    request.grant(request.resources)
                    startKeepAliveService()
                } else {
                    // Store the pending request and ask the user
                    Log.d(TAG, "Requesting native permissions: $ungranted")
                    pendingPermissionRequest = request
                    ActivityCompat.requestPermissions(
                        this@WebViewActivity,
                        ungranted.toTypedArray(),
                        PERMISSION_REQUEST_CODE
                    )
                }
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                super.onPermissionRequestCanceled(request)
                if (pendingPermissionRequest == request) {
                    pendingPermissionRequest = null
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: android.webkit.ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                if (uploadMessage != null) {
                    uploadMessage?.onReceiveValue(null)
                    uploadMessage = null
                }
                uploadMessage = filePathCallback

                val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                }

                try {
                    fileChooserLauncher.launch(intent)
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to launch file chooser: ${e.message}")
                    uploadMessage?.onReceiveValue(null)
                    uploadMessage = null
                    return false
                }
                return true
            }
        }
    }

    private fun startKeepAliveService() {
        val hasMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val hasCam = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        
        try {
            val svcIntent = Intent(this, MeetingKeepAliveService::class.java).apply {
                action = "START"
                putExtra("HAS_MIC_PERMISSION", hasMic)
                putExtra("HAS_CAM_PERMISSION", hasCam)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svcIntent)
            } else {
                startService(svcIntent)
            }
            keepAliveStarted = true
            Log.d(TAG, "KeepAlive service start requested (hasMic=$hasMic, hasCam=$hasCam)")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to start KeepAlive service: ${e.message}", e)
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == PERMISSION_REQUEST_CODE) {
            val pending = pendingPermissionRequest
            if (pending != null) {
                // Always grant what the WebView asked for — the system already
                // handled the deny case for the native permission dialog.
                Log.d(TAG, "Granting pending WebView permission request")
                pending.grant(pending.resources)
                pendingPermissionRequest = null
                startKeepAliveService()
            }
        }
    }


    fun startScreenCapture() {
        try {
            // Use the screenCaptureLauncher registered in onCreate — this keeps everything
            // inside WebViewActivity's task and avoids destroying the Activity.
            // Launching ScreenCaptureActivity as a separate Activity caused Samsung's
            // task manager to kill the WebViewActivity task (white screen bug).
            Log.d(TAG, "Launching screen capture permission dialog via screenCaptureLauncher")
            val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            screenCaptureLauncher.launch(mgr.createScreenCaptureIntent())
        } catch (e: Exception) {
            Log.e(TAG, "startScreenCapture failed: ${e.message}", e)
        }
    }


    fun stopScreenCapture() {
        try {
            val stopIntent = Intent(this, ScreenStreamService::class.java).apply {
                action = "STOP"
            }
            startService(stopIntent)
        } catch (e: Exception) {
            Log.e(TAG, "stopScreenCapture failed: ${e.message}", e)
        }
    }

    private fun showExitConfirmationDialog() {
        androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Exit App")
            .setMessage("Are you sure you want to exit the application?")
            .setPositiveButton("Yes") { _, _ ->
                finish()
            }
            .setNegativeButton("No", null)
            .show()
    }

    fun evaluateJavascriptInWebView(js: String) {
        runOnUiThread {
            if (!isDestroyed && !isFinishing) {
                val safeJs = "try { $js } catch (e) { console.error('AndroidBridge eval error: ', e); }"
                webView.evaluateJavascript(safeJs, null)
            }
        }
    }

    /**
     * Previously moved WebView to a system overlay to keep JS running.
     * This caused white-screen bugs on Activity resume, so it's been removed.
     * MeetingKeepAliveService + WakeLock keeps the JS engine alive instead.
     */
    private fun attachWebViewToOverlay() {
        // No-op: overlay approach removed. WakeLock handles background keep-alive.
        Log.d(TAG, "attachWebViewToOverlay: skipped (using WakeLock approach) — keeping alpha=0.01f in background")
        // webView.alpha = 1.0f
        webView.onResume()
        webView.resumeTimers()
    }

    private fun detachWebViewFromOverlay() {
        // Ensure WebView is visible, in-window, and running
        try {
            webView.alpha = 1.0f
            // If WebView somehow got detached from rootContainer, re-attach it
            val parent = webView.parent
            if (parent == null) {
                Log.w(TAG, "detachWebViewFromOverlay: WebView has no parent — re-attaching to rootContainer")
                rootContainer.addView(webView, android.widget.FrameLayout.LayoutParams(
                    android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
                    android.widget.FrameLayout.LayoutParams.MATCH_PARENT
                ))
            } else if (parent !== rootContainer) {
                Log.w(TAG, "detachWebViewFromOverlay: WebView parent mismatch — re-attaching")
                (parent as? android.view.ViewGroup)?.removeView(webView)
                rootContainer.addView(webView, android.widget.FrameLayout.LayoutParams(
                    android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
                    android.widget.FrameLayout.LayoutParams.MATCH_PARENT
                ))
            }
            webView.requestLayout()
            webView.invalidate()
            webView.onResume()
            webView.resumeTimers()
            Log.d(TAG, "detachWebViewFromOverlay: WebView restored and resumed")
        } catch (e: Exception) {
            Log.e(TAG, "detachWebViewFromOverlay error: ${e.message}", e)
        }
    }


    override fun onStart() {
        super.onStart()
        Log.d(TAG, "onStart called — activity starting/restoring")
        detachWebViewFromOverlay()
    }

    override fun onResume() {
        super.onResume()
        isActivityResumed = true
        Log.d(TAG, "onResume called — activity is in foreground")
        stopNativeKeepAliveLoop()
        evaluateJavascriptInWebView("if (typeof window.stopBackgroundKeepAlive === 'function') { window.stopBackgroundKeepAlive(); }")

        detachWebViewFromOverlay()
        ScreenStreamService.instance?.removeOverlay()

        // Sync native mic state to WebView on resume
        ScreenStreamService.instance?.let { service ->
            val micState = service.isMicOnState
            Log.d(TAG, "Syncing native mic state to WebView onResume: isMicOn=$micState")
            evaluateJavascriptInWebView("window.setMicState($micState)")
        }

        evaluateJavascriptInWebView("document.body.classList.remove('is-bg-sharing'); document.documentElement.classList.remove('is-bg-sharing');")
    }

    override fun onPause() {
        super.onPause()
        isActivityResumed = false
        Log.d(TAG, "onPause called — activity going to background")
        startNativeKeepAliveLoop()
        evaluateJavascriptInWebView("if (typeof window.startBackgroundKeepAlive === 'function') { window.startBackgroundKeepAlive(); }")

        webView.onResume()
        webView.resumeTimers()
        evaluateJavascriptInWebView("document.body.classList.add('is-bg-sharing'); document.documentElement.classList.add('is-bg-sharing');")
        if (ScreenStreamService.isServiceRunning) {
            ScreenStreamService.instance?.showOverlay()
        }
    }

    override fun onStop() {
        super.onStop()
        isActivityResumed = false
        Log.d(TAG, "onStop called — activity in background")
        startNativeKeepAliveLoop()
        evaluateJavascriptInWebView("if (typeof window.startBackgroundKeepAlive === 'function') { window.startBackgroundKeepAlive(); }")

        webView.onResume()
        webView.resumeTimers()
        evaluateJavascriptInWebView("document.body.classList.add('is-bg-sharing'); document.documentElement.classList.add('is-bg-sharing');")
        if (ScreenStreamService.isServiceRunning) {
            ScreenStreamService.instance?.showOverlay()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        isActivityResumed = false
        if (activeInstance == this) {
            activeInstance = null
        }

        try {
            val stopIntent = Intent(this, MeetingKeepAliveService::class.java).apply {
                action = "STOP"
            }
            startService(stopIntent)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to stop KeepAlive service: ${e.message}")
        }
        try {
            webView.stopLoading()
            webView.destroy()
        } catch (e: Exception) {
            Log.e(TAG, "WebView destroy error: ${e.message}")
        }
    }

    private fun showCustomErrorPage(view: WebView?, failingUrl: String, errorDesc: String) {
        val html = """
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Connection Error</title>
                <style>
                    body {
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                        background-color: #f7f9fa;
                        color: #1a202c;
                        display: flex;
                        flex-direction: column;
                        align-items: center;
                        justify-content: center;
                        min-height: 90vh;
                        margin: 0;
                        padding: 20px;
                        text-align: center;
                    }
                    .card {
                        background: white;
                        border-radius: 16px;
                        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);
                        padding: 32px 24px;
                        max-width: 400px;
                        width: 100%;
                        border: 1px solid #edf2f7;
                        box-sizing: border-box;
                    }
                    .icon {
                        font-size: 48px;
                        color: #e53e3e;
                        margin-bottom: 16px;
                    }
                    h1 {
                        font-size: 22px;
                        margin: 0 0 12px 0;
                        color: #2d3748;
                        font-weight: 700;
                    }
                    p {
                        font-size: 14px;
                        color: #718096;
                        line-height: 1.5;
                        margin: 0 0 24px 0;
                    }
                    .btn {
                        background-color: #3182ce;
                        color: white;
                        border: none;
                        border-radius: 8px;
                        padding: 12px 24px;
                        font-size: 14px;
                        font-weight: 600;
                        cursor: pointer;
                        transition: background-color 0.2s;
                        width: 100%;
                        box-sizing: border-box;
                    }
                    .btn:hover {
                        background-color: #2b6cb0;
                    }
                    .troubleshoot {
                        margin-top: 24px;
                        text-align: left;
                        border-top: 1px solid #edf2f7;
                        padding-top: 20px;
                    }
                    .troubleshoot h2 {
                        font-size: 14px;
                        color: #4a5568;
                        margin: 0 0 10px 0;
                        font-weight: 600;
                    }
                    .troubleshoot ol {
                        margin: 0;
                        padding-left: 20px;
                        font-size: 12px;
                        color: #718096;
                    }
                    .troubleshoot li {
                        margin-bottom: 8px;
                    }
                    .error-detail {
                        font-size: 11px;
                        color: #a0aec0;
                        margin-top: 16px;
                        font-family: monospace;
                    }
                </style>
            </head>
            <body>
                <div class="card">
                    <div class="icon">⚠️</div>
                    <h1>Unable to Connect</h1>
                    <p>We couldn't connect to QueenAxe servers. Please check your internet connection or settings.</p>
                    
                    <button class="btn" onclick="window.location.href='$failingUrl'">Try Again</button>
                    
                    <div class="troubleshoot">
                        <h2>Xiaomi / Redmi / POCO Troubleshooting:</h2>
                        <ol>
                            <li>Go to phone <b>Settings</b> &gt; <b>Apps</b> &gt; <b>Manage Apps</b>.</li>
                            <li>Select <b>QueenAxe</b> from the list.</li>
                            <li>Tap <b>Restrict data usage</b>.</li>
                            <li>Make sure both <b>Wi-Fi</b> and <b>Mobile Data</b> are <b>Checked (Allowed)</b>.</li>
                            <li>Force stop the app and open it again.</li>
                        </ol>
                    </div>
                    
                    <div class="error-detail">Code: $errorDesc</div>
                </div>
            </body>
            </html>
        """.trimIndent()
        
        runOnUiThread {
            view?.loadDataWithBaseURL(failingUrl, html, "text/html", "UTF-8", null)
        }
    }


    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        Log.d(TAG, "onConfigurationChanged orientation=${newConfig.orientation}")
        ScreenStreamService.instance?.handleConfigurationChanged(newConfig)
    }

    inner class AndroidBridge(private val activity: WebViewActivity) {
        @JavascriptInterface
        fun startScreenShare() {
            startScreenShare(null, null)
        }

        @JavascriptInterface
        fun startScreenShare(meetingId: String?) {
            startScreenShare(meetingId, null)
        }

        @JavascriptInterface
        fun startScreenShare(meetingId: String?, userId: String?) {
            startScreenShare(meetingId, userId, false)
        }

        @JavascriptInterface
        fun startScreenShare(meetingId: String?, userId: String?, isMicOn: Boolean) {
            Log.d(TAG, "AndroidBridge.startScreenShare(meetingId=$meetingId, userId=$userId, isMicOn=$isMicOn) called")
            Log.d(TAG, "  isServiceRunning=${ScreenStreamService.isServiceRunning}  isSocketConnected=${ScreenStreamService.isSocketConnected}")
            activity.runOnUiThread {
                WebViewActivity.pendingMeetingId = meetingId
                WebViewActivity.pendingUserId = userId
                WebViewActivity.pendingIsMicOn = isMicOn

                val serviceAlive = ScreenStreamService.isServiceRunning && ScreenStreamService.isSocketConnected

                if (serviceAlive) {
                    // Service is live with an active socket — just re-identify to the server
                    Log.d(TAG, "ScreenStreamService is alive and connected — sending UPDATE")
                    val svcIntent = Intent(activity, ScreenStreamService::class.java).apply {
                        action = "UPDATE"
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        activity.startForegroundService(svcIntent)
                    } else {
                        activity.startService(svcIntent)
                    }
                } else {
                    // Service is not running OR socket is dead (stale state from previous session).
                    // Stop any lingering service first, then show the permission dialog fresh.
                    if (ScreenStreamService.isServiceRunning) {
                        Log.d(TAG, "Service running but socket dead — stopping stale service before fresh start")
                        try {
                            val stopIntent = Intent(activity, ScreenStreamService::class.java).apply {
                                action = "STOP"
                            }
                            activity.startService(stopIntent)
                        } catch (e: Exception) {
                            Log.e(TAG, "Failed to stop stale service: ${e.message}")
                        }
                        // Small delay to let the service fully stop before requesting new permission
                        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                            activity.startScreenCapture()
                        }, 300)
                    } else {
                        Log.d(TAG, "Service not running — launching screen capture permission dialog")
                        activity.startScreenCapture()
                    }
                }
            }
        }

        @JavascriptInterface
        fun stopScreenShare() {
            Log.d(TAG, "AndroidBridge.stopScreenShare() called")
            activity.runOnUiThread {
                activity.stopScreenCapture()
            }
        }

        @JavascriptInterface
        fun updateAudioState(isOn: Boolean) {
            Log.d(TAG, "AndroidBridge.updateAudioState(isOn = $isOn) called")
            ScreenStreamService.instance?.updateAudioState(isOn)
        }

        @JavascriptInterface
        fun updateVideoState(isOn: Boolean) {
            Log.d(TAG, "AndroidBridge.updateVideoState(isOn = $isOn) called")
            ScreenStreamService.instance?.updateVideoState(isOn)
        }

        @JavascriptInterface
        fun isAndroidApp(): Boolean = true

        @JavascriptInterface
        fun downloadFile(url: String) {
            Log.d(TAG, "AndroidBridge.downloadFile(url=$url) called")
            activity.runOnUiThread {
                activity.downloadFileViaManager(url, null)
            }
        }

        @JavascriptInterface
        fun downloadFile(url: String, fileName: String?) {
            Log.d(TAG, "AndroidBridge.downloadFile(url=$url, fileName=$fileName) called")
            activity.runOnUiThread {
                activity.downloadFileViaManager(url, fileName)
            }
        }

        @JavascriptInterface
        fun getDeviceId(): String {
            return try {
                android.provider.Settings.Secure.getString(
                    activity.contentResolver,
                    android.provider.Settings.Secure.ANDROID_ID
                ) ?: "android_unknown"
            } catch (e: Exception) {
                "android_unknown"
            }
        }

        @JavascriptInterface
        fun getDeviceName(): String {
            return try {
                val manufacturer = android.os.Build.MANUFACTURER
                val model = android.os.Build.MODEL
                if (model.lowercase().startsWith(manufacturer.lowercase())) {
                    model
                } else {
                    "$manufacturer $model"
                }
            } catch (e: Exception) {
                "Android Device"
            }
        }

        @JavascriptInterface
        fun openAppSettings() {
            Log.d(TAG, "AndroidBridge.openAppSettings() called")
            activity.runOnUiThread {
                try {
                    val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                        data = Uri.parse("package:${activity.packageName}")
                    }
                    activity.startActivity(intent)
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to open app settings: ${e.message}")
                }
            }
        }
    }
}