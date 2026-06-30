/**
 * recordingService.js — Server-side recording via PlainTransport → FFmpeg.
 *
 * Architecture:
 *  - mediasoup PlainTransport pipes RTP to FFmpeg via loopback UDP (comedia mode)
 *  - FFmpeg writes a single continuous .ts file per "part" (no frequent rollover)
 *  - On stop: single-pass concat .ts → .mp4 (no re-encoding) on SSD
 *  - Camera-off peers display name tile in the recording
 *  - Auto-stops at (scheduledEndTime + 15 min) if host doesn't end class
 *  - Up to MAX_CONCURRENT_MERGES (2) parallel merges — for 10-class concurrency
 *  - Up to MAX_LIVE_RECORDINGS (12) simultaneous FFmpeg instances
 *
 * MEMORY OPTIMIZATIONS (target: 10 concurrent recordings with 7.8 GB VPS):
 *  - rtbufsize: 8M per ffmpeg (was 32M) → 10 recordings × 8M = 80MB total
 *  - No "-use_wallclock_as_timestamps" (was forcing large wallclock buffer)
 *  - Smaller thread_queue_size 256 (was 1024) → lower memory
 *  - threads 1 (no parallelism) — predictable and light
 *  - probesize 4M / analyzeduration 4M (was 8M)
 *  - segments stored on tmpfs during recording, archived to SSD periodically
 *
 * COMEDIA SDP (critical):
 *  - In comedia mode, mediasoup SENDS to ffmpeg's bound port.
 *  - We use a=recvonly so ffmpeg only RECEIVES (no bind contention on restart).
 *  - mediasoup is told via transport.connect() exactly which port ffmpeg is on.
 */

'use strict';

const { spawn, exec } = require('child_process');
const fs   = require('fs');
const path = require('path');
const dgram = require('dgram');
const pool = require('../config/database');
const mediasoupSvc = require('./mediasoupService');
const state        = require('./meetingState');

const RECORDINGS_DIR     = process.env.RECORDING_OUTPUT_DIR || path.join(__dirname, '../../class-recordings');
const RECORDINGS_TMP_DIR = process.env.RECORDINGS_TMP_DIR || path.join(RECORDINGS_DIR, 'parts-tmp');
const RECORDINGS_PARTS   = path.join(RECORDINGS_DIR, 'parts');

// Rollover threshold — 30 minutes (prevent excessive part splitting)
const MAX_PART_MS = 30 * 60 * 1000;

// Minimum FFmpeg lifetime before a producer-change restart is allowed.
// 8s is enough — must be > analyzeduration (4s) + buffer
const MIN_FFMPEG_LIFETIME_MS = 8_000;

// Max consecutive "no data" failures before we give up restarting
const MAX_NODATARETRIES = 8;

// Max concurrent live recordings
const MAX_LIVE_RECORDINGS = 15;

// Max concurrent merges (background)
const MAX_CONCURRENT_MERGES = 1;

// Watermark before declaring a "started" part (file size in bytes)
// 32KB = roughly 1-2 seconds of audio-only, ensures we have meaningful content
const PART_MIN_SIZE_BYTES = 32 * 1024;

// Defer restart on producer-change events (ms) — gives ffmpeg time to clean up
const DEFER_RESTART_MS = 1_000;

// Small grace period after producer event before considering a restart
const PRODUCER_SETTLE_MS = 2_000;

// Target recording frame rate for transcoding/layout rendering
const REC_FPS = 12;

// Logger helpers
const log = (level, msg) => console[level === 'error' ? 'error' : 'log'](msg);
const info    = (m) => log('info', m);
const warn    = (m) => log('warn', m);
const error_  = (m) => log('error', m);

// DejaVu font path (available in Alpine/Debian containers)
const FONT_PATHS = [
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/TTF/DejaVuSans.ttf',
];

function findFont() {
  for (const f of FONT_PATHS) {
    if (fs.existsSync(f)) return f;
  }
  return null;
}

// ── Get free UDP ports for FFmpeg ──────────────────────────────────────────
async function getFreePort() {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.on('error', reject);
    socket.bind(0, '127.0.0.1', () => {
      const port = socket.address().port;
      socket.close(() => resolve(port));
    });
  });
}

// Ensure directories exist
for (const dir of [RECORDINGS_DIR, RECORDINGS_TMP_DIR, RECORDINGS_PARTS]) {
  if (!fs.existsSync(dir)) try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
}

// ── Active recording sessions ─────────────────────────────────────────────────
const activeSessions = new Map();   // classId → RecordingSession
const sessionStarting = new Set();  // guard concurrent startRecording calls
const recentRtpStalls = new Map();  // classId → Set<producerId> (avoid double processing)

// ─────────────────────────────────────────────────────────────────────────────
// SDP builder — mediasoup is the sender, ffmpeg is the receiver.
// ─────────────────────────────────────────────────────────────────────────────
function buildSdp(streams) {
  const lines = ['v=0', 'o=- 0 0 IN IP4 127.0.0.1', 's=mediasoup-recorder', 't=0 0'];
  for (const s of streams) {
    const { kind, rtpPort, rtcpPort, payloadType, codecName, clockRate, channels, ssrc } = s;
    const ch = channels ? `/${channels}` : '';
    lines.push(`m=${kind} ${rtpPort} RTP/AVP ${payloadType}`);
    lines.push('c=IN IP4 127.0.0.1');
    lines.push(`a=rtcp:${rtcpPort}`);
    lines.push(`a=rtpmap:${payloadType} ${codecName}/${clockRate}${ch}`);
    let fmtpParams = [];
    if (s.parameters && Object.keys(s.parameters).length > 0) {
      fmtpParams = Object.entries(s.parameters).map(([k, v]) => `${k}=${v}`);
    }
    
    // Ensure critical defaults if they are missing
    if (kind === 'video' && codecName.toUpperCase() === 'H264') {
      if (!fmtpParams.some(p => p.startsWith('packetization-mode='))) {
        fmtpParams.push('packetization-mode=1');
      }
      if (!fmtpParams.some(p => p.startsWith('profile-level-id='))) {
        fmtpParams.push('profile-level-id=42e01f');
      }
    } else if (kind === 'video' && (codecName.toUpperCase() === 'VP8' || codecName.toUpperCase() === 'VP9')) {
      if (!fmtpParams.some(p => p.startsWith('max-fr='))) {
        fmtpParams.push('max-fr=30');
      }
      if (!fmtpParams.some(p => p.startsWith('max-fs='))) {
        fmtpParams.push('max-fs=12288');
      }
    } else if (kind === 'audio' && codecName.toLowerCase() === 'opus') {
      if (!fmtpParams.some(p => p.startsWith('useinbandfec='))) {
        fmtpParams.push('useinbandfec=1');
      }
    }
    
    if (fmtpParams.length > 0) {
      lines.push(`a=fmtp:${payloadType} ${fmtpParams.join(';')}`);
    }
    if (ssrc) lines.push(`a=ssrc:${ssrc} cname:mediasoup-recorder`);
    // FFmpeg binds the port and listens for incoming RTP from mediasoup
    lines.push('a=recvonly');
  }
  return lines.join('\r\n') + '\r\n';
}

function getCodecInfo(consumer) {
  const codec = consumer.rtpParameters.codecs[0];
  const ssrc  = consumer.rtpParameters.encodings?.[0]?.ssrc;
  return {
    payloadType: codec.payloadType,
    codecName:   codec.mimeType.split('/')[1],
    clockRate:   codec.clockRate,
    channels:    codec.channels || null,
    parameters:  codec.parameters || {},
    ssrc:        ssrc || null,
  };
}

function escapeFfmpegText(str) {
  if (!str) return 'Participant';
  return str.replace(/[':\t\n\r%<>{}|]/g, ' ').trim().slice(0, 20) || 'Participant';
}

// ─────────────────────────────────────────────────────────────────────────────
// Move completed part from tmp → SSD parts dir (background, non-blocking)
// ─────────────────────────────────────────────────────────────────────────────
async function _movePartToSsd(part) {
  if (!part || !part.inTemp || !part.path) return;
  if (!fs.existsSync(part.path)) { part.inTemp = false; return; }
  const dest = path.join(RECORDINGS_PARTS, path.basename(part.path));
  const srcJson = part.path.replace(/\.(mkv|placeholder)$/, '.json');
  const destJson = dest.replace(/\.(mkv|placeholder)$/, '.json');
  try {
    fs.copyFileSync(part.path, dest);
    try { fs.unlinkSync(part.path); } catch (_) {}
    if (fs.existsSync(srcJson)) {
      try {
        fs.copyFileSync(srcJson, destJson);
        fs.unlinkSync(srcJson);
      } catch (jsonErr) {
        console.warn(`[REC ${part.classId}] ⚠️ Failed to archive JSON: ${jsonErr.message}`);
      }
    }
    part.path   = dest;
    part.inTemp = false;
    console.log(`[REC ${part.classId}] 📦 Part archived to SSD: ${path.basename(dest)} (${(fs.statSync(dest).size/1024).toFixed(1)}KB)`);
  } catch (err) {
    console.warn(`[REC ${part.classId}] ⚠️  SSD archive failed: ${err.message}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Start Recording
// ─────────────────────────────────────────────────────────────────────────────
async function startRecording(classId) {
  const existing = activeSessions.get(String(classId));
  if (existing) {
    info(`[REC ${classId}] ℹ️  Already recording — returning existing session ${existing.recordingId}`);
    return { ok: true, recordingId: existing.recordingId };
  }

  if (!state.getRoom(classId)) throw new Error(`Room not found: ${classId}`);
  if (sessionStarting.has(String(classId))) return { ok: true };

  // Enforce global cap to protect RAM
  if (activeSessions.size >= MAX_LIVE_RECORDINGS) {
    warn(`[REC ${classId}] ⚠️  At MAX_LIVE_RECORDINGS cap (${MAX_LIVE_RECORDINGS}). Refusing to start.`);
    throw new Error(`Server is at maximum recording capacity (${MAX_LIVE_RECORDINGS}). Please try again shortly.`);
  }

  sessionStarting.add(String(classId));
  info(`[REC ${classId}] 🎬 Initializing recording session. Active sessions: ${activeSessions.size}/${MAX_LIVE_RECORDINGS}`);

  try {
    // Fetch scheduled end time for auto-stop safety
    let scheduledEndMs = null;
    let durationMin = null;
    try {
      const r = await pool.query(
        `SELECT scheduled_at, duration FROM live_classes WHERE id = $1`,
        [classId]
      );
      if (r.rows.length > 0) {
        const { scheduled_at, duration } = r.rows[0];
        durationMin = duration;
        if (scheduled_at && duration) {
          scheduledEndMs = new Date(scheduled_at).getTime() + (duration * 60 * 1000);
          info(`[REC ${classId}] 📅 Scheduled: ${scheduled_at.toISOString?.() || scheduled_at}, duration: ${duration} min, auto-stop: ${new Date(scheduledEndMs + 15*60*1000).toISOString()}`);
        }
      }
    } catch (e) { warn(`[REC ${classId}] DB lookup failed: ${e.message}`); }

    const session = {
      classId:            String(classId),
      durationMin,
      plainTransports:    [],
      consumers:          [],
      ffmpegProcess:      null,
      ffmpegStartTime:    0,
      ffmpegPid:          null,
      parts:              [],
      currentProducerIds: 'INITIAL',
      currentLayoutKey:   null,
      recordingId:        null,
      startedAt:          new Date(),
      isStopping:         false,
      lastRestart:        0,
      keyFrameInterval:   null,
      rolloverInterval:   null,
      pendingRestartTimeout: null,
      producerDebounce:   null,
      autoStopTimer:      null,
      scheduledEndMs,
      noDataRetries:      0,
      restartBackoffMs:   3000,
      totalRestarts:      0,
    };
    activeSessions.set(String(classId), session);

    // Create DB row immediately
    try {
      const ins = await pool.query(
        `INSERT INTO class_recordings
           (class_id, file_name, file_path, status, recording_provider, started_at, ended_at)
         VALUES ($1,$2,$3,'recording','mediasoup',NOW(),NULL)
         ON CONFLICT DO NOTHING RETURNING id`,
        [classId, `class-${classId}.mp4`, '(recording in progress)']
      );
      if (ins.rows.length > 0) {
        session.recordingId = ins.rows[0].id;
        info(`[REC ${classId}] 💾 DB row created id=${session.recordingId}`);
      } else {
        const sel = await pool.query(
          `SELECT id FROM class_recordings WHERE class_id=$1 AND status='recording' ORDER BY id DESC LIMIT 1`,
          [classId]
        );
        if (sel.rows.length > 0) session.recordingId = sel.rows[0].id;
      }
    } catch (err) {
      error_(`[REC ${classId}] ❌ DB insert error: ${err.message}`);
    }

    // Wait 2 s for producers to settle
    await new Promise(r => setTimeout(r, 2000));
    await _tryStartFfmpeg(classId);

    // Rollover check every 15 s
    session.rolloverInterval = setInterval(() => _checkPartRollover(classId), 15000);

    // Auto-stop safety: stop recording 15 min after scheduled end
    if (scheduledEndMs) {
      const autoStopAt = scheduledEndMs + (15 * 60 * 1000);
      const delay = autoStopAt - Date.now();
      if (delay > 0) {
        info(`[REC ${classId}] ⏰ Auto-stop scheduled in ${Math.round(delay/60000)} min`);
        session.autoStopTimer = setTimeout(async () => {
          if (activeSessions.has(String(classId))) {
            info(`[REC ${classId}] ⏰ Auto-stop triggered (15 min past scheduled end)`);
            await stopRecording(classId, true).catch(console.error);
          }
        }, delay);
      } else {
        info(`[REC ${classId}] ⏰ Auto-stop not scheduled (class already past scheduled end)`);
      }
    }

    return { ok: true, recordingId: session.recordingId };
  } finally {
    sessionStarting.delete(String(classId));
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Rollover: force new part if current part is > MAX_PART_MS (30 min)
// ─────────────────────────────────────────────────────────────────────────────
function _checkPartRollover(classId) {
  const session = activeSessions.get(String(classId));
  if (!session || session.isStopping) return;
  if (!session.ffmpegProcess || session.ffmpegProcess.exitCode !== null) return;
  const currentPart = session.parts[session.parts.length - 1];
  if (!currentPart) return;
  const age = Date.now() - (currentPart.startedAt || session.ffmpegStartTime);
  if (age >= MAX_PART_MS) {
    info(`[REC ${classId}] 🔄 30-min rollover triggered (part age: ${Math.round(age/1000)}s)`);
    session.currentProducerIds = 'ROLLOVER';
    _tryStartFfmpeg(classId).catch(console.error);
  }
}

function getIdealProducers(classId) {
  const allProd = state.getAllProducersInRoom(classId);
  const peers = state.getPeerList(classId);

  // Filter out paused video producers. 
  // If a video producer stalls or is paused, ffmpeg's hstack/filter_complex can block indefinitely,
  // freezing the recording and causing dropped frames/black screens.
  const screenProducers = allProd.filter(p => p.kind === 'video' && p.appData?.source === 'screen' && !p.isPaused);
  const camProducers = allProd.filter(p => p.kind === 'video' && p.appData?.source !== 'screen' && !p.isPaused);

  // Sort camera producers: prioritize teacher/admin/sub_admin
  camProducers.sort((a, b) => {
    const peerA = peers.find(p => String(p.userId) === String(a.userId));
    const peerB = peers.find(p => String(p.userId) === String(b.userId));
    const aIsTeacher = (peerA?.role === 'teacher' || peerA?.role === 'admin' || peerA?.role === 'sub_admin') ? 1 : 0;
    const bIsTeacher = (peerB?.role === 'teacher' || peerB?.role === 'admin' || peerB?.role === 'sub_admin') ? 1 : 0;
    return bIsTeacher - aIsTeacher;
  });

  let videoProd = [];

  if (screenProducers.length > 0) {
    // Screen share mode: pull screen share video AND up to 3 cameras to show on the side strip
    videoProd = [screenProducers[0], ...camProducers.slice(0, 3)];
  } else {
    // Grid mode: Up to 4 cameras.
    videoProd = camProducers.slice(0, 4);
  }

  // Audio: capture all up to 10. MUST filter out paused audio, 
  // otherwise ffmpeg's amix filter will block indefinitely waiting for samples.
  const audioProd = allProd.filter(p => p.kind === 'audio' && !p.isPaused).slice(0, 10);

  return { videoProd, audioProd, peers };
}

// ─────────────────────────────────────────────────────────────────────────────
// Core: spawn / restart FFmpeg
// ─────────────────────────────────────────────────────────────────────────────
function buildFfmpegFilterComplex(streams, tiles, cameraOffPeers, sdpIdx) {
  const font = findFont();
  let fc = '';
  let vLabel = '';
  let aLabel = '';

  const videoStreams = streams.filter(s => s.kind === 'video');
  const audioStreams = streams.filter(s => s.kind === 'audio');
  const audioCount  = audioStreams.length;

  function drawNameBar(inputLabel, outLabel, name, tileW, tileH) {
    if (!font) {
      return `${inputLabel}copy${outLabel};`;
    }
    const prefix = inputLabel === '' ? ',' : inputLabel;
    const safe = escapeFfmpegText(name);
    return `${prefix}drawtext=fontfile='${font}':text='${safe}':fontcolor=white:fontsize=${Math.max(10, Math.floor(tileH/18))}:box=1:boxcolor=black@0.55:boxborderw=4:x=8:y=H-th-8${outLabel};`;
  }

  function cameraOffTile(inputLabel, outLabel, name, tileW, tileH) {
    if (!font) {
      return `${inputLabel}scale=${tileW}:${tileH}${outLabel};`;
    }
    const safe = escapeFfmpegText(name);
    const fs1 = Math.max(12, Math.floor(tileH / 14));
    const fs2 = Math.max(9,  Math.floor(tileH / 22));
    return `${inputLabel}scale=${tileW}:${tileH},drawtext=fontfile='${font}':text='${safe}':fontcolor=white:fontsize=${fs1}:x=(w-tw)/2:y=(h-th)/2-${Math.floor(tileH/12)},drawtext=fontfile='${font}':text='Camera Off':fontcolor=gray:fontsize=${fs2}:x=(w-tw)/2:y=(h-th)/2+${Math.floor(tileH/10)}${outLabel};`;
  }

  const screenTiles = tiles.filter(t => t.isReal && t.source === 'screen');

  if (tiles.length === 0 || streams.length === 0) {
    fc += `color=c=black:s=854x480:r=${REC_FPS}[vout];`;
    vLabel = '[vout]';

  } else if (screenTiles.length > 0) {
    const screenTile = screenTiles[0];
    const screenIdx = screenTile.sdpVideoIdx;
    const cameraTiles = tiles.filter(t => t.source === 'cam');
    
    if (cameraTiles.length === 0) {
      fc += `[${sdpIdx}:v:${screenIdx}]fps=${REC_FPS},scale=854:480:force_original_aspect_ratio=decrease,setsar=1,pad=854:480:(ow-iw)/2:(oh-ih)/2:black[vout];`;
      vLabel = '[vout]';
    } else {
      fc += `[${sdpIdx}:v:${screenIdx}]fps=${REC_FPS},scale=640:480:force_original_aspect_ratio=decrease,setsar=1,pad=640:480:(ow-iw)/2:(oh-ih)/2:black[scr_scaled];`;
      const cW = 214;
      const cH = 160;
      const tCount = Math.min(cameraTiles.length, 3);
      const paddingCount = 3 - tCount;
      const cameraOffCount = cameraTiles.slice(0, tCount).filter(t => !t.isReal).length;
      const blackTileCount = cameraOffCount + paddingCount;
      if (blackTileCount > 0) {
        if (blackTileCount > 1) {
          fc += `color=c=black:s=${cW}x${cH}:r=${REC_FPS},split=${blackTileCount}`;
          for (let i = 0; i < blackTileCount; i++) fc += `[blk${i}]`;
          fc += ';';
        } else {
          fc += `color=c=black:s=${cW}x${cH}:r=${REC_FPS}[blk0];`;
        }
      }
      
      let blackIndex = 0;
      for (let i = 0; i < 3; i++) {
        if (i < tCount) {
          const t = cameraTiles[i];
          if (t.isReal) {
            fc += `[${sdpIdx}:v:${t.sdpVideoIdx}]fps=${REC_FPS},scale=${cW}:${cH}:force_original_aspect_ratio=decrease,setsar=1,pad=${cW}:${cH}:(ow-iw)/2:(oh-ih)/2:black`;
            fc += drawNameBar('', `[camtile${i}]`, t.name, cW, cH);
          } else {
            fc += cameraOffTile(`[blk${blackIndex++}]`, `[camtile${i}]`, t.name, cW, cH);
          }
        } else {
          fc += `[blk${blackIndex++}]scale=${cW}:${cH}[camtile${i}];`;
        }
      }
      fc += `[camtile0][camtile1][camtile2]vstack=inputs=3[right_stack];`;
      fc += `[scr_scaled][right_stack]hstack=inputs=2[vout];`;
      vLabel = '[vout]';
    }

  } else {
    const tCount = Math.min(tiles.length, 9);
    let totalGridTiles = tCount;
    if (tCount > 2 && tCount <= 4) totalGridTiles = 4;
    else if (tCount > 4) totalGridTiles = 9;

    const cameraOffCount = tiles.slice(0, tCount).filter(t => !t.isReal).length;
    const paddingCount = totalGridTiles - tCount;
    const blackTileCount = cameraOffCount + paddingCount;
    let blackIndex = 0;

    if (blackTileCount > 0) {
      if (blackTileCount > 1) {
        fc += `color=c=black:s=854x480:r=${REC_FPS},split=${blackTileCount}`;
        for (let i = 0; i < blackTileCount; i++) fc += `[blk${i}]`;
        fc += ';';
      } else {
        fc += `color=c=black:s=854x480:r=${REC_FPS}[blk0];`;
      }
    }

    function getBlkInput() {
      return `[blk${blackIndex++}]`;
    }

    function getVideoInput(idx) {
      return `[${sdpIdx}:v:${idx}]`;
    }

    if (totalGridTiles === 1) {
      const t = tiles[0];
      if (t.isReal) {
        fc += `${getVideoInput(t.sdpVideoIdx)}fps=${REC_FPS},scale=854:480:force_original_aspect_ratio=decrease,setsar=1,pad=854:480:(ow-iw)/2:(oh-ih)/2:black`;
        fc += drawNameBar('', '[vout]', t.name, 854, 480);
      } else {
        fc += cameraOffTile(`${getBlkInput()}`, '[vout]', t.name, 854, 480);
      }
      vLabel = '[vout]';

    } else if (totalGridTiles === 2) {
      const [cW, cH] = [427, 480];
      for (let i = 0; i < 2; i++) {
        const t = tiles[i];
        if (t.isReal) {
          fc += `${getVideoInput(t.sdpVideoIdx)}fps=${REC_FPS},scale=${cW}:${cH}:force_original_aspect_ratio=decrease,setsar=1,pad=${cW}:${cH}:(ow-iw)/2:(oh-ih)/2:black`;
          fc += drawNameBar('', `[tile${i}]`, t.name, cW, cH);
        } else {
          fc += cameraOffTile(`${getBlkInput()}`, `[tile${i}]`, t.name, cW, cH);
        }
      }
      fc += `[tile0][tile1]hstack=inputs=2[vout];`;
      vLabel = '[vout]';

    } else if (totalGridTiles === 4) {
      const [cW, cH] = [427, 240];
      for (let i = 0; i < 4; i++) {
        if (i < tCount) {
          const t = tiles[i];
          if (t.isReal) {
            fc += `${getVideoInput(t.sdpVideoIdx)}fps=${REC_FPS},scale=${cW}:${cH}:force_original_aspect_ratio=decrease,setsar=1,pad=${cW}:${cH}:(ow-iw)/2:(oh-ih)/2:black`;
            fc += drawNameBar('', `[tile${i}]`, t.name, cW, cH);
          } else {
            fc += cameraOffTile(`${getBlkInput()}`, `[tile${i}]`, t.name, cW, cH);
          }
        } else {
          fc += `${getBlkInput()}scale=${cW}:${cH}[tile${i}];`;
        }
      }
      fc += `[tile0][tile1]hstack=inputs=2[row0];[tile2][tile3]hstack=inputs=2[row1];[row0][row1]vstack=inputs=2[vout];`;
      vLabel = '[vout]';

    } else {
      const [cW, cH] = [284, 160];
      for (let i = 0; i < 9; i++) {
        if (i < tCount) {
          const t = tiles[i];
          if (t.isReal) {
            fc += `${getVideoInput(t.sdpVideoIdx)}fps=${REC_FPS},scale=${cW}:${cH}:force_original_aspect_ratio=decrease,setsar=1,pad=${cW}:${cH}:(ow-iw)/2:(oh-ih)/2:black`;
            fc += drawNameBar('', `[tile${i}]`, t.name, cW, cH);
          } else {
            fc += cameraOffTile(`${getBlkInput()}`, `[tile${i}]`, t.name, cW, cH);
          }
        } else {
          fc += `${getBlkInput()}scale=${cW}:${cH}[tile${i}];`;
        }
      }
      fc += `[tile0][tile1][tile2]hstack=inputs=3[row0];[tile3][tile4][tile5]hstack=inputs=3[row1];[tile6][tile7][tile8]hstack=inputs=3[row2];[row0][row1][row2]vstack=inputs=3[vout];`;
      vLabel = '[vout]';
    }
  }

  fc += `${vLabel}scale=854:480,setsar=1,setpts=PTS-STARTPTS[vout_final];`;
  vLabel = '[vout_final]';

  if (audioCount > 0) {
    const aMap = [];
    let asi = 0;
    for (const s of streams) {
      if (s.kind === 'audio') {
        aMap.push({ label: `[${sdpIdx}:a:${asi++}]`, isScreen: s.source === 'screenAudio' });
      }
    }
    if (audioCount === 1) {
      fc += `${aMap[0].label}aresample=async=1000:min_hard_comp=0.1,asetpts=PTS-STARTPTS[aout];`;
      aLabel = '[aout]';
    } else {
      const parts = aMap.map((a, i) => {
        const vol = a.isScreen ? '0.7' : '1.0';
        return `${a.label}aresample=async=1000:min_hard_comp=0.1,volume=${vol}[a${i}]`;
      }).join(';');
      const inputs = aMap.map((_, i) => `[a${i}]`).join('');
      fc += `${parts};${inputs}amix=inputs=${audioCount}:duration=longest:dropout_transition=2:normalize=0,asetpts=PTS-STARTPTS[amixout];`;
      aLabel = '[amixout]';
    }
  } else {
    fc += `anullsrc=r=48000:cl=stereo,aresample=async=1000:min_hard_comp=0.1,asetpts=PTS-STARTPTS[aout];`;
    aLabel = '[aout]';
  }

  return { fc, vLabel, aLabel };
}

async function _tryStartFfmpeg(classId) {
  const session = activeSessions.get(String(classId));
  if (!session || session.isStopping) return;

  const now = Date.now();

  if (session.ffmpegProcess && session.ffmpegProcess.exitCode === null) {
    const { videoProd, audioProd } = getIdealProducers(classId);
    const idealVideoIds = videoProd.map(p => p.producerId).sort().join(',');
    const idealAudioIds = audioProd.map(p => p.producerId).sort().join(',');
    const newLayoutKey = `${idealVideoIds}|${idealAudioIds}`;

    if (session.currentLayoutKey === newLayoutKey) {
      return;
    }

    if (session.pendingLayoutKey === newLayoutKey) {
      if (!session.producerDebounce) {
        info(`[REC ${classId}] 🔪 Pausing consumers and killing old FFmpeg PID ${session.ffmpegPid} to apply new layout`);
        for (const c of session.consumers) {
          try { await c.pause(); } catch (_) {}
        }
        session._wasKilledForDebounce = true;
        const oldProc = session.ffmpegProcess;
        try { oldProc.kill('SIGTERM'); } catch (_) {}
        setTimeout(() => {
          try { if (oldProc.exitCode === null) oldProc.kill('SIGKILL'); } catch (_) {}
        }, 2000);
      }
      return;
    } else {
      info(`[REC ${classId}] 🔀 Layout changed: video=${idealVideoIds || '∅'} audio=${idealAudioIds.split(',').filter(Boolean).length} (restarts so far: ${session.totalRestarts})`);
      session.pendingLayoutKey = newLayoutKey;

      if (session.producerDebounce) clearTimeout(session.producerDebounce);
      session.producerDebounce = setTimeout(() => {
        session.producerDebounce = null;
        _tryStartFfmpeg(classId).catch(console.error);
      }, PRODUCER_SETTLE_MS);
      return;
    }
  }

  if (session.pendingRestartTimeout) return;

  const timeSinceLast = now - session.lastRestart;
  if (timeSinceLast < session.restartBackoffMs && session.noDataRetries > 0 && !session._wasKilledForDebounce) {
    const delay = session.restartBackoffMs - timeSinceLast + 100;
    info(`[REC ${classId}] ⏳ Back-off ${Math.round(delay/1000)}s (retry #${session.noDataRetries})`);
    session.pendingRestartTimeout = setTimeout(() => {
      session.pendingRestartTimeout = null;
      _tryStartFfmpeg(classId).catch(console.error);
    }, delay);
    return;
  }

  if (session.noDataRetries >= MAX_NODATARETRIES) {
    error_(`[REC ${classId}] ❌ ${MAX_NODATARETRIES} consecutive failures — stopping recording`);
    try {
      await pool.query(
        `UPDATE class_recordings SET status='failed',ended_at=NOW() WHERE id=$1`,
        [session.recordingId]
      );
    } catch (_) {}
    _cleanupSession(classId);
    return;
  }

  if (session.keyFrameInterval) {
    clearInterval(session.keyFrameInterval);
    session.keyFrameInterval = null;
  }

  session.lastRestart = now;
  session.totalRestarts++;

  const { videoProd, audioProd, peers } = getIdealProducers(classId);

  session.currentProducerIds = [
    ...videoProd.map(p => p.producerId),
    ...audioProd.map(p => p.producerId),
  ].sort().join(',');

  const newLayoutKey = `${videoProd.map(p => p.producerId).sort().join(',')}|${audioProd.map(p => p.producerId).sort().join(',')}`;
  session.currentLayoutKey = newLayoutKey;
  session.pendingLayoutKey = null;
  session._wasKilledForDebounce = false;

  for (const c of session.consumers)      try { c.close(); } catch (_) {}
  for (const t of session.plainTransports) try { t.close(); } catch (_) {}
  session.consumers       = [];
  session.plainTransports = [];

  const streams = [];
  const activeProducers = mediasoupSvc._msProducers;

  for (const prod of videoProd) {
    const msProd = activeProducers.get(prod.producerId);
    if (!msProd || msProd.closed) {
      info(`[REC ${classId}] ⏭️  Skipping dead video producer ${prod.producerId}`);
      continue;
    }
    try {
      const ffmpegRtpPort = await getFreePort();
      const ffmpegRtcpPort = await getFreePort();

      const t = await mediasoupSvc.createPlainTransportForRecorder(classId);
      await t.connect({ ip: '127.0.0.1', port: ffmpegRtpPort, rtcpPort: ffmpegRtcpPort });

      const c = await mediasoupSvc.createConsumerOnPlainTransport(classId, t, prod.producerId);
      session.plainTransports.push(t);
      session.consumers.push(c);

      const source = prod.appData?.source || 'cam';
      info(`[REC ${classId}] 🎥 Video: prod=${prod.producerId.slice(0,8)} rtp=${ffmpegRtpPort} source=${source} codec=${getCodecInfo(c).codecName}`);
      streams.push({
        kind: 'video', rtpPort: ffmpegRtpPort, rtcpPort: ffmpegRtcpPort,
        source,
        userId: prod.userId,
        ...getCodecInfo(c),
      });
    } catch (e) {
      error_(`[REC ${classId}] ❌ Video consumer failed for ${prod.producerId}: ${e.message}`);
    }
  }

  for (const prod of audioProd) {
    const msProd = activeProducers.get(prod.producerId);
    if (!msProd || msProd.closed) {
      info(`[REC ${classId}] ⏭️  Skipping dead audio producer ${prod.producerId}`);
      continue;
    }
    try {
      const ffmpegRtpPort = await getFreePort();
      const ffmpegRtcpPort = await getFreePort();

      const t = await mediasoupSvc.createPlainTransportForRecorder(classId);
      await t.connect({ ip: '127.0.0.1', port: ffmpegRtpPort, rtcpPort: ffmpegRtcpPort });

      const c = await mediasoupSvc.createConsumerOnPlainTransport(classId, t, prod.producerId);
      session.plainTransports.push(t);
      session.consumers.push(c);

      const source = prod.appData?.source || 'mic';
      info(`[REC ${classId}] 🔊 Audio: prod=${prod.producerId.slice(0,8)} rtp=${ffmpegRtpPort} source=${source}`);
      streams.push({
        kind: 'audio', rtpPort: ffmpegRtpPort, rtcpPort: ffmpegRtcpPort,
        source,
        ...getCodecInfo(c),
      });
    } catch (e) {
      error_(`[REC ${classId}] ❌ Audio consumer failed for ${prod.producerId}: ${e.message}`);
    }
  }

  const tiles = [];
  for (let i = 0; i < streams.filter(s => s.kind === 'video').length; i++) {
    const vs   = streams.filter(s => s.kind === 'video')[i];
    const peer = peers.find(p => String(p.userId) === String(vs.userId));
    tiles.push({
      isReal: true,
      source: vs.source,
      name:   peer ? peer.name : 'Participant',
      sdpVideoIdx: i,
    });
  }

  const cameraOffPeers = [];
  for (const peer of peers) {
    if (peer.name === 'Recording Bot') continue;
    const hasVideo = videoProd.some(v => String(v.userId) === String(peer.userId) && v.appData?.source !== 'screen');
    if (!hasVideo) cameraOffPeers.push(peer);
  }

  cameraOffPeers.sort((a, b) => {
    const aMic = a.mediaState?.mic ? 1 : 0;
    const bMic = b.mediaState?.mic ? 1 : 0;
    return bMic - aMic;
  });

  const screenTiles = tiles.filter(t => t.isReal && t.source === 'screen');
  if (screenTiles.length > 0) {
    // Screen share is active. We want to fill the rest of tiles with up to 3 cameras.
    const realCamsCount = tiles.filter(t => t.isReal && t.source === 'cam').length;
    let camsNeeded = 3 - realCamsCount;
    if (camsNeeded > 0) {
      for (const peer of cameraOffPeers) {
        if (camsNeeded <= 0) break;
        tiles.push({ isReal: false, source: 'cam', name: peer.name, sdpVideoIdx: -1 });
        camsNeeded--;
      }
    }
  } else {
    // No screen share, grid layout of up to 4 tiles total.
    const maxTilesAllowed = 4;
    const realCamsCount = tiles.filter(t => t.isReal && t.source === 'cam').length;
    let camsNeeded = maxTilesAllowed - realCamsCount;
    if (camsNeeded > 0) {
      for (const peer of cameraOffPeers) {
        if (camsNeeded <= 0) break;
        tiles.push({ isReal: false, source: 'cam', name: peer.name, sdpVideoIdx: -1 });
        camsNeeded--;
      }
    }
  }

  const partTs   = Date.now();
  const sdpPath  = path.join(RECORDINGS_TMP_DIR, `class${classId}_${partTs}.sdp`);
  const partPath = path.join(RECORDINGS_TMP_DIR, `class${classId}_${partTs}.mkv`);

  let partEntry;

  if (streams.length === 0) {
    info(`[REC ${classId}] ⏸️ No active media streams. Creating silent placeholder part.`);
    partEntry = {
      classId: classId,
      path: partPath.replace('.mkv', '.placeholder'),
      sdp: null,
      startedAt: Date.now(),
      endedAt: Date.now() + 1000,
      inTemp: true,
      hasData: false,
      isPlaceholder: true,
    };
    session.parts.push(partEntry);

    const metaPath = partEntry.path.replace('.placeholder', '.json');
    fs.writeFileSync(metaPath, JSON.stringify({
      classId: String(classId),
      partTs: partTs,
      startedAt: partEntry.startedAt,
      endedAt: partEntry.endedAt,
      isPlaceholder: true,
      streams: [],
      tiles: [],
      cameraOffPeers: [],
    }, null, 2), 'utf8');

    return;
  }

  fs.writeFileSync(sdpPath, buildSdp(streams), 'utf8');

  const ffmpegArgs = [
    '-loglevel',      'warning',
    '-stats',
    '-protocol_whitelist', 'file,pipe,udp,rtp',
    '-thread_queue_size', '256',
    '-threads', '1',
    '-i', sdpPath
  ];

  let videoIdx = 0;
  let audioIdx = 0;
  for (const s of streams) {
    if (s.kind === 'video') {
      ffmpegArgs.push('-map', `0:v:${videoIdx++}`);
    } else if (s.kind === 'audio') {
      ffmpegArgs.push('-map', `0:a:${audioIdx++}`);
    }
  }

  ffmpegArgs.push(
    '-c:v', 'copy',
    '-c:a', 'copy',
    '-flush_packets', '1',
    '-f', 'matroska',
    '-y', partPath
  );

  info(`[REC ${classId}] 🚀 Spawning raw FFmpeg copy | video=${videoIdx} audio=${audioIdx} | restart#${session.totalRestarts}`);

  const ffmpeg = spawn('ffmpeg', ffmpegArgs, {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  session.ffmpegProcess   = ffmpeg;
  session.ffmpegStartTime = Date.now();
  session.ffmpegPid       = ffmpeg.pid;

  setTimeout(async () => {
    if (session.ffmpegProcess !== ffmpeg) return;
    for (const c of session.consumers) {
      try { await c.resume(); } catch (_) {}
    }
  }, 1000);

  partEntry = {
    classId: classId,
    path: partPath,
    sdp: sdpPath,
    startedAt: Date.now(),
    endedAt: null,
    inTemp: true,
    hasData: false,
    isPlaceholder: false,
  };
  session.parts.push(partEntry);

  const metaPath = partPath.replace('.mkv', '.json');
  fs.writeFileSync(metaPath, JSON.stringify({
    classId: String(classId),
    partTs: partTs,
    startedAt: partEntry.startedAt,
    endedAt: null,
    streams: streams,
    tiles: tiles,
    cameraOffPeers: cameraOffPeers,
  }, null, 2), 'utf8');

  let hasReceivedData = false;
  let ffmpegTail = '';

  ffmpeg.on('error', err => error_(`[FFmpeg ${classId}] Spawn error: ${err.message}`));

  ffmpeg.stderr.on('data', d => {
    const msg = d.toString();
    ffmpegTail = (ffmpegTail + msg).slice(-3000);
    if (!hasReceivedData && (msg.includes('frame=') || msg.includes('time=') || msg.includes('packet'))) {
      hasReceivedData = true;
      partEntry.hasData = true;
      session.noDataRetries    = 0;
      session.restartBackoffMs = 3000;
      info(`[FFmpeg ${classId}] ✅ Receiving data (PID ${ffmpeg.pid})`);
    }
    if ((msg.toLowerCase().includes('error') || msg.toLowerCase().includes('fatal')) &&
        !msg.includes('Immediate exit') &&
        !msg.includes('-vsync is deprecated') &&
        !msg.includes('Address in use')) {
      warn(`[FFmpeg ${classId}] ⚠️  ${msg.trim().slice(0, 300)}`);
    }
  });

  ffmpeg.on('close', code => {
    for (const c of session.consumers) {
      try { c.pause().catch(() => {}); } catch (_) {}
    }

    partEntry.endedAt = Date.now();
    const dur = Math.round((partEntry.endedAt - partEntry.startedAt) / 1000);
    let fileSize = 0;
    try { if (fs.existsSync(partEntry.path)) fileSize = fs.statSync(partEntry.path).size; } catch (_) {}

    const reallyHasData = hasReceivedData || fileSize > PART_MIN_SIZE_BYTES;
    info(`[FFmpeg ${classId}] 🛑 Exited code=${code} data=${reallyHasData} (fileSize=${(fileSize/1024).toFixed(1)}KB) dur=${dur}s`);

    if (reallyHasData) {
      try {
        const jsonPath = partEntry.path.replace('.mkv', '.json');
        if (fs.existsSync(jsonPath)) {
          const meta = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
          meta.endedAt = partEntry.endedAt;
          fs.writeFileSync(jsonPath, JSON.stringify(meta, null, 2), 'utf8');
        }
      } catch (e) {
        warn(`[REC ${classId}] Failed to update endedAt in metadata: ${e.message}`);
      }
    }

    if (!reallyHasData && !session.isStopping) {
      error_(`[FFmpeg ${classId}] ❌ No data received. Tail:\n${ffmpegTail.slice(-500)}`);
      session.noDataRetries++;
      session.restartBackoffMs = Math.min(session.restartBackoffMs * 2, 30_000);
    } else if (reallyHasData) {
      session.noDataRetries = 0;
      session.restartBackoffMs = 3000;
    }

    if (session.ffmpegProcess === ffmpeg) session.ffmpegProcess = null;

    if (reallyHasData && partEntry.inTemp && fs.existsSync(partEntry.path)) {
      setImmediate(() => _movePartToSsd(partEntry).catch(console.error));
    } else if (!reallyHasData) {
      try { fs.unlinkSync(partEntry.path); } catch (_) {}
      try { fs.unlinkSync(partEntry.path.replace('.mkv', '.json')); } catch (_) {}
      if (partEntry.sdp) try { fs.unlinkSync(partEntry.sdp); } catch (_) {}
      const pos = session.parts.indexOf(partEntry);
      if (pos !== -1) session.parts.splice(pos, 1);
    }

    if (!session.isStopping && !session.pendingRestartTimeout) {
      const isKillForDebounce = session._wasKilledForDebounce;
      session._wasKilledForDebounce = false;
      const delay = (isKillForDebounce || !reallyHasData) ? 500 : DEFER_RESTART_MS;
      info(`[FFmpeg ${classId}] ⏰ Restart in ${Math.round(delay/1000)}s (killForDebounce=${isKillForDebounce} hasData=${reallyHasData})`);
      session.pendingRestartTimeout = setTimeout(() => {
        session.pendingRestartTimeout = null;
        _tryStartFfmpeg(classId).catch(console.error);
      }, delay);
    }
  });

  try {
    if (session.recordingId) {
      await pool.query(`UPDATE class_recordings SET updated_at=NOW() WHERE id=$1`, [session.recordingId]);
    }
  } catch (e) { error_(`[REC ${classId}] DB error: ${e.message}`); }

  await pool.query(
    `UPDATE mediasoup_rooms SET is_recording=true,recording_path=$1 WHERE room_id=$2`,
    [partPath, `class-${classId}`]
  ).catch(() => {});
  state.setRecording(classId, { recordingId: session.recordingId, filePath: partPath, startedAt: session.startedAt });

  const consumerSnap = [...session.consumers];
  setTimeout(() => {
    if (session.ffmpegProcess !== ffmpeg) return;
    for (const c of consumerSnap) {
      if (c.kind === 'video' && !c.closed) c.requestKeyFrame().catch(() => {});
    }
  }, 1500);
}

// ─────────────────────────────────────────────────────────────────────────────
// Stop Recording
// ─────────────────────────────────────────────────────────────────────────────
async function stopRecording(classId, isAutoStop = false) {
  const session = activeSessions.get(String(classId));
  if (!session || session.isStopping) return { ok: true };

  session.isStopping = true;
  info(`[REC ${classId}] ⏹️  Stopping recording (waiting 3s grace period for final packets)...`);
  await new Promise(r => setTimeout(r, 3000));
  info(`[REC ${classId}] ⏹️  Stopping recording. Parts so far: ${session.parts.length}`);

  if (session.rolloverInterval)      { clearInterval(session.rolloverInterval);     session.rolloverInterval = null; }
  if (session.pendingRestartTimeout) { clearTimeout(session.pendingRestartTimeout); session.pendingRestartTimeout = null; }
  if (session.producerDebounce)      { clearTimeout(session.producerDebounce);      session.producerDebounce = null; }
  if (session.keyFrameInterval)      { clearInterval(session.keyFrameInterval);     session.keyFrameInterval = null; }
  if (session.autoStopTimer)         { clearTimeout(session.autoStopTimer);          session.autoStopTimer = null; }

  for (const c of session.consumers) {
    try { await c.pause(); } catch (_) {}
  }

  if (session.ffmpegProcess && session.ffmpegProcess.exitCode === null) {
    info(`[REC ${classId}] 🛑 Killing FFmpeg PID ${session.ffmpegPid} (SIGTERM)`);
    await new Promise(resolve => {
      session.ffmpegProcess.on('close', resolve);
      session.ffmpegProcess.kill('SIGTERM');
      setTimeout(() => {
        try { session.ffmpegProcess?.kill('SIGKILL'); } catch (_) {}
        resolve();
      }, 5000);
    });
  }

  const recordingId = session.recordingId;
  const parts = [...session.parts];

  // If the last part was a placeholder, set its endedAt now
  const lastPart = parts[parts.length - 1];
  if (lastPart && lastPart.isPlaceholder) {
    lastPart.endedAt = Date.now();
    try {
      const metaPath = lastPart.path.replace('.placeholder', '.json');
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        meta.endedAt = lastPart.endedAt;
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
      }
    } catch (_) {}
  }

  _cleanupSession(classId);

  if (recordingId) {
    try {
      await pool.query(
        `UPDATE class_recordings SET status='queued', ended_at=NOW() WHERE id=$1 AND status IN ('recording')`,
        [recordingId]
      );
      info(`[REC ${classId}] 📊 Status → 'queued' (id=${recordingId})`);
    } catch (e) { error_(`[REC ${classId}] DB status update failed: ${e.message}`); }
  }

  if (isAutoStop) {
    try {
      const mediasoupSvc = require('./mediasoupService');
      mediasoupSvc.closeRoom(classId).catch(console.error);
    } catch (err) {
      error_(`[REC ${classId}] Failed to close room during auto-stop: ${err.message}`);
    }
  }

  return { ok: true };
}

// Manually queue a specific recording by admin or cron
async function processSpecificRecording(recordingId) {
  try {
    const res = await pool.query(
      `SELECT id, class_id FROM class_recordings WHERE id = $1 AND status IN ('queued', 'failed')`,
      [recordingId]
    );

    if (res.rows.length === 0) {
      throw new Error('Recording not found or not in queued/failed state');
    }

    const classId = res.rows[0].class_id;

    // Fetch parts from disk (supports MKV and placeholder files)
    const findParts = (dir) => {
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir)
        .filter(f => f.startsWith(`class${classId}_`) && (f.endsWith('.mkv') || f.endsWith('.placeholder')))
        .map(f => {
          const filePath = path.join(dir, f);
          const stats = fs.statSync(filePath);
          const tsMatch = f.match(/class\d+_(.+)\.(mkv|placeholder)/);
          const startedAt = tsMatch ? parseInt(tsMatch[1], 10) : stats.mtimeMs;
          return {
            path: filePath,
            sdp: filePath.replace(/\.(mkv|placeholder)$/, '.sdp'),
            startedAt,
            inTemp: dir === RECORDINGS_TMP_DIR,
            hasData: stats.size >= 2048 || f.endsWith('.placeholder'),
            isPlaceholder: f.endsWith('.placeholder'),
          };
        });
    };

    const tmpParts = findParts(RECORDINGS_TMP_DIR);
    const ssdParts = findParts(RECORDINGS_PARTS);
    const allParts = [...tmpParts, ...ssdParts].sort((a, b) => a.startedAt - b.startedAt);

    if (allParts.length > 0) {
      await pool.query(
        `UPDATE class_recordings SET status='processing' WHERE id=$1`,
        [recordingId]
      );
      await _mergeParts(classId, recordingId, allParts);
      return { message: 'Recording processing completed' };
    } else {
      await pool.query(
        `UPDATE class_recordings SET status='failed', ended_at=NOW() WHERE id=$1`,
        [recordingId]
      ).catch(() => {});
      throw new Error('No parts found on disk for this recording');
    }
  } catch (error) {
    throw error;
  }
}

// Process all queued recordings (used by midnight cron)
async function processAllQueuedRecordings() {
  info('🔄 Processing all queued recordings...');
  try {
    const res = await pool.query(
      `SELECT id FROM class_recordings WHERE status = 'queued' ORDER BY id ASC`
    );
    for (const row of res.rows) {
      try {
        info(`[PROCESS QUEUE] Starting sequential processing of recording ${row.id}...`);
        await processSpecificRecording(row.id);
        info(`[PROCESS QUEUE] Finished processing recording ${row.id}.`);
      } catch (e) {
        warn(`[PROCESS QUEUE] Failed to process recording ${row.id}: ${e.message}`);
      }
    }
  } catch (err) {
    error_(`❌ Error processing queued recordings: ${err.message}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Merge parts into final MP4 (background, low priority)
// ─────────────────────────────────────────────────────────────────────────────
async function _mergeParts(classId, recordingId, parts) {
  if (!recordingId) {
    warn(`[REC ${classId}] No DB row, skip merge`);
    return;
  }

  const validParts = (parts || []).filter(p => {
    if (!p.path || !fs.existsSync(p.path)) return false;
    const size = fs.statSync(p.path).size;
    if (p.isPlaceholder) return true;
    if (size < 2048) {
      warn(`[REC ${classId}] Discarding tiny part (${size} bytes): ${path.basename(p.path)}`);
      return false;
    }
    return true;
  });

  if (validParts.length === 0) {
    warn(`[REC ${classId}] No valid parts — generating a placeholder silent recording so the file is not lost.`);
    const placeholderPath = path.join(RECORDINGS_DIR, `class${classId}_placeholder_${Date.now()}.mp4`);
    await new Promise((resolve) => {
      exec(
        `ffmpeg -y -f lavfi -i "color=c=black:s=854x480:r=${REC_FPS},format=yuv420p" ` +
        `-f lavfi -i "anullsrc=r=48000:cl=stereo" ` +
        `-t 5 -c:v libx264 -preset ultrafast -crf 28 -pix_fmt yuv420p ` +
        `-c:a aac -b:a 96k -ar 48000 -ac 2 -movflags +faststart "${placeholderPath}"`,
        { maxBuffer: 50 * 1024 * 1024, timeout: 120000 },
        (err) => {
          if (err) warn(`[REC ${classId}] Placeholder creation failed: ${err.message}`);
          resolve();
        }
      );
    });

    if (fs.existsSync(placeholderPath)) {
      const fileSize = fs.statSync(placeholderPath).size;
      const duration = 5;
      await pool.query(
        `UPDATE class_recordings SET status='completed', file_path=$1, file_name=$2, file_size=$3, duration=$4, ended_at=NOW() WHERE id=$5`,
        [placeholderPath, path.basename(placeholderPath), fileSize, duration, recordingId]
      );
    } else {
      await pool.query(`UPDATE class_recordings SET status='failed',ended_at=NOW() WHERE id=$1`, [recordingId]).catch(() => {});
    }
    return;
  }

  info(`[REC ${classId}] 🔗 Processing and merging ${validParts.length} part(s)`);

  const processedParts = [];
  const finalPath = path.join(RECORDINGS_DIR, `class${classId}_final_${Date.now()}.mp4`);

  try {
    for (const part of validParts) {
      const isPlaceholder = part.isPlaceholder || part.path.endsWith('.placeholder');
      const processedTsPath = part.path.replace(/\.(mkv|placeholder)$/, '_processed.ts');
      const metaPath = part.path.replace(/\.(mkv|placeholder)$/, '.json');

      if (isPlaceholder) {
        let durSec = 5;
        try {
          if (fs.existsSync(metaPath)) {
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
            if (meta.endedAt && meta.startedAt) {
              durSec = Math.max(1, Math.round((meta.endedAt - meta.startedAt) / 1000));
            }
          }
        } catch (_) {}

        info(`[REC ${classId}] Transcoding silent placeholder part: ${durSec}s`);
        const cmd = `ffmpeg -y -f lavfi -i "color=c=black:s=854x480:r=${REC_FPS},format=yuv420p" -f lavfi -i "anullsrc=r=48000:cl=stereo" -t ${durSec} -c:v libx264 -preset ultrafast -crf 28 -pix_fmt yuv420p -c:a aac -b:a 96k -ar 48000 -ac 2 -f mpegts '${processedTsPath}'`;
        await new Promise(resolve => exec(cmd, { timeout: 180000 }, resolve));
        if (fs.existsSync(processedTsPath)) {
          processedParts.push({ path: processedTsPath });
        }
        continue;
      }

      // Probe stream presence in the actual recorded MKV file using ffprobe
      let hasVideoInFile = false;
      let hasAudioInFile = false;
      try {
        const probe = execSync(
          `ffprobe -v quiet -show_streams -print_format json "${part.path}"`,
          { encoding: 'utf8', timeout: 15000 }
        );
        const fileStreams = JSON.parse(probe).streams || [];
        hasVideoInFile = fileStreams.some(s => s.codec_type === 'video');
        hasAudioInFile = fileStreams.some(s => s.codec_type === 'audio');
      } catch (err) {
        warn(`[REC ${classId}] ffprobe failed for ${path.basename(part.path)}: ${err.message}`);
      }

      let hasTranscoded = false;
      let partDuration = 30; // fallback duration in seconds
      
      let meta = null;
      if (fs.existsSync(metaPath)) {
        try {
          meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          if (meta.endedAt && meta.startedAt) {
            partDuration = Math.max(1, (meta.endedAt - meta.startedAt) / 1000);
          }
        } catch (_) {}
      }

      if (meta && meta.streams && meta.streams.length > 0) {
        try {
          // Align metadata list to actual stream presence in the file to prevent ffmpeg filter errors
          let finalStreams = meta.streams || [];
          let finalTiles = meta.tiles || [];
          
          if (!hasVideoInFile) {
            finalStreams = finalStreams.filter(s => s.kind !== 'video');
            finalTiles = finalTiles.map(t => t.isReal ? { ...t, isReal: false, sdpVideoIdx: -1 } : t);
          }
          if (!hasAudioInFile) {
            finalStreams = finalStreams.filter(s => s.kind !== 'audio');
          }

          const { fc, vLabel, aLabel } = buildFfmpegFilterComplex(finalStreams, finalTiles, meta.cameraOffPeers || [], 0);
          info(`[REC ${classId}] Transcoding raw MKV part ${path.basename(part.path)} with layout (${Math.round(partDuration)}s) | videoStream=${hasVideoInFile} audioStream=${hasAudioInFile}`);
          
          let inputArgs = `-i '${part.path}'`;
          if (!hasAudioInFile) {
            inputArgs = `-i '${part.path}' -f lavfi -i "anullsrc=r=48000:cl=stereo"`;
          }

          const cmd = `ffmpeg -y -loglevel warning -stats ${inputArgs} -filter_complex "${fc}" -map "${vLabel}" -c:v libx264 -preset ultrafast -crf 28 -pix_fmt yuv420p -map "${aLabel}" -c:a aac -b:a 96k -ar 48000 -ac 2 -t ${partDuration} -f mpegts '${processedTsPath}'`;
          
          await new Promise((resolve, reject) => {
            exec(cmd, { maxBuffer: 50 * 1024 * 1024, timeout: 1800000 }, (err) => {
              if (err) reject(err);
              else resolve();
            });
          });
          if (fs.existsSync(processedTsPath) && fs.statSync(processedTsPath).size > 1024) {
            processedParts.push({ path: processedTsPath });
            hasTranscoded = true;
          }
        } catch (e) {
          warn(`[REC ${classId}] Layout transcode failed for ${path.basename(part.path)}: ${e.message}`);
        }
      }

      if (!hasTranscoded) {
        info(`[REC ${classId}] Direct fallback transcode for ${path.basename(part.path)} (${Math.round(partDuration)}s) | videoStream=${hasVideoInFile} audioStream=${hasAudioInFile}`);
        let fallbackCmd;
        if (hasVideoInFile && hasAudioInFile) {
          fallbackCmd = `ffmpeg -y -i '${part.path}' -vf "setpts=PTS-STARTPTS" -af "aresample=async=1000:min_hard_comp=0.1,asetpts=PTS-STARTPTS" -r ${REC_FPS} -c:v libx264 -preset ultrafast -crf 28 -pix_fmt yuv420p -c:a aac -b:a 96k -ar 48000 -ac 2 -t ${partDuration} -f mpegts '${processedTsPath}'`;
        } else if (hasAudioInFile) {
          fallbackCmd = `ffmpeg -y -f lavfi -i "color=c=black:s=854x480:r=${REC_FPS},format=yuv420p" -i '${part.path}' -map 0:v:0 -map 1:a:0 -vf "setpts=PTS-STARTPTS" -af "aresample=async=1000:min_hard_comp=0.1,asetpts=PTS-STARTPTS" -c:v libx264 -preset ultrafast -crf 28 -pix_fmt yuv420p -c:a aac -b:a 96k -ar 48000 -ac 2 -t ${partDuration} -f mpegts '${processedTsPath}'`;
        } else if (hasVideoInFile) {
          fallbackCmd = `ffmpeg -y -i '${part.path}' -f lavfi -i "anullsrc=r=48000:cl=stereo" -map 0:v:0 -map 1:a:0 -vf "setpts=PTS-STARTPTS" -af "aresample=async=1000:min_hard_comp=0.1,asetpts=PTS-STARTPTS" -c:v libx264 -preset ultrafast -crf 28 -pix_fmt yuv420p -c:a aac -b:a 96k -ar 48000 -ac 2 -t ${partDuration} -f mpegts '${processedTsPath}'`;
        } else {
          fallbackCmd = `ffmpeg -y -f lavfi -i "color=c=black:s=854x480:r=${REC_FPS},format=yuv420p" -f lavfi -i "anullsrc=r=48000:cl=stereo" -t ${partDuration} -c:v libx264 -preset ultrafast -crf 28 -pix_fmt yuv420p -c:a aac -b:a 96k -ar 48000 -ac 2 -f mpegts '${processedTsPath}'`;
        }
        await new Promise(resolve => exec(fallbackCmd, { timeout: 600000 }, resolve));
        if (fs.existsSync(processedTsPath)) {
          processedParts.push({ path: processedTsPath });
        }
      }
    }

    if (processedParts.length === 0) {
      throw new Error('All part transcodes failed');
    }

    await new Promise((resolve, reject) => {
      let mergeCmd;
      let listPath = null;

      if (processedParts.length === 1) {
        mergeCmd = `ffmpeg -y -i '${processedParts[0].path}' -c copy -movflags +faststart '${finalPath}'`;
      } else {
        listPath = path.join(RECORDINGS_TMP_DIR, `list_${Date.now()}.txt`);
        const listContent = processedParts.map(p => `file '${p.path}'`).join('\n');
        fs.writeFileSync(listPath, listContent, 'utf8');
        mergeCmd = `ffmpeg -y -f concat -safe 0 -i '${listPath}' -c copy -movflags +faststart '${finalPath}'`;
      }

      info(`[REC ${classId}] Concat cmd: ${mergeCmd}`);
      exec(mergeCmd, { maxBuffer: 50 * 1024 * 1024, timeout: 360000 }, (err) => {
        try { if (listPath) fs.unlinkSync(listPath); } catch (_) {}
        if (err) reject(err);
        else resolve();
      });
    });

    if (!fs.existsSync(finalPath)) {
      throw new Error('Merge produced missing file');
    }

    const fileSize = fs.statSync(finalPath).size;
    let duration = 0;

    try {
      const dbRes = await pool.query(
        `SELECT started_at, ended_at FROM class_recordings WHERE id = $1`,
        [recordingId]
      );
      if (dbRes.rows.length > 0 && dbRes.rows[0].started_at && dbRes.rows[0].ended_at) {
        const start = new Date(dbRes.rows[0].started_at).getTime();
        const end = new Date(dbRes.rows[0].ended_at).getTime();
        duration = Math.round((end - start) / 1000);
      }
    } catch (_) {}

    let finalDur = 0;
    try {
      await new Promise(res => {
        exec(`ffprobe -v quiet -show_format -print_format json "${finalPath}"`, (err, stdout) => {
          if (!err && stdout) {
            try { finalDur = Math.round(parseFloat(JSON.parse(stdout).format?.duration) || 0); } catch (_) {}
          }
          res();
        });
      });
    } catch (_) {}

    const dbDuration = duration;
    const margin = Math.max(600, dbDuration * 0.2);
    if (finalDur > 0 && Math.abs(finalDur - dbDuration) < margin) {
      duration = finalDur;
    } else {
      warn(`[REC ${classId}] ⚠️ Discarding glitched ffprobe duration (${finalDur}s) in favor of DB elapsed duration (${dbDuration}s)`);
      duration = dbDuration;

      const fixedPath = finalPath.replace('.mp4', '_fixed.mp4');
      info(`[REC ${classId}] 🛠️ Truncating glitched video to ${dbDuration}s...`);
      try {
        await new Promise((res, rej) => {
          exec(`ffmpeg -y -i "${finalPath}" -t ${dbDuration} -c copy "${fixedPath}"`, (err) => {
            if (err) rej(err);
            else res();
          });
        });
        if (fs.existsSync(fixedPath) && fs.statSync(fixedPath).size > 1024) {
          fs.unlinkSync(finalPath);
          fs.renameSync(fixedPath, finalPath);
          info(`[REC ${classId}] 🛠️ Video successfully truncated to ${dbDuration}s.`);
        }
      } catch (err) {
        warn(`[REC ${classId}] ⚠️ Failed to truncate glitched video: ${err.message}`);
        try { if (fs.existsSync(fixedPath)) fs.unlinkSync(fixedPath); } catch (_) {}
      }
    }

    await pool.query(
      `UPDATE class_recordings SET status='completed', file_path=$1, file_name=$2, file_size=$3, duration=$4, ended_at=NOW() WHERE id=$5`,
      [finalPath, path.basename(finalPath), fileSize, duration, recordingId]
    );
    info(`[REC ${classId}] ✅ Merge complete: ${Math.floor(duration/60)}m${duration%60}s | ${(fileSize/1024/1024).toFixed(2)}MB`);

  } catch (err) {
    error_(`[REC ${classId}] ❌ Merge failed: ${err.message}`);
    await pool.query(`UPDATE class_recordings SET status='failed',ended_at=NOW() WHERE id=$1`, [recordingId]).catch(() => {});
  } finally {
    for (const p of validParts) {
      try { if (fs.existsSync(p.path)) fs.unlinkSync(p.path); } catch (_) {}
      try {
        const jsonPath = p.path.replace(/\.(mkv|placeholder)$/, '.json');
        if (fs.existsSync(jsonPath)) fs.unlinkSync(jsonPath);
      } catch (_) {}
      try { if (p.sdp && fs.existsSync(p.sdp)) fs.unlinkSync(p.sdp); } catch (_) {}
    }
    for (const p of processedParts) {
      try { if (fs.existsSync(p.path)) fs.unlinkSync(p.path); } catch (_) {}
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Cleanup
// ─────────────────────────────────────────────────────────────────────────────
function _cleanupSession(classId) {
  const session = activeSessions.get(String(classId));
  if (!session) return;
  if (session.keyFrameInterval)      clearInterval(session.keyFrameInterval);
  if (session.rolloverInterval)      clearInterval(session.rolloverInterval);
  if (session.pendingRestartTimeout) clearTimeout(session.pendingRestartTimeout);
  if (session.producerDebounce)      clearTimeout(session.producerDebounce);
  if (session.autoStopTimer)         clearTimeout(session.autoStopTimer);
  for (const c of session.consumers)      try { c.close(); } catch (_) {}
  for (const t of session.plainTransports) try { t.close(); } catch (_) {}
  activeSessions.delete(String(classId));
  state.clearRecording(classId);
  pool.query(
    `UPDATE mediasoup_rooms SET is_recording=false WHERE room_id=$1`,
    [`class-${classId}`]
  ).catch(() => {});
}


/**
 * Startup recovery: finds any recording records in DB that were left in
 * 'recording' or 'processing' status (due to server crash/restart) and
 * merges any matching part files that exist on disk, or marks them failed.
 */
async function recoverInterruptedRecordings() {
  info('🔄 Checking for interrupted recording sessions to recover...');
  try {
    const res = await pool.query(
      `SELECT id, class_id FROM class_recordings
       WHERE status IN ('recording', 'processing')`
    );

    if (res.rows.length === 0) {
      info('✅ No interrupted recording sessions found.');
      return;
    }

    info(`[RECOVERY] Found ${res.rows.length} interrupted recording record(s).`);

    for (const row of res.rows) {
      const recordingId = row.id;
      const classId = row.class_id;

      const isActive = activeSessions.has(String(classId));
      if (isActive) {
        info(`[RECOVERY] Class-${classId} is currently recording actively. Skipping.`);
        continue;
      }

      // Fetch parts from disk (supports MKV and placeholder files)
      const findParts = (dir) => {
        if (!fs.existsSync(dir)) return [];
        return fs.readdirSync(dir)
          .filter(f => f.startsWith(`class${classId}_`) && (f.endsWith('.mkv') || f.endsWith('.placeholder')))
          .map(f => {
            const filePath = path.join(dir, f);
            const stats = fs.statSync(filePath);
            const tsMatch = f.match(/class\d+_(.+)\.(mkv|placeholder)/);
            const startedAt = tsMatch ? parseInt(tsMatch[1], 10) : stats.mtimeMs;
            return {
              path: filePath,
              sdp: filePath.replace(/\.(mkv|placeholder)$/, '.sdp'),
              startedAt,
              inTemp: dir === RECORDINGS_TMP_DIR,
              hasData: stats.size >= 2048 || f.endsWith('.placeholder'),
              isPlaceholder: f.endsWith('.placeholder'),
            };
          });
      };

      const tmpParts = findParts(RECORDINGS_TMP_DIR);
      const ssdParts = findParts(RECORDINGS_PARTS);
      const allParts = [...tmpParts, ...ssdParts].sort((a, b) => a.startedAt - b.startedAt);

      if (allParts.length > 0) {
        info(`[RECOVERY] Found ${allParts.length} parts for class-${classId}. Setting status to queued.`);
        await pool.query(
          `UPDATE class_recordings SET status='queued', ended_at=NOW() WHERE id=$1`,
          [recordingId]
        ).catch(() => {});
      } else {
        warn(`[RECOVERY] No parts found for class-${classId}. Marking failed.`);
        await pool.query(
          `UPDATE class_recordings SET status='failed', ended_at=NOW() WHERE id=$1`,
          [recordingId]
        ).catch(() => {});
      }
    }
  } catch (err) {
    error_(`❌ Recording recovery failed: ${err.message}`);
  }
}

module.exports = {
  startRecording,
  stopRecording,
  isRecording:           (classId) => activeSessions.has(String(classId)),
  getActiveSession:      (classId) => activeSessions.get(String(classId)) || null,
  getRecordingId:        (classId) => activeSessions.get(String(classId))?.recordingId || null,
  getRecordingStartedAt: (classId) => activeSessions.get(String(classId))?.startedAt?.getTime() || null,
  _tryStartFfmpeg,
  recoverInterruptedRecordings,
  processSpecificRecording,
  processAllQueuedRecordings,
};
