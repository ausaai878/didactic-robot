/**
 * useMeeting.js — Core hook managing the full mediasoup-client lifecycle.
 *
 * Lifecycle:
 *   1. Connect /meeting socket (JWT)
 *   2. joinRoom → get rtpCapabilities → device.load()
 *   3. Create send + recv WebRTC transports
 *   4. Produce local tracks (if teacher or unmuted student)
 *   5. Consume existing producers + subscribe to newProducer
 *   6. Apply simulcast layer optimizations (off-screen pause, layer selection)
 *   7. Teardown on classEnded / leave
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { Device } from 'mediasoup-client';
import { useAuthStore } from '../stores/authStore';
import useMeetingStore from '../stores/meetingStore';
import {
  connectMeetingSocket,
  disconnectMeetingSocket,
  meeting as socketMeeting,
} from '../services/meetingSocket';
import toast from 'react-hot-toast';

// Teacher simulcast encodings (3-layer H.264 simulcast) - Optimized for live communication
const TEACHER_VIDEO_ENCODINGS = [
  { rid: 'r0', scaleResolutionDownBy: 4, maxBitrate: 200_000, scalabilityMode: 'L1T3' },  // ~180p
  { rid: 'r1', scaleResolutionDownBy: 2, maxBitrate: 600_000, scalabilityMode: 'L1T3' },  // ~360p
  { rid: 'r2', scaleResolutionDownBy: 1, maxBitrate: 1_500_000, scalabilityMode: 'L1T3' }, // ~720p
];

const STUDENT_VIDEO_ENCODINGS = [
  { rid: 'r0', scaleResolutionDownBy: 4, maxBitrate: 150_000, scalabilityMode: 'L1T3' },
  { rid: 'r1', scaleResolutionDownBy: 2, maxBitrate: 500_000, scalabilityMode: 'L1T3' },
  { rid: 'r2', scaleResolutionDownBy: 1, maxBitrate: 1_000_000, scalabilityMode: 'L1T3' },
];

// Helper to maintain native track properties while applying ideal WebRTC constraints.
// CRITICAL: We MUST NOT pass mic tracks through Web Audio API createMediaStreamDestination,
// because Web Audio destination nodes strip browser/hardware Acoustic Echo Cancellation (AEC),
// causing severe microphone echo and screen share audio feedback loops!
function keepAudioTrackAlive(originalTrack) {
  if (originalTrack && typeof originalTrack.applyConstraints === 'function') {
    originalTrack.applyConstraints({
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    }).catch(err => console.warn('[AUDIO] Could not apply audio track constraints:', err));
  }
  return originalTrack;
}

function playHandRaiseChime() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioContext();
    
    const playTones = () => {
      const now = ctx.currentTime;
      
      // Tone 1
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(523.25, now); // C5
      gain1.gain.setValueAtTime(0, now);
      gain1.gain.linearRampToValueAtTime(0.15, now + 0.05);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.3);
      
      // Tone 2 (slightly offset)
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(659.25, now + 0.12); // E5
      gain2.gain.setValueAtTime(0, now + 0.12);
      gain2.gain.linearRampToValueAtTime(0.15, now + 0.17);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.12);
      osc2.stop(now + 0.45);
    };

    if (ctx.state === 'suspended') {
      ctx.resume().then(playTones).catch(err => {
        console.warn('[AUDIO] Failed to resume AudioContext:', err);
      });
    } else {
      playTones();
    }
  } catch (err) {
    console.warn('[AUDIO] Failed to play hand raise chime:', err);
  }
}

export function useMeeting(classId, onClassEnded, isModerator = false, classInfo = null) {
  const { user, token } = useAuthStore();
  const store = useMeetingStore();

  const [rejoinKey, setRejoinKey] = useState(0);
  const wasJoinedRef = useRef(false);

  // Non-serializable media objects live in refs
  const deviceRef = useRef(null);

  const sendTransportRef = useRef(null);
  const recvTransportRef = useRef(null);
  const localProducersRef = useRef({}); // source → mediasoup Producer
  const localConsumersRef = useRef({}); // producerId → mediasoup Consumer
  const consumerTracksRef = useRef({});  // producerId → MediaStreamTrack
  const originalStreamRef = useRef(null); // unblurred camera stream
  const micStreamRef = useRef(null);      // raw mic stream for cleanup
  const screenStreamRef = useRef(null);  // display-capture stream for local preview
  const latestScreenTrackRef = useRef(null);
  const cameraStartingRef = useRef(false);
  const micStartingRef = useRef(false);
  const networkPollRef = useRef(null);
  const socketRef = useRef(null);
  const prevQueueLengthRef = useRef(0);
  const isMuteCooldownRef = useRef(false);
  const muteCooldownTimeoutRef = useRef(null);
  const isMobileMicOverriddenRef = useRef(false);
  const startMicRef = useRef(null);
  const [cameraStream, setCameraStream] = useState(null);
  const [screenStream, setScreenStream] = useState(null);

  // isModerator comes from prop (passed by page) — sync into store immediately
  // so the join flow can read it from store.isModerator
  useEffect(() => {
    store.setModerator(isModerator);
    store.setClassId(classId);
    if (classInfo) store.setClassInfo(classInfo);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isModerator, classId, classInfo]);

  // ── Cleanup all resources ───────────────────────────────────────────────────
  const teardown = useCallback(() => {
    // Stop local tracks
    for (const producer of Object.values(localProducersRef.current)) {
      try { producer.close(); } catch (_) {}
    }
    localProducersRef.current = {};

    // Close consumers
    for (const consumer of Object.values(localConsumersRef.current)) {
      try { consumer.close(); } catch (_) {}
    }
    localConsumersRef.current = {};
    consumerTracksRef.current = {};

    // Close transports
    if (sendTransportRef.current) {
      try { sendTransportRef.current.close(); } catch (_) {}
      sendTransportRef.current = null;
    }
    if (recvTransportRef.current) {
      try { recvTransportRef.current.close(); } catch (_) {}
      recvTransportRef.current = null;
    }

    // Stop camera stream
    if (originalStreamRef.current) {
      originalStreamRef.current.getTracks().forEach((t) => t.stop());
      originalStreamRef.current = null;
      setCameraStream(null);
    }

    // Stop mic stream
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    // Stop screen share stream
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenStream(null);
    }

    if (networkPollRef.current) {
      clearInterval(networkPollRef.current);
      networkPollRef.current = null;
    }

    if (muteCooldownTimeoutRef.current) {
      clearTimeout(muteCooldownTimeoutRef.current);
      muteCooldownTimeoutRef.current = null;
    }
    isMuteCooldownRef.current = false;

    disconnectMeetingSocket();
    wasJoinedRef.current = false;
    store.reset();
  }, [store]);

  // ── Create WebRTC transport (send or recv) ──────────────────────────────────
  const createTransport = useCallback(async (direction) => {
    const params = await socketMeeting.createWebRtcTransport(classId, direction);
    if (params.error) throw new Error(params.error);

    const transport = direction === 'send'
      ? deviceRef.current.createSendTransport(params)
      : deviceRef.current.createRecvTransport(params);

    // Set TURN/STUN iceServers from server response
    // (already baked into params.iceServers by server)

    transport.on('connect', async ({ dtlsParameters }, callback, errback) => {
      try {
        await socketMeeting.connectWebRtcTransport(transport.id, dtlsParameters);
        callback();
      } catch (err) {
        errback(err);
      }
    });

    if (direction === 'send') {
      transport.on('produce', async ({ kind, rtpParameters, appData }, callback, errback) => {
        try {
          const { producerId } = await socketMeeting.produce(
            transport.id, kind, rtpParameters, appData
          );
          callback({ id: producerId });
        } catch (err) {
          errback(err);
        }
      });
    }

    transport.on('connectionstatechange', (state) => {
      console.log(`[WEBRTC] Transport (${direction}) connectionStateChanged: ${state}`);
      if (state === 'failed' || state === 'disconnected') {
        console.warn(`[WEBRTC] Transport (${direction}) ${state}. Triggering automatic transport recovery...`);
        setTimeout(() => {
          setRejoinKey((prev) => prev + 1);
        }, 1000);
      }
    });

    return transport;
  }, [classId]);

  // ── Consume a producer ──────────────────────────────────────────────────────
  const consumeProducer = useCallback(async (producerId, userId, kind, appData) => {
    if (!recvTransportRef.current || !deviceRef.current) return;
    if (localConsumersRef.current[producerId]) return; // already consuming

    try {
      const params = await socketMeeting.consume(
        recvTransportRef.current.id,
        producerId,
        deviceRef.current.rtpCapabilities
      );
      if (params.error) throw new Error(params.error);

      const consumer = await recvTransportRef.current.consume(params);
      localConsumersRef.current[producerId] = consumer;
      consumerTracksRef.current[producerId] = consumer.track;

      // Add to store
      store.addConsumer(producerId, {
        consumerId: consumer.id,
        userId,
        kind,
        appData,
        track: consumer.track,
      });

      // CRITICAL: Resume ALL consumers immediately — audio AND video.
      // Previously camera video was left paused, causing students to only see themselves.
      // ParticipantTile does NOT need to call resumeConsumer — we do it here.
      const isScreenShare = appData?.source === 'screen';
      const isScreenAudio = appData?.source === 'screenAudio';
      const isAudio = kind === 'audio';

      // Ensure the track is enabled immediately
      if (consumer.track) {
        consumer.track.enabled = true;
      }

      const resumeAndOptimize = async () => {
        try {
          await socketMeeting.resumeConsumer(consumer.id);
          console.log(`[CONSUME] ✅ Resumed ${kind} consumer (source: ${appData?.source}) for user ${userId}`);

          // Apply simulcast layer optimization based on layout
          if (kind === 'video' && consumer.type === 'simulcast') {
            const currentStore = useMeetingStore.getState();
            const isSpeaker = currentStore.activeSpeakers?.some(s => String(s.userId) === String(userId));
            const layer = isScreenShare || isSpeaker ? 2 : 0;
            await socketMeeting.setPreferredLayers(consumer.id, layer, 2).catch(() => {});
          }
        } catch (err) {
          console.error(`[CONSUME] Failed to resume consumer (${kind}/${appData?.source}):`, err);
        }
      };

      // Resume immediately to trigger keyframe feedback from the producer at startup
      await resumeAndOptimize();

      consumer.on('transportclose', () => {
        delete localConsumersRef.current[producerId];
        store.removeConsumer(producerId);
      });

      consumer.on('producerclose', () => {
        delete localConsumersRef.current[producerId];
        store.removeConsumer(producerId);
      });

      return consumer.track;
    } catch (err) {
      console.error(`Failed to consume ${kind} from ${userId}:`, err.message);
    }
  }, [store]);
  // ── Shared screen-share cleanup (avoids double-call between stopScreenShare and trackended) ──
  const cleanupScreenShare = useCallback(async () => {
    console.log('[MEETING] Cleaning up screen share');
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenStream(null);
    }
    
    // Close screen video producer
    const screenProducer = localProducersRef.current['screen'];
    if (screenProducer) {
      const pid = screenProducer.id;
      delete localProducersRef.current['screen'];
      store.removeLocalProducer('screen');
      try { screenProducer.close(); } catch (_) {}
      await socketMeeting.closeProducer(pid).catch(() => {});
      console.log('[MEETING] Screen video producer closed');
    }
    
    // Close screen audio producer
    const screenAudioProducer = localProducersRef.current['screenAudio'];
    if (screenAudioProducer) {
      const pid = screenAudioProducer.id;
      delete localProducersRef.current['screenAudio'];
      store.removeLocalProducer('screenAudio');
      try { screenAudioProducer.close(); } catch (_) {}
      await socketMeeting.closeProducer(pid).catch(() => {});
      console.log('[MEETING] Screen audio producer closed');
    }

    // If microphone was overridden by mobile native stream, close the mic producer and restore local mic
    if (isMobileMicOverriddenRef.current) {
      isMobileMicOverriddenRef.current = false;
      const micProducer = localProducersRef.current['mic'];
      if (micProducer) {
        const pid = micProducer.id;
        delete localProducersRef.current['mic'];
        store.removeLocalProducer('mic');
        try { micProducer.close(); } catch (_) {}
        await socketMeeting.closeProducer(pid).catch(() => {});
        console.log('[MEETING] Overridden mobile mic producer closed');
      }
      
      // Restore normal local microphone if it was enabled
      if (store.isMicOn) {
        if (startMicRef.current) {
          await startMicRef.current().catch(err => console.error('[MEETING] Failed to restore local mic:', err));
        }
      }
    }
    
    store.setScreenSharing(false);
    store.setScreenShare(null, null);
    store.setLayout('grid');
    // Notify others that layout should return to grid
    socketRef.current?.emit('changeLayout', { layout: 'grid' });
  }, [store]);
  // ── Produce local track ────────────────────────────────────────────────────
  const produceTrack = useCallback(async (track, source) => {
    if (!sendTransportRef.current) {
      console.error(`[PRODUCE] ❌ No send transport available for ${source} — cannot produce`);
      throw new Error('Send transport not available');
    }

    const isVideo = track.kind === 'video';
    const isScreenShare = source === 'screen';
    const isAudio = track.kind === 'audio';
    
    const encodings = isVideo
      ? (isScreenShare
          ? [{ maxBitrate: 2_500_000, maxFramerate: 30 }]  // High quality 2.5 Mbps screen sharing
          : (isModerator ? TEACHER_VIDEO_ENCODINGS : STUDENT_VIDEO_ENCODINGS)) // 3-layer simulcast for camera!
      : undefined;

    const producer = await sendTransportRef.current.produce({
      track,
      encodings,
      codecOptions: isVideo ? {
        videoGoogleStartBitrate: isScreenShare ? 1500 : 1000,
        videoGoogleMaxBitrate: isScreenShare ? 2500 : (isModerator ? 1800 : 1200),
        videoGoogleMinBitrate: 150,
      } : {
        opusStereo: false,
        opusDtx: false,  // CRITICAL FIX: Disable DTX so FFmpeg amix doesn't drop silent streams
        opusFec: true,  // Forward error correction
        opusMaxPlaybackRate: 48000,
        opusPtime: 20,  // 20ms packets for lower latency
      },
      appData: { source },
    });

    localProducersRef.current[source] = producer;
    store.setLocalProducer(source, producer.id);

    producer.on('trackended', () => {
      console.warn(`[PRODUCE] ⚠️ Track ended for source=${source}, producerId=${producer.id}`);
      if (source === 'screen') {
        cleanupScreenShare();
      }
      if (source === 'mic') {
        // Mic track died — clean up stale producer so toggleMic starts fresh
        console.warn('[PRODUCE] Mic track ended. Cleaning up stale mic producer.');
        delete localProducersRef.current['mic'];
        store.removeLocalProducer('mic');
        store.setMicOn(false);
        socketMeeting.closeProducer(producer.id).catch(() => {});
      }
      if (source === 'screenAudio') {
        console.warn('[PRODUCE] Screen audio track ended. Cleaning up.');
        delete localProducersRef.current['screenAudio'];
        store.removeLocalProducer('screenAudio');
        socketMeeting.closeProducer(producer.id).catch(() => {});
      }
    });

    console.log(`[PRODUCE] Created ${source} producer:`, {
      id: producer.id,
      kind: producer.kind,
      paused: producer.paused,
      rtpParameters: producer.rtpParameters.codecs[0]?.mimeType
    });

    return producer;
  }, [isModerator, store, cleanupScreenShare]);

  // ── Start camera ───────────────────────────────────────────────────────────
  const startCamera = useCallback(async () => {
    const isEnglish = store.classInfo?.language?.toLowerCase() === 'english';
    if (isEnglish && !isModerator) {
      console.warn('[CAMERA] Denied camera access in English class mode.');
      return;
    }
    if (cameraStartingRef.current) {
      console.warn('[CAMERA] Camera start already in progress');
      throw new Error('Camera start already in progress');
    }
    cameraStartingRef.current = true;
    try {
      // Always stop any leftover stream first to avoid device conflicts
      if (originalStreamRef.current) {
        originalStreamRef.current.getTracks().forEach((t) => t.stop());
        originalStreamRef.current = null;
      }
      // Also close any stale producer
      const staleProducer = localProducersRef.current['cam'];
      if (staleProducer) {
        const pid = staleProducer.id;
        try { staleProducer.close(); } catch (_) {}
        delete localProducersRef.current['cam'];
        store.removeLocalProducer('cam');
        await socketMeeting.closeProducer(pid).catch(() => {});
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        audio: false,
      });
      originalStreamRef.current = stream;
      setCameraStream(stream);
      const track = stream.getVideoTracks()[0];
      console.log('[CAMERA] got track:', track.id, 'readyState:', track.readyState, 'enabled:', track.enabled);
      // Ensure the track is enabled
      track.enabled = true;
      await produceTrack(track, 'cam');
      store.setCamOn(true);
      console.log('[CAMERA] producer created, isBackgroundBlurOn:', store.isBackgroundBlurOn);
    } catch (err) {
      store.setCamOn(false);
      store.setBackgroundBlur(false);
      if (originalStreamRef.current) {
        originalStreamRef.current.getTracks().forEach((t) => t.stop());
        originalStreamRef.current = null;
        setCameraStream(null);
      }
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        if (typeof window !== 'undefined' && window.AndroidBridge?.isAndroidApp?.()) {
          toast.error('Camera permission is blocked. Opening App Settings...', { duration: 1500 });
          setTimeout(() => {
            try { window.AndroidBridge.openAppSettings(); } catch (_) {}
          }, 500);
        } else {
          toast.error('Camera permission is blocked. Please allow camera access in browser settings.', { duration: 1500 });
        }
      } else {
        toast.error('Camera access denied', { duration: 1500 });
      }
      console.error('[CAMERA] error:', err);
      throw err;
    } finally {
      cameraStartingRef.current = false;
    }
  }, [produceTrack, store]);

  // ── Start mic ──────────────────────────────────────────────────────────────
  const startMic = useCallback(async () => {
    const isEnglish = store.classInfo?.language?.toLowerCase() === 'english';
    if (isEnglish && !isModerator) {
      console.warn('[MIC] Denied microphone access in English class mode.');
      return;
    }
    if (micStartingRef.current) {
      console.warn('[MIC] Microphone start already in progress');
      return;
    }
    micStartingRef.current = true;
    try {
      // Stop any previous mic stream to avoid leaking media devices
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      
      // Request microphone with optimal settings for live communication (explicit AEC & AGC)
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: { ideal: true },
          noiseSuppression: { ideal: true },
          autoGainControl: { ideal: true },
          sampleRate: 48000,
          channelCount: 1
        } 
      });
      
      micStreamRef.current = stream;
      const track = stream.getAudioTracks()[0];
      const aliveTrack = keepAudioTrackAlive(track);
      
      console.log('[MIC] Audio track obtained:', {
        id: aliveTrack.id,
        enabled: aliveTrack.enabled,
        readyState: aliveTrack.readyState,
        settings: aliveTrack.getSettings()
      });
      
      await produceTrack(aliveTrack, 'mic');
      store.setMicOn(true);
      store.setIsMutedByTeacher(false);
      console.log('[MIC] ✅ Microphone producer created');
    } catch (err) {
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        if (typeof window !== 'undefined' && window.AndroidBridge?.isAndroidApp?.()) {
          toast.error('Microphone permission is blocked. Opening App Settings...', { duration: 500 });
          setTimeout(() => {
            try { window.AndroidBridge.openAppSettings(); } catch (_) {}
          }, 500);
        } else {
          toast.error('Microphone permission is blocked. Please allow microphone access in browser settings and reload.', { duration: 500 });
        }
      } else if (err.message?.includes('Send transport not available')) {
        toast.error('Connection issue — reconnecting. Please try unmuting again.', { duration: 500 });
      } else {
        toast.error('Microphone failed: ' + (err.message || 'Unknown error'), { duration: 500 });
      }
      store.setMicOn(false);
      console.error('[MIC] Failed to start microphone:', err);
    } finally {
      micStartingRef.current = false;
    }
  }, [produceTrack, store]);
  startMicRef.current = startMic;

  // ── Stop camera ────────────────────────────────────────────────────────────
  const stopCamera = useCallback(async () => {
    const producer = localProducersRef.current['cam'];
    if (producer) {
      const producerId = producer.id;
      try { producer.close(); } catch (_) {}
      delete localProducersRef.current['cam'];
      store.removeLocalProducer('cam');
      await socketMeeting.closeProducer(producerId).catch(() => {});
    }
    // Stop and release ALL tracks on the stream to free the camera hardware
    if (originalStreamRef.current) {
      originalStreamRef.current.getTracks().forEach((t) => t.stop());
      originalStreamRef.current = null;
      setCameraStream(null);
    }
    store.setCamOn(false);
    store.setBackgroundBlur(false);
    console.log('[CAMERA] stopped, hardware released');
  }, [store]);

  // ── Stop mic ───────────────────────────────────────────────────────────────
  const stopMic = useCallback(async () => {
    const producer = localProducersRef.current['mic'];
    if (producer) {
      const producerId = producer.id;
      try { producer.close(); } catch (_) {}
      delete localProducersRef.current['mic'];
      store.removeLocalProducer('mic');
      await socketMeeting.closeProducer(producerId).catch(() => {});
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    store.setMicOn(false);
    console.log('[MIC] stopped, hardware released');
  }, [store]);



  // ── Toggle mic ─────────────────────────────────────────────────────────────
  const toggleMic = useCallback(async () => {
    if (isMuteCooldownRef.current) {
      toast('Mute cooldown active. Please wait.', { icon: '⏳' });
      return;
    }
    const producer = localProducersRef.current['mic'];
    if (producer) {
      // Guard: if the track is dead (ended), close the stale producer and start fresh
      if (producer.track && producer.track.readyState === 'ended') {
        console.warn('[MIC] ⚠️ Producer track is dead (readyState=ended). Closing stale producer and starting fresh mic.');
        const pid = producer.id;
        try { producer.close(); } catch (_) {}
        delete localProducersRef.current['mic'];
        store.removeLocalProducer('mic');
        await socketMeeting.closeProducer(pid).catch(() => {});
        // Fall through to "no active producer" path below to start fresh mic
      } else if (producer.paused) {
        if (producer.track) {
          producer.track.enabled = true;
        }
        await producer.resume();
        try {
          await socketMeeting.resumeProducer(producer.id);
          store.setMicOn(true);
          store.setIsMutedByTeacher(false);
          if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
            try { window.AndroidBridge.updateAudioState(true); } catch (_) {}
          }
        } catch (err) {
          console.warn('[MIC] failed to resume on server:', err.message);
          if (err.message.includes('HOST_MUTED')) {
            toast.error('You cannot unmute: Muted by host.', { icon: '🔇' });
            if (producer.track) {
              producer.track.enabled = false;
            }
            await producer.pause().catch(() => {});
            store.setMicOn(false);
            store.setIsMutedByTeacher(true);
            if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
              try { window.AndroidBridge.updateAudioState(false); } catch (_) {}
            }
          } else {
            store.setMicOn(true);
            store.setIsMutedByTeacher(false);
          }
        }
        return;
      } else {
        if (producer.track) {
          producer.track.enabled = false;
        }
        await producer.pause();
        await socketMeeting.pauseProducer(producer.id).catch(() => {});
        store.setMicOn(false);
        if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
          try { window.AndroidBridge.updateAudioState(false); } catch (_) {}
        }
        return;
      }
    }

    const screenAudioProducer = localProducersRef.current['screenAudio'];
    if (screenAudioProducer) {
      // Mobile screen sharing case: screenAudio contains both system audio and mic,
      // and we handle mic muting natively (via AndroidBridge) to prevent WebRTC pause/resume freeze.
      const nextState = !store.isMicOn;
      if (nextState) {
        try {
          await screenAudioProducer.resume().catch(() => {});
          await socketMeeting.resumeProducer(screenAudioProducer.id);
          store.setMicOn(true);
          store.setIsMutedByTeacher(false);
          if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
            try { window.AndroidBridge.updateAudioState(true); } catch (_) {}
          }
        } catch (err) {
          console.warn('[MIC] failed to resume screenAudio on server:', err.message);
          if (err.message.includes('HOST_MUTED')) {
            toast.error('You cannot unmute: Muted by host.', { icon: '🔇' });
            await screenAudioProducer.pause().catch(() => {});
            store.setMicOn(false);
            store.setIsMutedByTeacher(true);
            if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
              try { window.AndroidBridge.updateAudioState(false); } catch (_) {}
            }
          }
        }
      } else {
        await screenAudioProducer.pause().catch(() => {});
        await socketMeeting.pauseProducer(screenAudioProducer.id).catch(() => {});
        store.setMicOn(false);
        if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
          try { window.AndroidBridge.updateAudioState(false); } catch (_) {}
        }
      }
      return;
    }

    // No active producer, start normal mic
    await startMic();
    store.setIsMutedByTeacher(false);
  }, [startMic, store]);

  // ── Set mic state directly ──────────────────────────────────────────────────
  const setMicState = useCallback(async (isOn) => {
    console.log(`[useMeeting] setMicState(${isOn}) requested`);
    if (isOn && isMuteCooldownRef.current) {
      console.log(`[useMeeting] cannot setMicState(true) during mute cooldown`);
      toast('Mute cooldown active. Please wait.', { icon: '⏳' });
      return;
    }
    const isCurrentlyOn = store.isMicOn;
    if (isCurrentlyOn === isOn) {
      console.log(`[useMeeting] mic state is already ${isOn}, ignoring`);
      return;
    }

    const producer = localProducersRef.current['mic'];
    const screenAudioProducer = localProducersRef.current['screenAudio'];
    if (screenAudioProducer) {
      // Mobile screen sharing case: screenAudio contains both system audio and mic,
      // and we handle mic muting natively (via AndroidBridge) to prevent WebRTC pause/resume freeze.
      store.setMicOn(isOn);
      if (isOn) {
        store.setIsMutedByTeacher(false);
        await screenAudioProducer.resume().catch(() => {});
        await socketMeeting.resumeProducer(screenAudioProducer.id).catch(() => {});
      } else {
        await screenAudioProducer.pause().catch(() => {});
        await socketMeeting.pauseProducer(screenAudioProducer.id).catch(() => {});
      }
      if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
        try { window.AndroidBridge.updateAudioState(isOn); } catch (_) {}
      }
      return;
    }

    if (producer) {
      // Guard: if the track is dead (ended), close the stale producer and start fresh
      if (producer.track && producer.track.readyState === 'ended') {
        console.warn('[MIC-STATE] ⚠️ Producer track is dead. Closing stale producer.');
        const pid = producer.id;
        try { producer.close(); } catch (_) {}
        delete localProducersRef.current['mic'];
        store.removeLocalProducer('mic');
        await socketMeeting.closeProducer(pid).catch(() => {});
        // Fall through to "no active producer" path below
      } else if (isOn) {
        // OPTIMISTIC INSTANT UPDATE (0ms)
        store.setMicOn(true);
        store.setIsMutedByTeacher(false);
        if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
          try { window.AndroidBridge.updateAudioState(true); } catch (_) {}
        }

        if (producer.track) {
          producer.track.enabled = true;
        }
        producer.resume().catch(() => {});
        socketMeeting.resumeProducer(producer.id).catch((err) => {
          if (err.message?.includes('HOST_MUTED')) {
            store.setMicOn(false);
            store.setIsMutedByTeacher(true);
            if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
              try { window.AndroidBridge.updateAudioState(false); } catch (_) {}
            }
            toast.error('You cannot unmute: Muted by host.', { icon: '🔇', duration: 500 });
          }
        });
        return;
      } else {
        // OPTIMISTIC INSTANT UPDATE (0ms)
        store.setMicOn(false);
        if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
          try { window.AndroidBridge.updateAudioState(false); } catch (_) {}
        }

        if (producer.track) {
          producer.track.enabled = false;
        }
        producer.pause().catch(() => {});
        socketMeeting.pauseProducer(producer.id).catch(() => {});
        return;
      }
    }

    // No active producer, start normal mic
    if (isOn) {
      store.setMicOn(true);
      store.setIsMutedByTeacher(false);
      try {
        await startMic();
      } catch (err) {
        store.setMicOn(false);
      }
    } else {
      store.setMicOn(false);
      await stopMic();
    }
  }, [startMic, stopMic, store]);

  // ── Toggle camera ──────────────────────────────────────────────────────────
  const toggleCamera = useCallback(async () => {
    const isTurningOn = !store.isCamOn;
    store.setCamOn(isTurningOn);
    try {
      if (isTurningOn) {
        store.setBackgroundBlur(false);
        await startCamera();
      } else {
        await stopCamera();
      }
    } catch (err) {
      store.setCamOn(false);
      store.setBackgroundBlur(false);
      console.error('[CAMERA] Toggle failed:', err);
    }
  }, [store.isCamOn, startCamera, stopCamera, store]);

  const toggleBackgroundBlur = useCallback(async () => {
    const wasCamOn = store.isCamOn;
    const nextBlurState = !store.isBackgroundBlurOn;

    if (wasCamOn) {
      console.log('[BLUR-TOGGLE] Camera is currently ON. Orchestrating stopCamera -> blur state -> startCamera sequence...');
      // 1. Programmatically trigger existing Camera OFF action
      await stopCamera();

      // 2. Short pause to allow media tracks/hardware to fully release
      await new Promise((r) => setTimeout(r, 150));

      // 3. Update background blur state and sync with room
      store.setBackgroundBlur(nextBlurState);
      socketMeeting.toggleBackgroundBlur(nextBlurState).catch(() => {});

      // 4. Automatically trigger existing Camera ON action with blur pipeline
      try {
        await startCamera();
      } catch (err) {
        console.error('[BLUR-TOGGLE] Automatic camera restart failed:', err);
        store.setCamOn(false);
        store.setBackgroundBlur(false);
        socketMeeting.toggleBackgroundBlur(false).catch(() => {});
      }
    } else {
      // Camera is currently OFF — keep current behavior exactly as it is
      store.setBackgroundBlur(nextBlurState);
      socketMeeting.toggleBackgroundBlur(nextBlurState).catch(() => {});

      if (nextBlurState) {
        try {
          await startCamera();
        } catch (err) {
          store.setCamOn(false);
          store.setBackgroundBlur(false);
          socketMeeting.toggleBackgroundBlur(false).catch(() => {});
        }
      }
    }
  }, [store.isBackgroundBlurOn, store.isCamOn, startCamera, stopCamera, store]);

  // ── Start screen share ─────────────────────────────────────────────────────
  const startScreenShare = useCallback(async () => {
    const isEnglish = store.classInfo?.language?.toLowerCase() === 'english';
    if (isEnglish && !isModerator) {
      console.warn('[SCREEN] Denied screen sharing in English class mode.');
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      toast.error('Screen sharing is not supported on this device/browser');
      return;
    }
    try {
      // CRITICAL: restrictOwnAudio must be FALSE to capture tab audio
      // Default is TRUE which filters out audio from the capturing tab!
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { 
          width: { ideal: 1920 }, 
          height: { ideal: 1080 }, 
          frameRate: { ideal: 15, max: 20 },
          contentHint: 'detail'
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          // CRITICAL FIX: Allow capturing audio from the tab itself
          restrictOwnAudio: false,
        },
        // Alternative syntax for some browsers
        preferCurrentTab: false,
        selfBrowserSurface: 'exclude',
        systemAudio: 'include',
      });
      
      screenStreamRef.current = stream;
      setScreenStream(stream);
      
      const videoTracks = stream.getVideoTracks();
      const audioTracks = stream.getAudioTracks();
      
      console.log('[SCREEN] ✅ Screen share stream obtained:', {
        videoTracks: videoTracks.length,
        audioTracks: audioTracks.length,
        videoSettings: videoTracks[0]?.getSettings(),
        audioSettings: audioTracks[0]?.getSettings(),
        audioConstraints: audioTracks[0]?.getConstraints(),
      });
      
      // Produce video track
      if (videoTracks.length > 0) {
        const videoTrack = videoTracks[0];
        await produceTrack(videoTrack, 'screen');
        console.log('[SCREEN] ✅ Screen video producer created');
        
        // Setup onended handler to cleanup
        videoTrack.onended = () => {
          console.log('[SCREEN] Video track ended');
          screenStreamRef.current = null;
          setScreenStream(null);
          cleanupScreenShare();
        };
      }
      
      // Produce audio track if available (system audio)
      if (audioTracks.length > 0) {
        const audioTrack = audioTracks[0];
        const aliveAudioTrack = keepAudioTrackAlive(audioTrack);
        
        console.log('[SCREEN] ✅ Screen audio track found:', {
          id: aliveAudioTrack.id,
          label: aliveAudioTrack.label,
          enabled: aliveAudioTrack.enabled,
          muted: aliveAudioTrack.muted,
          readyState: aliveAudioTrack.readyState,
          settings: aliveAudioTrack.getSettings()
        });
        
        // Test if audio track actually has data
        try {
          const AudioContext = window.AudioContext || window.webkitAudioContext;
          const audioContext = new AudioContext();
          const source = audioContext.createMediaStreamSource(new MediaStream([audioTrack]));
          const analyser = audioContext.createAnalyser();
          source.connect(analyser);
          
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          
          // Check for audio levels
          const checkAudio = () => {
            analyser.getByteTimeDomainData(dataArray);
            const hasAudio = dataArray.some(value => Math.abs(value - 128) > 2);
            console.log('[SCREEN] Audio level check:', hasAudio ? 'DETECTED' : 'SILENT', 
              'Sample values:', dataArray.slice(0, 10));
          };
          
          setTimeout(checkAudio, 500);
          setTimeout(checkAudio, 1500);
          setTimeout(() => {
            audioContext.close();
          }, 3000);
        } catch (audioTestErr) {
          console.warn('[SCREEN] Could not test audio levels:', audioTestErr);
        }
        
        try {
          await produceTrack(aliveAudioTrack, 'screenAudio');
          console.log('[SCREEN] ✅ Screen audio producer created and sent to server');
          toast.success('🎬 Screen + Audio sharing active!', { 
            duration: 3000,
            icon: '🔊',
          });
        } catch (err) {
          console.error('[SCREEN] Failed to produce screen audio:', err);
          toast('🎬 Screen sharing started (audio failed to send)', { duration: 2000 });
        }
      } else {
        console.log('[SCREEN] ⚠️  No screen audio track (user may not have checked "Share audio" or browser doesn\'t support it)');
        toast('🎬 Screen sharing started', { 
          duration: 2500,
          icon: 'ℹ️',
        });
      }
      
      store.setScreenSharing(true);
      const screenProducer = localProducersRef.current['screen'];
      if (screenProducer) {
        store.setScreenShare(screenProducer.id, String(user?.id));
      }
      
    } catch (err) {
      if (err.name === 'NotAllowedError') {
        console.log('[SCREEN] User cancelled screen share');
      } else {
        toast.error('Screen share failed: ' + err.message);
        console.error('[SCREEN] Screen share failed:', err);
      }
    }
  }, [produceTrack, store, user, cleanupScreenShare]);

  // ── Start mobile screen share (from external stream) ────────────────────────
  const startMobileScreenShare = useCallback(async (stream) => {
    console.log('[useMeeting] startMobileScreenShare called, tracks:', stream?.getTracks().map(t => t.kind + ':' + t.readyState));
    try {
      if (!stream || stream.getTracks().length === 0) {
        throw new Error('Empty MediaStream received from mobile share');
      }

      const wasMicOn = store.isMicOn;
      console.log('[useMeeting] Pre-screenshare mic state was:', wasMicOn);

      // Stop normal camera
      await stopCamera();
      // Stop local microphone to prevent hardware conflict and capture natively on mobile instead
      await stopMic();

      screenStreamRef.current = stream;
      setScreenStream(stream);
      const videoTracks = stream.getVideoTracks();
      const audioTracks = stream.getAudioTracks();

      console.log('[useMeeting] mobile stream video tracks:', videoTracks.length, 'audio tracks:', audioTracks.length);

      if (videoTracks.length > 0) {
        const videoTrack = videoTracks[0];
        videoTrack.enabled = true; // Ensure track is active
        latestScreenTrackRef.current = videoTrack;
        console.log('[useMeeting] Producing video track:', videoTrack.label, 'readyState:', videoTrack.readyState);
        const producer = await produceTrack(videoTrack, 'screen');
        console.log('[useMeeting] ✅ Screen video track produced');

        // Check if track changed during production (race condition handling)
        if (latestScreenTrackRef.current && latestScreenTrackRef.current !== videoTrack) {
          console.log('[useMeeting] Track changed during production. Replacing with latest track:', latestScreenTrackRef.current.id);
          if (producer && !producer.closed) {
            await producer.replaceTrack({ track: latestScreenTrackRef.current }).catch(err => {
              console.error('[useMeeting] Failed to replace post-production track:', err);
            });
          }
        }

        videoTrack.onended = () => {
          console.log('[useMeeting] Screen video track ended');
          screenStreamRef.current = null;
          setScreenStream(null);
          cleanupScreenShare();
        };
      } else {
        console.warn('[useMeeting] No video tracks in mobile stream — canvas may not be rendering frames yet');
      }

      // If mobile stream has an audio track, produce it as the main 'mic' track
      if (audioTracks.length > 0) {
        const audioTrack = audioTracks[0];
        audioTrack.enabled = wasMicOn; // Match the pre-screenshare mic state!
        console.log('[useMeeting] Producing mobile native mic track as main mic:', audioTrack.label, 'enabled:', audioTrack.enabled);
        await produceTrack(audioTrack, 'mic');
        isMobileMicOverriddenRef.current = true;
        console.log('[useMeeting] ✅ Mobile native mic track produced successfully');
      } else {
        console.warn('[useMeeting] No audio tracks in mobile stream — native mic might be disabled');
      }

      store.setScreenSharing(true);
      const screenProducer = localProducersRef.current['screen'];
      if (screenProducer) {
        store.setScreenShare(screenProducer.id, String(user?.id));
        console.log('[useMeeting] ✅ Screen share producer set, id=', screenProducer.id);
      }
      toast.success('Mobile screen sharing active!');
    } catch (err) {
      console.error('[useMeeting] startMobileScreenShare failed:', err);
      toast.error('Mobile screen share failed: ' + err.message);
    }
  }, [produceTrack, store, user, cleanupScreenShare, stopCamera, stopMic]);

  // ── Replace mobile screen share track dynamically on rotation ───────────────
  const replaceMobileScreenShareTrack = useCallback(async (track) => {
    console.log('[useMeeting] replaceMobileScreenShareTrack called, trackId:', track?.id);
    
    // De-register onended on the old track before we replace it to prevent ending screen share
    const screenProducer = localProducersRef.current['screen'];
    if (screenProducer) {
      const oldTrack = screenProducer.track;
      if (oldTrack) {
        console.log('[useMeeting] Clearing onended listener on old screen track:', oldTrack.id);
        oldTrack.onended = null;
      }
    }

    latestScreenTrackRef.current = track;
    if (screenProducer && !screenProducer.closed && track) {
      try {
        await screenProducer.replaceTrack({ track });
        console.log('[useMeeting] ✅ Screen share track replaced successfully');

        // Attach onended handler to the new track
        track.onended = () => {
          console.log('[useMeeting] New screen video track ended');
          screenStreamRef.current = null;
          setScreenStream(null);
          cleanupScreenShare();
        };
      } catch (err) {
        console.error('[useMeeting] Failed to replace screen share track:', err);
      }
    }
  }, [cleanupScreenShare]);

  // ── Stop screen share ──────────────────────────────────────────────────────
  const stopScreenShare = useCallback(async () => {
    console.log('Stopping screen share...');
    await cleanupScreenShare();
  }, [cleanupScreenShare]);

  // ── Leave class ────────────────────────────────────────────────────────────
  const leaveClass = useCallback(() => {
    teardown();
    onClassEnded?.();
  }, [teardown, onClassEnded]);

  // ── End class (teacher) ───────────────────────────────────────────────────
  const endClass = useCallback(async () => {
    try {
      await socketMeeting.endClass(classId);
    } catch (err) {
      console.error('End class error:', err);
    }
    teardown();
    onClassEnded?.();
  }, [classId, teardown, onClassEnded]);

  // ── Network quality & low-bandwidth auto-adaptation polling ───────────────
  const startNetworkPolling = useCallback(() => {
    let wasLowBandwidth = false;

    networkPollRef.current = setInterval(async () => {
      if (!sendTransportRef.current && !recvTransportRef.current) return;
      try {
        let rtt = 0;
        let packetLoss = 0;
        let isUnstable = false;

        // 1. Inspect WebRTC transport stats
        const recvTransport = recvTransportRef.current;
        if (recvTransport) {
          const stats = await recvTransport.getStats().catch(() => null);
          if (stats) {
            stats.forEach(report => {
              if (report.type === 'candidate-pair' && report.state === 'succeeded') {
                rtt = (report.currentRoundTripTime || 0) * 1000; // in ms
              }
              if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                const lost = report.packetsLost || 0;
                const recvd = report.packetsReceived || 1;
                packetLoss = (lost / (lost + recvd)) * 100;
              }
            });
          }
        }

        // 2. Check navigator.connection fallback
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        const downlink = conn ? conn.downlink : 5;

        // Unstable connection criteria: RTT > 350ms OR packet loss > 6% OR downlink < 1.5 Mbps
        if (rtt > 350 || packetLoss > 6 || downlink < 1.5) {
          isUnstable = true;
        }

        if (isUnstable) {
          store.setLowBandwidth(true);
          store.setNetworkQuality(rtt > 600 ? 1 : 2);

          if (!wasLowBandwidth) {
            wasLowBandwidth = true;
            toast('Network volatile: Pausing camera video to protect Audio & Screen Share', {
              icon: '📡',
              duration: 5000,
            });
          }

          // Force-pause non-essential remote camera consumers to save bandwidth for Audio & Screen Share
          for (const [producerId, consumer] of Object.entries(localConsumersRef.current)) {
            if (consumer.kind === 'video' && consumer.appData?.source !== 'screen' && !consumer.paused) {
              await socketMeeting.pauseConsumer(consumer.id).catch(() => {});
            }
          }
        } else {
          store.setLowBandwidth(false);
          const quality = conn ? Math.min(4, Math.ceil(downlink / 2)) : 4;
          store.setNetworkQuality(quality);

          if (wasLowBandwidth) {
            wasLowBandwidth = false;
            toast('Network connection stabilized. Video restored.', {
              icon: '📶',
              duration: 3000,
            });

            // Automatically resume remote camera consumers
            for (const [producerId, consumer] of Object.entries(localConsumersRef.current)) {
              if (consumer.kind === 'video' && consumer.appData?.source !== 'screen' && consumer.paused) {
                await socketMeeting.resumeConsumer(consumer.id).catch(() => {});
              }
            }
          }
        }
      } catch (err) {
        console.warn('[NETWORK-POLL] Error polling network stats:', err.message);
      }
    }, 4000);
  }, [store]);

  // ── Socket event handlers ──────────────────────────────────────────────────
  const setupSocketListeners = useCallback((socket) => {
    socket.on('peerJoined', ({ userId, name, role, mediaState }) => {
      if (userId) {
        store.addPeer({ userId, name, role, mediaState });
      }
      
      // Play join sound notification
      try {
        const audio = new Audio('data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBTGH0fPTgjMGHm7A7+OZRQ0PVqzn77BdGgY+ltrywnElBSl+zPLaizsIGGS67OihTg0NUKXi8LhjHQU2jdXxzn0pBSh4yO/glUQMElyx6OyrVxQIQ5zd8sFuJAUuhM/z1YU1Bx1qvu7mnEoPDlOq5O+2YxwGN5DU8s1+KwYneMnw34xBCxNcsujirlgUB0Kb3fK/cCUFLoTP89OCNQccab/u5Z1LDw5TquTvt2McBjiP1PLNfiwGJ3jK8N+MQgsUXLLo4q5YFAdCm93yv3AmBS6Ez/PTgzQGHGm/7uWdSw8OU6rk77djGwU4j9Tyzn4sBSd4yvDfjEILFFyy6OKuWBQHQprd8r9wJgUuhM/z04M0BhxpveS+');
        audio.volume = 0.3;
        audio.play().catch(() => {}); // Ignore autoplay errors
      } catch (e) {}
      
      // Show toast notification  
      toast(`${name} joined`, { 
        icon: '👋', 
        duration: 2500,
        style: {
          background: '#10b981',
          color: '#fff',
        }
      });
    });

    socket.on('peerLeft', ({ userId }) => {
      const currentStore = useMeetingStore.getState();
      if (String(currentStore.screenShareUserId) === String(userId)) {
        console.log('Screen share presenter left. Resetting layout to grid.');
        store.setScreenShare(null, null);
        store.setLayout('grid');
      }

      store.removePeer(userId);
      // Remove consumers for this user
      for (const [producerId, c] of Object.entries(localConsumersRef.current)) {
        const consumerData = currentStore.consumers[producerId];
        if (consumerData && String(consumerData.userId) === String(userId)) {
          c.close();
          delete localConsumersRef.current[producerId];
          store.removeConsumer(producerId);
        }
      }
    });

    socket.on('newProducer', async ({ producerId, userId, kind, appData }) => {
      // Don't consume own producers
      const currentUser = useAuthStore.getState().user;
      if (currentUser && String(userId) === String(currentUser.id)) return;
      await consumeProducer(producerId, userId, kind, appData);

      if (kind === 'video' && appData?.source === 'screen') {
        store.setScreenShare(producerId, userId);
        store.setLayout('screen');
      }
    });

    socket.on('producerClosed', ({ producerId, userId }) => {
      console.log('Producer closed:', producerId, 'from user:', userId);
      
      const currentStore = useMeetingStore.getState();
      // Check if this was a screen share producer
      const wasScreenShare = currentStore.screenShareProducerId === producerId || 
                            currentStore.consumers[producerId]?.appData?.source === 'screen';
      
      if (wasScreenShare) {
        console.log('Screen share producer closed. Resetting layout to grid.');
        store.setScreenShare(null, null);
        store.setLayout('grid');
      }

      const consumer = localConsumersRef.current[producerId];
      if (consumer) {
        consumer.close();
        delete localConsumersRef.current[producerId];
      }
      store.removeConsumer(producerId);
    });

    socket.on('layoutChanged', ({ layout }) => {
      console.log('Layout change received:', layout);
      store.setLayout(layout);
      if (layout === 'grid') {
        // Clear screen share state when layout changes to grid
        store.setScreenShare(null, null);
      }
    });

    socket.on('activeSpeakers', ({ speakers }) => {
      store.setActiveSpeakers(speakers || []);
    });

    socket.on('peerMediaStateChanged', ({ userId, mediaState }) => {
      console.log(`[CLIENT-PEER-MEDIA-STATE] peerMediaStateChanged for user ${userId}:`, mediaState);
      const currentStore = useMeetingStore.getState();
      currentStore.updatePeerMediaState(userId, mediaState);
      const currentUser = useAuthStore.getState().user;
      if (userId && currentUser && String(userId) === String(currentUser.id)) {
        // Ignore echoes for ourselves since local updates are handled locally
        // and host-initiated mute actions are handled by the 'forcedMute' handler.
        return;
      }
    });

    socket.on('handQueueUpdate', ({ queue }) => {
      const newLen = (queue || []).length;
      if (newLen > prevQueueLengthRef.current) {
        playHandRaiseChime();
      }
      prevQueueLengthRef.current = newLen;
      store.setHandQueue(queue || []);
    });

    socket.on('teacherPresenceChanged', ({ isPresent }) => {
      store.setTeacherPresent(isPresent);
      if (!isPresent) {
        toast('Teacher connection lost. Waiting for reconnection...', { 
          icon: '⚠️', 
          duration: 10000 
        });
      } else {
        toast('Teacher has reconnected', { 
          icon: '✅', 
          duration: 3000 
        });
      }
    });

    socket.on('waitingRoomUpdate', ({ waiting }) => {
      store.setWaitingRoom(waiting || []);
    });

    socket.on('forcedMute', ({ muteAll } = {}) => {
      console.log('[CLIENT-FORCED-MUTE] Received forcedMute event from server, muteAll =', muteAll);
      const currentStore = useMeetingStore.getState();
      if (currentStore.isModerator) {
        console.log('[CLIENT-FORCED-MUTE] Moderator ignoring forcedMute');
        return;
      }

      try {
        const micProducer = localProducersRef.current['mic'];
        if (micProducer) {
          if (micProducer.track) {
            micProducer.track.enabled = false;
          }
          micProducer.pause().catch((e) => console.error('[CLIENT-FORCED-MUTE] Error pausing mic producer:', e.message));
        }
      } catch (err) {
        console.error('[CLIENT-FORCED-MUTE] Error processing micProducer pause:', err);
      }

      try {
        const screenAudioProducer = localProducersRef.current['screenAudio'];
        if (screenAudioProducer) {
          console.log('[CLIENT-FORCED-MUTE] screenAudio producer active. Pausing to mute.');
          screenAudioProducer.pause().catch(() => {});
          socketMeeting.pauseProducer(screenAudioProducer.id).catch(() => {});
        }
      } catch (err) {
        console.error('[CLIENT-FORCED-MUTE] Error processing screenAudioProducer pause:', err);
      }

      try {
        currentStore.setMicOn(false);
        currentStore.setIsMutedByTeacher(true);
      } catch (err) {
        console.error('[CLIENT-FORCED-MUTE] Error updating store states:', err);
      }
      
      try {
        if (muteAll) {
          console.log('[CLIENT-FORCED-MUTE] Showing mute-all toast');
          toast('Host has muted all particapants. Mute and then unmute to speak', { icon: '🔇', duration: 500 });
        } else {
          console.log('[CLIENT-FORCED-MUTE] Showing individual-mute toast');
          toast('Your microphone was muted by the host', { icon: '🔇', duration: 500 });
        }
      } catch (err) {
        console.error('[CLIENT-FORCED-MUTE] Error displaying toast:', err);
      }
      
      try {
        if (typeof window !== 'undefined' && window.AndroidBridge?.updateAudioState) {
          window.AndroidBridge.updateAudioState(false);
        }
      } catch (_) {}
    });

    socket.on('unmuteRequested', ({ requestedByName }) => {
      const name = requestedByName || 'The host';
      toast(`${name} is asking you to unmute`, { duration: 500, icon: '🎤' });
    });

    socket.on('recordingStateChanged', ({ isRecording, recordingId, startedAt }) => {
      store.setRecording(isRecording, recordingId, startedAt);
      // Only show toast to moderator to avoid noise for students
      if (isModerator) {
        if (isRecording) toast('Recording started', { icon: '🔴' });
        else toast('Recording stopped', { icon: '⏹' });
      }
    });

    socket.on('classEnded', async () => {
      toast('The class has ended');

      // Refresh user credits for teachers
      const auth = useAuthStore.getState();
      if (auth.user?.role === 'teacher') {
        await auth.refreshUser().catch(console.error);
      }

      teardown();
      onClassEnded?.();
    });

    socket.on('session-invalidated', ({ message }) => {
      toast.error(message || 'Session expired');
      teardown();
      onClassEnded?.();
    });

    socket.on('denied', ({ reason }) => {
      toast.error(reason || 'You were removed from the room');
      teardown();
    });

    socket.on('disconnect', (reason) => {
      console.warn('[Meeting socket] disconnected:', reason);
      store.setConnected(false);
    });

    socket.on('connect', () => {
      store.setConnected(true);
      if (wasJoinedRef.current) {
        console.log('[SOCKET] Reconnected! Attempting session resumption...');
        // Attempt to rejoin the room with resumption
        socket.emit('joinRoom', { classId }, (response) => {
          if (response && response.resumed) {
            console.log('[SOCKET] ✅ Session resumed successfully! Keeping WebRTC transports alive.');
            toast.success('Connection restored! Session resumed.');
            if (response.peers) {
              store.setPeers((response.peers || []).filter((p) => p && p.userId));
            }
          } else {
            console.warn('[SOCKET] ❌ Session resumption failed. Rebuilding meeting state...');
            toast('Re-establishing connection...', { icon: '🔄' });
            setRejoinKey(k => k + 1);
          }
        });
      }
    });
  }, [user, store, consumeProducer, teardown, onClassEnded, setRejoinKey, classId]);

  // ── Main effect — connect and join ─────────────────────────────────────────
  useEffect(() => {
    if (!classId || !token || !user) return;

    let active = true;

    async function join() {
      store.setJoining(true);
      store.setError(null);

      try {
        // 1. Connect socket
        const socket = connectMeetingSocket(token);
        socketRef.current = socket;
        await new Promise((resolve, reject) => {
          socket.on('connect', resolve);
          socket.on('connect_error', reject);
          socket.on('error', reject);
          if (socket.connected) resolve();
        });

        if (!active) return;
        store.setConnected(true);
        setupSocketListeners(socket);

        // 2. Join room
        const joinResult = await socketMeeting.joinRoom(classId);
        if (joinResult.error) throw new Error(joinResult.error);
        if (!active) return;

        const { rtpCapabilities, peers, existingProducers, isRecording, recordingId, startedAt, classStartedAt, classLanguage } = joinResult;

        // 3. Load device
        const device = new Device();
        await device.load({ routerRtpCapabilities: rtpCapabilities });
        deviceRef.current = device;

        // 4. Create transports
        sendTransportRef.current = await createTransport('send');
        recvTransportRef.current = await createTransport('recv');

        // Update store
        store.setPeers((peers || []).filter((p) => p && p.userId));
        if (store.isBackgroundBlurOn) {
          socketMeeting.toggleBackgroundBlur(true).catch(() => {});
        }
        store.setRecording(isRecording, recordingId, startedAt);
        store.setClassInfo({
          ...store.classInfo,
          started_at: classStartedAt || store.classInfo?.started_at,
          startedAt: classStartedAt || store.classInfo?.startedAt,
          language: classLanguage || store.classInfo?.language || 'English',
        });

        // 5. Produce local tracks if teacher/moderator
        // Camera is OFF by default — teacher must manually enable it
        if (isModerator) {
          await startMic();
          // startCamera() is NOT called here — teacher joins with cam off
          store.setCamOn(false);
        }

        // 6. Consume all existing producers
        // Wait briefly for recv transport to fully connect before consuming
        // Without this, the first consumeProducer can fail with DTLS not ready
        if ((existingProducers || []).length > 0) {
          await new Promise(r => setTimeout(r, 500));
        }
        for (const prod of (existingProducers || [])) {
          if (!active) break;
          console.log(`[useMeeting] Consuming existing producer: ${prod.kind} from user ${prod.userId} (source: ${prod.appData?.source})`);
          await consumeProducer(prod.producerId, prod.userId, prod.kind, prod.appData);

          if (prod.kind === 'video' && prod.appData?.source === 'screen') {
            console.log(`[useMeeting] Existing screen share found. Restoring screen layout.`);
            store.setScreenShare(prod.producerId, prod.userId);
            store.setLayout('screen');
          }
        }
        console.log(`[useMeeting] ✅ Consumed ${(existingProducers || []).length} existing producer(s)`);

        store.setJoining(false);
        store.setJoined(true);
        wasJoinedRef.current = true;

        // 7. Start network quality polling
        startNetworkPolling();

      } catch (err) {
        if (!active) return;
        console.error('[useMeeting] join error:', err);
        store.setError(err.message);
        store.setJoining(false);
        toast.error('Failed to join meeting: ' + err.message);
      }
    }

    join();

    return () => {
      active = false;
      teardown();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, token, rejoinKey]);

  return {
    // State from store (expose convenience getters)
    isConnected: store.isConnected,
    isJoining: store.isJoining,
    isJoined: store.isJoined,
    error: store.error,
    peers: store.peers,
    consumers: store.consumers,
    localProducers: store.localProducers,
    activeSpeakers: store.activeSpeakers,
    isMicOn: store.isMicOn,
    isCamOn: store.isCamOn,
    isScreenSharing: store.isScreenSharing,
    isRecording: store.isRecording,
    handQueue: store.handQueue,
    networkQuality: store.networkQuality,
    isLowBandwidth: store.isLowBandwidth,

    // Track refs (for attaching to <video> elements)
    consumerTracks: consumerTracksRef,

    // Actions
    toggleMic,
    setMicState,
    toggleCamera,
    toggleBackgroundBlur,
    startMic,
    stopMic,
    startCamera,
    stopCamera,
    startScreenShare,
    startMobileScreenShare,
    replaceMobileScreenShareTrack,
    stopScreenShare,
    leaveClass,
    endClass,

    // Socket actions
    raiseHand: () => {
      const user = useAuthStore.getState().user;
      if (user?.id) {
        const queue = store.handQueue || [];
        if (!queue.some(h => String(h.userId) === String(user.id))) {
          store.setHandQueue([...queue, { userId: user.id, name: user.name, role: user.role, raisedAt: new Date().toISOString() }]);
        }
      }
      socketMeeting.raiseHand();
    },
    lowerHand: (targetUserId) => {
      const user = useAuthStore.getState().user;
      const targetId = targetUserId || user?.id;
      if (targetId) {
        const queue = store.handQueue || [];
        store.setHandQueue(queue.filter(h => String(h.userId) !== String(targetId)));
      }
      socketMeeting.lowerHand(targetUserId);
    },
    muteParticipant: (userId) => socketMeeting.muteParticipant(userId),
    muteAllStudents: () => socketMeeting.muteAllStudents(),
    requestUnmute: (userId) => socketMeeting.requestUnmute(userId),
    removeParticipant: (userId) => socketMeeting.removeParticipant(userId),
    setPreferredLayers: (consumerId, spatialLayer, temporalLayer) =>
      socketMeeting.setPreferredLayers(consumerId, spatialLayer, temporalLayer),
    pauseConsumer: (consumerId) => socketMeeting.pauseConsumer(consumerId),
    resumeConsumer: (consumerId) => socketMeeting.resumeConsumer(consumerId),

    // Recording
    startRecording: () => socketMeeting.startRecording(classId),
    stopRecording: () => socketMeeting.stopRecording(classId),

    // Expose producer refs for background blur
    localProducersRef,
    originalStreamRef,
    screenStreamRef,
    cameraStream,
    screenStream,
  };
}

export default useMeeting;
