/**
 * meetingSocket.js — Socket.IO '/meeting' namespace handlers.
 *
 * This module is a thin signalling layer that delegates all media logic to
 * mediasoupService and recordingService. Auth is integrated (JWT + single-session)
 * following the exact same pattern as middleware/auth.js.
 *
 * Mount: io.of('/meeting') in server.js
 */

const pool = require('../config/database');
const { verifyToken, hashToken } = require('../utils/jwt');
const mediasoupSvc = require('../services/mediasoupService');
const recordingSvc = require('../services/recordingService');
const state = require('../services/meetingState');

// ── Auth middleware for /meeting namespace ─────────────────────────────────────
async function meetingAuth(socket, next) {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('UNAUTHORIZED: no token'));

    // verifyToken now throws error on failure
    const decoded = verifyToken(token);
    
    const userRes = await pool.query(
      `SELECT id, email, name, role, is_demo, demo_expires_at, is_active, is_suspended
       FROM users WHERE id = $1`,
      [decoded.id]
    );
    if (userRes.rows.length === 0) return next(new Error('UNAUTHORIZED: user not found'));

    const user = userRes.rows[0];

    if (!user.is_active) return next(new Error('ACCOUNT_DEACTIVATED'));
    if (user.is_suspended) return next(new Error('ACCOUNT_SUSPENDED'));
    if (user.is_demo && user.demo_expires_at && new Date(user.demo_expires_at) < new Date()) {
      return next(new Error('DEMO_EXPIRED'));
    }

    // Single-session check — skip for recorder bot (role='recorder' or email ends in @system.local)
    const isRecorderBot = user.role === 'recorder' || (user.email || '').endsWith('@system.local');
    if (!isRecorderBot) {
      try {
        const tokenHash = hashToken(token);
        const sessionRes = await pool.query(
          `SELECT id, is_active FROM user_sessions
           WHERE user_id=$1 AND token_hash=$2 AND expires_at > NOW() LIMIT 1`,
          [user.id, tokenHash]
        );
        if (sessionRes.rows.length > 0 && !sessionRes.rows[0].is_active) {
          return next(new Error('SESSION_INVALIDATED'));
        }
        if (sessionRes.rows.length === 0) {
          const anySession = await pool.query(
            'SELECT id FROM user_sessions WHERE user_id=$1 LIMIT 1',
            [user.id]
          );
          if (anySession.rows.length > 0) return next(new Error('SESSION_INVALIDATED'));
        }
      } catch (_) {
        // Session table error — fall through (JWT is valid)
      }
    }

    socket.user = user;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return next(new Error('SESSION_EXPIRED'));
    }
    next(new Error('UNAUTHORIZED: ' + err.message));
  }
}

// ── Helper: verify batch membership ───────────────────────────────────────────
async function verifyBatchMember(classId, userId, role) {
  const clsRes = await pool.query(
    `SELECT lc.batch_id, lc.instructor_id, b.is_demo_batch, lc.started_at, c.language, lc.is_english_class
     FROM live_classes lc
     LEFT JOIN batches b ON lc.batch_id = b.id
     LEFT JOIN courses c ON b.course_id = c.id
     WHERE lc.id=$1`,
    [classId]
  );
  if (clsRes.rows.length === 0) return { ok: false, error: 'Class not found' };
  const cls = clsRes.rows[0];

  if (role === 'admin' || role === 'sub_admin') return { ok: true, cls };
  if (String(cls.instructor_id) === String(userId)) return { ok: true, cls };

  const enrollRes = await pool.query(
    `SELECT id FROM batch_students WHERE batch_id=$1 AND student_id=$2 AND status='active'`,
    [cls.batch_id, userId]
  );
  if (enrollRes.rows.length > 0) return { ok: true, cls };

  const teacherRes = await pool.query(
    `SELECT id FROM batch_teachers WHERE batch_id=$1 AND teacher_id=$2`,
    [cls.batch_id, userId]
  );
  if (teacherRes.rows.length > 0) return { ok: true, cls };

  return { ok: false, error: 'Not enrolled in this batch' };
}

function isTeacherOrAdmin(role) {
  return ['teacher', 'admin', 'sub_admin'].includes(role);
}

// ── Socket-to-userId tracking for /meeting ns ─────────────────────────────────
const socketUserMap = new Map(); // socketId → userId
const userSocketMap = new Map(); // userId → socketId (for /meeting)

// ─────────────────────────────────────────────────────────────────────────────
// Mount the namespace
// ─────────────────────────────────────────────────────────────────────────────
function mountMeetingNamespace(io) {
  const meetingNs = io.of('/meeting');

  meetingNs.use(meetingAuth);

  meetingNs.on('connection', (socket) => {
    const { user } = socket;
    console.log(`👤 [/meeting] connected: user ${user.id} (${user.role}) socket ${socket.id}`);

    // Handle re-connections: close old socket for same user
    const prevSocketId = userSocketMap.get(String(user.id));
    if (prevSocketId && prevSocketId !== socket.id) {
      const prevSocket = meetingNs.sockets.get(prevSocketId);
      if (prevSocket) {
        prevSocket.emit('session-invalidated', { message: 'Joined from another tab.' });
        prevSocket.disconnect(true);
      }
    }
    userSocketMap.set(String(user.id), socket.id);
    socketUserMap.set(socket.id, String(user.id));

    // ── createRoom ──────────────────────────────────────────────────────────
    socket.on('createRoom', async ({ classId }, ack) => {
      try {
        if (!isTeacherOrAdmin(user.role)) throw new Error('Only teacher/admin can create rooms');
        const { ok, error, cls } = await verifyBatchMember(classId, user.id, user.role);
        if (!ok) throw new Error(error);

        // FEATURE: Auto-end any currently live class in the same batch
        try {
          const liveClassRes = await pool.query(
            "SELECT id FROM live_classes WHERE batch_id = $1 AND status = 'live' AND id != $2",
            [cls.batch_id, classId]
          );
          if (liveClassRes.rows.length > 0) {
            const classUnitController = require('../controllers/classUnitController');
            for (const liveCls of liveClassRes.rows) {
              console.log(`[AUTO-PURGE] Ending overlapping live class ${liveCls.id} in batch ${cls.batch_id}`);
              await classUnitController.processClassCompletion(liveCls.id, true);
            }
          }
        } catch (purgeErr) {
          console.error('[AUTO-PURGE] Error ending live classes:', purgeErr.message);
        }

        const room = await mediasoupSvc.createRoom(classId, cls.batch_id);
        await pool.query(
          `UPDATE live_classes SET status='live', started_at=COALESCE(started_at, NOW()) WHERE id=$1`,
          [classId]
        );

        // FEATURE: Auto-start recording immediately when room is created by teacher
        recordingSvc.startRecording(classId).then(res => {
          if (res.ok) {
            meetingNs.to(`meeting-${classId}`).emit('recordingStateChanged', {
              isRecording: true,
              recordingId: res.recordingId,
              startedAt: recordingSvc.getRecordingStartedAt(classId),
            });
          }
        }).catch(err => console.error(`[SOCKET] Auto-start recording (createRoom) failed:`, err.message));

        ack({ roomId: room.roomId, rtpCapabilities: mediasoupSvc.getRouterRtpCapabilities(classId) });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── joinRoom ─────────────────────────────────────────────────────────────
    socket.on('joinRoom', async ({ classId }, ack) => {
      try {
        const { ok, error, cls } = await verifyBatchMember(classId, user.id, user.role);
        if (!ok) throw new Error(error);

        // Feature: Block joining if class is already completed/cancelled
        const finalClsRes = await pool.query('SELECT status FROM live_classes WHERE id = $1', [classId]);
        if (finalClsRes.rows[0]?.status === 'completed' || finalClsRes.rows[0]?.status === 'cancelled') {
          throw new Error('This class has already ended.');
        }

        // FEATURE: Auto-purge any other live class in the same batch when joining a class
        try {
          const overlapRes = await pool.query(
            "SELECT id FROM live_classes WHERE batch_id = $1 AND status = 'live' AND id != $2",
            [cls.batch_id, classId]
          );
          if (overlapRes.rows.length > 0) {
            const classUnitController = require('../controllers/classUnitController');
            for (const oldCls of overlapRes.rows) {
              console.log(`[AUTO-PURGE-JOIN] Ending overlapping live class ${oldCls.id} in batch ${cls.batch_id}`);
              await classUnitController.processClassCompletion(oldCls.id, true);
            }
          }
        } catch (purgeErr) {
          console.error('[AUTO-PURGE-JOIN] Error purging overlapping classes:', purgeErr.message);
        }

        // Demo expiry check
        if (user.is_demo && user.demo_expires_at && new Date(user.demo_expires_at) < new Date()) {
          throw new Error('DEMO_EXPIRED');
        }

        // Ensure room exists (Anyone in the batch can "start" the room by joining)
        let room = state.getRoom(classId);
        if (!room) {
          // Feature: Allow students to also "start" the room if it's not yet created
          // This ensures recording starts as soon as the first person (teacher or student) joins.
          room = await mediasoupSvc.createRoom(classId, cls.batch_id);
          await pool.query(
            `UPDATE live_classes SET status='live', started_at=COALESCE(started_at, NOW()) WHERE id=$1`,
            [classId]
          );
        }
        if (room) {
          room.language = cls.is_english_class ? 'english' : (cls.language || 'normal');
        }

        // Check if there is an existing peer (reconnect/session resumption case)
        const existingPeer = state.getPeer(classId, user.id);
        if (existingPeer) {
          console.log(`[SOCKET] Resuming existing peer session for user ${user.id} in room class-${classId}`);
          
          // Update socket ID to the new socket connection
          existingPeer.socketId = socket.id;
          
          // Join new socket to the room
          socket.join(`meeting-${classId}`);
          
          // Re-broadcast presence if teacher
          if (isTeacherOrAdmin(user.role)) {
            meetingNs.to(`meeting-${classId}`).emit('teacherPresenceChanged', { isPresent: true });
          }

          // Let others know we're back (reconnected), but don't close old producers
          socket.to(`meeting-${classId}`).emit('peerJoined', {
            userId: user.id, name: user.name, role: user.role,
            mediaState: { 
              mic: existingPeer.mic || false, 
              cam: existingPeer.cam || false, 
              screen: existingPeer.screen || false 
            },
          });
          
          const peers = state.getPeerList(classId);
          const existingProducers = state.getAllProducersInRoom(classId)
            .filter(p => String(p.userId) !== String(user.id));
            
          let currentRecordingState = { isRecording: false, recordingId: null, startedAt: null };
          try {
            const isRecActive = recordingSvc.isRecording(classId);
            if (isRecActive) {
              currentRecordingState = { 
                isRecording: true, 
                recordingId: recordingSvc.getRecordingId(classId),
                startedAt: recordingSvc.getRecordingStartedAt(classId)
              };
            }
          } catch (_) {}

          ack({
            resumed: true,
            rtpCapabilities: mediasoupSvc.getRouterRtpCapabilities(classId),
            peers: peers.filter(p => p.userId !== String(user.id)),
            existingProducers,
            inWaitingRoom: false,
            isRecording: currentRecordingState.isRecording,
            recordingId: currentRecordingState.recordingId,
            startedAt: currentRecordingState.startedAt,
            classStartedAt: cls.started_at,
            classLanguage: cls.is_english_class ? 'english' : (cls.language || 'normal'),
          });
          return;
        }

        // Add peer
        state.addPeer(classId, user.id, {
          name: user.name,
          role: user.role,
          socketId: socket.id,
        });

        // Join socket room for broadcasting
        socket.join(`meeting-${classId}`);

        // Update teacher status if joining
        if (isTeacherOrAdmin(user.role)) {
          pool.query(
            `UPDATE live_classes 
             SET teacher_joined_at = COALESCE(teacher_joined_at, NOW()),
                 teacher_last_seen_at = NULL
             WHERE id = $1 AND instructor_id = $2`,
            [classId, user.id]
          ).catch(e => console.error('Error updating teacher join status:', e));
        }

        const peers = state.getPeerList(classId);
        const existingProducers = state.getAllProducersInRoom(classId)
          .filter(p => String(p.userId) !== String(user.id));

        // Update participant_count in DB
        pool.query(
          `UPDATE mediasoup_rooms SET participant_count=$1 WHERE room_id=$2`,
          [room.peers.size, `class-${classId}`]
        ).catch(() => {});

        // Notify others
        socket.to(`meeting-${classId}`).emit('peerJoined', {
          userId: user.id, name: user.name, role: user.role,
          mediaState: { mic: false, cam: false, screen: false },
        });

        _triggerRecordingRestart(classId);

        // Notify students about teacher presence
        if (isTeacherOrAdmin(user.role)) {
          meetingNs.to(`meeting-${classId}`).emit('teacherPresenceChanged', { isPresent: true });
        }

        // ─────────────────────────────────────────────────────────────────────
        // AUTO-RECORDING START (mediasoup/ffmpeg recorder)
        // ─────────────────────────────────────────────────────────────────────
        let currentRecordingState = { isRecording: false, recordingId: null, startedAt: null };
        
        try {
          const isRecActive = recordingSvc.isRecording(classId);
          if (isRecActive) {
            currentRecordingState = { 
              isRecording: true, 
              recordingId: recordingSvc.getRecordingId(classId),
              startedAt: recordingSvc.getRecordingStartedAt(classId)
            };
            console.log(`[SOCKET] ✅ Recording already active for class-${classId}`);
          } else {
            // ONLY AUTO-START RECORDING IF THE JOINING USER IS A TEACHER/ADMIN
            // This prevents recordings from starting early when a student joins the waiting room.
            if (isTeacherOrAdmin(user.role)) {
              console.log(`[SOCKET] 🎬 Starting recording for class-${classId} (joined by ${user.role} ${user.id})`);
              
              recordingSvc.startRecording(classId).then(res => {
                if (res.ok) {
                  meetingNs.to(`meeting-${classId}`).emit('recordingStateChanged', {
                    isRecording: true,
                    recordingId: res.recordingId,
                    startedAt: recordingSvc.getRecordingStartedAt(classId),
                  });
                  console.log(`[SOCKET] ✅ Recording started for class-${classId}`);
                }
              }).catch(err => {
                console.error(`[SOCKET] ❌ Recording start failed for class-${classId}:`, err.message);
              });
            } else {
              console.log(`[SOCKET] ⏳ Student joined early. Recording will start when teacher joins.`);
            }
          }
        } catch (err) {
          console.error(`[SOCKET] ❌ Failed to start recording for class-${classId}:`, err.message);
        }
        // ─────────────────────────────────────────────────────────────────────

         // Wire AudioLevelObserver → activeSpeakers broadcast
         const observer = mediasoupSvc.getActiveSpeakerObserver(classId);
         if (observer) {
           observer.removeAllListeners('volumes');
           observer.on('volumes', (volumes) => {
             const speakers = volumes.map(v => ({
               userId: _producerIdToUserId(v.producer.id, classId),
               level: v.volume,
             })).filter(s => s.userId);
             meetingNs.to(`meeting-${classId}`).emit('activeSpeakers', { speakers });
           });
           observer.on('silence', () => {
             meetingNs.to(`meeting-${classId}`).emit('activeSpeakers', { speakers: [] });
           });
         }

        ack({
          rtpCapabilities: mediasoupSvc.getRouterRtpCapabilities(classId),
          peers: peers.filter(p => p.userId !== String(user.id)),
          existingProducers,
          inWaitingRoom: false,
          isRecording: currentRecordingState.isRecording,
          recordingId: currentRecordingState.recordingId,
          startedAt: currentRecordingState.startedAt,
          classStartedAt: cls.started_at,
          classLanguage: cls.is_english_class ? 'english' : (cls.language || 'normal'),
        });

        // Flag to prevent duplicate auto-recording
        socket._autoRecordingScheduled = true;
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── getRtpCapabilities ────────────────────────────────────────────────────
    socket.on('getRtpCapabilities', async ({ classId }, ack) => {
      try {
        ack({ rtpCapabilities: mediasoupSvc.getRouterRtpCapabilities(classId) });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── sendMeetingChatMessage & getMeetingChatHistory ────────────────────────
    socket.on('sendMeetingChatMessage', async ({ message }, ack) => {
      try {
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');
        const room = state.getRoom(classId);
        if (!room) throw new Error('Room not found');

        room.messages = room.messages || [];

        // Always resolve batchId accurately from room or DB
        let batchId = room.batchId || room.classInfo?.batch_id;
        if (!batchId) {
          try {
            const clsRes = await pool.query('SELECT batch_id FROM live_classes WHERE id = $1', [classId]);
            if (clsRes.rows[0]?.batch_id) {
              batchId = clsRes.rows[0].batch_id;
              room.batchId = batchId;
            }
          } catch (_) {}
        }

        const msgData = {
          batch_id: batchId ? parseInt(batchId) : null,
          user_id: user.id,
          user_name: user.name,
          user_role: user.role,
          message: typeof message === 'string' ? message.trim() : (message?.message || ''),
          created_at: new Date().toISOString(),
          is_deleted: false
        };

        // Save to persistent SSD chatStorage
        let savedMsg = msgData;
        if (batchId) {
          try {
            const chatStorage = require('../utils/chatStorage');
            savedMsg = chatStorage.addMessage(batchId, msgData);
          } catch (e) {
            console.warn('[MEETING-SOCKET] chatStorage save error:', e.message);
          }
        }

        room.messages.push(savedMsg);

        const isEnglish = room.language?.toLowerCase() === 'english';

        if (isEnglish) {
          const isSenderStudent = user.role === 'student';
          if (isSenderStudent) {
            socket.emit('newMeetingChatMessage', savedMsg);
            for (const [peerId, peer] of room.peers.entries()) {
              if (isTeacherOrAdmin(peer.role) && peer.socketId) {
                meetingNs.to(peer.socketId).emit('newMeetingChatMessage', savedMsg);
              }
            }
          } else {
            meetingNs.to(`meeting-${classId}`).emit('newMeetingChatMessage', savedMsg);
          }
        } else {
          meetingNs.to(`meeting-${classId}`).emit('newMeetingChatMessage', savedMsg);
        }

        // CRITICAL: Also broadcast over root socket IO to `batch-${batchId}-standard` so normal Batch Chat page updates live!
        if (batchId && io) {
          io.to(`batch-${batchId}-standard`).emit('new-batch-message', { message: savedMsg });
        }

        if (typeof ack === 'function') ack({ ok: true, message: savedMsg });
      } catch (err) {
        if (typeof ack === 'function') ack({ error: err.message });
      }
    });

    socket.on('getMeetingChatHistory', async ({}, ack) => {
      try {
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');
        const room = state.getRoom(classId);
        if (!room) throw new Error('Room not found');

        let batchId = room.batchId || room.classInfo?.batch_id;
        if (!batchId) {
          try {
            const clsRes = await pool.query('SELECT batch_id FROM live_classes WHERE id = $1', [classId]);
            if (clsRes.rows[0]?.batch_id) {
              batchId = clsRes.rows[0].batch_id;
              room.batchId = batchId;
            }
          } catch (_) {}
        }

        let persistentMessages = [];
        if (batchId) {
          try {
            const chatStorage = require('../utils/chatStorage');
            persistentMessages = chatStorage.getMessagesWithinRetention(String(batchId), null, 16);
          } catch (e) {
            console.warn('[MEETING-SOCKET] chatStorage history load fallback error:', e.message);
          }
        }

        const combined = [...persistentMessages, ...room.messages];
        const uniqueMap = new Map();
        for (const m of combined) {
          if (m && m.id) uniqueMap.set(String(m.id), m);
        }
        const mergedMessages = Array.from(uniqueMap.values()).sort(
          (a, b) => new Date(a.created_at) - new Date(b.created_at)
        );

        const isEnglish = room.language?.toLowerCase() === 'english';

        if (isEnglish) {
          const isStudent = user.role === 'student';
          if (isStudent) {
            const filtered = mergedMessages.filter(m =>
              String(m.user_id) === String(user.id) || isTeacherOrAdmin(m.user_role)
            );
            if (typeof ack === 'function') ack({ messages: filtered });
          } else {
            if (typeof ack === 'function') ack({ messages: mergedMessages });
          }
        } else {
          if (typeof ack === 'function') ack({ messages: mergedMessages });
        }
      } catch (err) {
        if (typeof ack === 'function') ack({ error: err.message });
      }
    });

    // ── createWebRtcTransport ─────────────────────────────────────────────────
    socket.on('createWebRtcTransport', async ({ classId, direction }, ack) => {
      try {
        const peer = state.getPeer(classId, user.id);
        if (!peer) throw new Error('Not joined to room');
        const transport = await mediasoupSvc.createWebRtcTransport(classId, user.id, direction);
        ack(transport);
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── connectWebRtcTransport ────────────────────────────────────────────────
    socket.on('connectWebRtcTransport', async ({ transportId, dtlsParameters }, ack) => {
      try {
        await mediasoupSvc.connectTransport(transportId, dtlsParameters);
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── produce ──────────────────────────────────────────────────────────────
    socket.on('produce', async ({ transportId, kind, rtpParameters, appData }, ack) => {
      try {
        // Find which room this socket is in
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');

        const { producerId, closedProducerIds } = await mediasoupSvc.produce(
          classId, user.id, transportId, kind, rtpParameters, appData
        );

        // Notify other peers of closed producers (clean cleanup of defunct tracks)
        if (closedProducerIds && closedProducerIds.length > 0) {
          for (const pid of closedProducerIds) {
            socket.to(`meeting-${classId}`).emit('producerClosed', {
              producerId: pid,
              userId: user.id,
            });
          }
        }

        // Notify all other peers of new producer
        socket.to(`meeting-${classId}`).emit('newProducer', {
          producerId,
          userId: user.id,
          kind,
          appData,
        });

        ack({ producerId });

        // Broadcast updated media state to all peers
        _broadcastPeerMediaState(meetingNs, classId, user.id);
        _triggerRecordingRestart(classId);

        // Puppeteer recorder automatically records display output once active.
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── consume ──────────────────────────────────────────────────────────────
    socket.on('consume', async ({ transportId, producerId, rtpCapabilities }, ack) => {
      try {
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');

        const consumerParams = await mediasoupSvc.consume(
          classId, user.id, transportId, producerId, rtpCapabilities
        );
        ack(consumerParams);
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── resumeConsumer ────────────────────────────────────────────────────────
    socket.on('resumeConsumer', async ({ consumerId }, ack) => {
      try {
        await mediasoupSvc.resumeConsumer(consumerId);
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── pauseConsumer ─────────────────────────────────────────────────────────
    socket.on('pauseConsumer', async ({ consumerId }, ack) => {
      try {
        await mediasoupSvc.pauseConsumer(consumerId);
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── pauseProducer ─────────────────────────────────────────────────────────
    socket.on('pauseProducer', async ({ producerId }, ack) => {
      try {
        await mediasoupSvc.pauseProducer(producerId);
        state.updateProducerState(producerId, true);
        const classId = _getClassIdForSocket(socket.id);
        if (classId) {
          _broadcastPeerMediaState(meetingNs, classId, user.id);
          _triggerRecordingRestart(classId);
        }
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── resumeProducer ────────────────────────────────────────────────────────
    socket.on('resumeProducer', async ({ producerId }, ack) => {
      try {
        const classId = _getClassIdForSocket(socket.id);
        const producerInfo = state.getProducer(producerId);
        const peer = state.getPeer(classId, user.id);
        if (peer && peer.hostMuted && producerInfo && (producerInfo.kind === 'audio' || producerInfo.appData?.source === 'mic' || producerInfo.appData?.source === 'screenAudio')) {
          throw new Error('HOST_MUTED: You have been muted by the host.');
        }
        await mediasoupSvc.resumeProducer(producerId);
        state.updateProducerState(producerId, false);
        if (classId) {
          _broadcastPeerMediaState(meetingNs, classId, user.id);
          _triggerRecordingRestart(classId);
        }
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── closeProducer ─────────────────────────────────────────────────────────
    socket.on('closeProducer', async ({ producerId }, ack) => {
      try {
        const classId = _getClassIdForSocket(socket.id);
        const producerInfo = state.getProducer(producerId);
        if (producerInfo && String(producerInfo.userId) !== String(user.id)) {
          throw new Error('Unauthorized: not your producer');
        }
        await mediasoupSvc.closeProducer(producerId);
        if (classId) {
          meetingNs.to(`meeting-${classId}`).emit('producerClosed', {
            producerId,
            userId: user.id,
          });
          _broadcastPeerMediaState(meetingNs, classId, user.id);
          _triggerRecordingRestart(classId);
        }
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── setPreferredLayers ────────────────────────────────────────────────────
    socket.on('setPreferredLayers', async ({ consumerId, spatialLayer, temporalLayer }, ack) => {
      try {
        await mediasoupSvc.setPreferredLayers(consumerId, spatialLayer, temporalLayer);
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── raiseHand ─────────────────────────────────────────────────────────────
    socket.on('raiseHand', async ({}, ack) => {
      try {
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');
        const queue = state.raiseHand(classId, user.id, user.name);
        meetingNs.to(`meeting-${classId}`).emit('handQueueUpdate', { queue });
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── lowerHand ─────────────────────────────────────────────────────────────
    socket.on('lowerHand', async ({ targetUserId }, ack) => {
      try {
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');
        const userIdToLower = targetUserId && isTeacherOrAdmin(user.role) ? targetUserId : user.id;
        const queue = state.lowerHand(classId, userIdToLower);
        meetingNs.to(`meeting-${classId}`).emit('handQueueUpdate', { queue });
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── muteParticipant ───────────────────────────────────────────────────────
    socket.on('muteParticipant', async ({ targetUserId }, ack) => {
      try {
        console.log(`[SOCKET-MUTE] Host requested mute for user ${targetUserId}`);
        if (!isTeacherOrAdmin(user.role)) throw new Error('Not authorized');
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');

        const targetProducers = state.getProducersByUser(classId, targetUserId)
          .filter(p => p.appData?.source === 'mic' || p.appData?.source === 'screenAudio');
        console.log(`[SOCKET-MUTE] Found ${targetProducers.length} mic/screenAudio producers for user ${targetUserId}`);

        for (const p of targetProducers) {
          console.log(`[SOCKET-MUTE] Pausing producer ${p.producerId} on backend...`);
          await mediasoupSvc.pauseProducer(p.producerId);
          state.updateProducerState(p.producerId, true);
        }

        const peer = state.getPeer(classId, targetUserId);
        if (peer) {
          peer.hostMuted = true;
        }

        const targetSocketId = userSocketMap.get(String(targetUserId));
        console.log(`[SOCKET-MUTE] targetSocketId for user ${targetUserId} is ${targetSocketId}`);
        if (targetSocketId) {
          console.log(`[SOCKET-MUTE] Emitting forcedMute to socket ${targetSocketId}`);
          meetingNs.to(targetSocketId).emit('forcedMute', { muteAll: false });
        }

        notifyMobileSocketForMute(io, classId, targetUserId, false);
        _broadcastPeerMediaState(meetingNs, classId, targetUserId);
        _triggerRecordingRestart(classId);
        ack({ ok: true });
      } catch (err) {
        console.error(`[SOCKET-MUTE] Error muting user ${targetUserId}:`, err.message);
        ack({ error: err.message });
      }
    });

    // ── muteAllStudents ──────────────────────────────────────────────────────
    socket.on('muteAllStudents', async ({}, ack) => {
      try {
        console.log(`[SOCKET-MUTE] Host requested mute all students in room`);
        if (!isTeacherOrAdmin(user.role)) throw new Error('Not authorized');
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');

        const peers = state.getPeerList(classId);
        console.log(`[SOCKET-MUTE] Found ${peers.length} peers in room`);
        for (const peer of peers) {
          // Don't mute other teachers or admins
          if (isTeacherOrAdmin(peer.role)) {
            console.log(`[SOCKET-MUTE] Skipping moderator peer ${peer.userId}`);
            continue;
          }
          
          const targetProducers = state.getProducersByUser(classId, peer.userId)
            .filter(p => p.appData?.source === 'mic' || p.appData?.source === 'screenAudio');
          console.log(`[SOCKET-MUTE] Peer student ${peer.userId} has ${targetProducers.length} mic/screenAudio producers`);

          for (const p of targetProducers) {
            console.log(`[SOCKET-MUTE] Pausing student producer ${p.producerId} on backend...`);
            await mediasoupSvc.pauseProducer(p.producerId);
            state.updateProducerState(p.producerId, true);
          }

          const peerObj = state.getPeer(classId, peer.userId);
          if (peerObj) {
            peerObj.hostMuted = true;
          }
          
          const targetSocketId = userSocketMap.get(String(peer.userId));
          console.log(`[SOCKET-MUTE] targetSocketId for user ${peer.userId} is ${targetSocketId}`);
          if (targetSocketId) {
            console.log(`[SOCKET-MUTE] Emitting forcedMute to socket ${targetSocketId}`);
            meetingNs.to(targetSocketId).emit('forcedMute', { muteAll: true });
          }

          notifyMobileSocketForMute(io, classId, peer.userId, true);
          _broadcastPeerMediaState(meetingNs, classId, peer.userId);
        }
        ack({ ok: true });
      } catch (err) {
        console.error(`[SOCKET-MUTE] Error in muteAllStudents:`, err.message);
        ack({ error: err.message });
      }
    });

    // ── requestUnmute ─────────────────────────────────────────────────────────
    socket.on('requestUnmute', async ({ targetUserId }, ack) => {
      try {
        if (!isTeacherOrAdmin(user.role)) throw new Error('Not authorized');
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');

        const peer = state.getPeer(classId, targetUserId);
        if (peer) {
          peer.hostMuted = false;
        }

        const targetSocketId = userSocketMap.get(String(targetUserId));
        if (targetSocketId) {
          meetingNs.to(targetSocketId).emit('unmuteRequested', {
            requestedBy: user.id,
            requestedByName: user.name,
          });
        }
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── removeParticipant ─────────────────────────────────────────────────────
    socket.on('removeParticipant', async ({ targetUserId }, ack) => {
      try {
        if (!isTeacherOrAdmin(user.role)) throw new Error('Not authorized');
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');

        const targetSocketId = userSocketMap.get(String(targetUserId));
        if (targetSocketId) {
          const targetSocket = meetingNs.sockets.get(targetSocketId);
          if (targetSocket) {
            targetSocket.emit('denied', { reason: 'Removed by host' });
            targetSocket.leave(`meeting-${classId}`);
            targetSocket.disconnect(true);
          }
        }
        _cleanupPeer(classId, targetUserId);
        meetingNs.to(`meeting-${classId}`).emit('peerLeft', { userId: targetUserId });
        _triggerRecordingRestart(classId);
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── admitWaiting ──────────────────────────────────────────────────────────
    socket.on('admitWaiting', async ({ targetUserId }, ack) => {
      try {
        if (!isTeacherOrAdmin(user.role)) throw new Error('Not authorized');
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');
        state.removeFromWaiting(classId, targetUserId);
        const targetSocketId = userSocketMap.get(String(targetUserId));
        if (targetSocketId) {
          meetingNs.to(targetSocketId).emit('admitted', {});
        }
        meetingNs.to(`meeting-${classId}`).emit('waitingRoomUpdate', {
          waiting: state.getWaiting(classId),
        });
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── denyWaiting ───────────────────────────────────────────────────────────
    socket.on('denyWaiting', async ({ targetUserId }, ack) => {
      try {
        if (!isTeacherOrAdmin(user.role)) throw new Error('Not authorized');
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');
        state.removeFromWaiting(classId, targetUserId);
        const targetSocketId = userSocketMap.get(String(targetUserId));
        if (targetSocketId) {
          meetingNs.to(targetSocketId).emit('denied', { reason: 'Denied by host' });
        }
        meetingNs.to(`meeting-${classId}`).emit('waitingRoomUpdate', {
          waiting: state.getWaiting(classId),
        });
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── startScreenShare ──────────────────────────────────────────────────────
    socket.on('startScreenShare', async ({}, ack) => {
      try {
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');
        // Screen-share producer is handled via the regular 'produce' event
        // This event just broadcasts intent for UI purposes
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── stopScreenShare ───────────────────────────────────────────────────────
    socket.on('stopScreenShare', async ({}, ack) => {
      try {
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');
        // Close BOTH screen video AND screen audio producers
        // Filtering only for 'screen' previously left 'screenAudio' as an orphan!
        const screenProducers = state.getProducersByUser(classId, user.id)
          .filter(p => p.appData?.source === 'screen' || p.appData?.source === 'screenAudio');
        for (const p of screenProducers) {
          await mediasoupSvc.closeProducer(p.producerId);
          meetingNs.to(`meeting-${classId}`).emit('producerClosed', {
            producerId: p.producerId,
            userId: user.id,
          });
          console.log(`[SOCKET] Closed screen producer ${p.producerId} (source=${p.appData?.source}) for user ${user.id}`);
        }
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── toggleBackgroundBlur ──────────────────────────────────────────────────
    socket.on('toggleBackgroundBlur', async ({ isBlurOn }, ack) => {
      try {
        const classId = _getClassIdForSocket(socket.id);
        if (!classId) throw new Error('Not in a room');
        state.updatePeerBlurState(classId, user.id, isBlurOn);
        _broadcastPeerMediaState(meetingNs, classId, user.id);
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── changeLayout ──────────────────────────────────────────────────────────
     socket.on('changeLayout', async ({ layout }, ack) => {
       try {
         const classId = _getClassIdForSocket(socket.id);
         if (!classId) throw new Error('Not in a room');
         
         // Broadcast layout change to ALL clients in the room
         socket.to(`meeting-${classId}`).emit('layoutChanged', { layout });
         
         // Also emit to the sender
         socket.emit('layoutChanged', { layout });
         
         if (ack) ack({ ok: true });
       } catch (err) {
         if (ack) ack({ error: err.message });
       }
     });

    // ── startRecording ────────────────────────────────────────────────────────
    socket.on('startRecording', async ({ classId }, ack) => {
      try {
        if (!isTeacherOrAdmin(user.role)) throw new Error('Not authorized');
        if (!classId) {
          const cid = _getClassIdForSocket(socket.id);
          if (!cid) throw new Error('Not in a room');
          classId = cid;
        }
        const isRecActive = recordingSvc.isRecording(classId);
        if (isRecActive) {
          return ack({ ok: true, recordingId: recordingSvc.getRecordingId(classId) });
        }
        const result = await recordingSvc.startRecording(classId);
        meetingNs.to(`meeting-${classId}`).emit('recordingStateChanged', {
          isRecording: true,
          recordingId: result.recordingId,
          startedAt: recordingSvc.getRecordingStartedAt(classId),
        });
        ack({ ok: true, recordingId: result.recordingId });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── stopRecording ─────────────────────────────────────────────────────────
    socket.on('stopRecording', async ({ classId }, ack) => {
      try {
        if (!isTeacherOrAdmin(user.role)) throw new Error('Not authorized');
        if (!classId) {
          const cid = _getClassIdForSocket(socket.id);
          if (!cid) throw new Error('Not in a room');
          classId = cid;
        }
        await recordingSvc.stopRecording(classId);
        meetingNs.to(`meeting-${classId}`).emit('recordingStateChanged', {
          isRecording: false,
          recordingId: null,
          startedAt: null,
        });
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── endClass ──────────────────────────────────────────────────────────────
    socket.on('endClass', async ({ classId }, ack) => {
      try {
        if (!isTeacherOrAdmin(user.role)) throw new Error('Not authorized to end class');

        // Stop recording (server-side)
        try {
          if (recordingSvc.isRecording(classId)) {
            await recordingSvc.stopRecording(classId);
            console.log(`[SOCKET] Recording stopped for class-${classId}`);
          }
        } catch (err) {
          console.error(`[SOCKET] Error stopping recording on endClass:`, err.message);
        }

        // Close the mediasoup room in memory + DB
        await mediasoupSvc.closeRoom(classId);

        // Process units completion. This is the single source of truth for
        // marking the class completed + deducting student units. We do NOT
        // pre-mark status='completed' here because that would make
        // processClassCompletion short-circuit and skip unit deduction.
        const classUnitController = require('../controllers/classUnitController');
        await classUnitController.processClassCompletion(classId, true);

        meetingNs.to(`meeting-${classId}`).emit('classEnded', {
          reason: 'ended_by_host'
        });

        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    });

    // ── disconnect ────────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      const userId = socket.user?.id;
      if (!userId) return;

      // Check if this socket is still the current socket for this user.
      // If a new socket has already taken over (reconnect), skip peer cleanup
      // to avoid removing the newly-rejoined peer.
      const currentSocketId = userSocketMap.get(String(userId));
      if (currentSocketId && currentSocketId !== socket.id) {
        console.log(`👤 [/meeting] stale disconnect ignored: user ${userId} (new socket ${currentSocketId} active)`);
        socketUserMap.delete(socket.id);
        return;
      }

      socketUserMap.delete(socket.id);
      if (userSocketMap.get(String(userId)) === socket.id) {
        userSocketMap.delete(String(userId));
      }

      // Find which room this user was in and clean up
      const allRooms = state.getAllRooms();
      for (const room of allRooms) {
        if (room.peers.has(String(userId))) {
          const classId = room.classId;
          const userRole = socket.user?.role;

          console.log(`👤 [/meeting] user ${userId} disconnected from room-${classId}. Scheduling peer cleanup in 30 seconds...`);

          setTimeout(async () => {
            try {
              // Check if the user has re-established a connection to /meeting
              const currentSocketId = userSocketMap.get(String(userId));
              if (currentSocketId) {
                const activeSocket = meetingNs.sockets.get(currentSocketId);
                if (activeSocket && activeSocket.connected) {
                  console.log(`👤 [/meeting] user ${userId} reconnected (socket ${currentSocketId}) during 30s grace — canceling cleanup`);
                  return;
                }
              }

              // Check if the user has an active mobile share connection
              if (hasActiveMobileShare(io, classId, userId)) {
                console.log(`👤 [/meeting] user ${userId} keeping peer session alive due to active mobile-share socket (after 30s grace)`);
                return;
              }

              // Re-verify peer is still in the room (e.g. not cleaned up by another join or explicit left)
              const r = state.getRoom(classId);
              if (!r || !r.peers.has(String(userId))) {
                console.log(`👤 [/meeting] peer ${userId} already cleaned up or no longer in room-${classId} — skipping delayed cleanup`);
                return;
              }

              console.log(`👤 [/meeting] user ${userId} cleanup executed after 30s grace period`);
              _cleanupPeer(classId, userId);
              meetingNs.to(`meeting-${classId}`).emit('peerLeft', { userId });
              _triggerRecordingRestart(classId);

              // Update teacher last seen if teacher/admin disconnects
              if (isTeacherOrAdmin(userRole)) {
                meetingNs.to(`meeting-${classId}`).emit('teacherPresenceChanged', { isPresent: false });
                pool.query(
                  `UPDATE live_classes SET teacher_last_seen_at = NOW() WHERE id = $1 AND instructor_id = $2`,
                  [classId, userId]
                ).catch(e => console.error('Error updating teacher last seen:', e));
              }

              // Close room if empty
              const updatedRoom = state.getRoom(classId);
              if (updatedRoom && updatedRoom.peers.size === 0) {
                setTimeout(async () => {
                  const r2 = state.getRoom(classId);
                  if (r2 && r2.peers.size === 0) {
                    console.log(`[SOCKET] Room class-${classId} is empty. Waiting 15m grace period before auto-close.`);
                    await mediasoupSvc.closeRoom(classId).catch(console.error);
                  }
                }, 15 * 60 * 1000);
              }
            } catch (err) {
              console.error('Error in delayed peer cleanup:', err.message);
            }
          }, 30000);

          break;
        }
      }

      console.log(`👤 [/meeting] disconnected: user ${userId} socket ${socket.id}`);
    });
  });

  return meetingNs;
}

// ── Broadcast a user's current mediaState to all peers in the room ────────
function _broadcastPeerMediaState(meetingNs, classId, userId) {
  const peer = state.getPeer(classId, userId);
  if (peer) {
    meetingNs.to(`meeting-${classId}`).emit('peerMediaStateChanged', {
      userId: String(userId),
      mediaState: { ...peer.mediaState },
    });
  }
}

// Helper to trigger FFmpeg composite grid restart on state change
function _triggerRecordingRestart(classId) {
  if (recordingSvc.isRecording(classId)) {
    recordingSvc._tryStartFfmpeg(classId).catch(err => {
      console.error(`[SOCKET] Recording restart failed for class-${classId}:`, err.message);
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ─────────────────────────────────────────────────────────────────────────────

function _getClassIdForSocket(socketId) {
  const allRooms = state.getAllRooms();
  for (const room of allRooms) {
    for (const peer of room.peers.values()) {
      if (peer.socketId === socketId) return room.classId;
    }
  }
  return null;
}

function _producerIdToUserId(producerId, classId) {
  const info = state.getProducer(producerId);
  return info?.userId || null;
}

function _cleanupPeer(classId, userId) {
  // Close transports first (which automatically closes producers and consumers in mediasoup)
  const peer = state.getPeer(classId, userId);
  if (peer) {
    if (peer.sendTransportId) {
      mediasoupSvc.closeTransport(peer.sendTransportId).catch(() => {});
    }
    if (peer.recvTransportId) {
      mediasoupSvc.closeTransport(peer.recvTransportId).catch(() => {});
    }
  }

  // Close producers explicitly to be safe
  const prods = state.getProducersByUser(classId, userId);
  for (const p of prods) {
    mediasoupSvc.closeProducer(p.producerId).catch(() => {});
  }
  state.lowerHand(classId, userId);
  state.removeFromWaiting(classId, userId);
  state.removePeer(classId, userId);
}

function notifyMobileSocketForMute(io, classId, targetUserId, muteAll = false) {
  try {
    console.log(`[SOCKET-MUTE] Target user ${targetUserId} muted. Emitting forcedMute to mobile socket on /mobile-share...`);
    const mobileShareNs = io.of('/mobile-share');
    for (const [, msSocket] of mobileShareNs.sockets) {
      if (msSocket.data?.role === 'mobile' && String(msSocket.data?.meetingId) === String(classId)) {
        if (!msSocket.data?.userId || String(msSocket.data?.userId) === String(targetUserId)) {
          msSocket.emit('forcedMute', { muteAll });
          console.log(`[SOCKET-MUTE] Emitted forcedMute (muteAll: ${muteAll}) to mobile socket ${msSocket.id} for user ${targetUserId}`);
        }
      }
    }
  } catch (e) {
    console.error('[SOCKET-MUTE] Error in notifyMobileSocketForMute:', e.message);
  }
}

function hasActiveMobileShare(io, classId, userId) {
  try {
    const mobileShareNs = io.of('/mobile-share');
    for (const [, socket] of mobileShareNs.sockets) {
      if (
        socket.data?.role === 'mobile' &&
        String(socket.data?.meetingId) === String(classId) &&
        (socket.data?.userId === null ||
         socket.data?.userId === undefined ||
         socket.data?.userId === 'undefined' ||
         socket.data?.userId === 'null' ||
         String(socket.data?.userId) === String(userId)) &&
        socket.connected
      ) {
        return true;
      }
    }
  } catch (err) {
    console.error('Error in hasActiveMobileShare:', err.message);
  }
  return false;
}

async function cleanupMeetingPeerIfDisconnected(io, classId, userId) {
  console.log(`👤 [meetingSocket] Scheduling background peer cleanup check for ${userId} in 15 seconds...`);
  setTimeout(async () => {
    try {
      // Check if the user's socket is currently connected to /meeting
      const meetingSocketId = userSocketMap.get(String(userId));
      if (meetingSocketId) {
        const meetingNs = io.of('/meeting');
        const socket = meetingNs.sockets.get(meetingSocketId);
        if (socket && socket.connected) {
          console.log(`👤 [meetingSocket] User ${userId} is still connected to /meeting during delayed cleanup check — skipping cleanup`);
          return;
        }
      }

      // Also check if they reconnected their /mobile-share socket
      const mobileShareNs = io.of('/mobile-share');
      let hasMobile = false;
      for (const [, s] of mobileShareNs.sockets) {
        if (
          s.data?.role === 'mobile' &&
          String(s.data?.meetingId) === String(classId) &&
          String(s.data?.userId) === String(userId) &&
          s.connected
        ) {
          hasMobile = true;
          break;
        }
      }
      if (hasMobile) {
        console.log(`👤 [meetingSocket] User ${userId} re-established active mobile-share socket during delayed cleanup check — skipping cleanup`);
        return;
      }

      // Re-verify peer is still in the room
      const r = state.getRoom(classId);
      if (!r || !r.peers.has(String(userId))) {
        console.log(`👤 [meetingSocket] peer ${userId} already cleaned up or no longer in room-${classId} during delayed cleanup check`);
        return;
      }

      console.log(`👤 [meetingSocket] User ${userId} has no active connections after 15s grace — cleaning up peer from room-${classId}`);

      _cleanupPeer(classId, userId);

      const meetingNs = io.of('/meeting');
      meetingNs.to(`meeting-${classId}`).emit('peerLeft', { userId });
      _triggerRecordingRestart(classId);

      // Close room if empty
      const room = state.getRoom(classId);
      if (room && room.peers.size === 0) {
        setTimeout(async () => {
          const r2 = state.getRoom(classId);
          if (r2 && r2.peers.size === 0) {
            console.log(`[SOCKET] Room class-${classId} is empty after background mobile disconnect. Waiting 15m grace.`);
            await mediasoupSvc.closeRoom(classId).catch(console.error);
          }
        }, 15 * 60 * 1000);
      }
    } catch (err) {
      console.error('Error in delayed cleanupMeetingPeerIfDisconnected:', err.message);
    }
  }, 15000);
}

module.exports = { mountMeetingNamespace, cleanupMeetingPeerIfDisconnected };
