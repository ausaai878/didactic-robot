import { useRef, useEffect, useMemo, useState, useCallback } from 'react';
import useMeetingStore from '../../stores/meetingStore';
import { useAuthStore } from '../../stores/authStore';
import ParticipantTile from './ParticipantTile';

function ScreenShareTile({ screenTrack, presenterName, onClick }) {
  const miniVideoRef = useRef(null);

  useEffect(() => {
    const el = miniVideoRef.current;
    if (!el || !screenTrack) return;
    try {
      const stream = new MediaStream([screenTrack]);
      el.srcObject = stream;
      el.play().catch((err) => {
        console.warn('[SCREEN-SHARE-TILE] play failed, retrying:', err.message);
        setTimeout(() => {
          if (el && el.paused) {
            el.play().catch(() => {});
          }
        }, 400);
      });
    } catch (e) {
      console.error('[SCREEN-SHARE-TILE] failed to create MediaStream:', e);
    }
    return () => {
      if (el) {
        el.pause();
        el.srcObject = null;
      }
    };
  }, [screenTrack]);

  return (
    <div
      className="participant-tile size-small cursor-pointer"
      onClick={onClick}
      style={{ border: '2px solid var(--meet-accent)' }}
      title="Click to view screen share"
    >
      <video
        ref={miniVideoRef}
        autoPlay
        playsInline
        muted
        className="tile-video bg-black"
        style={{ objectFit: 'contain' }}
      />
      <div className="tile-nameplate">
        <span className="tile-name">
          🖥️ {presenterName}'s Screen
        </span>
      </div>
    </div>
  );
}

export default function ScreenShareOverlay({ consumers, localScreenTrack, localVideoTrack, meeting, isScreenFocused, onToggleFocus }) {
  const store = useMeetingStore();
  const { user } = useAuthStore();
  const { screenShareProducerId, screenShareUserId, activeSpeakers, peers, pinnedUserId } = store;
  const videoRef = useRef(null);

  const [showFocusBtn, setShowFocusBtn] = useState(true);
  const btnTimerRef = useRef(null);

  const [isPortrait, setIsPortrait] = useState(
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  const isMobileDevice = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  }, []);

  // ── Derive all values BEFORE using them ─────────────────────────────────────
  // IMPORTANT: isPresenting MUST be declared before showRotateHint which depends on it.
  const isPresenting = String(screenShareUserId) === String(user?.id);
  const screenConsumer = consumers?.[screenShareProducerId];
  const screenTrack = screenConsumer?.track || localScreenTrack;
  const presenterPeer = (peers || []).find(
    (p) => p && p.userId && String(p.userId) === String(screenShareUserId)
  );
  const presenterName = presenterPeer?.name || 'Someone';

  // Only show rotate hint to non-presenting viewers in portrait mode
  const showRotateHint = isMobileDevice && isPortrait && !isPresenting;

  // ── Interaction timer to auto-hide focus button ──────────────────────────────
  const handleScreenInteraction = useCallback(() => {
    setShowFocusBtn(true);
    if (btnTimerRef.current) {
      clearTimeout(btnTimerRef.current);
    }
    btnTimerRef.current = setTimeout(() => {
      setShowFocusBtn(false);
    }, 3000);
  }, []);

  useEffect(() => {
    handleScreenInteraction();
    return () => {
      if (btnTimerRef.current) {
        clearTimeout(btnTimerRef.current);
      }
    };
  }, [handleScreenInteraction]);

  // ── Attach screen track to video element ────────────────────────────────────
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !screenTrack || pinnedUserId) {
      if (el) el.srcObject = null;
      return;
    }
    try {
      const stream = new MediaStream([screenTrack]);
      el.srcObject = stream;
      el.play().catch((err) => {
        console.warn('[SCREEN-SHARE] play() failed, retrying:', err.message);
        setTimeout(() => {
          if (el && el.paused) {
            el.play().catch(() => {});
          }
        }, 400);
      });
    } catch (e) {
      console.error('[SCREEN-SHARE] failed to create MediaStream:', e);
    }
    return () => {
      if (el) {
        el.pause();
        el.srcObject = null;
      }
    };
  }, [screenTrack, pinnedUserId]);

  // ── Active speaker label ────────────────────────────────────────────────────
  const activeSpeakerId = activeSpeakers?.[0]?.userId;
  const speakerIsLocal = String(activeSpeakerId) === String(user?.id);
  let activeSpeakerName = '';

  if (activeSpeakerId) {
    if (speakerIsLocal) {
      activeSpeakerName = 'You';
    } else {
      const peer = (peers || []).find(
        (p) => p && p.userId && String(p.userId) === String(activeSpeakerId)
      );
      activeSpeakerName = peer?.name || '';
    }
  }

  // ── Strip tiles (participants shown alongside screen share) ─────────────────
  const stripTiles = useMemo(() => {
    const tiles = [];
    if (user?.id) {
      tiles.push({
        userId: String(user.id),
        name: user.name || 'You',
        role: user.role,
        isLocal: true,
        track: localVideoTrack,
        mediaState: { mic: store.isMicOn, cam: store.isCamOn, screen: store.isScreenSharing },
      });
    }
    for (const peer of (peers || [])) {
      if (!peer || !peer.userId) continue;
      let videoTrack = null;
      for (const [, c] of Object.entries(consumers || {})) {
        if (
          c && c.userId &&
          String(c.userId) === String(peer.userId) &&
          c.kind === 'video' &&
          c.appData?.source !== 'screen'
        ) {
          videoTrack = c.track;
          break;
        }
      }
      tiles.push({
        userId: String(peer.userId),
        name: peer.name,
        role: peer.role,
        isLocal: false,
        track: videoTrack,
        mediaState: peer.mediaState || {},
      });
    }

    // Filter strip tiles so students in presentation mode only see themselves and teachers
    const isPresentationMode = store.classInfo?.isPresentationMode === true;
    const isStudent = user?.role === 'student';
    if (isPresentationMode && isStudent) {
      return tiles.filter(
        (t) => t.isLocal || ['teacher', 'admin', 'sub_admin'].includes(t.role)
      );
    }

    return tiles;
  }, [peers, consumers, user, localVideoTrack, store.isMicOn, store.isCamOn, store.isScreenSharing, store.classInfo]);

  const pinnedTile = useMemo(() => {
    if (!pinnedUserId) return null;
    return stripTiles.find((t) => String(t.userId) === String(pinnedUserId));
  }, [pinnedUserId, stripTiles]);

  const handleStopSharing = () => {
    meeting?.stopScreenShare();
  };

  // ── Early return guard ──────────────────────────────────────────────────────
  // If no active screen share producer ID, nothing to show.
  if (!screenShareProducerId) return null;
  // If we are not the presenter and have no track yet, nothing to show.
  if (!isPresenting && !screenTrack) return null;

  const muteScreenAudio = screenShareUserId === String(user?.id);

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="meet-screen-layout" data-testid="screen-share-overlay" onClick={handleScreenInteraction}>
      <div className="meet-screen-main">
        <div className="meet-screen-label">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="2" y="3" width="20" height="14" rx="2" />
            <line x1="8" y1="21" x2="16" y2="21" />
            <line x1="12" y1="17" x2="12" y2="21" />
          </svg>
          {isPresenting ? (
            <>
              <span className="meet-label-you">You</span> are presenting
              <button onClick={handleStopSharing} className="stop-share-btn">
                Stop Sharing
              </button>
            </>
          ) : (
            <>{presenterName} is presenting</>
          )}
        </div>

        {pinnedTile ? (
          <ParticipantTile
            userId={pinnedTile.userId}
            name={pinnedTile.name}
            role={pinnedTile.role}
            isLocal={pinnedTile.isLocal}
            track={pinnedTile.track}
            mediaState={pinnedTile.mediaState}
            onPin={() => store.setPinnedUser(null)}
            isPinned={true}
            size="large"
          />
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={true}
            className="meet-screen-video"
            data-testid="screen-share-video"
            aria-label="Shared screen"
          />
        )}

        <button
          className={`meet-screen-focus-btn ${showFocusBtn ? 'visible' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            handleScreenInteraction();
            onToggleFocus?.();
          }}
          title={isScreenFocused ? 'Exit Focus Mode' : 'Focus / Full Screen'}
          aria-label={isScreenFocused ? 'Exit Focus Mode' : 'Focus / Full Screen'}
        >
          {isScreenFocused ? (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" />
            </svg>
          ) : (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />
            </svg>
          )}
        </button>

        {showRotateHint && (
          <div className="meet-screen-rotate-hint">
            <div className="rotate-hint-icon">
              <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 12a10 10 0 0 1 18.54-5.32" />
                <path d="M22 12a10 10 0 0 1-18.54 5.32" />
                <path d="M2 2v10h10M22 22V12H12" />
              </svg>
            </div>
            <div className="rotate-hint-title">Rotate Device</div>
            <div className="rotate-hint-desc">Rotate your phone to landscape for fullscreen presentation view</div>
          </div>
        )}

        {activeSpeakerName && (
          <div className="meet-active-speaker-badge" data-testid="screen-share-speaker-badge">
            <span className="speaker-dot"></span>
            Active Speaker: {activeSpeakerName}
          </div>
        )}
      </div>

      <div className="meet-screen-strip" data-testid="screen-share-participants">
        {pinnedUserId && (
          <ScreenShareTile
            screenTrack={screenTrack}
            presenterName={presenterName}
            onClick={() => store.setPinnedUser(null)}
          />
        )}
        {stripTiles
          .filter((tile) => !pinnedUserId || String(tile.userId) !== String(pinnedUserId))
          .map((tile) => (
            <ParticipantTile
              key={tile.userId}
              userId={tile.userId}
              name={tile.name}
              role={tile.role}
              isLocal={tile.isLocal}
              track={tile.track}
              mediaState={tile.mediaState}
              onPin={(uid) =>
                store.setPinnedUser(
                  store.pinnedUserId && String(store.pinnedUserId) === String(uid) ? null : uid
                )
              }
              isPinned={false}
              size="small"
            />
          ))}
      </div>
    </div>
  );
}
