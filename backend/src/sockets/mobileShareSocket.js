/**
 * mobileShareSocket.js — Socket.IO '/mobile-share' namespace handlers.
 *
 * Flow:
 *  1. Android app connects → emits 'identify-mobile'
 *  2. Web browser connects → emits 'web-waiting'
 *  3. Backend relays: mobile→web (frames, audio) and web→mobile (control)
 *
 * Both the Android native socket.io-client and the browser SIO client
 * connect to this namespace. CORS is handled globally in server.js to
 * allow Android's null/absent Origin header.
 */

function mountMobileShareNamespace(io) {
  const ns = io.of('/mobile-share');

  ns.on('connection', (socket) => {
    const clientInfo = `socket=${socket.id} ip=${socket.handshake.address} origin=${socket.handshake.headers.origin || 'none (native app)'}`;
    console.log(`📱 [/mobile-share] connected: ${clientInfo}`);

    // ── Mobile app identifies itself ────────────────────────────────────
    socket.on('identify-mobile', (data) => {
      socket.data.role = 'mobile';
      const mId = data?.meetingId ? String(data.meetingId) : null;
      socket.data.meetingId = mId;
      const rawUserId = data?.userId ? String(data.userId) : null;
      socket.data.userId = (rawUserId === 'undefined' || rawUserId === 'null') ? null : rawUserId;
      console.log(`📱 [/mobile-share] Mobile streamer identified: ${socket.id} meetingId=${mId} userId=${socket.data.userId}`);

      // Join meeting-specific room for isolated signaling
      if (mId && socket.data.userId) {
        socket.join(`room-${mId}-${socket.data.userId}`);
      } else if (mId) {
        socket.join(`room-${mId}`);
      }

      // Tell this mobile socket it's registered
      socket.emit('mobile-registered');

      // Broadcast to all web clients in the same meeting that mobile is up
      if (mId && socket.data.userId) {
        socket.to(`room-${mId}-${socket.data.userId}`).emit('mobile-connected', { meetingId: mId });
      } else if (mId) {
        socket.to(`room-${mId}`).emit('mobile-connected', { meetingId: mId });
      } else {
        socket.broadcast.emit('mobile-connected', { meetingId: null });
      }

      // If web clients are already waiting, tell this mobile to start streaming
      const webWaiters = findWebWaiters(ns, mId, socket.data.userId);
      if (webWaiters.length > 0) {
        console.log(`📱 [/mobile-share] ${webWaiters.length} web client(s) already waiting in room-${mId}-${socket.data.userId} → telling mobile to start`);
        socket.emit('web-waiting');
      }
    });

    // ── Web app announces it's ready to receive frames ──────────────────
    socket.on('web-waiting', (data) => {
      socket.data.role = 'web';
      const mId = data?.meetingId ? String(data.meetingId) : null;
      socket.data.meetingId = mId;
      const rawUserId = data?.userId ? String(data.userId) : null;
      socket.data.userId = (rawUserId === 'undefined' || rawUserId === 'null') ? null : rawUserId;
      console.log(`📱 [/mobile-share] Web client waiting: ${socket.id} meetingId=${mId} userId=${socket.data.userId}`);

      if (mId && socket.data.userId) {
        socket.join(`room-${mId}-${socket.data.userId}`);
      } else if (mId) {
        socket.join(`room-${mId}`);
      }

      // Tell the web client their request is registered
      socket.emit('web-registered');

      // If a mobile is already connected in the same room, wire them up
      const mobileSockets = findMobileStreamers(ns, mId, socket.data.userId);
      if (mobileSockets.length > 0) {
        console.log(`📱 [/mobile-share] Mobile already connected in room-${mId}-${socket.data.userId} → notifying web and telling mobile to stream`);
        // Tell web: mobile is here
        socket.emit('mobile-connected', { meetingId: mId });
        // Tell mobile(s): start streaming
        for (const mobile of mobileSockets) {
          mobile.emit('web-waiting');
        }
      }
    });

    // ── WebRTC Signaling Relay (SDP offer/answer and ICE candidates) ────────────────
    socket.on('signal', (payload) => {
      const mId = socket.data.meetingId;
      const uId = socket.data.userId;
      if (mId && uId) {
        socket.to(`room-${mId}-${uId}`).emit('signal', payload);
      } else if (mId) {
        socket.to(`room-${mId}`).emit('signal', payload);
      } else {
        socket.broadcast.emit('signal', payload);
      }
    });

    // ── Web client stops the share ──────────────────────────────────────
    socket.on('stop-share', () => {
      console.log(`📱 [/mobile-share] Web client stopped share: ${socket.id} meetingId=${socket.data.meetingId} userId=${socket.data.userId}`);
      if (socket.data.role !== 'web') return;
      const mId = socket.data.meetingId;
      const uId = socket.data.userId;
      if (mId && uId) {
        socket.to(`room-${mId}-${uId}`).emit('web-left');
      } else if (mId) {
        socket.to(`room-${mId}`).emit('web-left');
      } else {
        const mobileSockets = findMobileStreamers(ns, null);
        for (const mobile of mobileSockets) {
          mobile.emit('web-left');
        }
      }
    });

    // ── Disconnect handling ─────────────────────────────────────────────
    socket.on('disconnect', (reason) => {
      const role = socket.data?.role || 'unknown';
      const mId = socket.data?.meetingId;
      const uId = socket.data?.userId;
      console.log(`📱 [/mobile-share] disconnected: ${socket.id} role=${role} meetingId=${mId} userId=${uId} reason=${reason}`);

      if (role === 'web') {
        console.log(`📱 [/mobile-share] Web client ${socket.id} disconnected. Scheduling web-left notification in 3 seconds...`);
        setTimeout(() => {
          try {
            // Check if there are any active web clients in the same meeting room now
            const webWaiters = findWebWaiters(ns, mId, uId);
            if (webWaiters.length > 0) {
              console.log(`📱 [/mobile-share] Active web clients still present in room-${mId}-${uId} (or reconnected) — skipping web-left notification`);
              return;
            }

            console.log(`📱 [/mobile-share] No active web clients in room-${mId}-${uId} after 3s grace — notifying mobile clients`);
            if (mId && uId) {
              ns.to(`room-${mId}-${uId}`).emit('web-left');
            } else if (mId) {
              ns.to(`room-${mId}`).emit('web-left');
            } else {
              const mobileSockets = findMobileStreamers(ns, null);
              for (const mobile of mobileSockets) {
                mobile.emit('web-left');
              }
            }
          } catch (err) {
            console.error('Error in delayed web-left notification:', err.message);
          }
        }, 3000);
      } else if (role === 'mobile') {
        console.log(`📱 [/mobile-share] Mobile client ${socket.id} disconnected. Scheduling mobile-disconnected notification in 3 seconds...`);
        setTimeout(() => {
          try {
            // Check if there are any active mobile sockets in the same room/meeting now
            const mobileSockets = findMobileStreamers(ns, mId, uId);
            if (mobileSockets.length > 0) {
              console.log(`📱 [/mobile-share] Active mobile client(s) still present in room-${mId}-${uId} (or reconnected) — skipping mobile-disconnected notification`);
              return;
            }

            console.log(`📱 [/mobile-share] No active mobile clients in room-${mId}-${uId} after 3s grace — notifying web clients`);
            if (mId && uId) {
              ns.to(`room-${mId}-${uId}`).emit('mobile-disconnected');
            } else if (mId) {
              ns.to(`room-${mId}`).emit('mobile-disconnected');
            } else {
              ns.emit('mobile-disconnected');
            }
          } catch (err) {
            console.error('Error in delayed mobile-disconnected notification:', err.message);
          }
        }, 3000);

        // Clean up the meeting peer if the WebView socket was disconnected during background sharing
        if (mId) {
          try {
            const { cleanupMeetingPeerIfDisconnected } = require('./meetingSocket');
            if (uId && uId !== 'undefined' && uId !== 'null') {
              cleanupMeetingPeerIfDisconnected(io, mId, uId);
            } else {
              // Self-cleaning fallback: find any room peer that is disconnected from /meeting and clean them up
              const state = require('../services/meetingState');
              const room = state.getRoom(mId);
              if (room) {
                for (const peerId of room.peers.keys()) {
                  cleanupMeetingPeerIfDisconnected(io, mId, peerId);
                }
              }
            }
          } catch (err) {
            console.error('Failed to trigger background meeting peer cleanup:', err.message);
          }
        }
      }
    });

    // ── Ping/pong for keepalive monitoring ─────────────────────────────
    socket.on('ping-mobile', () => {
      socket.emit('pong-mobile');
    });
  });

  return ns;
}

/**
 * Find all sockets with role='mobile', optionally filtered by meetingId and userId.
 * If meetingId is null/undefined, return all mobile sockets.
 */
function findMobileStreamers(ns, meetingId, userId) {
  const result = [];
  const searchId = meetingId ? String(meetingId) : null;
  const searchUserId = userId ? String(userId) : null;
  for (const [, socket] of ns.sockets) {
    if (socket.data?.role === 'mobile') {
      const sockId = socket.data.meetingId ? String(socket.data.meetingId) : null;
      const sockUserId = socket.data.userId ? String(socket.data.userId) : null;
      if ((!searchId || sockId === searchId) && (!searchUserId || sockUserId === searchUserId)) {
        result.push(socket);
      }
    }
  }
  return result;
}

/**
 * Find all sockets with role='web', optionally filtered by meetingId and userId.
 */
function findWebWaiters(ns, meetingId, userId) {
  const result = [];
  const searchId = meetingId ? String(meetingId) : null;
  const searchUserId = userId ? String(userId) : null;
  for (const [, socket] of ns.sockets) {
    if (socket.data?.role === 'web') {
      const sockId = socket.data.meetingId ? String(socket.data.meetingId) : null;
      const sockUserId = socket.data.userId ? String(socket.data.userId) : null;
      if ((!searchId || sockId === searchId) && (!searchUserId || sockUserId === searchUserId)) {
        result.push(socket);
      }
    }
  }
  return result;
}

module.exports = { mountMobileShareNamespace };
