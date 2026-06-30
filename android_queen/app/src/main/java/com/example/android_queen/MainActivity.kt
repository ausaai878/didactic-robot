package com.example.android_queen

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var btnStartStream: Button
    private lateinit var btnStopStream: Button
    private lateinit var btnOpenMeeting: Button
    private lateinit var tvStatus: TextView

    private val SCREEN_CAPTURE_REQUEST_CODE = 1001
    private val AUDIO_PERMISSION_REQUEST_CODE = 1002
    private val STARTUP_PERMISSIONS_REQUEST_CODE = 1003

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        supportActionBar?.hide()
        setContentView(R.layout.activity_main)

        btnStartStream = findViewById(R.id.btnStartStream)
        btnStopStream = findViewById(R.id.btnStopStream)
        btnOpenMeeting = findViewById(R.id.btnOpenMeeting)
        tvStatus = findViewById(R.id.tvStatus)

        btnOpenMeeting.setOnClickListener {
            val intent = Intent(this, WebViewActivity::class.java)
            startActivity(intent)
        }

        btnStartStream.setOnClickListener {
            // Check audio permission first
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) 
                != PackageManager.PERMISSION_GRANTED) {
                Toast.makeText(this, "Audio permission is required to stream screen", Toast.LENGTH_LONG).show()
                ActivityCompat.requestPermissions(
                    this,
                    arrayOf(Manifest.permission.RECORD_AUDIO),
                    AUDIO_PERMISSION_REQUEST_CODE
                )
            } else {
                startScreenCapture()
            }
        }

        btnStopStream.setOnClickListener {
            stopScreenCapture()
        }

        checkAndRequestPermissions()
    }

    private fun checkAndRequestPermissions() {
        val permissions = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) 
            != PackageManager.PERMISSION_GRANTED) {
            permissions.add(Manifest.permission.RECORD_AUDIO)
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) 
            != PackageManager.PERMISSION_GRANTED) {
            permissions.add(Manifest.permission.CAMERA)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) 
                != PackageManager.PERMISSION_GRANTED) {
                permissions.add(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
        if (permissions.isNotEmpty()) {
            ActivityCompat.requestPermissions(
                this,
                permissions.toTypedArray(),
                STARTUP_PERMISSIONS_REQUEST_CODE
            )
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == AUDIO_PERMISSION_REQUEST_CODE) {
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                startScreenCapture()
            } else {
                tvStatus.text = "Audio permission needed"
                Toast.makeText(this, "Audio permission is required", Toast.LENGTH_LONG).show()
            }
        } else if (requestCode == STARTUP_PERMISSIONS_REQUEST_CODE) {
            val audioIndex = permissions.indexOf(Manifest.permission.RECORD_AUDIO)
            val cameraIndex = permissions.indexOf(Manifest.permission.CAMERA)
            val audioGranted = audioIndex == -1 || (grantResults.size > audioIndex && grantResults[audioIndex] == PackageManager.PERMISSION_GRANTED)
            val cameraGranted = cameraIndex == -1 || (grantResults.size > cameraIndex && grantResults[cameraIndex] == PackageManager.PERMISSION_GRANTED)
            
            if (audioGranted && cameraGranted) {
                tvStatus.text = "Permissions granted"
            } else {
                tvStatus.text = "Permissions needed"
                Toast.makeText(this, "Audio and Camera permissions are required", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun startScreenCapture() {
        val mediaProjectionManager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        startActivityForResult(mediaProjectionManager.createScreenCaptureIntent(), SCREEN_CAPTURE_REQUEST_CODE)
    }

    private fun stopScreenCapture() {
        val intent = Intent(this, ScreenStreamService::class.java).apply {
            action = "STOP"
        }
        startService(intent)
        
        btnStartStream.visibility = android.view.View.VISIBLE
        btnStopStream.visibility = android.view.View.GONE
        tvStatus.text = "Service not running"
        tvStatus.setTextColor(android.graphics.Color.parseColor("#ef4444"))
    }

    private val receiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == "STREAM_STOPPED") {
                btnStartStream.visibility = android.view.View.VISIBLE
                btnStopStream.visibility = android.view.View.GONE
                val error = intent.getStringExtra("ERROR")
                if (error != null) {
                    tvStatus.text = "Error: $error"
                    tvStatus.setTextColor(android.graphics.Color.parseColor("#ef4444"))
                    Toast.makeText(this@MainActivity, error, Toast.LENGTH_LONG).show()
                } else {
                    tvStatus.text = "Service not running"
                    tvStatus.setTextColor(android.graphics.Color.parseColor("#ef4444"))
                }
            }
        }
    }

    private fun isServiceRunning(serviceClass: Class<*>): Boolean {
        val manager = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        @Suppress("DEPRECATION")
        for (service in manager.getRunningServices(Integer.MAX_VALUE)) {
            if (serviceClass.name == service.service.className) {
                return true
            }
        }
        return false
    }

    override fun onResume() {
        super.onResume()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(receiver, android.content.IntentFilter("STREAM_STOPPED"), RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(receiver, android.content.IntentFilter("STREAM_STOPPED"))
        }

        if (ScreenStreamService.isServiceRunning) {
            btnStartStream.visibility = android.view.View.GONE
            btnStopStream.visibility = android.view.View.VISIBLE
            tvStatus.text = "Service running in background"
            tvStatus.setTextColor(android.graphics.Color.parseColor("#10b981"))
        } else {
            btnStartStream.visibility = android.view.View.VISIBLE
            btnStopStream.visibility = android.view.View.GONE
            tvStatus.text = "Service not running"
            tvStatus.setTextColor(android.graphics.Color.parseColor("#ef4444"))
        }
    }

    override fun onPause() {
        super.onPause()
        unregisterReceiver(receiver)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == SCREEN_CAPTURE_REQUEST_CODE) {
            if (resultCode == Activity.RESULT_OK && data != null) {
                btnStartStream.visibility = android.view.View.GONE
                btnStopStream.visibility = android.view.View.VISIBLE
                tvStatus.text = "Service running in background"
                tvStatus.setTextColor(android.graphics.Color.parseColor("#10b981"))

                val serviceIntent = Intent(this, ScreenStreamService::class.java).apply {
                    action = "START"
                    putExtra("RESULT_CODE", resultCode)
                    putExtra("DATA", data)
                }
                startForegroundService(serviceIntent)
            } else {
                tvStatus.text = "Screen capture permission denied"
                tvStatus.setTextColor(android.graphics.Color.parseColor("#ef4444"))
                Toast.makeText(this, "Screen capture permission is required", Toast.LENGTH_LONG).show()
            }
        }
    }
}
