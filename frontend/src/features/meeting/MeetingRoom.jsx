import { Component, useCallback, useEffect, useRef, useState, useMemo, memo } from 'react';
import useMeeting from '../../hooks/useMeeting';
import useMeetingStore from '../../stores/meetingStore';
import { useAuthStore } from '../../stores/authStore';
import useBackgroundBlur from '../../hooks/useBackgroundBlur';
import useMobileShare from '../../hooks/useMobileShare';
import { getMeetingSocket } from '../../services/meetingSocket';
import usePiP from '../../hooks/usePiP';
import { isRecorderBot, hideRecorderBotUI } from '../../utils/isRecorderBot';
import TileGrid from './TileGrid';
import MediaControlBar from './MediaControlBar';
import ScreenShareOverlay from './ScreenShareOverlay';
import RaiseHandQueue from './RaiseHandQueue';
import NetworkQualityIndicator from './NetworkQualityIndicator';
import ParticipantsList from './ParticipantsList';
import BatchChatOverlay from './BatchChatOverlay';
import AudioRenderer from './AudioRenderer';
import './meeting.css';

// ── Error Boundary — catches any JS crash and shows a recoverable UI ──────────
// Without this, any component crash = blank white screen with no way to recover.
class MeetingErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, info) {
    console.error('[MeetingErrorBoundary] Caught crash:', error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          position: 'fixed', inset: 0, background: '#0f1117',
          display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
          color: '#fff', gap: '16px', padding: '24px', textAlign: 'center'
        }}>
          <div style={{ fontSize: '48px' }}>⚠️</div>
          <h2 style={{ margin: 0 }}>Something went wrong</h2>
          <p style={{ opacity: 0.7, maxWidth: '300px' }}>
            {this.state.error?.message || 'An unexpected error occurred in the meeting room.'}
          </p>
          <button
            onClick={() => window.location.reload()}
            style={{
              background: '#6366f1', color: '#fff', border: 'none',
              borderRadius: '8px', padding: '12px 24px', fontSize: '16px',
              cursor: 'pointer', fontWeight: '600'
            }}
          >
            Rejoin Meeting
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}


function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const ClassTimer = memo(function ClassTimer() {
  const [elapsed, setElapsed] = useState(0);
  const isJoined = useMeetingStore(s => s.isJoined);
  const classInfo = useMeetingStore(s => s.classInfo);

  useEffect(() => {
    if (!isJoined) return;
    
    const updateTimer = () => {
      const startTime = classInfo?.started_at || classInfo?.startedAt;
      if (startTime) {
        const diff = Math.max(0, Math.floor((Date.now() - new Date(startTime).getTime()) / 1000));
        setElapsed(diff);
      } else {
        setElapsed(prev => prev + 1);
      }
    };
    
    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [isJoined, classInfo]);

  return <span className="meet-timer" aria-live="polite">{formatTime(elapsed)}</span>;
});

const RecordingTimer = memo(function RecordingTimer() {
  const isRecording = useMeetingStore(s => s.isRecording);
  const startedAt = useMeetingStore(s => s.recordingStartedAt);
  const [recElapsed, setRecElapsed] = useState(0);

  useEffect(() => {
    if (!isRecording || !startedAt) {
      setRecElapsed(0);
      return;
    }

    const updateTimer = () => {
      const diff = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
      setRecElapsed(diff);
    };

    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [isRecording, startedAt]);

  const { user } = useAuthStore();
  const isModerator = user?.role === 'teacher' || user?.role === 'admin' || user?.role === 'sub_admin';
  if (!isRecording || !isModerator) return null;

  return (
    <span className="meet-rec-badge" data-testid="recording-badge" aria-label="Recording in progress">
      <span className="meet-rec-dot" aria-hidden="true" />
      REC {formatTime(recElapsed)}
    </span>
  );
});

function TeacherAbsenceOverlay() {
  return (
    <div className="teacher-absence-overlay">
      <div className="teacher-absence-content">
        <div className="teacher-absence-icon">⚠️</div>
        <h3>Teacher connection lost</h3>
        <p>Waiting for the teacher to reconnect. Please stay in the class.</p>
        <div className="teacher-absence-spinner"></div>
      </div>
    </div>
  );
}

function MobileShareModal({ isConnected, onCancel }) {
  return (
    <div className="meet-modal-backdrop" role="dialog" aria-modal="true">
      <div className="meet-modal" style={{ textAlign: 'center' }}>
        <h3>Share from Mobile App</h3>
        {!isConnected ? (
          <>
            <p>Ensure the Android app's background service is running.</p>
            <p style={{ fontSize: '13px', color: '#999', marginBottom: '20px' }}>
              Connecting to local stream...
            </p>
            <div className="meet-modal-actions" style={{ justifyContent: 'center' }}>
              <button className="meet-modal-cancel" onClick={onCancel}>Cancel</button>
            </div>
          </>
        ) : (
          <>
            <p style={{ color: '#10b981', fontWeight: 'bold' }}>Mobile App Connected!</p>
            <p>Screen sharing will begin shortly...</p>
          </>
        )}
      </div>
    </div>
  );
}

function EndClassModal({ onConfirm, onCancel }) {
  return (
    <div className="meet-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="end-class-title">
      <div className="meet-modal">
        <h3 id="end-class-title">End class for everyone?</h3>
        <p>All participants will be disconnected and the class will be marked as completed.</p>
        <div className="meet-modal-actions">
          <button className="meet-modal-cancel" onClick={onCancel} autoFocus>Cancel</button>
          <button className="meet-modal-confirm" onClick={onConfirm} data-testid="confirm-end-class-btn">End Class</button>
        </div>
      </div>
    </div>
  );
}

const Icons = {
  Hand: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="24" height="24">
      <path d="M21 7c0-1.1-.9-2-2-2h-2V3c0-1.1-.9-2-2-2s-2 .9-2 2v7.47l-1.21-2.09c-.55-.95-1.77-1.28-2.72-.72-.95.55-1.28 1.77-.72 2.72l3.23 5.6C12.18 17.88 13.97 19 16 19h2c2.76 0 5-2.24 5-5V7zm-2 7c0 1.65-1.35 3-3 3h-2c-1.15 0-2.24-.63-2.82-1.63l-3.22-5.6 1.73 2.99V3c0-.55.45-1 1-1s1 .45 1 1v6h2V3c0-.55.45-1 1-1s1 .45 1 1v6h2V7c0-.55.45-1 1-1s1 .45 1 1v7z"/>
    </svg>
  ),
  People: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="24" height="24">
      <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>
    </svg>
  ),
  Chat: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="24" height="24">
      <path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/>
    </svg>
  ),
  Leave: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="24" height="24">
      <path d="M10.09 15.59L11.5 17l5-5-5-5-1.41 1.41L12.67 11H3v2h9.67l-2.58 2.59zM19 3H5c-1.11 0-2 .9-2 2v4h2V5h14v14H5v-4H3v4c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/>
    </svg>
  )
};

function MeetingRoomInner({
  classId,
  batchId,
  isModerator: propModerator,
  classInfo: propClassInfo,
  onEnded,
}) {
  const { user } = useAuthStore();
  const store = useMeetingStore();
  const isModerator = !!propModerator;
  const isRecorder = isRecorderBot();
  const [showEndModal, setShowEndModal] = useState(false);
  const [isScreenFocused, setIsScreenFocused] = useState(false);

  // Robust mobile detection: check AndroidBridge, userAgent, and viewport width
  const checkIsMobile = () => {
    if (typeof window === 'undefined') return false;
    if (window.AndroidBridge) return true;
    if (/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) return true;
    return window.innerWidth <= 768;
  };
  const [isMobile, setIsMobile] = useState(checkIsMobile);

  const handInQueue = store.handQueue.some((h) => String(h.userId) === String(user?.id));
  const isOwnHandUp = handInQueue;

  // Hide UI for recorder bot
  useEffect(() => {
    if (isRecorder) {
      hideRecorderBotUI();
    }
  }, [isRecorder]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setIsMobile(checkIsMobile());
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleFocus = useCallback(() => {
    setIsScreenFocused(prev => {
      const newVal = !prev;
      if (typeof window !== 'undefined') {
        const elem = document.documentElement;
        if (newVal) {
          if (elem.requestFullscreen) {
            elem.requestFullscreen().catch(() => {});
          } else if (elem.webkitRequestFullscreen) {
            elem.webkitRequestFullscreen().catch(() => {});
          }
        } else {
          if (document.fullscreenElement || document.webkitFullscreenElement) {
            if (document.exitFullscreen) {
              document.exitFullscreen().catch(() => {});
            } else if (document.webkitExitFullscreen) {
              document.webkitExitFullscreen().catch(() => {});
            }
          }
        }
      }
      return newVal;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleFullscreenChange = () => {
      const isFull = !!(document.fullscreenElement || document.webkitFullscreenElement);
      if (!isFull) {
        setIsScreenFocused(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  const handleEnded = useCallback(() => {
    onEnded?.();
  }, [onEnded]);

  const meeting = useMeeting(classId, handleEnded, isModerator, propClassInfo);

  const { isSupported: isPiPSupported, isActive: isPiPActive, enterPiP, exitPiP } = usePiP({
    isMicOn: store.isMicOn,
    isCamOn: store.isCamOn,
    isScreenSharing: store.isScreenSharing,
    onToggleMic: () => meeting?.toggleMic(),
    onToggleCamera: () => meeting?.toggleCamera(),
    onToggleScreenShare: () => {
      if (store.isScreenSharing) {
        meeting?.stopScreenShare();
      } else {
        const isInsideAndroid = typeof window !== 'undefined' && !!window.AndroidBridge;
        if (isInsideAndroid) {
          startMobileShareWaiting(classId, user?.id);
        } else {
          meeting?.startScreenShare();
        }
      }
    },
    onLeaveClass: () => meeting?.leaveClass(),
  });
  const contentAreaRef = useRef(null);

  const handlePiPToggle = useCallback(() => {
    if (isPiPActive) {
      exitPiP();
    } else if (contentAreaRef.current) {
      enterPiP(contentAreaRef.current);
    }
  }, [isPiPActive, enterPiP, exitPiP]);

  const { isActive: blurActive, toggle: toggleBlur, blurredStream } = useBackgroundBlur(
    meeting.cameraStream,
    meeting.localProducersRef
  );

  // Use stable refs so useMobileShare callbacks never change identity
  const meetingRef = useRef(meeting);
  useEffect(() => { meetingRef.current = meeting; });

  const onMobileStreamReceived = useCallback((stream) => {
    console.log('[MeetingRoom] Mobile stream received, tracks:', stream?.getTracks().map(t => t.kind + ':' + t.label));
    meetingRef.current.startMobileScreenShare(stream);
    if (typeof window !== 'undefined' && typeof window.startBackgroundKeepAlive === 'function') {
      window.startBackgroundKeepAlive();
    }
  }, []);

  const onMobileShareStopped = useCallback(() => {
    console.log('[MeetingRoom] Mobile share stopped callback triggered');
    meetingRef.current.stopScreenShare();
    if (typeof window !== 'undefined' && typeof window.stopBackgroundKeepAlive === 'function') {
      window.stopBackgroundKeepAlive();
    }
  }, []);

  const onMobileTrackChanged = useCallback((newTrack) => {
    console.log('[MeetingRoom] Mobile track changed:', newTrack.kind, newTrack.id);
    meetingRef.current.replaceMobileScreenShareTrack(newTrack);
  }, []);

  const {
    isWaiting: isWaitingMobileShare,
    isConnected: isMobileShareConnected,
    startWaiting: startMobileShareWaiting,
    stopWaiting: stopMobileShareWaiting,
  } = useMobileShare(onMobileStreamReceived, onMobileShareStopped, onMobileTrackChanged);

  // Automatically disconnect mobile socket when screen sharing stops externally
  const prevIsScreenSharingRef = useRef(false);
  useEffect(() => {
    if (prevIsScreenSharingRef.current && !store.isScreenSharing) {
      if (isMobileShareConnected) {
        console.log('[MeetingRoom] Screen sharing stopped externally, stopping mobile share');
        stopMobileShareWaiting();
      }
    }
    prevIsScreenSharingRef.current = store.isScreenSharing;
  }, [store.isScreenSharing, isMobileShareConnected, stopMobileShareWaiting]);

  // Expose controls to window for the Android overlay buttons and background keepalive
  useEffect(() => {
    let backgroundAudioCtx = null;
    let backgroundOscillator = null;
    let backgroundAudioEl = null;

    if (typeof window !== 'undefined') {
      window.getMeetingSocket = getMeetingSocket;

      window.toggleMic = () => {
        meetingRef.current?.toggleMic();
      };
      window.setMicState = (isOn) => {
        meetingRef.current?.setMicState(isOn);
      };
      window.toggleCamera = () => {
        meetingRef.current?.toggleCamera();
      };
      window.stopScreenShare = () => {
        meetingRef.current?.stopScreenShare();
      };

      window.startBackgroundKeepAlive = () => {
        console.log('[WebKeepAlive] starting background keep-alive (silent oscillator + HTML5 silent audio)');
        try {
          if (!backgroundAudioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) {
              backgroundAudioCtx = new AC();
              backgroundOscillator = backgroundAudioCtx.createOscillator();
              const gainNode = backgroundAudioCtx.createGain();

              gainNode.gain.value = 0.0001; // Silent, but forces audio engine activity
              backgroundOscillator.connect(gainNode);
              gainNode.connect(backgroundAudioCtx.destination);

              backgroundOscillator.start();

              if (backgroundAudioCtx.state === 'suspended') {
                backgroundAudioCtx.resume().then(() => {
                  console.log('[WebKeepAlive] AudioContext resumed successfully, state is', backgroundAudioCtx.state);
                }).catch(err => {
                  console.warn('[WebKeepAlive] Failed to resume AudioContext:', err);
                });
              }
              console.log('[WebKeepAlive] Silent oscillator keep-alive started successfully');
            }
          }
        } catch (e) {
          console.warn('[WebKeepAlive] Failed to start silent oscillator:', e);
        }

        try {
          if (!backgroundAudioEl) {
            backgroundAudioEl = new Audio('data:audio/wav;base64,UklGRjIAAABXQVZFZm10IBIAAAABAAEAQB8AAEAfAAABAAgAAABmYWN0BAAAAAAAAABkYXRhAAAAAA==');
            backgroundAudioEl.loop = true;
            backgroundAudioEl.volume = 0.01;
            backgroundAudioEl.play().then(() => {
              console.log('[WebKeepAlive] HTML5 silent audio loop playing successfully');
            }).catch(err => {
              console.warn('[WebKeepAlive] Failed to play HTML5 silent audio:', err);
            });
          }
        } catch (e) {
          console.warn('[WebKeepAlive] Failed to start HTML5 silent audio:', e);
        }
      };

      window.stopBackgroundKeepAlive = () => {
        console.log('[WebKeepAlive] stopping background keep-alive');
        try {
          if (backgroundOscillator) {
            backgroundOscillator.stop();
            backgroundOscillator = null;
          }
          if (backgroundAudioCtx) {
            backgroundAudioCtx.close();
            backgroundAudioCtx = null;
          }
          console.log('[WebKeepAlive] Silent oscillator keep-alive stopped');
        } catch (e) {
          console.warn('[WebKeepAlive] Failed to stop silent oscillator:', e);
        }

        try {
          if (backgroundAudioEl) {
            backgroundAudioEl.pause();
            backgroundAudioEl.src = '';
            backgroundAudioEl = null;
            console.log('[WebKeepAlive] HTML5 silent audio stopped');
          }
        } catch (e) {
          console.warn('[WebKeepAlive] Failed to stop HTML5 silent audio:', e);
        }
      };

      window.pingBackground = () => {
        console.log('[WebKeepAlive] Native ping received, stimulating WebSocket connections');
        try {
          const meetingSocket = getMeetingSocket();
          if (meetingSocket && meetingSocket.connected) {
            meetingSocket.emit('ping-meeting'); // stimulated event
          }
        } catch (_) {}
        try {
          const msSocket = window.getMobileShareSocket?.() || null;
          if (msSocket && msSocket.connected) {
            msSocket.emit('ping-mobile');
          }
        } catch (_) {}
      };
    }

    return () => {
      if (typeof window !== 'undefined') {
        try { delete window.getMeetingSocket; } catch (_) {}
        try { delete window.toggleMic; } catch (_) {}
        try { delete window.setMicState; } catch (_) {}
        try { delete window.toggleCamera; } catch (_) {}
        try { delete window.stopScreenShare; } catch (_) {}
        try { delete window.startBackgroundKeepAlive; } catch (_) {}
        try { delete window.stopBackgroundKeepAlive; } catch (_) {}
        try { delete window.pingBackground; } catch (_) {}
      }
      try {
        if (backgroundOscillator) backgroundOscillator.stop();
        if (backgroundAudioCtx) backgroundAudioCtx.close();
      } catch (_) {}
      try {
        if (backgroundAudioEl) {
          backgroundAudioEl.pause();
          backgroundAudioEl.src = '';
        }
      } catch (_) {}
    };
  }, []);

  // Sync mic/camera states back to AndroidBridge overlay buttons
  useEffect(() => {
    if (typeof window !== 'undefined' && window.AndroidBridge) {
      try {
        if (typeof window.AndroidBridge.updateAudioState === 'function') {
          window.AndroidBridge.updateAudioState(store.isMicOn);
        }
      } catch (e) {
        console.error('[AndroidBridge] failed to updateAudioState:', e);
      }
    }
  }, [store.isMicOn]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.AndroidBridge) {
      try {
        if (typeof window.AndroidBridge.updateVideoState === 'function') {
          window.AndroidBridge.updateVideoState(store.isCamOn);
        }
      } catch (e) {
        console.error('[AndroidBridge] failed to updateVideoState:', e);
      }
    }
  }, [store.isCamOn]);

  const blurToggleGuardRef = useRef(false);
  useEffect(() => {
    if (blurToggleGuardRef.current) return;

    const isCameraHardwareOn = !!meeting.cameraStream;

    // Auto-enable camera if background blur is toggled ON while camera hardware is OFF
    if (store.isBackgroundBlurOn && !isCameraHardwareOn) {
      meeting.startCamera().catch((err) => {
        console.error('[MeetingRoom] startCamera auto-trigger failed:', err);
      });
      return;
    }

    if (store.isBackgroundBlurOn !== blurActive) {
      blurToggleGuardRef.current = true;
      toggleBlur().finally(() => {
        blurToggleGuardRef.current = false;
      });
    }
  }, [store.isBackgroundBlurOn, blurActive, toggleBlur, meeting]);

  const localVideoTrack = blurActive && blurredStream
    ? blurredStream.getVideoTracks()?.[0] || null
    : meeting.cameraStream?.getVideoTracks()?.[0] || null;

  const localScreenTrack =
    meeting.screenStreamRef?.current?.getVideoTracks()?.[0] || null;

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) {
            const ctx = new AC();
            if (ctx.state === 'suspended') ctx.resume().catch(() => {});
            ctx.close().catch(() => {});
          }
        } catch (e) {
          console.warn('[MeetingRoom] AudioContext visibility handling failed:', e);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // Warn user before navigating away/closing active meeting tab
  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (store.isJoined) {
        e.preventDefault();
        e.returnValue = 'Are you sure you want to leave the active meeting?';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [store.isJoined]);

  const {
    setChatOpen,
    setParticipantsOpen,
    isChatOpen,
    isParticipantsOpen,
    setLayout,
    screenShareProducerId,
  } = store;

  const layout = store.layout;
  // Presentation mode activates when screen share is active on any mobile device.
  const isPresentationMode = isMobile && layout === 'screen';

  // Automatically close panels once when screen sharing starts, but allow user to toggle them manually
  const prevLayoutRef = useRef(layout);
  useEffect(() => {
    if (layout === 'screen' && prevLayoutRef.current !== 'screen') {
      if (isMobile) {
        setChatOpen(false);
        setParticipantsOpen(false);
      }
    }
    prevLayoutRef.current = layout;
  }, [layout, isMobile, setChatOpen, setParticipantsOpen]);

  useEffect(() => {
    if (!screenShareProducerId && layout === 'screen') {
      setLayout('grid');
    }
  }, [screenShareProducerId, layout, setLayout]);



  if (meeting.isJoining) {
    // Show minimal loading for recorder bot
    if (isRecorder) {
      return (
        <div className="meeting-loading recorder-loading" data-testid="meeting-loading">
          <p style={{opacity: 0.3, fontSize: '12px'}}>Recorder joining...</p>
        </div>
      );
    }
    
    return (
      <div className="meeting-loading" data-testid="meeting-loading">
        <div className="meeting-spinner" />
        <p>Joining class room…</p>
      </div>
    );
  }

  if (meeting.error) {
    // Silent error for recorder bot - just show minimal indicator
    if (isRecorder) {
      return (
        <div className="meeting-error" style={{opacity: 0.1, padding: '20px'}}>
          <p style={{fontSize: '10px'}}>Recorder error: {meeting.error}</p>
        </div>
      );
    }
    
    return (
      <div className="meeting-error" data-testid="meeting-error">
        <h2>Could not join the meeting</h2>
        <p>{meeting.error}</p>
        <button onClick={onEnded} data-testid="meeting-error-back-btn" className="meeting-back-btn">
          Go Back
        </button>
      </div>
    );
  }

  if (isRecorder) {
    return (
      <div className="meeting-room recorder-mode" data-testid="meeting-room-recorder" style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '1920px',
        height: '1080px',
        background: '#1a1a1a'
      }}>
        <AudioRenderer consumers={store.consumers} />
        <div className="meet-content" style={{width: '100%', height: '100%'}}>
          <div className="meet-content-area" style={{width: '100%', height: '100%'}}>
            {layout === 'screen' && (
              <ScreenShareOverlay
                consumers={store.consumers}
                localScreenTrack={localScreenTrack}
                localVideoTrack={localVideoTrack}
                meeting={meeting}
              />
            )}

            {layout !== 'screen' && (
              <TileGrid
                consumers={store.consumers}
                localVideoTrack={localVideoTrack}
                meeting={meeting}
              />
            )}
          </div>
        </div>
        
        {/* Hidden indicator that recorder is active */}
        <div style={{
          position: 'absolute',
          top: '10px',
          right: '10px',
          background: 'red',
          color: 'white',
          padding: '5px 10px',
          borderRadius: '4px',
          fontSize: '14px',
          fontWeight: 'bold'
        }}>
          ● REC
        </div>
      </div>
    );
  }

  return (
    <div className={`meeting-room ${isMobile ? 'is-mobile' : ''} ${isPresentationMode ? 'presentation-mode' : ''} ${isScreenFocused ? 'focused-screen-mode' : ''} ${store.isChatOpen ? 'chat-open' : ''} ${store.isParticipantsOpen ? 'participants-open' : ''}`} data-testid="meeting-room" aria-label="Meeting room">
      <AudioRenderer consumers={store.consumers} />

      <header className="meet-header" data-testid="meeting-top-bar">
        <div className="meet-header-left">
          <span className="meet-class-title" data-testid="meeting-class-name">
            {store.classInfo?.title || propClassInfo?.title || `Class #${classId}`}
          </span>
          {(propClassInfo?.batch_name || batchId) && (
            <span className="meet-batch-name">
              {propClassInfo?.batch_name || `Batch #${batchId}`}
            </span>
          )}
        </div>
        <div className="meet-header-right">
          <RecordingTimer />
          <ClassTimer />
          <NetworkQualityIndicator />
        </div>
      </header>

      <div className="meet-content">
        <div className="meet-content-area" ref={contentAreaRef}>
          {layout === 'screen' && (
            <ScreenShareOverlay
              consumers={store.consumers}
              localScreenTrack={localScreenTrack}
              localVideoTrack={localVideoTrack}
              meeting={meeting}
              isScreenFocused={isScreenFocused}
              onToggleFocus={handleToggleFocus}
            />
          )}

          {layout !== 'screen' && (
            <TileGrid
              consumers={store.consumers}
              localVideoTrack={localVideoTrack}
              meeting={meeting}
            />
          )}

          {isModerator && store.handQueue.length > 0 && (
            <RaiseHandQueue meeting={meeting} />
          )}

          <div
            className="meet-chat-overlay"
            data-testid="batch-chat-panel"
            style={{ display: store.isChatOpen ? 'flex' : 'none' }}
          >
            <BatchChatOverlay batchId={batchId} />
          </div>



          {!isModerator && !store.isTeacherPresent && (
            <TeacherAbsenceOverlay />
          )}

          {store.isParticipantsOpen && (
            <div className="meet-panel" data-testid="participants-sidebar">
              <ParticipantsList meeting={meeting} />
            </div>
          )}

          {(store.isParticipantsOpen || store.isChatOpen) && (
            <div
              className="meet-backdrop"
              onClick={() => {
                store.setParticipantsOpen(false);
                store.setChatOpen(false);
              }}
              aria-hidden="true"
            />
          )}
        </div>
      </div>

      <MediaControlBar
        meeting={meeting}
        isModerator={isModerator}
        onMobileShareClick={() => startMobileShareWaiting(classId, user?.id)}
        isPiPSupported={isPiPSupported}
        isPiPActive={isPiPActive}
        onPiPToggle={handlePiPToggle}
      />

      {isWaitingMobileShare && (
        <MobileShareModal
          isConnected={isMobileShareConnected}
          onCancel={stopMobileShareWaiting}
        />
      )}

      {showEndModal && (
        <EndClassModal
          onConfirm={() => {
            setShowEndModal(false);
            meeting?.endClass();
          }}
          onCancel={() => setShowEndModal(false)}
        />
      )}


    </div>
  );
}

export default function MeetingRoom(props) {
  return (
    <MeetingErrorBoundary>
      <MeetingRoomInner {...props} />
    </MeetingErrorBoundary>
  );
}
