/**
 * meetingState.js — in-memory state for mediasoup rooms.
 *
 * Single-node v1. For multi-node (§19 BuildSpec), this moves to Redis.
 *
 * Data structures:
 *   rooms: Map<classId, Room>
 *   Room  = { roomId, classId, batchId, routerId, workerId, workerPid,
 *              peers: Map<userId, Peer>, handQueue: [], waiting: Map<userId,PeerMeta>,
 *              recording: RecordingState|null }
 *   Peer  = { userId, name, role, socketId, sendTransportId, recvTransportId,
 *              producers: Map<producerId, {kind, appData}>,
 *              consumers: Map<consumerId, {producerId, kind}>,
 *              mediaState: { mic: bool, cam: bool, screen: bool } }
 *   RecordingState = { recordingId, filePath, ffmpegPid, startedAt,
 *                       plainTransports: Map<producerId, plainTransportId>,
 *                       consumers: Map<producerId, consumerId> }
 */

const pool = require('../config/database');

// ── Rooms registry ─────────────────────────────────────────────────────────────
const rooms = new Map(); // classId → Room

// ── Background Sync logic ──────────────────────────────────────────────────────
async function syncRoomToDb(classId) {
  const room = rooms.get(String(classId));
  if (!room) return;

  try {
    const peers = getPeerList(classId);
    await pool.query(
      `UPDATE mediasoup_rooms 
       SET active_peers = $1, 
           updated_at = NOW() 
       WHERE room_id = $2`,
      [JSON.stringify(peers), room.roomId]
    );
  } catch (err) {
    console.error(`[MEETING-STATE] DB Sync failed for class-${classId}:`, err.message);
  }
}

// Periodically sync all active rooms
setInterval(() => {
  for (const classId of rooms.keys()) {
    syncRoomToDb(classId).catch(() => {});
  }
}, 30000); // Sync every 30s

// ── Transports registry (transportId → { classId, userId, direction }) ─────────
const transports = new Map();

// ── Producers registry (producerId → { classId, userId, kind, appData }) ──────
const producers = new Map();

// ── Consumers registry (consumerId → { classId, userId, producerId }) ──────────
const consumers = new Map();

// ─────────────────────────────────────────────────────────────────────────────
// Room helpers
// ─────────────────────────────────────────────────────────────────────────────

function createRoom(classId, batchId, routerId, workerId, workerPid) {
  const roomId = `class-${classId}`;
  const room = {
    roomId,
    classId: String(classId),
    batchId: String(batchId),
    routerId,
    workerId,
    workerPid,
    peers: new Map(),
    handQueue: [],     // [{ userId, name, ts }]
    waiting: new Map(), // userId → PeerMeta (before admit)
    recording: null,
    createdAt: Date.now(),
  };
  rooms.set(String(classId), room);
  return room;
}

function getRoom(classId) {
  return rooms.get(String(classId)) || null;
}

function hasRoom(classId) {
  return rooms.has(String(classId));
}

function deleteRoom(classId) {
  rooms.delete(String(classId));
}

function getAllRooms() {
  return Array.from(rooms.values());
}

// ─────────────────────────────────────────────────────────────────────────────
// Peer helpers
// ─────────────────────────────────────────────────────────────────────────────

function addPeer(classId, userId, peerData) {
  const room = getRoom(classId);
  if (!room) throw new Error(`Room not found: ${classId}`);
  const peer = {
    userId: String(userId),
    name: peerData.name || 'Unknown',
    role: peerData.role || 'student',
    socketId: peerData.socketId || null,
    sendTransportId: null,
    recvTransportId: null,
    producers: new Map(),  // producerId → { kind, appData }
    consumers: new Map(),  // consumerId → { producerId, kind }
    mediaState: { mic: false, cam: false, screen: false, blur: false },
    joinedAt: Date.now(),
  };
  room.peers.set(String(userId), peer);
  return peer;
}

function getPeer(classId, userId) {
  const room = getRoom(classId);
  if (!room) return null;
  return room.peers.get(String(userId)) || null;
}

function removePeer(classId, userId) {
  const room = getRoom(classId);
  if (!room) return;
  const peer = room.peers.get(String(userId));
  if (peer) {
    // Clean up transport refs
    if (peer.sendTransportId) transports.delete(peer.sendTransportId);
    if (peer.recvTransportId) transports.delete(peer.recvTransportId);
    // Clean up producer refs
    for (const producerId of peer.producers.keys()) {
      producers.delete(producerId);
    }
    // Clean up consumer refs
    for (const consumerId of peer.consumers.keys()) {
      consumers.delete(consumerId);
    }
    room.peers.delete(String(userId));
  }
}

function getPeerList(classId) {
  const room = getRoom(classId);
  if (!room) return [];
  return Array.from(room.peers.values()).map(p => ({
    userId: p.userId,
    name: p.name,
    role: p.role,
    mediaState: p.mediaState,
    producers: Array.from(p.producers.entries()).map(([id, data]) => ({ producerId: id, ...data })),
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Transport helpers
// ─────────────────────────────────────────────────────────────────────────────

function registerTransport(transportId, classId, userId, direction) {
  transports.set(transportId, { classId: String(classId), userId: String(userId), direction });
  // Also mark on peer
  const peer = getPeer(classId, userId);
  if (peer) {
    if (direction === 'send') peer.sendTransportId = transportId;
    else peer.recvTransportId = transportId;
  }
}

function getTransport(transportId) {
  return transports.get(transportId) || null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Producer helpers
// ─────────────────────────────────────────────────────────────────────────────

function registerProducer(producerId, classId, userId, kind, appData) {
  producers.set(producerId, { classId: String(classId), userId: String(userId), kind, appData, isPaused: false });
  const peer = getPeer(classId, userId);
  if (peer) {
    peer.producers.set(producerId, { kind, appData, isPaused: false });
    // Update mediaState
    const source = appData?.source;
    if (source === 'mic' || source === 'screenAudio') peer.mediaState.mic = true;
    if (source === 'cam') peer.mediaState.cam = true;
    if (source === 'screen') peer.mediaState.screen = true;
    syncRoomToDb(classId).catch(() => {});
  }
}

function getProducer(producerId) {
  return producers.get(producerId) || null;
}

function removeProducer(producerId) {
  const info = producers.get(producerId);
  if (info) {
    const peer = getPeer(info.classId, info.userId);
    if (peer) {
      peer.producers.delete(producerId);
      // Update mediaState
      const source = info.appData?.source;
      if (source === 'mic' || source === 'screenAudio') peer.mediaState.mic = false;
      if (source === 'cam') peer.mediaState.cam = false;
      if (source === 'screen') peer.mediaState.screen = false;
      syncRoomToDb(info.classId).catch(() => {});
    }
    producers.delete(producerId);
  }
  return info;
}

function updateProducerState(producerId, paused) {
  const info = producers.get(producerId);
  if (info) {
    info.isPaused = paused;
    const peer = getPeer(info.classId, info.userId);
    if (peer) {
      const prod = peer.producers.get(producerId);
      if (prod) prod.isPaused = paused;
      const source = info.appData?.source;
      if (source === 'mic' || source === 'screenAudio') peer.mediaState.mic = !paused;
      if (source === 'cam') peer.mediaState.cam = !paused;
      if (source === 'screen') peer.mediaState.screen = !paused;
      syncRoomToDb(info.classId).catch(() => {});
    }
  }
}

function getProducersByUser(classId, userId) {
  const peer = getPeer(classId, userId);
  if (!peer) return [];
  return Array.from(peer.producers.entries()).map(([id, data]) => ({ producerId: id, ...data }));
}

function getAllProducersInRoom(classId) {
  const room = getRoom(classId);
  if (!room) return [];
  const result = [];
  for (const peer of room.peers.values()) {
    for (const [producerId, data] of peer.producers) {
      result.push({ producerId, userId: peer.userId, ...data });
    }
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Consumer helpers
// ─────────────────────────────────────────────────────────────────────────────

function registerConsumer(consumerId, classId, userId, producerId, kind) {
  consumers.set(consumerId, { classId: String(classId), userId: String(userId), producerId, kind });
  const peer = getPeer(classId, userId);
  if (peer) peer.consumers.set(consumerId, { producerId, kind });
}

function getConsumer(consumerId) {
  return consumers.get(consumerId) || null;
}

function removeConsumer(consumerId) {
  const info = consumers.get(consumerId);
  if (info) {
    const peer = getPeer(info.classId, info.userId);
    if (peer) peer.consumers.delete(consumerId);
    consumers.delete(consumerId);
  }
  return info;
}

// ─────────────────────────────────────────────────────────────────────────────
// Hand queue helpers
// ─────────────────────────────────────────────────────────────────────────────

function raiseHand(classId, userId, name) {
  const room = getRoom(classId);
  if (!room) return;
  const already = room.handQueue.find(h => h.userId === String(userId));
  if (!already) {
    room.handQueue.push({ userId: String(userId), name, ts: Date.now() });
  }
  return room.handQueue;
}

function lowerHand(classId, userId) {
  const room = getRoom(classId);
  if (!room) return;
  room.handQueue = room.handQueue.filter(h => h.userId !== String(userId));
  return room.handQueue;
}

function getHandQueue(classId) {
  const room = getRoom(classId);
  return room ? room.handQueue : [];
}

// ─────────────────────────────────────────────────────────────────────────────
// Waiting room helpers
// ─────────────────────────────────────────────────────────────────────────────

function addToWaiting(classId, userId, meta) {
  const room = getRoom(classId);
  if (!room) return;
  room.waiting.set(String(userId), { userId: String(userId), ...meta });
}

function removeFromWaiting(classId, userId) {
  const room = getRoom(classId);
  if (!room) return;
  room.waiting.delete(String(userId));
}

function getWaiting(classId) {
  const room = getRoom(classId);
  if (!room) return [];
  return Array.from(room.waiting.values());
}

// ─────────────────────────────────────────────────────────────────────────────
// Recording state helpers
// ─────────────────────────────────────────────────────────────────────────────

function setRecording(classId, recordingState) {
  const room = getRoom(classId);
  if (!room) return;
  room.recording = recordingState;
}

function getRecording(classId) {
  const room = getRoom(classId);
  return room ? room.recording : null;
}

function clearRecording(classId) {
  const room = getRoom(classId);
  if (room) room.recording = null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Diagnostics
// ─────────────────────────────────────────────────────────────────────────────

function getStats() {
  return {
    totalRooms: rooms.size,
    totalTransports: transports.size,
    totalProducers: producers.size,
    totalConsumers: consumers.size,
    rooms: Array.from(rooms.values()).map(r => ({
      classId: r.classId,
      peers: r.peers.size,
      isRecording: !!r.recording,
      uptime: Math.round((Date.now() - r.createdAt) / 1000),
    })),
  };
}

function updatePeerBlurState(classId, userId, isBlurOn) {
  const peer = getPeer(classId, userId);
  if (peer) {
    if (!peer.mediaState) {
      peer.mediaState = { mic: false, cam: false, screen: false, blur: false };
    }
    peer.mediaState.blur = !!isBlurOn;
    syncRoomToDb(classId).catch(() => {});
    return true;
  }
  return false;
}

module.exports = {
  // Room
  createRoom, getRoom, hasRoom, deleteRoom, getAllRooms,
  // Peer
  addPeer, getPeer, removePeer, getPeerList,
  // Transport
  registerTransport, getTransport,
  // Producer
  registerProducer, getProducer, removeProducer, updateProducerState,
  getProducersByUser, getAllProducersInRoom,
  // Consumer
  registerConsumer, getConsumer, removeConsumer,
  // Hand queue
  raiseHand, lowerHand, getHandQueue,
  // Waiting room
  addToWaiting, removeFromWaiting, getWaiting,
  // Recording
  setRecording, getRecording, clearRecording,
  // Diagnostics
  getStats,
  // Background Blur state sync
  updatePeerBlurState,
};
