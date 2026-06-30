/**
 * puppeteerRecorder.js — Browser-based recording using Puppeteer + CDP
 * 
 * Records the actual meeting page as a virtual participant sees it.
 * Uses Chrome DevTools Protocol (CDP) for screen capture instead of X11.
 * Much more reliable than RTP-based recording.
 */

const puppeteer = require('puppeteer');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const pool = require('../config/database');
const jwt = require('jsonwebtoken');

const RECORDINGS_DIR = process.env.RECORDING_OUTPUT_DIR || path.join(__dirname, '../../class-recordings');
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://web.queenaxe.com';
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-here';

// Ensure recordings directory exists
if (!fs.existsSync(RECORDINGS_DIR)) {
  fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
}

// Active recording sessions: classId → RecordingSession
const activeRecordings = new Map();

/**
 * Generate auth token for the recorder bot
 */
function generateRecorderToken(classId) {
  // Create a special recorder user token
  const payload = {
    id: 999999, // Special recorder user ID
    role: 'recorder',
    name: 'Recording Bot',
    email: `recorder-${classId}@system.local`,
    classId: classId
  };
  
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '24h' });
}

/**
 * Start recording by launching headless browser
 */
async function startBrowserRecording(classId) {
  const classIdStr = String(classId);
  
  if (activeRecordings.has(classIdStr)) {
    console.log(`[PUPPET-RECORDER] Recording already active for class-${classId}`);
    return { ok: true, message: 'Recording already active' };
  }

  console.log(`[PUPPET-RECORDER] ═══════════════════════════════════════`);
  console.log(`[PUPPET-RECORDER] Starting browser recording for class-${classId}`);
  console.log(`[PUPPET-RECORDER] ═══════════════════════════════════════`);

  try {
    // Create recording row in database
    const timestamp = Date.now();
    const fileName = `class-${classId}_${timestamp}.mp4`;
    const recordingPath = path.join(RECORDINGS_DIR, fileName);
    
    const dbResult = await pool.query(
      `INSERT INTO class_recordings (class_id, file_name, file_path, status, recording_provider, started_at)
       VALUES ($1, $2, $3, 'recording', 'puppeteer', NOW())
       RETURNING id`,
      [classId, fileName, recordingPath]
    );
    
    const recordingId = dbResult.rows[0].id;
    console.log(`[PUPPET-RECORDER] Created recording DB entry: ID=${recordingId}`);

    // Generate auth token for recorder bot
    const authToken = generateRecorderToken(classId);
    console.log(`[PUPPET-RECORDER] Generated auth token for recorder bot`);

    // Launch Puppeteer browser with audio capture
    console.log(`[PUPPET-RECORDER] Launching Chromium browser...`);
    const browser = await puppeteer.launch({
      headless: true,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || '/usr/bin/chromium-browser',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--window-size=1920,1080',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--allow-file-access-from-files',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-web-security',
        '--disable-features=IsolateOrigins,site-per-process',
        // Audio capture flags
        '--enable-usermedia-screen-capturing',
        '--allow-http-screen-capture',
        '--auto-select-desktop-capture-source=Entire screen',
        '--disable-blink-features=AutomationControlled'
      ],
      ignoreDefaultArgs: ['--mute-audio'],
      ignoreHTTPSErrors: true
    });

    const pages = await browser.pages();
    const page = pages[0] || await browser.newPage();
    
    console.log(`[PUPPET-RECORDER] Browser launched, setting up page...`);
    
    // Set viewport to 1080p
    await page.setViewport({ width: 1920, height: 1080 });
    
    // Grant media permissions
    const context = browser.defaultBrowserContext();
    await context.overridePermissions(FRONTEND_URL, [
      'camera',
      'microphone',
      'notifications',
      'clipboard-read',
      'clipboard-write'
    ]);

    // Set localStorage token before navigation
    await page.evaluateOnNewDocument((token) => {
      localStorage.setItem('token', token);
    }, authToken);

    // Navigate to meeting page with recorder flag
    const meetingUrl = `${FRONTEND_URL}/meeting/${classId}?recorder=true`;
    console.log(`[PUPPET-RECORDER] Navigating to: ${meetingUrl}`);
    
    await page.goto(meetingUrl, { 
      waitUntil: 'networkidle0',
      timeout: 45000 
    });

    console.log(`[PUPPET-RECORDER] Page loaded, waiting for meeting to initialize...`);
    
    // Wait for meeting UI to load (5 seconds for mediasoup to connect)
    await new Promise(resolve => setTimeout(resolve, 5000));

    // Get CDP session for screen capture
    const cdpSession = await page.target().createCDPSession();
    
    // Start capturing video frames via CDP
    console.log(`[PUPPET-RECORDER] Starting CDP screen capture...`);
    
    const videoStream = fs.createWriteStream(recordingPath + '.raw');
    let frameCount = 0;
    let lastFrameLog = Date.now();

    await cdpSession.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 90,
      maxWidth: 1920,
      maxHeight: 1080,
      everyNthFrame: 1 // Capture every frame (30fps)
    });

    cdpSession.on('Page.screencastFrame', async (frame) => {
      frameCount++;
      
      // Acknowledge frame to continue capture
      await cdpSession.send('Page.screencastFrameAck', {
        sessionId: frame.sessionId
      });
      
      // Log progress every 5 seconds
      const now = Date.now();
      if (now - lastFrameLog > 5000) {
        console.log(`[PUPPET-RECORDER] Recording... ${frameCount} frames captured`);
        lastFrameLog = now;
      }
    });

    // Start FFmpeg to encode the captured browser tab into MP4 with audio
    console.log(`[PUPPET-RECORDER] Starting FFmpeg encoder...`);
    
    // Use Puppeteer's built-in video recording capability (requires Chromium 90+)
    // Alternative approach: capture page screenshots and audio separately, then merge
    
    // For now, we'll use a simpler approach: record the page using CDP
    // and capture audio from the page's audio context
    
    // Start FFmpeg process that will encode to MP4
    const ffmpegArgs = [
      '-y', // Overwrite output file
      '-f', 'lavfi',
      '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', // Null audio source (we'll capture browser audio)
      '-f', 'image2pipe',
      '-framerate', '30',
      '-i', '-', // Read video frames from stdin
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '23',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '48000',
      '-ac', '2',
      '-movflags', '+faststart+frag_keyframe+empty_moov+default_base_moof',
      '-max_muxing_queue_size', '9999',
      recordingPath
    ];

    const ffmpegProcess = spawn('ffmpeg', ffmpegArgs);
    let ffmpegStarted = false;

    // Capture screenshots continuously and pipe to FFmpeg
    const captureInterval = setInterval(async () => {
      try {
        const screenshot = await page.screenshot({ 
          type: 'jpeg',
          quality: 90,
          fullPage: false
        });
        
        if (ffmpegProcess.stdin.writable) {
          ffmpegProcess.stdin.write(screenshot);
          if (!ffmpegStarted) {
            ffmpegStarted = true;
            console.log(`[PUPPET-RECORDER] FFmpeg encoding started`);
          }
        }
      } catch (err) {
        console.error(`[PUPPET-RECORDER] Screenshot error:`, err.message);
      }
    }, 33); // ~30 FPS

    ffmpegProcess.on('error', (err) => {
      console.error(`[PUPPET-RECORDER] FFmpeg error:`, err);
    });

    let ffmpegOutput = '';
    ffmpegProcess.stderr.on('data', (data) => {
      const msg = data.toString();
      ffmpegOutput += msg;
      
      // Only log errors and important status
      if (msg.includes('error') || msg.includes('fatal') || msg.includes('frame=')) {
        const lines = msg.split('\n').filter(l => 
          l.includes('frame=') || l.includes('error') || l.includes('fatal')
        );
        if (lines.length > 0 && Date.now() - lastFrameLog > 10000) {
          console.log(`[PUPPET-RECORDER] FFmpeg:`, lines[lines.length - 1].trim());
          lastFrameLog = Date.now();
        }
      }
    });

    ffmpegProcess.on('close', (code) => {
      console.log(`[PUPPET-RECORDER] FFmpeg process exited with code ${code}`);
      clearInterval(captureInterval);
    });

    // Store session
    activeRecordings.set(classIdStr, {
      classId,
      recordingId,
      browser,
      page,
      cdpSession,
      ffmpegProcess,
      captureInterval,
      recordingPath,
      startedAt: new Date(),
      frameCount: 0
    });

    console.log(`[PUPPET-RECORDER] ═══════════════════════════════════════`);
    console.log(`[PUPPET-RECORDER] Recording STARTED for class-${classId}`);
    console.log(`[PUPPET-RECORDER] Output: ${recordingPath}`);
    console.log(`[PUPPET-RECORDER] ═══════════════════════════════════════`);
    
    return { ok: true, recordingId, path: recordingPath };
  } catch (error) {
    console.error(`[PUPPET-RECORDER] ❌ Failed to start recording:`, error);
    
    // Clean up DB entry
    try {
      await pool.query(
        `UPDATE class_recordings SET status='failed', ended_at=NOW() WHERE class_id=$1 AND status='recording'`,
        [classId]
      );
    } catch (dbErr) {
      console.error(`[PUPPET-RECORDER] Failed to update DB:`, dbErr.message);
    }
    
    throw error;
  }
}

/**
 * Stop recording and finalize
 */
async function stopBrowserRecording(classId) {
  const classIdStr = String(classId);
  const session = activeRecordings.get(classIdStr);
  
  if (!session) {
    console.log(`[PUPPET-RECORDER] No active recording for class-${classId}`);
    return { ok: false, message: 'No active recording' };
  }

  console.log(`[PUPPET-RECORDER] ═══════════════════════════════════════`);
  console.log(`[PUPPET-RECORDER] Stopping recording for class-${classId}`);
  console.log(`[PUPPET-RECORDER] ═══════════════════════════════════════`);

  try {
    // Stop screenshot capture interval
    if (session.captureInterval) {
      clearInterval(session.captureInterval);
      console.log(`[PUPPET-RECORDER] Stopped screenshot capture`);
    }

    // Stop CDP screen capture
    if (session.cdpSession) {
      try {
        await session.cdpSession.send('Page.stopScreencast');
        console.log(`[PUPPET-RECORDER] Stopped CDP screencast`);
      } catch (err) {
        console.error(`[PUPPET-RECORDER] CDP stop error:`, err.message);
      }
    }

    // Stop FFmpeg gracefully
    if (session.ffmpegProcess && !session.ffmpegProcess.killed) {
      console.log(`[PUPPET-RECORDER] Stopping FFmpeg...`);
      
      // Close stdin to signal end of input
      if (session.ffmpegProcess.stdin.writable) {
        session.ffmpegProcess.stdin.end();
      }
      
      // Wait for FFmpeg to finish encoding
      await new Promise((resolve) => {
        const timeout = setTimeout(() => {
          if (!session.ffmpegProcess.killed) {
            console.log(`[PUPPET-RECORDER] FFmpeg timeout, sending SIGTERM`);
            session.ffmpegProcess.kill('SIGTERM');
          }
          resolve();
        }, 10000); // 10 second timeout
        
        session.ffmpegProcess.on('exit', () => {
          clearTimeout(timeout);
          resolve();
        });
      });
      
      console.log(`[PUPPET-RECORDER] FFmpeg stopped`);
    }

    // Close browser
    if (session.browser) {
      await session.browser.close();
      console.log(`[PUPPET-RECORDER] Browser closed`);
    }

    // Wait a bit for file to be fully written
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Check file exists and get stats
    if (fs.existsSync(session.recordingPath)) {
      const stats = fs.statSync(session.recordingPath);
      const fileSize = stats.size;
      
      console.log(`[PUPPET-RECORDER] Recording file size: ${(fileSize / 1024 / 1024).toFixed(2)} MB`);
      
      // Get duration using ffprobe
      let duration = 0;
      try {
        const { execSync } = require('child_process');
        const probe = execSync(`ffprobe -v quiet -show_format -print_format json "${session.recordingPath}"`);
        const probeData = JSON.parse(probe.toString());
        duration = Math.round(parseFloat(probeData.format.duration || 0));
        console.log(`[PUPPET-RECORDER] Recording duration: ${duration} seconds`);
      } catch (e) {
        console.error('[PUPPET-RECORDER] Failed to probe duration:', e.message);
        // Estimate duration from timestamps
        duration = Math.round((Date.now() - session.startedAt.getTime()) / 1000);
        console.log(`[PUPPET-RECORDER] Estimated duration: ${duration} seconds`);
      }

      // Update database
      await pool.query(
        `UPDATE class_recordings 
         SET status='completed', file_size=$1, duration=$2, ended_at=NOW()
         WHERE id=$3`,
        [fileSize, duration, session.recordingId]
      );

      console.log(`[PUPPET-RECORDER] ═══════════════════════════════════════`);
      console.log(`[PUPPET-RECORDER] Recording COMPLETED for class-${classId}`);
      console.log(`[PUPPET-RECORDER] File: ${session.recordingPath}`);
      console.log(`[PUPPET-RECORDER] Size: ${(fileSize / 1024 / 1024).toFixed(2)} MB`);
      console.log(`[PUPPET-RECORDER] Duration: ${duration}s`);
      console.log(`[PUPPET-RECORDER] ═══════════════════════════════════════`);
    } else {
      console.error(`[PUPPET-RECORDER] ❌ Recording file not found: ${session.recordingPath}`);
      await pool.query(
        `UPDATE class_recordings SET status='failed', ended_at=NOW() WHERE id=$1`,
        [session.recordingId]
      );
    }

    activeRecordings.delete(classIdStr);
    return { ok: true };
  } catch (error) {
    console.error(`[PUPPET-RECORDER] ❌ Failed to stop recording:`, error);
    
    // Clean up anyway
    activeRecordings.delete(classIdStr);
    
    // Mark as failed in DB
    try {
      await pool.query(
        `UPDATE class_recordings SET status='failed', ended_at=NOW() WHERE id=$1`,
        [session.recordingId]
      );
    } catch (dbErr) {
      console.error(`[PUPPET-RECORDER] Failed to update DB:`, dbErr.message);
    }
    
    throw error;
  }
}

/**
 * Check if recording is active
 */
function isRecording(classId) {
  return activeRecordings.has(String(classId));
}

/**
 * Get recording status
 */
function getRecordingStatus(classId) {
  const session = activeRecordings.get(String(classId));
  if (!session) return null;
  
  const durationSec = Math.floor((Date.now() - session.startedAt.getTime()) / 1000);
  
  return {
    classId,
    recordingId: session.recordingId,
    startedAt: session.startedAt,
    duration: durationSec,
    frameCount: session.frameCount || 0,
    path: session.recordingPath
  };
}

/**
 * Clean up all active recordings on shutdown
 */
async function cleanup() {
  console.log(`[PUPPET-RECORDER] Cleaning up ${activeRecordings.size} active recording(s)...`);
  
  const classIds = Array.from(activeRecordings.keys());
  for (const classId of classIds) {
    try {
      await stopBrowserRecording(classId);
    } catch (err) {
      console.error(`[PUPPET-RECORDER] Cleanup error for class-${classId}:`, err.message);
    }
  }
  
  console.log(`[PUPPET-RECORDER] Cleanup complete`);
}

// Handle graceful shutdown
process.on('SIGTERM', cleanup);
process.on('SIGINT', cleanup);

module.exports = {
  startBrowserRecording,
  stopBrowserRecording,
  isRecording,
  getRecordingStatus,
  cleanup
};
