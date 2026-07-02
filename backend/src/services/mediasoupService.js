/**
 * mediasoupService.js — Worker pool, Router factory, Transport/Producer/Consumer management.
 *
 * Public API (all async):
 *   init()
 *   createRoom(classId, batchId)
 *   closeRoom(classId)
 *   getRouterRtpCapabilities(classId)
 *   createWebRtcTransport(classId, userId, direction)
 *   connectTransport(transportId, dtlsParameters)
 *   produce(classId, userId, transportId, kind, rtpParameters, appData)
 *   consume(classId, userId, transportId, producerId, rtpCapabilities)
 *   pauseProducer / resumeProducer / closeProducer
 *   pauseConsumer / resumeConsumer / setPreferredLayers
 *   getActiveSpeakerObserver(classId)
 *   createPlainTransportForRecorder(classId, producerId)
 *   sweepOrphanedRooms()
 */

// Handle missing mediasoup gracefully for Railway deployment
let mediasoup;
let mediasoupAvailable = false;

try {
  mediasoup = require('mediasoup');
  mediasoupAvailable = true;
  console.log('✅ MediaSoup module loaded successfully');
} catch (error) {
  console.warn('⚠️  MediaSoup not available - video conferencing disabled');
  console.warn('   This is expected on Railway deployment');
  // Export stub functions
  module.exports = {
    init: async () => { console.warn('MediaSoup not available'); },
    createRoom: async () => { throw new Error('Video conferencing not available'); },
    closeRoom: async () => {},
    getRouterRtpCapabilities: async () => { throw new Error('Video conferencing not available'); },
    createWebRtcTransport: async () => { throw new Error('Video conferencing not available'); },
    connectTransport: async () => { throw new Error('Video conferencing not available'); },
    produce: async () => { throw new Error('Video conferencing not available'); },
    consume: async () => { throw new Error('Video conferencing not available'); },
    pauseProducer: async () => {},
    resumeProducer: async () => {},
    closeProducer: async () => {},
    pauseConsumer: async () => {},
    resumeConsumer: async () => {},
    setPreferredLayers: async () => {},
    getActiveSpeakerObserver: async () => null,
    createPlainTransportForRecorder: async () => { throw new Error('Recording not available'); },
    sweepOrphanedRooms: async () => {},
  };
  return;
}

const config = require('../config/mediasoup.config');
const state = require('./meetingState');
const pool = require('../config/database');

// ── Worker pool ───────────────────────────────────────────────────────────────

let workers = [];         // mediasoup Worker instances
let workerIndex = 0;      // round-robin cursor
const workerRouterCount = new Map(); // workerId → router count (load tracking)

// Map: routerId → mediasoup Router instance
const routers = new Map();

// Map: transportId → mediasoup Transport instance
const msTransports = new Map();

// Map: producerId → mediasoup Producer instance
const msProducers = new Map();

// Map: consumerId → mediasoup Consumer instance
const msConsumers = new Map();

// Map: classId → AudioLevelObserver instance
const audioObservers = new Map();

// ─────────────────────────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────────────────────────

async function init() {
  // Validate required MEDIASOUP_ANNOUNCED_IP
  const announcedIp = process.env.MEDIASOUP_ANNOUNCED_IP;
  if (!announcedIp) {
    console.warn('⚠️  WARNING: MEDIASOUP_ANNOUNCED_IP is not set.');
    console.warn('   Video conferencing will NOT work behind Docker NAT without it.');
    console.warn('   Set MEDIASOUP_ANNOUNCED_IP=<your-public-vps-ip> in .env');
    // Don't exit — allow server to start, meetings will fail gracefully
  } else {
    console.log(`✅ mediasoup announced IP: ${announcedIp}`);
  }

  const { count, rtcMinPort, rtcMaxPort, logLevel, logTags } = config.worker;
  console.log(`🚀 Starting ${count} mediasoup worker(s) (ports ${rtcMinPort}–${rtcMaxPort})...`);

  for (let i = 0; i < count; i++) {
    const worker = await mediasoup.createWorker({
      rtcMinPort,
      rtcMaxPort,
      logLevel,
      logTags,
    });

    worker.on('died', (error) => {
      console.error(`❌ mediasoup worker #${i} (pid ${worker.pid}) died:`, error);
      console.error('   This is fatal — Docker/supervisor will restart the process.');
      process.exit(1);
    });

    workers.push(worker);
    workerRouterCount.set(worker.pid, 0);
    console.log(`  ✓ Worker #${i} pid=${worker.pid}`);
  }

  console.log(`✅ mediasoup ready — ${count} worker(s), UDP+TCP ${rtcMinPort}–${rtcMaxPort}`);

  // Mark stale recording rows as interrupted (crash safety)
  await markStaleRecordingsInterrupted();
}

async function markStaleRecordingsInterrupted() {
  try {
    const result = await pool.query(
      `UPDATE class_recordings
       SET status = 'interrupted', updated_at = NOW()
       WHERE status = 'recording' AND recording_provider = 'mediasoup'
       RETURNING id`
    );
    if (result.rows.length > 0) {
      console.log(`⚠️  Marked ${result.rows.length} stale mediasoup recording(s) as interrupted`);
    }
  } catch (err) {
    console.warn('⚠️  Could not mark stale recordings (non-fatal):', err.message);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Worker selection
// ─────────────────────────────────────────────────────────────────────────────

function getLeastLoadedWorker() {
  // Pick the worker with the fewest routers
  let minCount = Infinity;
  let selected = workers[0];
  for (const worker of workers) {
    const count = workerRouterCount.get(worker.pid) || 0;
    if (count < minCount) {
      minCount = count;
      selected = worker;
    }
  }
  return selected;
}

// ─────────────────────────────────────────────────────────────────────────────
// Room / Router management
// ─────────────────────────────────────────────────────────────────────────────

async function createRoom(classId, batchId) {
  if (state.hasRoom(classId)) {
    // Idempotent — already exists
    return state.getRoom(classId);
  }

  const worker = getLeastLoadedWorker();
  const router = await worker.createRouter({ mediaCodecs: config.router.mediaCodecs });

  routers.set(router.id, router);
  workerRouterCount.set(worker.pid, (workerRouterCount.get(worker.pid) || 0) + 1);

  // Create AudioLevelObserver for active-speaker detection
  const observer = await router.createAudioLevelObserver({
    maxEntries: config.audioLevelObserver.maxEntries,
    threshold: config.audioLevelObserver.threshold,
    interval: config.audioLevelObserver.interval,
  });
  audioObservers.set(String(classId), observer);

  const room = state.createRoom(classId, batchId, router.id, worker.pid, worker.pid);

  // Insert into DB
  try {
    await pool.query(
      `INSERT INTO mediasoup_rooms (room_id, live_class_id, batch_id, router_id, worker_pid, participant_count)
       VALUES ($1, $2, $3, $4, $5, 0)
       ON CONFLICT (room_id) DO UPDATE SET router_id=$4, worker_pid=$5, closed_at=NULL`,
      [`class-${classId}`, classId, batchId, router.id, worker.pid]
    );
    await pool.query(
      `UPDATE live_classes SET mediasoup_room_id=$1, mediasoup_router_id=$2 WHERE id=$3`,
      [`class-${classId}`, router.id, classId]
    );
  } catch (err) {
    console.warn('⚠️  mediasoup_rooms DB insert failed (non-fatal):', err.message);
  }

  console.log(`🎯 Room created: class-${classId} on worker ${worker.pid}, router ${router.id}`);
  return room;
}

async function closeRoom(classId) {
  const room = state.getRoom(classId);
  if (!room) return;

  // Check if recording is active and we are before scheduled end time + 15 minutes grace period.
  // If so, we do NOT want to close the room or stop the recording (keep it open for reconnection).
  const recordingService = require('./recordingService');
  if (recordingService.isRecording(classId)) {
    const session = recordingService.getActiveSession(classId);
    if (session && session.scheduledEndMs) {
      const autoStopAt = session.scheduledEndMs + (15 * 60 * 1000);
      if (Date.now() < autoStopAt) {
        console.log(`[MEDIASOUP] closeRoom for class-${classId} ignored: class is active and within scheduled time + 15m grace.`);
        return;
      }
    }
  }

  const router = routers.get(room.routerId);
  if (router && !router.closed) {
    router.close();
  }
  routers.delete(room.routerId);
  workerRouterCount.set(room.workerId, Math.max(0, (workerRouterCount.get(room.workerId) || 1) - 1));

  const observer = audioObservers.get(String(classId));
  if (observer && !observer.closed) observer.close();
  audioObservers.delete(String(classId));

  // CRITICAL: Stop FFmpeg recording if active
  try {
    await recordingService.stopRecording(classId);
    console.log(`✅ FFmpeg recording stopped for class-${classId}`);
  } catch (err) {
    console.error(`[RECORDING] Stop failed during room close:`, err.message);
  }

  state.deleteRoom(classId);

  // Update DB
  try {
    await pool.query(
      `UPDATE mediasoup_rooms SET closed_at=NOW() WHERE room_id=$1`,
      [`class-${classId}`]
    );
  } catch (err) {
    console.warn('⚠️  mediasoup_rooms close update failed:', err.message);
  }

  console.log(`🗑️  Room closed: class-${classId}`);
}

function getRouterRtpCapabilities(classId) {
  const room = state.getRoom(classId);
  if (!room) throw new Error(`Room not found: ${classId}`);
  const router = routers.get(room.routerId);
  if (!router) throw new Error(`Router not found for class: ${classId}`);
  return router.rtpCapabilities;
}

// ─────────────────────────────────────────────────────────────────────────────
// WebRTC Transport
// ─────────────────────────────────────────────────────────────────────────────

async function createWebRtcTransport(classId, userId, direction) {
  const room = state.getRoom(classId);
  if (!room) throw new Error(`Room not found: ${classId}`);
  const router = routers.get(room.routerId);
  if (!router) throw new Error(`Router not found for class: ${classId}`);

  const peer = state.getPeer(classId, userId);

  // Role-based initial bitrate
  const isTeacher = peer && (peer.role === 'teacher' || peer.role === 'admin' || peer.role === 'sub_admin');
  const initialBitrate = isTeacher ? 1_500_000 : 500_000;

  const transport = await router.createWebRtcTransport({
    ...config.webRtcTransport,
    initialAvailableOutgoingBitrate: initialBitrate,
    minimumAvailableOutgoingBitrate: 600000,
  });

  // Enforce max incoming bitrate
  try {
    await transport.setMaxIncomingBitrate(config.webRtcTransport.maxIncomingBitrate);
  } catch (e) { /* mediasoup version may not support this — non-fatal */ }

  msTransports.set(transport.id, transport);
  state.registerTransport(transport.id, classId, userId, direction);

  transport.on('close', () => {
    msTransports.delete(transport.id);
  });

  transport.on('dtlsstatechange', (dtlsState) => {
    if (dtlsState === 'failed' || dtlsState === 'closed') {
      console.warn(`⚠️  Transport ${transport.id} DTLS state: ${dtlsState}`);
    }
  });

  transport.on('routerclose', () => {
    transport.close();
    msTransports.delete(transport.id);
  });

  // Build iceServers for client
  const iceServers = [];
  if (config.turn.enabled && config.turn.urls.length > 0) {
    iceServers.push({
      urls: config.turn.urls,
      username: config.turn.username,
      credential: config.turn.credential,
    });
  }
  iceServers.push({ urls: 'stun:stun.l.google.com:19302' });

  return {
    id: transport.id,
    iceParameters: transport.iceParameters,
    iceCandidates: transport.iceCandidates,
    dtlsParameters: transport.dtlsParameters,
    iceServers,
  };
}

async function connectTransport(transportId, dtlsParameters) {
  const transport = msTransports.get(transportId);
  if (!transport) throw new Error(`Transport not found: ${transportId}`);
  await transport.connect({ dtlsParameters });
  return { ok: true };
}

async function closeTransport(transportId) {
  const transport = msTransports.get(transportId);
  if (transport && !transport.closed) {
    try {
      transport.close();
    } catch (e) {
      console.warn(`Error closing transport ${transportId}:`, e.message);
    }
  }
  msTransports.delete(transportId);
  return { ok: true };
}


// ─────────────────────────────────────────────────────────────────────────────
// Producer
// ─────────────────────────────────────────────────────────────────────────────

async function produce(classId, userId, transportId, kind, rtpParameters, appData) {
  const transport = msTransports.get(transportId);
  if (!transport) throw new Error(`Transport not found: ${transportId}`);

  // Cap producers per peer: 1 cam + 1 mic + 1 screen
  const existingProducers = state.getProducersByUser(classId, userId);
  const source = appData?.source;
  const existingOfSameSource = existingProducers.filter(p => p.appData?.source === source);
  const closedProducerIds = [];
  if (existingOfSameSource.length > 0) {
    // Close old producer of same source before creating new one (handles re-publish)
    for (const old of existingOfSameSource) {
      await closeProducer(old.producerId);
      closedProducerIds.push(old.producerId);
    }
  }

  const producer = await transport.produce({ kind, rtpParameters, appData });
  msProducers.set(producer.id, producer);
  state.registerProducer(producer.id, classId, userId, kind, appData);

  // Connect to AudioLevelObserver for audio producers
  if (kind === 'audio') {
    const observer = audioObservers.get(String(classId));
    if (observer && !observer.closed) {
      try { await observer.addProducer({ producerId: producer.id }); } catch (e) {}
    }
  }

  producer.on('close', () => {
    msProducers.delete(producer.id);
    state.removeProducer(producer.id);
  });

  producer.on('transportclose', () => {
    msProducers.delete(producer.id);
    state.removeProducer(producer.id);
  });

  producer.on('score', (scores) => {
    // Could emit score to client for network quality indicator
  });

  return { producerId: producer.id, closedProducerIds };
}

async function pauseProducer(producerId) {
  const producer = msProducers.get(producerId);
  if (producer && !producer.closed) await producer.pause();
  return { ok: true };
}

async function resumeProducer(producerId) {
  const producer = msProducers.get(producerId);
  if (producer && !producer.closed) await producer.resume();
  return { ok: true };
}

async function closeProducer(producerId) {
  const producer = msProducers.get(producerId);
  if (producer && !producer.closed) producer.close();
  msProducers.delete(producerId);
  state.removeProducer(producerId);
  return { ok: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// Consumer
// ─────────────────────────────────────────────────────────────────────────────

async function consume(classId, userId, transportId, producerId, rtpCapabilities) {
  const room = state.getRoom(classId);
  if (!room) throw new Error(`Room not found: ${classId}`);
  const router = routers.get(room.routerId);
  if (!router) throw new Error(`Router not found: ${classId}`);

  const transport = msTransports.get(transportId);
  if (!transport) throw new Error(`Transport not found: ${transportId}`);

  const producer = msProducers.get(producerId);
  if (!producer) throw new Error(`Producer not found: ${producerId}`);

  if (!router.canConsume({ producerId, rtpCapabilities })) {
    throw new Error(`Cannot consume producerId ${producerId} with provided rtpCapabilities`);
  }

  const consumer = await transport.consume({
    producerId,
    rtpCapabilities,
    paused: true, // start paused; client calls resumeConsumer after setup
  });

  msConsumers.set(consumer.id, consumer);
  state.registerConsumer(consumer.id, classId, userId, producerId, consumer.kind);

  consumer.on('close', () => {
    msConsumers.delete(consumer.id);
    state.removeConsumer(consumer.id);
  });

  consumer.on('transportclose', () => {
    msConsumers.delete(consumer.id);
    state.removeConsumer(consumer.id);
  });

  consumer.on('producerclose', () => {
    msConsumers.delete(consumer.id);
    state.removeConsumer(consumer.id);
  });

  consumer.on('layerschange', (layers) => {
    // Can emit to client for quality indicator
  });

  return {
    id: consumer.id,
    producerId,
    kind: consumer.kind,
    rtpParameters: consumer.rtpParameters,
    appData: producer.appData,
  };
}

async function resumeConsumer(consumerId) {
  const consumer = msConsumers.get(consumerId);
  if (consumer && !consumer.closed) await consumer.resume();
  return { ok: true };
}

async function pauseConsumer(consumerId) {
  const consumer = msConsumers.get(consumerId);
  if (consumer && !consumer.closed) await consumer.pause();
  return { ok: true };
}

async function setPreferredLayers(consumerId, spatialLayer, temporalLayer) {
  const consumer = msConsumers.get(consumerId);
  if (consumer && !consumer.closed && consumer.type === 'simulcast') {
    await consumer.setPreferredLayers({ spatialLayer, temporalLayer });
  }
  return { ok: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// Active speaker observer
// ─────────────────────────────────────────────────────────────────────────────

function getActiveSpeakerObserver(classId) {
  return audioObservers.get(String(classId)) || null;
}

// ─────────────────────────────────────────────────────────────────────────────
// PlainTransport for recorder
// ─────────────────────────────────────────────────────────────────────────────

async function createPlainTransportForRecorder(classId) {
  const room = state.getRoom(classId);
  if (!room) throw new Error(`Room not found: ${classId}`);
  const router = routers.get(room.routerId);
  if (!router) throw new Error(`Router not found: ${classId}`);

  const transport = await router.createPlainTransport(config.plainTransport);
  msTransports.set(transport.id, transport);

  transport.on('close', () => {
    msTransports.delete(transport.id);
  });
  transport.on('routerclose', () => {
    transport.close();
    msTransports.delete(transport.id);
  });

  return transport;
}

async function createConsumerOnPlainTransport(classId, plainTransport, producerId) {
  const room = state.getRoom(classId);
  if (!room) throw new Error(`Room not found: ${classId}`);
  const router = routers.get(room.routerId);
  if (!router) throw new Error(`Router not found: ${classId}`);

  const producer = msProducers.get(producerId);
  if (!producer) throw new Error(`Producer not found: ${producerId}`);

  const consumer = await plainTransport.consume({
    producerId,
    rtpCapabilities: router.rtpCapabilities,
    paused: true,
  });

  msConsumers.set(consumer.id, consumer);

  consumer.on('close', () => {
    msConsumers.delete(consumer.id);
  });
  consumer.on('transportclose', () => {
    msConsumers.delete(consumer.id);
  });
  consumer.on('producerclose', () => {
    msConsumers.delete(consumer.id);
  });

  return consumer;
}

// ─────────────────────────────────────────────────────────────────────────────
// Orphan sweep (runs every 15 min via cron in server.js)
// ─────────────────────────────────────────────────────────────────────────────

async function sweepOrphanedRooms() {
  const allRooms = state.getAllRooms();
  for (const room of allRooms) {
    if (room.peers.size === 0) {
      const age = Date.now() - room.createdAt;
      if (age > 15 * 60 * 1000) { // older than 15 min with no peers
        console.log(`🧹 Sweeping orphaned room: class-${room.classId}`);
        await closeRoom(room.classId);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Diagnostics
// ─────────────────────────────────────────────────────────────────────────────

function getWorkerStats() {
  return workers.map(w => ({
    pid: w.pid,
    routers: workerRouterCount.get(w.pid) || 0,
    closed: w.closed,
  }));
}

async function requestKeyFrame(producerId) {
  const producer = msProducers.get(producerId);
  if (producer && producer.kind === 'video' && !producer.closed) {
    await producer.requestKeyFrame();
  }
}

module.exports = {
  init,
  createRoom,
  closeRoom,
  getRouterRtpCapabilities,
  createWebRtcTransport,
  connectTransport,
  closeTransport,
  produce,
  pauseProducer,
  resumeProducer,
  closeProducer,
  consume,
  resumeConsumer,
  pauseConsumer,
  setPreferredLayers,
  getActiveSpeakerObserver,
  createPlainTransportForRecorder,
  createConsumerOnPlainTransport,
  requestKeyFrame,
  sweepOrphanedRooms,
  getWorkerStats,
  // Expose internal maps for recordingService
  _msProducers: msProducers,
  _msTransports: msTransports,
  _msConsumers: msConsumers,
};
