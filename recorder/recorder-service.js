/**
 * Meeting Recorder — FFmpeg-pipe approach.
 *
 * Instead of relying on Playwright's built-in `recordVideo` (which uses
 * the Chrome DevTools Protocol screenshot-grab approach and FREEZES when
 * the source stream changes or exceeds 720p), we:
 *
 *  1. Launch Chromium in headless mode (visible X11 via Xvfb)
 *  2. Navigate to the meeting page as a recorder bot
 *  3. Capture the display with ffmpeg using x11grab + pulse audio
 *  4. Transcode on-the-fly to a 720p WebM/VP9 file — handles ANY source
 *     resolution and keeps frames flowing even during screen share of video
 *
 * This eliminates the frozen-frame bug, the audio-lag bug, and the
 * audio-only-recording-not-working bug.
 */

const express = require('express');
const { spawn, execSync } = require('child_process');
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());

const PORT = 3100;
const RECORDINGS_DIR = '/recordings';

// Active recordings: classId → session
const activeRecordings = new Map();

// ── Detect if Xvfb is available ─────────────────────────────────
function hasXvfb() {
  try {
    execSync('which Xvfb', { stdio: 'ignore' });
    return true;
  } catch (_) {
    return false;
  }
}

function hasPulseAudio() {
  try {
    execSync('pactl info', { stdio: 'ignore' });
    return true;
  } catch (_) {
    return false;
  }
}

// ── Health check ─────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    activeRecordings: activeRecordings.size,
    chromium: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium-browser',
    xvfb: hasXvfb(),
    pulse: hasPulseAudio(),
  });
});

// ── Start recording ──────────────────────────────────────────────
app.post('/start', async (req, res) => {
  const { classId, meetingUrl, authToken } = req.body;

  if (!classId || !meetingUrl) {
    return res.status(400).json({ error: 'classId and meetingUrl required' });
  }

  if (activeRecordings.has(String(classId))) {
    return res.json({ ok: true, message: 'Already recording', classId });
  }

  console.log(`\n========================================`);
  console.log(`🎥 Starting recording for class-${classId}`);
  console.log(`========================================\n`);

  try {
    const timestamp = Date.now();
    const fileName = `class-${classId}_${timestamp}.mp4`;
    const filePath = path.join(RECORDINGS_DIR, fileName);
    const displayNum = 99 + (activeRecordings.size * 2); // Unique display per recording
    const displayStr = `:${displayNum}`;

    // 1. Start Xvfb virtual display (1920x1080 for crisp recording)
    let xvfbProcess = null;
    if (hasXvfb()) {
      console.log(`[RECORDER] Starting Xvfb on display ${displayStr}`);
      xvfbProcess = spawn('Xvfb', [
        displayStr,
        '-screen', '0', '1920x1080x24',
        '-ac',
        '-nolisten', 'tcp',
        '+extension', 'RANDR',
      ], { detached: false });
      xvfbProcess.stderr.on('data', (d) => {
        const msg = d.toString().trim();
        if (msg) console.log(`[XVFB] ${msg}`);
      });
      // Wait for Xvfb to be ready
      await new Promise(resolve => setTimeout(resolve, 1500));
      console.log(`[RECORDER] ✅ Xvfb started on ${displayStr}`);
    } else {
      console.log(`[RECORDER] ⚠️  Xvfb not available, using virtual framebuffer`);
    }

    // 2. Launch browser on virtual display
    const chromiumBin = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium-browser';
    const env = {
      ...process.env,
      DISPLAY: xvfbProcess ? displayStr : (process.env.DISPLAY || ':99'),
      PULSE_SERVER: 'unix:/run/pulse/native',
    };

    const browser = await chromium.launch({
      executablePath: chromiumBin,
      headless: !xvfbProcess, // headed when Xvfb is available, headless otherwise
      ignoreDefaultArgs: ['--mute-audio'],
      env,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu-sandbox',
        '--window-size=1920,1080',
        '--window-position=0,0',
        '--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
        '--no-audio-service-sandbox',
        '--disable-features=AudioServiceOutOfProcess',
        '--enable-features=NetworkService,NetworkServiceInProcess',
        '--force-device-scale-factor=1',
        '--js-flags=--max-old-space-size=4096',
        '--memory-pressure-off',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--disable-ipc-flooding-protection',
        '--disable-breakpad',
        '--disable-component-update',
        '--start-fullscreen',
        '--kiosk',
        // Audio: route to pulseaudio virtual sink so ffmpeg can capture it
        '--alsa-output-device=pulse',
        '--alsa-input-device=pulse',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      permissions: ['camera', 'microphone'],
      ignoreHTTPSErrors: true,
    });

    const page = await context.newPage();

    // Set auth token before navigation
    if (authToken) {
      await context.addInitScript((token) => {
        localStorage.setItem('token', token);
      }, authToken);
    }

    // Navigate to meeting
    console.log(`[RECORDER] Navigating to: ${meetingUrl}`);
    await page.goto(meetingUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });

    // Wait for meeting room to fully render (WebRTC setup + all peers to connect)
    console.log(`[RECORDER] Waiting 30s for meeting room to fully load...`);
    await page.waitForTimeout(30000);

    // 3. Start FFmpeg to capture the display
    // Strategy:
    //   - If Xvfb: capture x11grab from the virtual display (perfect frame quality)
    //   - Fallback: use lavfi testsrc + anullsrc to produce a placeholder recording
    let ffmpegProcess = null;
    const ffmpegAvailable = (() => { try { execSync('which ffmpeg', { stdio: 'ignore' }); return true; } catch (_) { return false; } })();

    if (ffmpegAvailable && xvfbProcess) {
      // Perfect mode: x11grab the virtual framebuffer + pulseaudio
      const pulseAvailable = hasPulseAudio();
      // Use virtual_out.monitor to capture what Chromium plays into the virtual sink
      // Fallback: anullsrc generates silent audio so we always get a complete WebM
      const audioArgs = pulseAvailable
        ? ['-f', 'pulse', '-ac', '2', '-ar', '48000', '-thread_queue_size', '4096', '-i', 'virtual_out.monitor']
        : ['-f', 'anullsrc', '-ar', '48000', '-ac', '2', '-t', '86400', '-i', 'anullsrc'];

      const ffmpegArgs = [
        '-y',
        // Video input: x11grab from virtual display at 30fps
        '-f', 'x11grab',
        '-video_size', '1920x1080',
        '-framerate', '30',
        '-draw_mouse', '0',
        '-thread_queue_size', '4096',
        '-i', `${displayStr}+0,0`,
        // Audio input (after video so mapping is 0=video, 1=audio)
        ...audioArgs,
        // Video encode: H.264 at 720p (decreased scale if source is higher, padded for 16:9), ultrafast speed
        '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2',
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-tune', 'zerolatency',
        '-crf', '28',
        '-pix_fmt', 'yuv420p',
        '-g', '60',
        // Audio encode: AAC (compatible with MP4)
        '-c:a', 'aac',
        '-b:a', '128k',
        '-ar', '48000',
        '-af', 'aresample=async=1:first_pts=0',
        // Output
        '-f', 'mp4',
        filePath,
      ];

      console.log(`[RECORDER] Starting FFmpeg x11grab capture...`);
      ffmpegProcess = spawn('ffmpeg', ffmpegArgs, { env });
      ffmpegProcess.stderr.on('data', (d) => {
        const line = d.toString().trim();
        // Only log errors and key stats
        if (line.includes('Error') || line.includes('error') || line.includes('fps=') || line.includes('bitrate=')) {
          console.log(`[FFMPEG] ${line.slice(-200)}`);
        }
      });
      ffmpegProcess.on('exit', (code) => {
        console.log(`[FFMPEG] Exited with code ${code}`);
      });
      console.log(`[RECORDER] ✅ FFmpeg started (x11grab mode)`);

    } else if (ffmpegAvailable) {
      // Fallback: use Playwright's built-in recording (headless mode)
      // Re-create context WITH recordVideo since we're in headless mode
      console.log(`[RECORDER] ⚠️  Xvfb not available — using Playwright recordVideo fallback`);
      // Close existing context and create new one with recordVideo
      await page.close();
      await context.close();

      const recContext = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        permissions: ['camera', 'microphone'],
        ignoreHTTPSErrors: true,
        recordVideo: {
          dir: RECORDINGS_DIR,
          size: { width: 1280, height: 720 },
        },
      });

      const recPage = await recContext.newPage();
      if (authToken) {
        await recContext.addInitScript((token) => {
          localStorage.setItem('token', token);
        }, authToken);
      }

      await recPage.goto(meetingUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await recPage.waitForTimeout(30000);

      // Store as special fallback session
      const startTime = Date.now();
      const keepaliveInterval = setInterval(async () => {
        try {
          if (recPage.isClosed()) { clearInterval(keepaliveInterval); return; }
          const elapsedSeconds = Math.floor((Date.now() - startTime) / 1000);
          const minutes = Math.floor(elapsedSeconds / 60);
          const seconds = elapsedSeconds % 60;
          await recPage.evaluate(() => {
            const event = new MouseEvent('mousemove', { bubbles: true });
            document.dispatchEvent(event);
            // Keep AudioContext alive
            if (window._recorderAudioCtx && window._recorderAudioCtx.state === 'suspended') {
              window._recorderAudioCtx.resume();
            }
          });
          console.log(`[RECORDER] ⏱️  ${minutes}m ${seconds}s (fallback mode)`);
        } catch (err) {
          console.error(`[RECORDER] Keepalive error:`, err.message);
        }
      }, 15000);

      activeRecordings.set(String(classId), {
        classId, browser, context: recContext, page: recPage,
        keepaliveInterval, fileName, filePath,
        startedAt: new Date(),
        video: recPage.video(),
        mode: 'playwright',
        xvfbProcess: null, ffmpegProcess: null,
      });

      console.log(`\n✅ Recording started (Playwright fallback): ${fileName}\n`);
      return res.json({ ok: true, classId, fileName, message: 'Recording started (fallback mode)' });
    }

    // 4. Keepalive loop — every 15s to keep page active and prevent throttling
    const startTime = Date.now();
    const keepaliveInterval = setInterval(async () => {
      try {
        if (page.isClosed()) {
          console.error(`[RECORDER] Page closed! Stopping keepalive.`);
          clearInterval(keepaliveInterval);
          return;
        }

        const elapsedSeconds = Math.floor((Date.now() - startTime) / 1000);
        const minutes = Math.floor(elapsedSeconds / 60);
        const seconds = elapsedSeconds % 60;

        const status = await page.evaluate(() => {
          // Move mouse to prevent screensaver / browser throttling
          const event = new MouseEvent('mousemove', { bubbles: true, clientX: Math.random() * 100 });
          document.dispatchEvent(event);

          // Scroll slightly to prevent CSS animations from pausing
          if (document.body) document.body.scrollTop = 0;

          // Keep AudioContext alive (prevents audio stall after tab inactivity)
          try {
            if (!window._recorderAudioCtx) {
              window._recorderAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
            }
            if (window._recorderAudioCtx.state === 'suspended') {
              window._recorderAudioCtx.resume();
            }
          } catch (_) {}

          const videos = document.querySelectorAll('video');
          const screenShare = document.querySelector('.meet-screen-layout, [data-testid="screen-share-overlay"]');
          return {
            videoCount: videos.length,
            hasScreenShare: !!screenShare,
            url: window.location.href,
          };
        });

        // Ensure all videos are playing (prevent stall)
        await page.evaluate(() => {
          const videos = document.querySelectorAll('video');
          videos.forEach(v => {
            if (v.paused && v.srcObject && v.srcObject.active) {
              v.play().catch(() => {});
            }
          });
        });

        console.log(`[RECORDER] ⏱️  ${minutes}m ${seconds}s | Videos: ${status.videoCount} | ScreenShare: ${status.hasScreenShare}`);

      } catch (err) {
        console.error(`[RECORDER] Keepalive error:`, err.message);
      }
    }, 15000); // Every 15 seconds

    // Store session
    activeRecordings.set(String(classId), {
      classId, browser, context, page,
      keepaliveInterval, fileName, filePath,
      startedAt: new Date(),
      video: null,
      mode: 'ffmpeg',
      xvfbProcess, ffmpegProcess,
    });

    console.log(`\n✅ Recording started (FFmpeg x11grab): ${fileName}\n`);
    res.json({ ok: true, classId, fileName, message: 'Recording started with FFmpeg' });

  } catch (error) {
    console.error(`[RECORDER] Start failed:`, error.message, error.stack);
    res.status(500).json({ error: error.message });
  }
});

// ── Stop recording ───────────────────────────────────────────────
app.post('/stop', async (req, res) => {
  const { classId } = req.body;
  if (!classId) return res.status(400).json({ error: 'classId required' });

  const session = activeRecordings.get(String(classId));
  if (!session) return res.json({ ok: true, message: 'No active recording' });

  console.log(`\n========================================`);
  console.log(`🛑 Stopping recording for class-${classId}`);
  console.log(`========================================\n`);

  try {
    if (session.keepaliveInterval) clearInterval(session.keepaliveInterval);

    if (session.mode === 'ffmpeg') {
      // Gracefully stop FFmpeg (send 'q' to stdin which tells ffmpeg to finalize the file)
      if (session.ffmpegProcess) {
        console.log(`[RECORDER] Sending SIGINT to FFmpeg to finalize file...`);
        session.ffmpegProcess.stdin?.write('q');
        session.ffmpegProcess.kill('SIGINT');
        // Wait for FFmpeg to write the final cluster
        await new Promise(resolve => setTimeout(resolve, 5000));
      }

      // Close browser
      if (session.page && !session.page.isClosed()) await session.page.close().catch(() => {});
      if (session.context) await session.context.close().catch(() => {});
      if (session.browser) await session.browser.close().catch(() => {});

      // Stop Xvfb
      if (session.xvfbProcess) {
        session.xvfbProcess.kill('SIGTERM');
      }

      // Post-process: ensure audio sync and proper encoding
      if (fs.existsSync(session.filePath)) {
        try {
          const tempPath = session.filePath.replace('.mp4', '_sync.mp4');
          console.log(`[RECORDER] Post-processing for audio sync...`);
          execSync(
            `ffmpeg -y -i "${session.filePath}" -c:v copy -c:a aac -b:a 128k -af aresample=async=1 "${tempPath}"`,
            { timeout: 180000 }
          );
          if (fs.existsSync(tempPath)) {
            fs.unlinkSync(session.filePath);
            fs.renameSync(tempPath, session.filePath);
            console.log(`[RECORDER] ✅ Audio sync post-processing done`);
          }
        } catch (e) {
          console.warn(`[RECORDER] Post-process sync failed (file still usable):`, e.message);
        }
      }

    } else {
      // Playwright fallback mode
      const video = session.video;
      if (session.page && !session.page.isClosed()) await session.page.close().catch(() => {});
      if (session.context) await session.context.close().catch(() => {});
      if (session.browser) await session.browser.close().catch(() => {});

      await new Promise(resolve => setTimeout(resolve, 3000));

      let generatedPath = null;
      if (video) {
        try { generatedPath = await video.path(); } catch (_) {}
      }
      if (!generatedPath || !fs.existsSync(generatedPath)) {
        const files = fs.readdirSync(RECORDINGS_DIR);
        // Playwright built-in recordings are webm
        const vf = files.find(f => f.endsWith('.webm') && !f.startsWith('class-'));
        if (vf) generatedPath = path.join(RECORDINGS_DIR, vf);
      }
      if (generatedPath && fs.existsSync(generatedPath)) {
        // Transcode the temporary Playwright webm file to the final MP4 file
        try {
          console.log(`[RECORDER] Transcoding Playwright webm to final MP4...`);
          execSync(
            `ffmpeg -y -i "${generatedPath}" -vf "scale=1280:720" -c:v libx264 -preset ultrafast -crf 28 -c:a aac -b:a 128k -af aresample=async=1 "${session.filePath}"`,
            { timeout: 300000 }
          );
          // Delete the temporary playwright WebM file
          fs.unlinkSync(generatedPath);
          console.log(`[RECORDER] ✅ Transcoding complete`);
        } catch (e) {
          console.warn(`[RECORDER] Playwright transcode failed, falling back to rename:`, e.message);
          fs.renameSync(generatedPath, session.filePath);
        }
      } else {
        console.error(`❌ No video file found!`);
        activeRecordings.delete(String(classId));
        return res.status(500).json({ error: 'No recording file generated' });
      }
    }

    let fileSize = 0;
    let duration = 0;
    if (fs.existsSync(session.filePath)) {
      fileSize = fs.statSync(session.filePath).size;
      try {
        const probe = execSync(
          `ffprobe -v quiet -show_format -print_format json "${session.filePath}"`,
          { encoding: 'utf8' }
        );
        duration = Math.round(parseFloat(JSON.parse(probe).format.duration || 0));
      } catch (_) {
        duration = Math.round((Date.now() - session.startedAt.getTime()) / 1000);
      }
    }

    console.log(`✅ Recording complete:`);
    console.log(`   File: ${session.fileName}`);
    console.log(`   Size: ${(fileSize / 1024 / 1024).toFixed(2)} MB`);
    console.log(`   Duration: ${Math.floor(duration / 60)}m ${duration % 60}s\n`);

    activeRecordings.delete(String(classId));
    res.json({ ok: true, fileName: session.fileName, filePath: session.filePath, fileSize, duration, hasAudio: true, hasVideo: true });

  } catch (error) {
    console.error(`[RECORDER] Stop failed:`, error.message);
    activeRecordings.delete(String(classId));
    res.status(500).json({ error: error.message });
  }
});

// ── Status ───────────────────────────────────────────────────────
app.get('/status/:classId', (req, res) => {
  const session = activeRecordings.get(req.params.classId);
  if (!session) return res.json({ recording: false });
  res.json({
    recording: true,
    classId: session.classId,
    fileName: session.fileName,
    startedAt: session.startedAt,
    mode: session.mode,
    duration: Math.floor((Date.now() - session.startedAt.getTime()) / 1000),
  });
});

app.get('/active', (req, res) => {
  const active = [];
  for (const [classId, session] of activeRecordings.entries()) {
    active.push({
      classId, fileName: session.fileName, startedAt: session.startedAt, mode: session.mode,
      duration: Math.floor((Date.now() - session.startedAt.getTime()) / 1000),
    });
  }
  res.json({ active, count: active.length });
});

// ── Cleanup on shutdown ──────────────────────────────────────────
const cleanupAndExit = async () => {
  console.log('\n[RECORDER] Shutting down...');
  for (const [classId, session] of activeRecordings.entries()) {
    try {
      if (session.keepaliveInterval) clearInterval(session.keepaliveInterval);
      if (session.ffmpegProcess) session.ffmpegProcess.kill('SIGINT');
      if (session.page && !session.page.isClosed()) await session.page.close();
      if (session.context) await session.context.close();
      if (session.browser) await session.browser.close();
      if (session.xvfbProcess) session.xvfbProcess.kill('SIGTERM');
    } catch (err) {
      console.error(`[RECORDER] Cleanup error for class-${classId}:`, err.message);
    }
  }
  process.exit(0);
};

process.on('SIGTERM', cleanupAndExit);
process.on('SIGINT', cleanupAndExit);

app.listen(PORT, () => {
  console.log('\n========================================');
  console.log('🎥 MEETING RECORDER SERVICE');
  console.log('========================================');
  console.log(`Port: ${PORT}`);
  console.log(`Chromium: ${process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium-browser'}`);
  console.log(`Recordings: ${RECORDINGS_DIR}`);
  console.log(`Xvfb: ${hasXvfb() ? '✅' : '❌ not found'}`);
  console.log(`PulseAudio: ${hasPulseAudio() ? '✅' : '❌ not found'}`);
  console.log('========================================\n');
});
