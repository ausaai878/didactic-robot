package com.example.android_queen

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.media.projection.MediaProjection
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import android.os.PowerManager
import android.net.wifi.WifiManager
import androidx.core.content.ContextCompat
import android.content.pm.PackageManager
import android.Manifest
import io.socket.client.IO
import io.socket.client.Socket
import io.socket.engineio.client.transports.WebSocket
import org.json.JSONObject
import org.webrtc.*
import java.net.URI

/**
 * ScreenStreamService
 *
 * Captures screen via MediaProjection and streams it over WebRTC P2P to the web client,
 * using Socket.IO '/mobile-share' namespace for signaling.
 */
class ScreenStreamService : Service() {

    companion object {
        private const val TAG = "ScreenStreamService"
        private const val CHANNEL_ID = "ScreenStreamChannel"
        private const val NOTIFICATION_ID = 1

        private const val BACKEND_URL = "https://web.queenaxe.com"

        @JvmStatic
        @Volatile
        var isServiceRunning = false

        /** True only when the Socket.IO /mobile-share socket is actively connected. */
        @JvmStatic
        @Volatile
        var isSocketConnected = false

        @JvmStatic
        @Volatile
        var instance: ScreenStreamService? = null
    }

    // ── State ─────────────────────────────────────────────────────────────
    // NOTE: mediaProjection is intentionally NOT stored as a field here.
    // ScreenCapturerAndroid owns the MediaProjection lifecycle exclusively.
    // Having two calls to getMediaProjection() with the same Intent token
    // would consume the single-use token and produce black frames.
    private var socket: Socket? = null
    
    @Volatile
    private var isRunning = false

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    
    private var meetingId: String? = null
    private var userId: String? = null

    private val mainHandler = Handler(Looper.getMainLooper())
    private var rotationRunnable: Runnable? = null
    private var lastOrientation = -1

    // WebRTC Objects
    private var peerConnection: PeerConnection? = null
    private var peerConnectionFactory: PeerConnectionFactory? = null
    private var videoSource: VideoSource? = null
    private var audioSource: AudioSource? = null
    private var videoCapturer: VideoCapturer? = null
    private var localVideoTrack: VideoTrack? = null
    private var localAudioTrack: AudioTrack? = null
    private var eglBase: EglBase? = null
    private var eglBaseContext: EglBase.Context? = null
    private var surfaceTextureHelper: SurfaceTextureHelper? = null

    // Overlay layout state variables
    private var windowManager: WindowManager? = null
    private var overlayView: android.view.View? = null
    private var micButton: android.widget.ImageView? = null
    private var camButton: android.widget.ImageView? = null
    
    @Volatile
    var isMicOnState = false
    private var isCamOnState = false

    @Volatile
    private var isMuteCooldownActive = false
    private val cooldownRunnable = Runnable {
        isMuteCooldownActive = false
        Log.d(TAG, "Native mute cooldown expired")
    }

    private var audioManager: android.media.AudioManager? = null
    private var audioFocusRequest: android.media.AudioFocusRequest? = null

    @android.annotation.SuppressLint("NewApi")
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
                            Log.d(TAG, "AudioFocus change in screen stream: $focusChange")
                        }
                        .build()
                    audioFocusRequest = focusRequest
                    val res = am.requestAudioFocus(focusRequest)
                    Log.d(TAG, "AudioFocus request result (API 26+): $res")
                } else {
                    @Suppress("DEPRECATION")
                    val res = am.requestAudioFocus(
                        { focusChange -> Log.d(TAG, "AudioFocus change in screen stream: $focusChange") },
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

    // ══════════════════════════════════════════════════════════════════════
    // Service Lifecycle
    // ══════════════════════════════════════════════════════════════════════

    override fun onCreate() {
        super.onCreate()
        instance = this
        createNotificationChannel()
        Log.d(TAG, "onCreate")
        initializeWebRTC()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d(TAG, "onStartCommand action=${intent?.action}")

        when (intent?.action) {
            "START" -> {
                isServiceRunning = true
                callStartForegroundImmediately()
                acquireAudioFocusAndVoipPriority()

                // Acquire CPU WakeLock and WifiLock to keep streaming alive in background/doze mode
                if (wakeLock == null) {
                    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "EduSuite:ScreenStreamKeepAlive")
                    try {
                        wakeLock?.acquire()
                        Log.d(TAG, "ScreenStream WakeLock acquired")
                    } catch (e: Exception) {
                        Log.e(TAG, "Failed to acquire ScreenStream wakeLock: ${e.message}")
                    }
                }
                if (wifiLock == null) {
                    val wm = getSystemService(Context.WIFI_SERVICE) as WifiManager
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "EduSuite:ScreenStreamWifiKeepAlive")
                        } else {
                            @Suppress("DEPRECATION")
                            wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "EduSuite:ScreenStreamWifiKeepAlive")
                        }
                        wifiLock?.acquire()
                        Log.d(TAG, "ScreenStream WifiLock acquired")
                    } catch (e: Exception) {
                        Log.e(TAG, "Failed to acquire ScreenStream wifiLock: ${e.message}")
                    }
                }

                val resultCode = WebViewActivity.pendingProjectionResultCode
                val data: Intent? = WebViewActivity.pendingProjectionData
                meetingId = WebViewActivity.pendingMeetingId
                userId = WebViewActivity.pendingUserId
                isMicOnState = WebViewActivity.pendingIsMicOn

                Log.d(TAG, "START action: resultCode=$resultCode data=${if (data != null) "present" else "NULL"} meetingId=$meetingId userId=$userId isMicOn=$isMicOnState")

                // Clear static data to avoid stale reuse
                WebViewActivity.pendingProjectionResultCode = -1
                WebViewActivity.pendingProjectionData = null
                WebViewActivity.pendingMeetingId = null
                WebViewActivity.pendingUserId = null
                WebViewActivity.pendingIsMicOn = false

                if (resultCode == android.app.Activity.RESULT_OK && data != null) {
                    Thread {
                        startWebRTCStream(resultCode, data)
                    }.apply {
                        name = "StreamSetupThread"
                        isDaemon = true
                        start()
                    }
                } else {
                    Log.e(TAG, "START called without projection data in static storage — stopping")
                    stopSelf()
                }
            }

            "UPDATE" -> {
                Log.d(TAG, "UPDATE action received")
                if (!WebViewActivity.pendingMeetingId.isNullOrEmpty()) {
                    meetingId = WebViewActivity.pendingMeetingId
                }
                if (!WebViewActivity.pendingUserId.isNullOrEmpty()) {
                    userId = WebViewActivity.pendingUserId
                }
                isMicOnState = WebViewActivity.pendingIsMicOn
                WebViewActivity.pendingMeetingId = null
                WebViewActivity.pendingUserId = null
                WebViewActivity.pendingIsMicOn = false

                Log.d(TAG, "UPDATE action complete: meetingId=$meetingId userId=$userId isMicOn=$isMicOnState")
                sendIdentifyMobile()
            }

            "STOP" -> {
                Log.d(TAG, "STOP action received")
                tearDown()
                stopSelf()
            }

            else -> {
                callStartForegroundImmediately()
                stopSelf()
            }
        }

        return START_NOT_STICKY
    }

    override fun onDestroy() {
        super.onDestroy()
        tearDown()
        instance = null
        Log.d(TAG, "onDestroy")
    }

    override fun onBind(intent: Intent?): IBinder? = null

    // ══════════════════════════════════════════════════════════════════════
    // Foreground Notification
    // ══════════════════════════════════════════════════════════════════════

    private fun callStartForegroundImmediately() {
        try {
            val notification = buildNotification("Preparing screen share…")
            val hasMic = ContextCompat.checkSelfPermission(this, android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
            if (Build.VERSION.SDK_INT >= 34) {
                var type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                if (hasMic) {
                    type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                }
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    type
                )
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                var type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                if (hasMic) {
                    type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                }
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    type
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            Log.d(TAG, "startForeground() called successfully (hasMic=$hasMic)")
        } catch (e: Exception) {
            Log.e(TAG, "startForeground() failed: ${e.message}", e)
        }
    }

    private fun buildNotification(text: String): Notification {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle("Screen Sharing")
            .setContentText(text)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification(text: String) {
        try {
            val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NOTIFICATION_ID, buildNotification(text))
        } catch (_: Exception) {}
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Screen Stream",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Shows while screen is being shared"
                setShowBadge(false)
            }
            (getSystemService(NOTIFICATION_SERVICE) as NotificationManager)
                .createNotificationChannel(channel)
        }
    }

    // ══════════════════════════════════════════════════════════════════════
    // WebRTC Setup
    // ══════════════════════════════════════════════════════════════════════

    private fun initializeWebRTC() {
        try {
            val options = PeerConnectionFactory.InitializationOptions.builder(this)
                .setEnableInternalTracer(true)
                .createInitializationOptions()
            PeerConnectionFactory.initialize(options)

            val rootEglBase = EglBase.create()
            eglBase = rootEglBase
            eglBaseContext = rootEglBase.eglBaseContext
            val encoderFactory = DefaultVideoEncoderFactory(eglBaseContext, true, false)
            val decoderFactory = DefaultVideoDecoderFactory(eglBaseContext)

            peerConnectionFactory = PeerConnectionFactory.builder()
                .setVideoEncoderFactory(encoderFactory)
                .setVideoDecoderFactory(decoderFactory)
                .setOptions(PeerConnectionFactory.Options())
                .createPeerConnectionFactory()
            Log.d(TAG, "WebRTC factory initialized successfully")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to initialize WebRTC factory: ${e.message}", e)
        }
    }

    private fun startWebRTCStream(resultCode: Int, data: Intent) {
        try {
            // Use getRealMetrics to get the true physical hardware resolution
            // (avoids scaled/cropped metrics reported by resources.displayMetrics in WebViews)
            val realMetrics = DisplayMetrics()
            @Suppress("DEPRECATION")
            (getSystemService(Context.WINDOW_SERVICE) as WindowManager)
                .defaultDisplay.getRealMetrics(realMetrics)

            val density = realMetrics.densityDpi

            var width = realMetrics.widthPixels
            var height = realMetrics.heightPixels
            val fps = 30

            // Ensure high quality but cap maximum dimension at 1280 to save bandwidth
            val maxDim = 1280
            if (width > maxDim || height > maxDim) {
                val ratio = width.toDouble() / height.toDouble()
                if (width > height) {
                    width = maxDim
                    height = (maxDim / ratio).toInt()
                } else {
                    height = maxDim
                    width = (maxDim * ratio).toInt()
                }
            }

            // Align to multiple of 16 — required by hardware H.264 encoders to avoid
            // initialization failures and green/black frame artifacts
            width = (width / 16) * 16
            height = (height / 16) * 16
            if (width == 0) width = 16
            if (height == 0) height = 16

            Log.d(TAG, "Creating MediaProjection WebRTC stream: ${width}x${height} density=$density (real metrics)")
            updateNotification("Initializing screen capture…")

            // CRITICAL: ScreenCapturerAndroid calls getMediaProjection() internally.
            // On Android 14+, getMediaProjection() MUST be called on the MAIN THREAD.
            // We are currently on StreamSetupThread (a background thread), so we must
            // post the capturer creation to the main thread and wait for completion.
            val capturerLatch = java.util.concurrent.CountDownLatch(1)
            var capturerException: Exception? = null

            mainHandler.post {
                try {
                    videoCapturer = ScreenCapturerAndroid(data, object : MediaProjection.Callback() {
                        override fun onStop() {
                            Log.w(TAG, "MediaProjection stopped by system — tearing down stream")
                            mainHandler.post {
                                tearDown()
                                stopSelf()
                            }
                        }
                    })
                    Log.d(TAG, "ScreenCapturerAndroid created successfully on main thread")
                } catch (e: Exception) {
                    Log.e(TAG, "ScreenCapturerAndroid creation failed on main thread: ${e.message}", e)
                    capturerException = e
                } finally {
                    capturerLatch.countDown()
                }
            }

            // Wait for capturer to be created (max 5 seconds)
            capturerLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)

            if (capturerException != null) {
                throw capturerException!!
            }
            if (videoCapturer == null) {
                throw IllegalStateException("ScreenCapturerAndroid is null after initialization on main thread")
            }

            surfaceTextureHelper = SurfaceTextureHelper.create("ScreenCaptureThread", eglBaseContext)
            videoSource = peerConnectionFactory?.createVideoSource(true) // true means screencast
            
            videoCapturer?.initialize(
                surfaceTextureHelper,
                applicationContext,
                videoSource?.capturerObserver
            )
            videoCapturer?.startCapture(width, height, fps)

            localVideoTrack = peerConnectionFactory?.createVideoTrack("video", videoSource)

            // Setup mic audio capture
            val audioConstraints = MediaConstraints()
            audioSource = peerConnectionFactory?.createAudioSource(audioConstraints)
            localAudioTrack = peerConnectionFactory?.createAudioTrack("audio", audioSource)
            
            // Set initial mic state — always enable native track to bypass Android background mic start blocks
            localAudioTrack?.setEnabled(true)

            isRunning = true
            Log.d(TAG, "WebRTC sources and tracks initialized — connecting socket")
            updateNotification("Connecting to server…")

            connectSocket()
            if (WebViewActivity.isActivityResumed == false) {
                showOverlay()
            }
        } catch (e: Exception) {
            Log.e(TAG, "startWebRTCStream failed: ${e.message}", e)
            notifyError("WebRTC stream setup failed: ${e.message}")
            stopSelf()
        }
    }

    private fun recreatePeerConnection() {
        try {
            if (peerConnection != null) {
                peerConnection?.close()
                peerConnection = null
            }

            val iceServers = listOf(
                PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer(),
                PeerConnection.IceServer.builder("turn:31.97.60.80:3478")
                    .setUsername("lmsuser")
                    .setPassword("lmspass123")
                    .createIceServer()
            )

            val rtcConfig = PeerConnection.RTCConfiguration(iceServers).apply {
                bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE
                rtcpMuxPolicy = PeerConnection.RtcpMuxPolicy.REQUIRE
                sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            }

            peerConnection = peerConnectionFactory?.createPeerConnection(
                rtcConfig,
                object : PeerConnection.Observer {
                    override fun onIceCandidate(candidate: IceCandidate) {
                        Log.d(TAG, "📡 Local ICE candidate generated")
                        socket?.let { sock ->
                            if (sock.connected()) {
                                val payload = JSONObject().apply {
                                    put("candidate", candidate.sdp)
                                    put("sdpMid", candidate.sdpMid)
                                    put("sdpMLineIndex", candidate.sdpMLineIndex)
                                }
                                sock.emit("signal", payload)
                            }
                        }
                    }

                    override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {
                        Log.d(TAG, "ICE connection state: $state")
                        if (state == PeerConnection.IceConnectionState.DISCONNECTED || state == PeerConnection.IceConnectionState.FAILED) {
                            Log.w(TAG, "ICE Connection disconnected/failed, ready to renegotiate")
                        }
                    }

                    override fun onSignalingChange(state: PeerConnection.SignalingState) {
                        Log.d(TAG, "Signaling state: $state")
                    }

                    override fun onIceConnectionReceivingChange(receiving: Boolean) {
                        Log.d(TAG, "onIceConnectionReceivingChange: $receiving")
                    }

                    override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) {
                        Log.d(TAG, "onIceGatheringChange: $state")
                    }

                    override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) {
                        Log.d(TAG, "onIceCandidatesRemoved")
                    }

                    override fun onAddStream(stream: MediaStream) {}
                    override fun onRemoveStream(stream: MediaStream) {}
                    override fun onDataChannel(channel: DataChannel) {}
                    override fun onRenegotiationNeeded() {}
                    override fun onAddTrack(receiver: RtpReceiver, streams: Array<out MediaStream>) {}
                    override fun onRemoveTrack(receiver: RtpReceiver) {}

                    override fun onStandardizedIceConnectionChange(state: PeerConnection.IceConnectionState) {}
                    override fun onConnectionChange(state: PeerConnection.PeerConnectionState) {}
                    override fun onTrack(transceiver: RtpTransceiver) {}
                }
            )

            // Add tracks to connection
            localVideoTrack?.let { peerConnection?.addTrack(it, listOf("stream")) }
            localAudioTrack?.let { peerConnection?.addTrack(it, listOf("stream")) }

            // Create WebRTC offer
            createOffer()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to create PeerConnection: ${e.message}", e)
        }
    }

    private fun createOffer() {
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "false"))
        }

        peerConnection?.createOffer(object : SdpObserver {
            override fun onCreateSuccess(sdp: SessionDescription) {
                peerConnection?.setLocalDescription(object : SdpObserver {
                    override fun onSetSuccess() {
                        Log.d(TAG, "📤 SDP Offer local description set — sending to web client")
                        try {
                            peerConnection?.senders?.forEach { sender ->
                                if (sender.track()?.kind() == "video") {
                                    val parameters = sender.parameters
                                    if (parameters.encodings.isNotEmpty()) {
                                        parameters.encodings[0].maxBitrateBps = 3_000_000 // 3 Mbps
                                        parameters.encodings[0].minBitrateBps = 500_000   // 500 Kbps
                                        sender.parameters = parameters
                                        Log.d(TAG, "Successfully set video sender parameters (max=3Mbps)")
                                    }
                                }
                            }
                        } catch (e: Exception) {
                            Log.e(TAG, "Failed to set WebRTC bitrate parameters: ${e.message}")
                        }
                        socket?.let { sock ->
                            if (sock.connected()) {
                                val payload = JSONObject().apply {
                                    put("type", "offer")
                                    put("sdp", sdp.description)
                                }
                                sock.emit("signal", payload)
                            }
                        }
                    }
                    override fun onSetFailure(error: String) {
                        Log.e(TAG, "Set local description failed: $error")
                    }
                    override fun onCreateSuccess(p0: SessionDescription?) {}
                    override fun onCreateFailure(p0: String?) {}
                }, sdp)
            }

            override fun onCreateFailure(error: String) {
                Log.e(TAG, "Create WebRTC offer failed: $error")
            }

            override fun onSetSuccess() {}
            override fun onSetFailure(error: String) {}
        }, constraints)
    }

    private fun handleSignal(data: JSONObject) {
        try {
            when (data.optString("type")) {
                "answer" -> {
                    Log.d(TAG, "📥 WebRTC answer received from web client")
                    val sdp = SessionDescription(
                        SessionDescription.Type.ANSWER,
                        data.getString("sdp")
                    )
                    peerConnection?.setRemoteDescription(object : SdpObserver {
                        override fun onSetSuccess() {
                            Log.d(TAG, "✅ Remote description set successfully!")
                        }
                        override fun onSetFailure(error: String) {
                            Log.e(TAG, "Set remote description failed: $error")
                        }
                        override fun onCreateSuccess(p0: SessionDescription?) {}
                        override fun onCreateFailure(p0: String?) {}
                    }, sdp)
                }
                "ice-restart" -> {
                    Log.d(TAG, "📥 ICE restart request received from web client — recreating PeerConnection")
                    mainHandler.post {
                        recreatePeerConnection()
                    }
                }
                else -> {
                    if (data.has("candidate")) {
                        Log.d(TAG, "📥 ICE candidate received")
                        val candidate = IceCandidate(
                            data.getString("sdpMid"),
                            data.getInt("sdpMLineIndex"),
                            data.getString("candidate")
                        )
                        peerConnection?.addIceCandidate(candidate)
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to parse signal payload: ${e.message}")
        }
    }

    // ══════════════════════════════════════════════════════════════════════
    // Socket.IO Connection
    // ══════════════════════════════════════════════════════════════════════

    private fun sendIdentifyMobile() {
        val sock = socket
        if (sock != null && sock.connected()) {
            val identifyObj = JSONObject()
            if (!meetingId.isNullOrEmpty()) {
                identifyObj.put("meetingId", meetingId)
            }
            if (!userId.isNullOrEmpty()) {
                identifyObj.put("userId", userId)
            }
            Log.d(TAG, "Emitting identify-mobile: meetingId=$meetingId, userId=$userId")
            sock.emit("identify-mobile", identifyObj)
        }
    }

    private fun connectSocket() {
        try {
            socket?.let { oldSocket ->
                Log.d(TAG, "Disconnecting old socket before reconnecting")
                try { oldSocket.emit("mobile-disconnecting") } catch (_: Exception) {}
                try { oldSocket.disconnect() } catch (_: Exception) {}
            }
            socket = null

            val opts = IO.Options().apply {
                transports = arrayOf(WebSocket.NAME)
                path = "/socket.io"
                reconnection = true
                reconnectionAttempts = Int.MAX_VALUE
                reconnectionDelay = 2000
                reconnectionDelayMax = 10000
                timeout = 20000
                query = "client=android"
            }

            val uri = URI.create(BACKEND_URL)
            val manager = io.socket.client.Manager(uri, opts)
            socket = manager.socket("/mobile-share")

            socket!!.on(Socket.EVENT_CONNECT) {
                Log.d(TAG, "✅ Socket connected to /mobile-share")
                isSocketConnected = true
                updateNotification("Connected — waiting for web viewer")
                sendIdentifyMobile()
            }

            socket!!.on(Socket.EVENT_DISCONNECT) { args ->
                Log.w(TAG, "Socket disconnected: ${args.joinToString()}")
                isSocketConnected = false
                updateNotification("Disconnected — reconnecting…")
            }

            socket!!.on(Socket.EVENT_CONNECT_ERROR) { args ->
                Log.e(TAG, "Socket connect error: ${args.joinToString()}")
                isSocketConnected = false
                updateNotification("Connection error — retrying…")
            }

            // Web client waiting — initiate PeerConnection
            socket!!.on("web-waiting") {
                Log.d(TAG, "web-waiting received — initiating WebRTC PeerConnection")
                updateNotification("Streaming to web…")
                mainHandler.post {
                    recreatePeerConnection()
                }
            }

            // Relay incoming signaling messages to handleSignal
            socket!!.on("signal") { args ->
                try {
                    val data = args[0] as JSONObject
                    handleSignal(data)
                } catch (e: Exception) {
                    Log.e(TAG, "Error processing signal event", e)
                }
            }

            // Web client left — stop P2P session but keep socket alive
            socket!!.on("web-left") {
                Log.d(TAG, "web-left received — closing WebRTC session")
                updateNotification("Waiting for web viewer…")
                mainHandler.post {
                    if (peerConnection != null) {
                        peerConnection?.close()
                        peerConnection = null
                    }
                }
            }

            socket!!.on("forcedMute") { args ->
                try {
                    Log.d(TAG, "🔌 [forcedMute] received from server")
                    var muteAll = false
                    if (args != null && args.isNotEmpty()) {
                        val data = args[0] as? JSONObject
                        if (data != null) {
                            muteAll = data.optBoolean("muteAll", false)
                        }
                    }
                    updateAudioState(false)
                    isMuteCooldownActive = false
                    mainHandler.removeCallbacks(cooldownRunnable)
                    WebViewActivity.activeInstance?.evaluateJavascriptInWebView("window.setMicState(false)")
                    mainHandler.post {
                        val toastText = if (muteAll) {
                            "Host has muted all particapants. Mute and then unmute to speak"
                        } else {
                            "Your microphone was muted by the host"
                        }
                        android.widget.Toast.makeText(this@ScreenStreamService, toastText, android.widget.Toast.LENGTH_LONG).show()
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Error in forcedMute handler", e)
                }
            }

            socket!!.connect()
        } catch (e: Exception) {
            Log.e(TAG, "connectSocket failed: ${e.message}", e)
            notifyError("Socket connection failed")
            stopSelf()
        }
    }

    // ══════════════════════════════════════════════════════════════════════
    // Audio / Video / UI state update helpers
    // ══════════════════════════════════════════════════════════════════════

    fun updateAudioState(isOn: Boolean) {
        isMicOnState = isOn
        // CRITICAL: Do NOT disable native localAudioTrack in the background, as Android OS
        // blocks background microphone recording starts. We keep it permanently enabled,
        // and handle muting entirely by pausing/resuming the WebRTC producer in JavaScript.
        // localAudioTrack?.setEnabled(isOn)
        mainHandler.post {
            micButton?.apply {
                setImageResource(if (isOn) R.drawable.ic_mic_on else R.drawable.ic_mic_off)
                background = createCircularButtonDrawable(
                    if (isOn) android.graphics.Color.WHITE 
                    else android.graphics.Color.parseColor("#E63C4043")
                )
                setColorFilter(
                    if (isOn) android.graphics.Color.parseColor("#111112")
                    else android.graphics.Color.WHITE
                )
            }
        }
    }

    fun updateVideoState(isOn: Boolean) {
        isCamOnState = isOn
        mainHandler.post {
            camButton?.apply {
                setImageResource(if (isOn) R.drawable.ic_cam_on else R.drawable.ic_cam_off)
                background = createCircularButtonDrawable(
                    if (isOn) android.graphics.Color.WHITE 
                    else android.graphics.Color.parseColor("#E63C4043")
                )
                setColorFilter(
                    if (isOn) android.graphics.Color.parseColor("#111112")
                    else android.graphics.Color.WHITE
                )
            }
        }
    }

    // ══════════════════════════════════════════════════════════════════════
    // Draggable Overlay UI
    // ══════════════════════════════════════════════════════════════════════

    private fun dpToPx(dp: Int): Int {
        val density = resources.displayMetrics.density
        return (dp * density).toInt()
    }

    private fun createCircularButtonDrawable(backgroundColor: Int): android.graphics.drawable.GradientDrawable {
        return android.graphics.drawable.GradientDrawable().apply {
            setColor(backgroundColor)
            shape = android.graphics.drawable.GradientDrawable.OVAL
        }
    }

    fun showOverlay() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !android.provider.Settings.canDrawOverlays(this)) {
            Log.w(TAG, "Cannot show overlay: SYSTEM_ALERT_WINDOW permission not granted")
            return
        }
        mainHandler.post {
            try {
                if (overlayView != null) return@post
                
                windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
                
                val container = android.widget.LinearLayout(this).apply {
                    orientation = android.widget.LinearLayout.HORIZONTAL
                    gravity = android.view.Gravity.CENTER_VERTICAL
                    val drawable = android.graphics.drawable.GradientDrawable().apply {
                        setColor(android.graphics.Color.parseColor("#E61C1B1F"))
                        cornerRadius = dpToPx(24).toFloat()
                        setStroke(2, android.graphics.Color.parseColor("#33FFFFFF"))
                    }
                    background = drawable
                    setPadding(dpToPx(14), dpToPx(8), dpToPx(14), dpToPx(8))
                }

                val dragHandle = android.widget.TextView(this).apply {
                    text = " ⋮⋮ "
                    setTextColor(android.graphics.Color.parseColor("#9AA0A6"))
                    textSize = 18f
                    gravity = android.view.Gravity.CENTER
                    setPadding(0, 0, dpToPx(6), 0)
                }
                container.addView(dragHandle)

                val btnSize = dpToPx(44)
                val padding = dpToPx(10)
                val stopPadding = dpToPx(12)

                // Mic Button
                val micBtn = android.widget.ImageView(this).apply {
                    setImageResource(if (isMicOnState) R.drawable.ic_mic_on else R.drawable.ic_mic_off)
                    background = createCircularButtonDrawable(
                        if (isMicOnState) android.graphics.Color.WHITE 
                        else android.graphics.Color.parseColor("#E63C4043")
                    )
                    setColorFilter(
                        if (isMicOnState) android.graphics.Color.parseColor("#111112")
                        else android.graphics.Color.WHITE
                    )
                    setPadding(padding, padding, padding, padding)
                    val lp = android.widget.LinearLayout.LayoutParams(btnSize, btnSize).apply {
                        setMargins(dpToPx(6), 0, dpToPx(6), 0)
                    }
                    layoutParams = lp
                    setOnClickListener {
                        if (isMuteCooldownActive) {
                            android.widget.Toast.makeText(
                                this@ScreenStreamService,
                                "Mute cooldown active. Please wait.",
                                android.widget.Toast.LENGTH_SHORT
                            ).show()
                            return@setOnClickListener
                        }
                        val nextState = !isMicOnState
                        updateAudioState(nextState)
                        WebViewActivity.activeInstance?.evaluateJavascriptInWebView("window.setMicState($nextState)")
                    }
                }
                micButton = micBtn
                container.addView(micBtn)

                // Cam Button
                val camBtn = android.widget.ImageView(this).apply {
                    setImageResource(if (isCamOnState) R.drawable.ic_cam_on else R.drawable.ic_cam_off)
                    background = createCircularButtonDrawable(
                        if (isCamOnState) android.graphics.Color.WHITE 
                        else android.graphics.Color.parseColor("#E63C4043")
                    )
                    setColorFilter(
                        if (isCamOnState) android.graphics.Color.parseColor("#111112")
                        else android.graphics.Color.WHITE
                    )
                    setPadding(padding, padding, padding, padding)
                    val lp = android.widget.LinearLayout.LayoutParams(btnSize, btnSize).apply {
                        setMargins(dpToPx(6), 0, dpToPx(6), 0)
                    }
                    layoutParams = lp
                    setOnClickListener {
                        WebViewActivity.activeInstance?.evaluateJavascriptInWebView("window.toggleCamera()")
                    }
                }
                camButton = camBtn
                container.addView(camBtn)

                // Stop Screen Share Button
                val stopBtn = android.widget.ImageView(this).apply {
                    setImageResource(R.drawable.ic_stop)
                    background = createCircularButtonDrawable(android.graphics.Color.parseColor("#E63C4043"))
                    setColorFilter(android.graphics.Color.WHITE)
                    setPadding(stopPadding, stopPadding, stopPadding, stopPadding)
                    val lp = android.widget.LinearLayout.LayoutParams(btnSize, btnSize).apply {
                        setMargins(dpToPx(6), 0, dpToPx(6), 0)
                    }
                    layoutParams = lp
                    setOnClickListener {
                        WebViewActivity.activeInstance?.evaluateJavascriptInWebView("window.stopScreenShare()")
                        val stopIntent = Intent(this@ScreenStreamService, ScreenStreamService::class.java).apply {
                            action = "STOP"
                        }
                        startService(stopIntent)
                    }
                }
                container.addView(stopBtn)

                val layoutFlag = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                } else {
                    @Suppress("DEPRECATION")
                    WindowManager.LayoutParams.TYPE_PHONE
                }

                val params = WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    layoutFlag,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                    PixelFormat.TRANSLUCENT
                ).apply {
                    gravity = android.view.Gravity.TOP or android.view.Gravity.START
                    x = 100
                    y = 200
                }

                var initialX = 0
                var initialY = 0
                var initialTouchX = 0f
                var initialTouchY = 0f

                container.setOnTouchListener { _, event ->
                    when (event.action) {
                        android.view.MotionEvent.ACTION_DOWN -> {
                            initialX = params.x
                            initialY = params.y
                            initialTouchX = event.rawX
                            initialTouchY = event.rawY
                            true
                        }
                        android.view.MotionEvent.ACTION_MOVE -> {
                            params.x = initialX + (event.rawX - initialTouchX).toInt()
                            params.y = initialY + (event.rawY - initialTouchY).toInt()
                            windowManager?.updateViewLayout(container, params)
                            true
                        }
                        else -> false
                    }
                }

                overlayView = container
                windowManager?.addView(container, params)
                Log.d(TAG, "Draggable floating overlay added to WindowManager")
            } catch (e: Exception) {
                Log.e(TAG, "Failed to add floating overlay: ${e.message}", e)
            }
        }
    }

    fun removeOverlay() {
        mainHandler.post {
            try {
                if (overlayView != null) {
                    windowManager?.removeView(overlayView)
                    overlayView = null
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to remove overlay view: ${e.message}")
            }
            windowManager = null
            micButton = null
            camButton = null
        }
    }

    // ══════════════════════════════════════════════════════════════════════
    // Teardown
    // ══════════════════════════════════════════════════════════════════════

    private fun tearDown() {
        Log.d(TAG, "tearDown() called")
        mainHandler.removeCallbacks(cooldownRunnable)
        isMuteCooldownActive = false
        removeOverlay()
        isServiceRunning = false
        isSocketConnected = false
        isRunning = false
        releaseAudioFocusAndVoipPriority()

        try {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
                Log.d(TAG, "ScreenStream WakeLock released")
            }
        } catch (_: Exception) {}
        wakeLock = null

        try {
            if (wifiLock?.isHeld == true) {
                wifiLock?.release()
                Log.d(TAG, "ScreenStream WifiLock released")
            }
        } catch (_: Exception) {}
        wifiLock = null

        // Close PeerConnection
        try {
            peerConnection?.close()
            peerConnection = null
        } catch (_: Exception) {}

        // Stop video capture
        try {
            videoCapturer?.stopCapture()
            videoCapturer = null
        } catch (_: Exception) {}

        // Release surface helper
        try {
            surfaceTextureHelper?.dispose()
            surfaceTextureHelper = null
        } catch (_: Exception) {}

        // Dispose tracks and sources
        try { localVideoTrack?.dispose() } catch (_: Exception) {}
        localVideoTrack = null
        try { localAudioTrack?.dispose() } catch (_: Exception) {}
        localAudioTrack = null
        try { videoSource?.dispose() } catch (_: Exception) {}
        videoSource = null
        try { audioSource?.dispose() } catch (_: Exception) {}
        audioSource = null

        // Dispose PeerConnectionFactory
        try {
            peerConnectionFactory?.dispose()
            peerConnectionFactory = null
        } catch (_: Exception) {}

        // Release eglBase
        try {
            eglBase?.release()
            eglBase = null
        } catch (_: Exception) {}
        eglBaseContext = null

        // Socket close
        try { socket?.emit("mobile-disconnecting") } catch (_: Exception) {}
        try { socket?.disconnect() } catch (_: Exception) {}
        socket = null

        // Note: MediaProjection is owned by ScreenCapturerAndroid — do not call stop() here.
        // Calling videoCapturer?.stopCapture() above already signals the projection to stop.

        // Notify app
        try { sendBroadcast(Intent("STREAM_STOPPED")) } catch (_: Exception) {}

        Log.d(TAG, "tearDown() complete")
    }

    private fun notifyError(msg: String) {
        try {
            sendBroadcast(Intent("STREAM_STOPPED").apply {
                putExtra("ERROR", msg)
            })
        } catch (_: Exception) {}
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        Log.d(TAG, "Service.onConfigurationChanged orientation=${newConfig.orientation}")
        handleConfigurationChanged(newConfig)
    }

    fun handleConfigurationChanged(newConfig: android.content.res.Configuration) {
        Log.d(TAG, "handleConfigurationChanged orientation=${newConfig.orientation}")
        if (!isRunning || videoCapturer == null) return

        // Ignore configuration changes that do not alter screen orientation
        if (newConfig.orientation == lastOrientation) {
            Log.d(TAG, "Orientation is already $lastOrientation — skipping redraw")
            return
        }
        lastOrientation = newConfig.orientation

        // Debounce: cancel any existing scheduled capture restart
        rotationRunnable?.let { mainHandler.removeCallbacks(it) }

        val runnable = Runnable {
            try {
                // Re-query true physical dimensions after rotation settles
                val realMetrics = DisplayMetrics()
                @Suppress("DEPRECATION")
                (getSystemService(Context.WINDOW_SERVICE) as WindowManager)
                    .defaultDisplay.getRealMetrics(realMetrics)

                var newWidth = realMetrics.widthPixels
                var newHeight = realMetrics.heightPixels

                val maxDim = 1280
                if (newWidth > maxDim || newHeight > maxDim) {
                    val ratio = newWidth.toDouble() / newHeight.toDouble()
                    if (newWidth > newHeight) {
                        newWidth = maxDim
                        newHeight = (maxDim / ratio).toInt()
                    } else {
                        newHeight = maxDim
                        newWidth = (maxDim * ratio).toInt()
                    }
                }

                // Align to multiple of 16
                newWidth = (newWidth / 16) * 16
                newHeight = (newHeight / 16) * 16
                if (newWidth == 0) newWidth = 16
                if (newHeight == 0) newHeight = 16

                Log.d(TAG, "Orientation settled — updating capture to ${newWidth}x${newHeight}")
                
                if (Build.VERSION.SDK_INT < 34) {
                    // CRITICAL: Manually resize the underlying SurfaceTexture default buffer size.
                    // If the SurfaceTexture buffer size is not updated, Android scales the virtual
                    // display frames into the old (portrait) surface dimensions, making it render tiny.
                    try {
                        surfaceTextureHelper?.surfaceTexture?.setDefaultBufferSize(newWidth, newHeight)
                        Log.d(TAG, "Successfully updated SurfaceTexture default buffer size to ${newWidth}x${newHeight}")
                    } catch (texErr: Exception) {
                        Log.w(TAG, "Failed to update SurfaceTexture default buffer size: ${texErr.message}")
                    }

                    videoCapturer?.changeCaptureFormat(newWidth, newHeight, 30)
                    updateNotification("Streaming ${newWidth}x${newHeight}")
                } else {
                    Log.d(TAG, "Android 14+ detected: attempting reflection-based VirtualDisplay resize to ${newWidth}x${newHeight}")
                    val handler = surfaceTextureHelper?.handler
                    if (handler != null) {
                        handler.post {
                            try {
                                videoCapturer?.let { capturer ->
                                    val capturerClass = capturer.javaClass
                                    
                                    val virtualDisplayField = capturerClass.getDeclaredField("virtualDisplay")
                                    virtualDisplayField.isAccessible = true
                                    val virtualDisplay = virtualDisplayField.get(capturer) as? android.hardware.display.VirtualDisplay
                                    
                                    if (virtualDisplay != null) {
                                        // 1. Overwrite private width/height fields in ScreenCapturerAndroid
                                        val widthField = capturerClass.getDeclaredField("width")
                                        widthField.isAccessible = true
                                        widthField.setInt(capturer, newWidth)
                                        
                                        val heightField = capturerClass.getDeclaredField("height")
                                        heightField.isAccessible = true
                                        heightField.setInt(capturer, newHeight)
                                        
                                        // 2. Resize VirtualDisplay
                                        virtualDisplay.resize(newWidth, newHeight, realMetrics.densityDpi)
                                        
                                        // 3. Resize SurfaceTexture default buffer
                                        surfaceTextureHelper?.surfaceTexture?.setDefaultBufferSize(newWidth, newHeight)
                                        
                                        // 4. Update the Texture Size on the Helper (crucial for WebRTC aspect ratio metadata)
                                        surfaceTextureHelper?.setTextureSize(newWidth, newHeight)
                                        
                                        Log.d(TAG, "Successfully resized VirtualDisplay and SurfaceTextureHelper to ${newWidth}x${newHeight}")
                                        mainHandler.post {
                                            updateNotification("Streaming ${newWidth}x${newHeight}")
                                        }
                                    } else {
                                        Log.w(TAG, "virtualDisplay was null in videoCapturer during resize")
                                    }
                                }
                            } catch (refErr: Exception) {
                                Log.e(TAG, "Failed to resize VirtualDisplay via reflection: ${refErr.message}", refErr)
                            }
                        }
                    } else {
                        Log.w(TAG, "surfaceTextureHelper handler was null — unable to resize reflection-based")
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "handleConfigurationChanged task failed: ${e.message}", e)
            }
        }

        rotationRunnable = runnable
        // Wait 600ms for rotation animations and display metric bounds to settle
        mainHandler.postDelayed(runnable, 600)
    }
}
