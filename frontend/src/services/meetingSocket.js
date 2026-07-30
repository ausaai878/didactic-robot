/**
 * meetingSocket.js — Socket.IO client for the /meeting namespace.
 *
 * Provides promisified ack emitters and the raw socket instance.
 * JWT token is read from localStorage (same pattern as the main app).
 */

import { io } from 'socket.io-client';

let BACKEND_URL = '';
try {
  const raw = import.meta.env.VITE_API_URL || '';
  const parsed = new URL(raw);
  BACKEND_URL = `${parsed.protocol}//${parsed.host}`;
} catch (_) {
  BACKEND_URL = (import.meta.env.VITE_API_URL || '').replace('/api', '');
}
const MEETING_NS = import.meta.env.VITE_MEETING_NS || '/meeting';

let socket = null;

/** Connect to /meeting namespace with JWT token */
export function connectMeetingSocket(token) {
  if (socket?.connected) return socket;

  socket = io(`${BACKEND_URL}${MEETING_NS}`, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    timeout: 20000,
  });

  return socket;
}

/** Disconnect from /meeting namespace */
export function disconnectMeetingSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

/** Get the raw socket (may be null if not connected) */
export function getMeetingSocket() {
  return socket;
}

/**
 * Promisified socket.emit with acknowledgement.
 * Rejects if the server returns an error or times out.
 */
export function emitWithAck(event, data = {}, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!socket?.connected) {
      return reject(new Error('Meeting socket not connected'));
    }

    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for ack: ${event}`));
    }, timeoutMs);

    socket.emit(event, data, (response) => {
      clearTimeout(timer);
      if (response?.error) {
        reject(new Error(response.error));
      } else {
        resolve(response);
      }
    });
  });
}

// ── Convenience emitters ───────────────────────────────────────────────────────

export const meeting = {
  createRoom: (classId) => emitWithAck('createRoom', { classId }),
  joinRoom: (classId) => emitWithAck('joinRoom', { classId }),
  getRtpCapabilities: (classId) => emitWithAck('getRtpCapabilities', { classId }),

  createWebRtcTransport: (classId, direction) =>
    emitWithAck('createWebRtcTransport', { classId, direction }),
  connectWebRtcTransport: (transportId, dtlsParameters) =>
    emitWithAck('connectWebRtcTransport', { transportId, dtlsParameters }),

  produce: (transportId, kind, rtpParameters, appData) =>
    emitWithAck('produce', { transportId, kind, rtpParameters, appData }),
  consume: (transportId, producerId, rtpCapabilities) =>
    emitWithAck('consume', { transportId, producerId, rtpCapabilities }),

  resumeConsumer: (consumerId) => emitWithAck('resumeConsumer', { consumerId }),
  pauseConsumer: (consumerId) => emitWithAck('pauseConsumer', { consumerId }),
  pauseProducer: (producerId) => emitWithAck('pauseProducer', { producerId }),
  resumeProducer: (producerId) => emitWithAck('resumeProducer', { producerId }),
  closeProducer: (producerId) => emitWithAck('closeProducer', { producerId }),

  setPreferredLayers: (consumerId, spatialLayer, temporalLayer) =>
    emitWithAck('setPreferredLayers', { consumerId, spatialLayer, temporalLayer }),

  raiseHand: () => emitWithAck('raiseHand', {}),
  lowerHand: (targetUserId) => emitWithAck('lowerHand', { targetUserId }),

  muteParticipant: (targetUserId) => emitWithAck('muteParticipant', { targetUserId }),
  muteAllStudents: () => emitWithAck('muteAllStudents', {}),
  requestUnmute: (targetUserId) => emitWithAck('requestUnmute', { targetUserId }),
  removeParticipant: (targetUserId) => emitWithAck('removeParticipant', { targetUserId }),
  admitWaiting: (targetUserId) => emitWithAck('admitWaiting', { targetUserId }),
  denyWaiting: (targetUserId) => emitWithAck('denyWaiting', { targetUserId }),

  startScreenShare: () => emitWithAck('startScreenShare', {}),
  stopScreenShare: () => emitWithAck('stopScreenShare', {}),
  toggleBackgroundBlur: (blurEnabled) => emitWithAck('toggleBackgroundBlur', { blurEnabled }),

  startRecording: (classId) => emitWithAck('startRecording', { classId }),
  stopRecording: (classId) => emitWithAck('stopRecording', { classId }),

  endClass: (classId) => emitWithAck('endClass', { classId }),
};

export default socket;
