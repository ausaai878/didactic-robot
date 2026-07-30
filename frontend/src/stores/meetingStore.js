/**
 * meetingStore.js — Zustand store for the meeting module.
 *
 * State is intentionally flat and serializable.
 * Media objects (Producers, Consumers, Device) are stored in the useMeeting hook
 * since they cannot be serialized — only their IDs and metadata live here.
 */

import { create } from 'zustand';

const useMeetingStore = create((set, get) => ({
  // ── Connection ────────────────────────────────────────────────────────────
  isConnected: false,
  classId: null,
  roomId: null,
  isModerator: false,
  classInfo: null,

  // ── Local media state ─────────────────────────────────────────────────────
  isMicOn: false,
  isCamOn: false,
  isScreenSharing: false,
  isBackgroundBlurOn: false,
  blurStrength: 10, // px

  // ── Peers ─────────────────────────────────────────────────────────────────
  // Array of { userId, name, role, mediaState: { mic, cam, screen } }
  peers: [],

  // ── Producers (local) ─────────────────────────────────────────────────────
  // Map: source ('mic'|'cam'|'screen') → producerId
  localProducers: {},

  // ── Consumers (remote) ───────────────────────────────────────────────────
  // Map: producerId → { consumerId, userId, kind, appData }
  consumers: {},

  // ── Active speakers ───────────────────────────────────────────────────────
  activeSpeakers: [], // [{ userId, level }]

  // ── Hand queue ────────────────────────────────────────────────────────────
  handQueue: [], // [{ userId, name, ts }]

  // ── Waiting room ─────────────────────────────────────────────────────────
  waitingRoom: [], // [{ userId, name }]

  // ── Recording ─────────────────────────────────────────────────────────────
  isRecording: false,
  recordingId: null,
  recordingStartedAt: null,

  // ── Layout ───────────────────────────────────────────────────────────────
  layout: 'grid', // 'grid' | 'speaker' | 'screen'
  pinnedUserId: null,
  currentPage: 0,
  tilesPerPage: 12,
  screenShareProducerId: null,
  screenShareUserId: null,

  // ── Network quality ───────────────────────────────────────────────────────
  networkQuality: 4, // 1-4 bars
  isLowBandwidth: false,

  // ── Chat ─────────────────────────────────────────────────────────────────
  isChatOpen: false,
  unreadChatCount: 0,

  // ── Participants sidebar ──────────────────────────────────────────────────
  isParticipantsOpen: false,

  // ── Error / status ────────────────────────────────────────────────────────
  error: null,
  isJoining: false,
  isJoined: false,
  isTeacherPresent: true, // Default to true, updated by socket events
  isMutedByTeacher: false,

  // ── Pending State ────────────────────────────────────────────────────────
  pendingMediaStates: {},

  // ── Actions ───────────────────────────────────────────────────────────────

  setConnected: (v) => set({ isConnected: v }),
  setJoining: (v) => set({ isJoining: v }),
  setJoined: (v) => set({ isJoined: v }),
  setError: (e) => set({ error: e }),
  setClassId: (id) => set({ classId: id }),
  setRoomId: (id) => set({ roomId: id }),
  setModerator: (v) => set({ isModerator: v }),
  setClassInfo: (info) => set({ classInfo: info }),
  setTeacherPresent: (v) => set({ isTeacherPresent: v }),
  setIsMutedByTeacher: (v) => set({ isMutedByTeacher: v }),

  // Local media
  setMicOn: (v) => set({ isMicOn: v }),
  setCamOn: (v) => set({ isCamOn: v }),
  setScreenSharing: (v) => set({ isScreenSharing: v }),
  setBackgroundBlur: (v) => set({ isBackgroundBlurOn: v }),
  setBlurStrength: (v) => set({ blurStrength: v }),

  // Local producers
  setLocalProducer: (source, producerId) =>
    set((s) => ({ localProducers: { ...s.localProducers, [source]: producerId } })),
  removeLocalProducer: (source) =>
    set((s) => {
      const lp = { ...s.localProducers };
      delete lp[source];
      return { localProducers: lp };
    }),

  // Consumers
  addConsumer: (producerId, data) =>
    set((s) => ({ consumers: { ...s.consumers, [producerId]: data } })),
  removeConsumer: (producerId) =>
    set((s) => {
      const c = { ...s.consumers };
      delete c[producerId];
      return { consumers: c };
    }),
  clearConsumers: () => set({ consumers: {} }),

  // Peers
  setPeers: (peers) => set((s) => {
    const validPeers = (peers || []).filter(Boolean).map(p => {
      if (s.pendingMediaStates[p.userId]) {
        return { ...p, mediaState: { ...(p.mediaState || {}), ...s.pendingMediaStates[p.userId] } };
      }
      return p;
    });
    return { peers: validPeers };
  }),
  addPeer: (peer) =>
    set((s) => {
      if (!peer || !peer.userId) return {};
      const pendingState = s.pendingMediaStates[peer.userId];
      const peerToMerge = pendingState 
        ? { ...peer, mediaState: { ...(peer.mediaState || {}), ...pendingState } } 
        : peer;
      
      const exists = (s.peers || []).find((p) => p && String(p.userId) === String(peer.userId));
      if (exists) {
        // Update existing peer state (e.g. after reconnect)
        return {
          peers: (s.peers || []).map((p) =>
            p && String(p.userId) === String(peer.userId) ? { ...p, ...peerToMerge } : p
          ).filter(Boolean),
        };
      }
      return { peers: [...(s.peers || []).filter(Boolean), peerToMerge] };
    }),
  removePeer: (userId) =>
    set((s) => {
      const newPending = { ...s.pendingMediaStates };
      delete newPending[userId];
      return { 
        peers: (s.peers || []).filter((p) => p && String(p.userId) !== String(userId)),
        pendingMediaStates: newPending
      };
    }),
  updatePeerMediaState: (userId, mediaState) =>
    set((s) => {
      const exists = (s.peers || []).find((p) => p && String(p.userId) === String(userId));
      if (!exists) {
        return {
          pendingMediaStates: {
            ...s.pendingMediaStates,
            [userId]: { ...(s.pendingMediaStates[userId] || {}), ...mediaState }
          }
        };
      }
      return {
        peers: (s.peers || []).map((p) =>
          p && String(p.userId) === String(userId) ? { ...p, mediaState: { ...(p.mediaState || {}), ...mediaState } } : p
        ).filter(Boolean),
      };
    }),

  // Active speakers
  setActiveSpeakers: (speakers) => set({ activeSpeakers: speakers }),

  // Hand queue
  setHandQueue: (queue) => set({ handQueue: queue }),

  // Waiting room
  setWaitingRoom: (waiting) => set({ waitingRoom: waiting }),

  // Recording
  setRecording: (isRecording, recordingId = null, startedAt = null) => set({ isRecording, recordingId, recordingStartedAt: startedAt }),

  // Layout
  setLayout: (layout) => set({ layout }),
  setPinnedUser: (userId) => set((s) => ({
    pinnedUserId: userId,
    // Don't kick the user out of screen-share layout when they pin someone.
    // The TileGrid will compose the pinned tile + screen share correctly.
    layout: userId
      ? (s.layout === 'screen' ? 'screen' : 'speaker')
      : (s.layout === 'screen' ? 'screen' : 'grid'),
  })),
  setPage: (page) => set({ currentPage: page }),
  setTilesPerPage: (n) => set({ tilesPerPage: n }),
  setScreenShare: (producerId, userId) =>
    set({
      screenShareProducerId: producerId,
      screenShareUserId: userId,
      layout: producerId ? 'screen' : 'grid',
    }),

  // Network
  setNetworkQuality: (q) => set({ networkQuality: q }),
  setLowBandwidth: (v) => set({ isLowBandwidth: v }),

  // Chat
  setChatOpen: (v) => set({ isChatOpen: v, unreadChatCount: v ? 0 : get().unreadChatCount }),
  incrementUnread: () => set((s) => ({ unreadChatCount: s.unreadChatCount + 1 })),

  // Participants
  setParticipantsOpen: (v) => set({ isParticipantsOpen: v }),

  // Full reset on leave
  reset: () =>
    set({
      isConnected: false, classId: null, roomId: null, isModerator: false, classInfo: null,
      isMicOn: false, isCamOn: false, isScreenSharing: false, isBackgroundBlurOn: false,
      peers: [], localProducers: {}, consumers: {}, activeSpeakers: [],
      handQueue: [], waitingRoom: [], isRecording: false, recordingId: null, recordingStartedAt: null,
      layout: 'grid', pinnedUserId: null, currentPage: 0,
      screenShareProducerId: null, screenShareUserId: null,
      networkQuality: 4, isLowBandwidth: false,
      isChatOpen: false, unreadChatCount: 0, isParticipantsOpen: false,
      error: null, isJoining: false, isJoined: false,
      isMutedByTeacher: false, pendingMediaStates: {},
    }),
}));

export default useMeetingStore;
