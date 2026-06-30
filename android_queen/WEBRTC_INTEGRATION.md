# WebRTC Integration Guide

## 🎯 Current Status

✅ **Socket.IO**: Fully functional - connects to web app  
❌ **WebRTC**: Not included - video/audio streaming doesn't work  

**Why?** JitPack returns 403 Forbidden errors when trying to download WebRTC libraries automatically.

---

## 🚀 Solution: Manual WebRTC Integration

### Option 1: Google's WebRTC (Recommended)

#### Step 1: Update build.gradle.kts
Add Google's official WebRTC repository:

```kotlin
// File: app/build.gradle.kts

repositories {
    google()
    mavenCentral()
    // Add this for WebRTC
    maven {
        url = uri("https://maven.google.com")
    }
}

dependencies {
    // ... existing dependencies ...
    
    // Add WebRTC
    implementation("com.google.webrtc:google-webrtc:1.0.32006")
}
```

#### Step 2: Rebuild
```bash
cd "/Users/sachin/Downloads/lms_final_delivery (copy) 2/android_queen"
./gradlew clean assembleDebug
```

If this works, proceed to Step 3. If it fails, try Option 2 below.

---

### Option 2: Stream WebRTC (Alternative)

```kotlin
// File: app/build.gradle.kts

dependencies {
    // ... existing dependencies ...
    
    // Try Stream's WebRTC wrapper
    implementation("io.getstream:stream-webrtc-android:1.1.1")
}
```

---

### Option 3: Download AAR Manually

If both options above fail:

#### Step 1: Download WebRTC AAR
1. Go to: https://mvnrepository.com/artifact/org.webrtc/google-webrtc
2. Download the latest `.aar` file (e.g., `google-webrtc-1.0.32006.aar`)
3. Save to: `/Users/sachin/Downloads/lms_final_delivery (copy) 2/android_queen/app/libs/`

#### Step 2: Create libs directory
```bash
mkdir -p "/Users/sachin/Downloads/lms_final_delivery (copy) 2/android_queen/app/libs"
```

#### Step 3: Update build.gradle.kts
```kotlin
// File: app/build.gradle.kts

android {
    // ... existing config ...
}

dependencies {
    // ... existing dependencies ...
    
    // Local WebRTC AAR
    implementation(files("libs/google-webrtc-1.0.32006.aar"))
}
```

---

## 📝 Full ScreenCaptureService Implementation

Once WebRTC is added, replace ScreenCaptureService.kt with this complete implementation:

```kotlin
package com.example.android_queen

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.IBinder
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import io.socket.client.IO
import io.socket.client.Socket
import org.json.JSONObject
import org.webrtc.*

class ScreenCaptureService : Service() {

    private val TAG = "ScreenCaptureService"
    private val CHANNEL_ID = "ScreenCaptureChannel"
    
    private var socket: Socket? = null
    private var shareCode: String? = null
    private var peerConnection: PeerConnection? = null
    private var peerConnectionFactory: PeerConnectionFactory? = null
    private var videoSource: VideoSource? = null
    private var audioSource: AudioSource? = null
    private var videoCapturer: VideoCapturer? = null
    private var localVideoTrack: VideoTrack? = null
    private var localAudioTrack: AudioTrack? = null
    
    private var mediaProjection: MediaProjection? = null
    private var resultCode: Int = 0
    private var resultData: Intent? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        initializeWebRTC()
        Log.d(TAG, "Service created")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "START") {
            shareCode = intent.getStringExtra("SHARE_CODE")
            resultCode = intent.getIntExtra("RESULT_CODE", -1)
            resultData = intent.getParcelableExtra("RESULT_DATA")
            
            startForeground(1, createNotification())
            
            if (shareCode != null && resultCode != -1 && resultData != null) {
                connectSocket()
                startScreenCapture()
            } else {
                Log.e(TAG, "Missing required data!")
            }
        } else if (intent?.action == "STOP") {
            cleanup()
            stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun initializeWebRTC() {
        val options = PeerConnectionFactory.InitializationOptions.builder(this)
            .setEnableInternalTracer(true)
            .createInitializationOptions()
        PeerConnectionFactory.initialize(options)

        val encoderFactory = DefaultVideoEncoderFactory(
            EglBase.create().eglBaseContext,
            true,
            true
        )
        val decoderFactory = DefaultVideoDecoderFactory(EglBase.create().eglBaseContext)

        peerConnectionFactory = PeerConnectionFactory.builder()
            .setVideoEncoderFactory(encoderFactory)
            .setVideoDecoderFactory(decoderFactory)
            .setOptions(PeerConnectionFactory.Options())
            .createPeerConnectionFactory()
    }

    private fun startScreenCapture() {
        val manager = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        mediaProjection = manager.getMediaProjection(resultCode, resultData!!)

        val windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        val displayMetrics = DisplayMetrics()
        windowManager.defaultDisplay.getMetrics(displayMetrics)

        val width = 1280
        val height = 720
        val fps = 30

        videoCapturer = ScreenCapturerAndroid(resultData, object : MediaProjection.Callback() {
            override fun onStop() {
                Log.d(TAG, "MediaProjection stopped")
            }
        })

        videoSource = peerConnectionFactory?.createVideoSource(false)
        (videoCapturer as ScreenCapturerAndroid).initialize(
            SurfaceTextureHelper.create("CaptureThread", EglBase.create().eglBaseContext),
            applicationContext,
            videoSource?.capturerObserver
        )
        (videoCapturer as ScreenCapturerAndroid).startCapture(width, height, fps)

        localVideoTrack = peerConnectionFactory?.createVideoTrack("video", videoSource)

        // Audio capture
        val audioConstraints = MediaConstraints()
        audioSource = peerConnectionFactory?.createAudioSource(audioConstraints)
        localAudioTrack = peerConnectionFactory?.createAudioTrack("audio", audioSource)
    }

    private fun connectSocket() {
        try {
            val backendUrl = "https://web.queenaxe.com"
            Log.d(TAG, "🔌 Connecting to: $backendUrl/mobile-share")
            socket = IO.socket("$backendUrl/mobile-share")
            
            socket?.on(Socket.EVENT_CONNECT) {
                Log.d(TAG, "✅ Socket connected!")
                createPeerConnection()
                socket?.emit("join-room", JSONObject().apply {
                    put("code", shareCode)
                })
                Log.d(TAG, "📱 Joined room with code: $shareCode")
            }
            
            socket?.on(Socket.EVENT_CONNECT_ERROR) { args ->
                Log.e(TAG, "❌ Connection error: ${args.joinToString()}")
            }
            
            socket?.on("signal") { args ->
                try {
                    val data = args[0] as JSONObject
                    handleSignal(data)
                } catch (e: Exception) {
                    Log.e(TAG, "Error handling signal", e)
                }
            }
            
            socket?.connect()
            
        } catch (e: Exception) {
            Log.e(TAG, "Socket exception", e)
        }
    }

    private fun createPeerConnection() {
        val iceServers = listOf(
            PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer()
        )
        
        val rtcConfig = PeerConnection.RTCConfiguration(iceServers).apply {
            bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE
            rtcpMuxPolicy = PeerConnection.RtcpMuxPolicy.REQUIRE
        }

        peerConnection = peerConnectionFactory?.createPeerConnection(
            rtcConfig,
            object : PeerConnection.Observer {
                override fun onIceCandidate(candidate: IceCandidate) {
                    Log.d(TAG, "📡 Sending ICE candidate")
                    socket?.emit("signal", JSONObject().apply {
                        put("code", shareCode)
                        put("data", JSONObject().apply {
                            put("candidate", candidate.sdp)
                            put("sdpMid", candidate.sdpMid)
                            put("sdpMLineIndex", candidate.sdpMLineIndex)
                        })
                    })
                }

                override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {
                    Log.d(TAG, "ICE connection state: $state")
                }

                override fun onSignalingChange(state: PeerConnection.SignalingState) {
                    Log.d(TAG, "Signaling state: $state")
                }

                override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) {}
                override fun onAddStream(stream: MediaStream) {}
                override fun onRemoveStream(stream: MediaStream) {}
                override fun onDataChannel(channel: DataChannel) {}
                override fun onRenegotiationNeeded() {}
                override fun onAddTrack(receiver: RtpReceiver, streams: Array<out MediaStream>) {}
            }
        )

        // Add tracks
        localVideoTrack?.let { peerConnection?.addTrack(it, listOf("stream")) }
        localAudioTrack?.let { peerConnection?.addTrack(it, listOf("stream")) }

        // Create offer
        createOffer()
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
                        Log.d(TAG, "📤 Sending offer to web app")
                        socket?.emit("signal", JSONObject().apply {
                            put("code", shareCode)
                            put("data", JSONObject().apply {
                                put("type", "offer")
                                put("sdp", sdp.description)
                            })
                        })
                    }
                    override fun onSetFailure(error: String) {
                        Log.e(TAG, "Set local description failed: $error")
                    }
                    override fun onCreateSuccess(p0: SessionDescription?) {}
                    override fun onCreateFailure(p0: String?) {}
                }, sdp)
            }

            override fun onCreateFailure(error: String) {
                Log.e(TAG, "Create offer failed: $error")
            }

            override fun onSetSuccess() {}
            override fun onSetFailure(error: String) {}
        }, constraints)
    }

    private fun handleSignal(data: JSONObject) {
        when (data.optString("type")) {
            "answer" -> {
                Log.d(TAG, "📥 Received answer from web app")
                val sdp = SessionDescription(
                    SessionDescription.Type.ANSWER,
                    data.getString("sdp")
                )
                peerConnection?.setRemoteDescription(object : SdpObserver {
                    override fun onSetSuccess() {
                        Log.d(TAG, "✅ Remote description set successfully")
                    }
                    override fun onSetFailure(error: String) {
                        Log.e(TAG, "Set remote description failed: $error")
                    }
                    override fun onCreateSuccess(p0: SessionDescription?) {}
                    override fun onCreateFailure(p0: String?) {}
                }, sdp)
            }
            else -> {
                if (data.has("candidate")) {
                    Log.d(TAG, "📥 Received ICE candidate")
                    val candidate = IceCandidate(
                        data.getString("sdpMid"),
                        data.getInt("sdpMLineIndex"),
                        data.getString("candidate")
                    )
                    peerConnection?.addIceCandidate(candidate)
                }
            }
        }
    }

    private fun cleanup() {
        try {
            socket?.emit("stop-share", JSONObject().apply {
                put("code", shareCode)
            })
            socket?.disconnect()
            
            localVideoTrack?.dispose()
            localAudioTrack?.dispose()
            videoSource?.dispose()
            audioSource?.dispose()
            videoCapturer?.stopCapture()
            peerConnection?.close()
            peerConnectionFactory?.dispose()
            mediaProjection?.stop()
            
            Log.d(TAG, "✅ Cleanup completed")
        } catch (e: Exception) {
            Log.e(TAG, "Cleanup error", e)
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Screen Capture Service",
                NotificationManager.IMPORTANCE_DEFAULT
            )
            val manager = getSystemService(NotificationManager::class.java)
            manager?.createNotificationChannel(channel)
        }
    }

    private fun createNotification(): Notification {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle("Sharing Screen")
            .setContentText("Screen is being shared to web app")
            .setSmallIcon(R.mipmap.ic_launcher)
            .build()
    }

    override fun onDestroy() {
        super.onDestroy()
        cleanup()
        Log.d(TAG, "Service destroyed")
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
```

---

## 🔧 Testing After WebRTC Integration

### Step 1: Rebuild
```bash
cd "/Users/sachin/Downloads/lms_final_delivery (copy) 2/android_queen"
./gradlew clean assembleDebug
```

### Step 2: Test Full Flow
1. Open web app: `https://web.queenaxe.com`
2. Click "Mobile Share" and get 6-digit code
3. Open Android app, enter code
4. Grant screen capture permission
5. **Web app should now receive video stream!** 🎥

### Step 3: Verify Logs
```bash
adb logcat -s ScreenCaptureService | grep -E "📤|📥|✅|❌"
```

Expected logs with WebRTC:
```
✅ Socket connected!
📱 Joined room with code: 123456
📤 Sending offer to web app
📥 Received answer from web app
✅ Remote description set successfully
📡 Sending ICE candidate
📥 Received ICE candidate
```

---

## ✅ Success Indicators

With WebRTC properly integrated, you should see:

**On Web App:**
- ✅ "Mobile app connected!" toast
- ✅ Video stream appears (your Android screen)
- ✅ Audio is transmitted (if enabled)

**On Android:**
- ✅ Notification: "Sharing Screen"
- ✅ Logs show WebRTC offer/answer exchange
- ✅ Logs show ICE candidates being exchanged

**In Backend Logs:**
- ✅ Mobile joined room
- ✅ Signal events being relayed
- ✅ No errors

---

## 🐛 Common Issues After Adding WebRTC

### Build Error: "Duplicate class"
**Solution:** Clean and rebuild
```bash
./gradlew clean
./gradlew assembleDebug
```

### Runtime Error: "Native library not loaded"
**Solution:** WebRTC needs native libraries
```kotlin
// Add to dependencies
implementation("org.webrtc:google-webrtc:1.0.32006") {
    isTransitive = true
}
```

### Error: "Permission denied for MediaProjection"
**Solution:** User must grant permission in MainActivity first

### Black screen on web app
**Check:**
1. Screen capture permission granted
2. MediaProjection started successfully
3. VideoCapturer initialized
4. Video track added to peer connection

---

## 📊 Implementation Checklist

- [ ] WebRTC library added to build.gradle.kts
- [ ] Project builds successfully
- [ ] ScreenCaptureService.kt replaced with full implementation
- [ ] APK rebuilt and installed
- [ ] Permissions granted (screen capture + audio)
- [ ] Socket.IO connection works
- [ ] WebRTC offer created and sent
- [ ] WebRTC answer received
- [ ] ICE candidates exchanged
- [ ] Video stream appears on web app
- [ ] Audio is transmitted

---

## 📞 Support

**Current Status File:** `WEB_APP_INTEGRATION_VERIFICATION.md`  
**Quick Test Guide:** `TEST_CONNECTION.md`  
**This File:** `WEBRTC_INTEGRATION.md`

**APK Location:** `app/build/outputs/apk/debug/app-debug.apk`

**Logs Command:**
```bash
adb logcat -s ScreenCaptureService MainActivity
```

---

## ✅ Summary

**Current:** Socket.IO works ✅, Video streaming doesn't work ❌  
**After WebRTC:** Everything works ✅  

**Next Steps:**
1. Choose Option 1, 2, or 3 above to add WebRTC
2. Rebuild project
3. Replace ScreenCaptureService.kt with full implementation
4. Test with web app
5. Enjoy full mobile screen sharing! 🎉
