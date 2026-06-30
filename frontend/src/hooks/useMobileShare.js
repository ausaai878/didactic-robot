import { useState, useEffect, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import useMeetingStore from '../stores/meetingStore';

/** True when running inside our Android WebView app */
function isAndroidApp() {
  return !!(window.AndroidBridge && typeof window.AndroidBridge.isAndroidApp === 'function');
}

/**
 * useMobileShare — hook for mobile screen sharing using WebRTC P2P connection
 */
export default function useMobileShare(onTrackReceived, onStopped, onTrackChanged) {
  const [isWaiting, setIsWaiting]     = useState(false);
  const [isConnected, setIsConnected] = useState(false);

  // Refs
  const socketRef    = useRef(null);
  const pcRef        = useRef(null);
  const streamRef    = useRef(null);
  const activeRef    = useRef(false);
  const debounceTimeoutRef = useRef(null);

  const onTrackRef   = useRef(onTrackReceived);
  const onStoppedRef = useRef(onStopped);

  useEffect(() => { onTrackRef.current = onTrackReceived; }, [onTrackReceived]);
  useEffect(() => { onStoppedRef.current = onStopped; }, [onStopped]);

  // ── cleanup ────────────────────────────────────────────────────────────
  const cleanup = useCallback((triggerStopped = false) => {
    if (!activeRef.current) return;
    activeRef.current = false;

    console.log('[MobileShare] cleanup() triggerStopped=', triggerStopped);
    try { delete window.getMobileShareSocket; } catch (_) {}

    if (debounceTimeoutRef.current) {
      clearTimeout(debounceTimeoutRef.current);
      debounceTimeoutRef.current = null;
    }

    // Stop Android service if inside app
    if (isAndroidApp()) {
      try { window.AndroidBridge.stopScreenShare(); } catch (_) {}
    }

    // Close PeerConnection
    if (pcRef.current) {
      try {
        pcRef.current.getSenders().forEach(s => {
          try { pcRef.current.removeTrack(s); } catch (_) {}
        });
        pcRef.current.close();
      } catch (_) {}
      pcRef.current = null;
    }

    // Stop local stream copy
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
      streamRef.current = null;
    }

    // Disconnect socket
    const sock = socketRef.current;
    if (sock) {
      try { sock.emit('stop-share'); } catch (_) {}
      try { sock.disconnect(); } catch (_) {}
      socketRef.current = null;
    }

    setIsWaiting(false);
    setIsConnected(false);

    if (triggerStopped) {
      try { onStoppedRef.current?.(); } catch (_) {}
    }
  }, []);

  // ── startWaiting ──────────────────────────────────────────────────────
  const startWaiting = useCallback((meetingId, userId) => {
    if (activeRef.current) {
      console.warn('[MobileShare] already active, ignoring startWaiting');
      return;
    }
    activeRef.current = true;
    setIsWaiting(true);
    setIsConnected(false);

    console.log('[MobileShare] startWaiting, meetingId=', meetingId, 'isAndroidApp=', isAndroidApp());

    // 1. Trigger native screen capture if inside Android app
    if (isAndroidApp()) {
      const initialMicOn = useMeetingStore.getState().isMicOn;
      console.log('[MobileShare] Calling AndroidBridge.startScreenShare() with meetingId:', meetingId, 'userId:', userId, 'initialMicOn:', initialMicOn);
      try {
        window.AndroidBridge.startScreenShare(meetingId, userId ? String(userId) : null, initialMicOn);
      } catch (e) {
        console.warn('[MobileShare] startScreenShare fallback:', e);
        try {
          window.AndroidBridge.startScreenShare(meetingId, userId ? String(userId) : null);
        } catch (e2) {
          try {
            window.AndroidBridge.startScreenShare(meetingId);
          } catch (e3) {
            console.error('[MobileShare] startScreenShare completely failed:', e3);
          }
        }
      }
    }

    // 2. Connect to backend /mobile-share namespace
    const backendUrl = (import.meta.env.VITE_API_URL || '').replace(/\/api\/?$/, '') || window.location.origin;
    console.log('[MobileShare] Connecting socket to:', backendUrl + '/mobile-share');

    const sock = io(`${backendUrl}/mobile-share`, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      timeout: 20000,
      forceNew: true,
    });
    socketRef.current = sock;

    sock.on('connect', () => {
      window.getMobileShareSocket = () => sock;
      console.log('[MobileShare] Socket connected, emitting web-waiting with meetingId:', meetingId, 'userId:', userId);
      sock.emit('web-waiting', { meetingId, userId });
    });

    sock.on('web-registered', () => {
      console.log('[MobileShare] web-registered ack received');
      if (isAndroidApp()) {
        toast('Waiting for mobile screen capture…', { icon: '📱', duration: 5000 });
      } else {
        toast('Open the Android app and tap "Start Screen Share"', { icon: '📱', duration: 8000 });
      }
    });

    const createPeerConnection = () => {
      if (pcRef.current) {
        try { pcRef.current.close(); } catch (_) {}
        pcRef.current = null;
      }

      console.log('[MobileShare] Creating PeerConnection...');
      const pcConfig = {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          {
            urls: 'turn:31.97.60.80:3478',
            username: 'lmsuser',
            credential: 'lmspass123'
          }
        ],
        sdpSemantics: 'unified-plan'
      };

      const pc = new RTCPeerConnection(pcConfig);
      pcRef.current = pc;

      // Handle ICE Candidates
      pc.onicecandidate = (event) => {
        if (event.candidate && socketRef.current) {
          console.log('[MobileShare] Sending local ICE candidate');
          socketRef.current.emit('signal', {
            candidate: event.candidate.candidate,
            sdpMid: event.candidate.sdpMid,
            sdpMLineIndex: event.candidate.sdpMLineIndex
          });
        }
      };

      pc.oniceconnectionstatechange = () => {
        console.log('[MobileShare] ICE Connection State Changed:', pc.iceConnectionState);
        if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
          console.warn('[MobileShare] WebRTC Connection lost/failed — requesting ICE restart from mobile app');
          socketRef.current?.emit('signal', { type: 'ice-restart' });
        }
      };

      // Handle remote tracks
      pc.ontrack = (event) => {
        console.log('[MobileShare] Remote track received:', event.track.kind);
        
        if (!streamRef.current) {
          streamRef.current = new MediaStream();
        }
        
        const currentTracks = streamRef.current.getTracks();
        const hasTrack = currentTracks.some(t => t.id === event.track.id);
        if (!hasTrack) {
          streamRef.current.addTrack(event.track);
        }

        if (debounceTimeoutRef.current) {
          clearTimeout(debounceTimeoutRef.current);
        }

        debounceTimeoutRef.current = setTimeout(() => {
          console.log('[MobileShare] Invoking onTrackReceived with accumulated stream. Tracks count:', streamRef.current.getTracks().length);
          onTrackRef.current?.(streamRef.current);
        }, 150);
      };

      return pc;
    };

    sock.on('mobile-connected', () => {
      console.log('[MobileShare] mobile-connected event received');
      if (!activeRef.current) return;

      toast.success('Mobile connected! Establishing P2P stream…', { icon: '📱' });
      setIsConnected(true);
      setIsWaiting(false);
      createPeerConnection();
    });

    // ── WebRTC Signaling channel ──────────────────────────────────────────
    sock.on('signal', async (data) => {
      if (!activeRef.current) return;

      try {
        if (data.type === 'offer') {
          console.log('[MobileShare] Received WebRTC offer');
          
          let pc = pcRef.current;
          if (!pc || pc.signalingState === 'closed' || pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') {
            console.log('[MobileShare] Creating fresh PeerConnection instance on incoming offer');
            pc = createPeerConnection();
          }

          await pc.setRemoteDescription(new RTCSessionDescription(data));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          console.log('[MobileShare] Sending WebRTC answer');
          sock.emit('signal', {
            type: 'answer',
            sdp: answer.sdp
          });
        } else if (data.candidate) {
          const pc = pcRef.current;
          if (pc && pc.signalingState !== 'closed') {
            console.log('[MobileShare] Received remote ICE candidate');
            await pc.addIceCandidate(new RTCIceCandidate({
              candidate: data.candidate,
              sdpMid: data.sdpMid,
              sdpMLineIndex: data.sdpMLineIndex
            }));
          }
        }
      } catch (err) {
        console.error('[MobileShare] Error handling signal payload:', err);
      }
    });

    sock.on('mobile-disconnected', () => {
      console.log('[MobileShare] mobile-disconnected received');
      toast('Mobile screen share ended', { icon: '📱' });
      cleanup(true);
    });

    sock.on('stop-stream', () => {
      console.log('[MobileShare] stop-stream received');
      cleanup(true);
    });

    sock.on('disconnect', (reason) => {
      console.log('[MobileShare] Socket disconnected reason=', reason);
    });
  }, [cleanup]);

  const stopWaiting = useCallback(() => {
    console.log('[MobileShare] stopWaiting called');
    cleanup(true);
  }, [cleanup]);

  useEffect(() => {
    return () => { cleanup(false); };
  }, [cleanup]);

  return { isWaiting, isConnected, startWaiting, stopWaiting };
}
