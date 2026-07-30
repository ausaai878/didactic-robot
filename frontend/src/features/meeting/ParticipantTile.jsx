import { memo, useRef, useEffect, useMemo } from 'react';
import useMeetingStore from '../../stores/meetingStore';
import { meeting as socketMeeting } from '../../services/meetingSocket';
import { useBackgroundBlur } from '../../hooks/useBackgroundBlur';

const GRADIENTS = [
  'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)', // Orange
  'linear-gradient(135deg, #10b981 0%, #059669 100%)', // Emerald
  'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)', // Blue
  'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)', // Violet
  'linear-gradient(135deg, #ec4899 0%, #db2777 100%)', // Pink
  'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)', // Red
  'linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)', // Cyan
];

function getAvatarGradient(name) {
  const safeName = typeof name === 'string' ? name : '?';
  let hash = 0;
  for (let i = 0; i < safeName.length; i++) {
    hash = safeName.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % GRADIENTS.length;
  return GRADIENTS[index];
}

const ParticipantTile = memo(function ParticipantTile({
  userId,
  name,
  role,
  track,            // MediaStreamTrack (null = no video)
  isLocal,
  mediaState = {},
  onPin,
  isPinned,
  size = 'normal',  // 'normal' | 'large' | 'small'
}) {
  const videoRef = useRef(null);
  const consumerResumedRef = useRef(false);
  const isSpeaking = useMeetingStore((s) =>
    (s.activeSpeakers || []).some((sp) => sp && sp.userId && String(sp.userId) === String(userId))
  );

  const remoteStream = useMemo(() => {
    return !isLocal && track ? new MediaStream([track]) : null;
  }, [isLocal, track]);

  const { blurredStream: blurredRemoteStream } = useBackgroundBlur(
    !isLocal && mediaState?.blur ? remoteStream : null,
    null,
    !isLocal && mediaState?.blur ? true : false
  );

  const activeVideoTrack = !isLocal && mediaState?.blur && blurredRemoteStream
    ? blurredRemoteStream.getVideoTracks()[0] || null
    : track;

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !activeVideoTrack) {
      consumerResumedRef.current = false;
      return;
    }
    
    console.log(`[TILE] attaching track ${activeVideoTrack.id} (kind=${activeVideoTrack.kind}) to user ${userId} local=${isLocal}`);
    
    // Create new stream each time to ensure fresh connection
    try {
      const stream = new MediaStream([activeVideoTrack]);
      el.srcObject = stream;
    } catch (e) {
      console.error(`[TILE] failed to create MediaStream for user ${userId}:`, e);
      return;
    }
    
    // Ensure video plays
    const playPromise = el.play();
    if (playPromise) {
      playPromise.catch(err => {
        console.warn(`[TILE] Play failed for user ${userId}:`, err.message);
      });
    }

    // ── Simulcast Optimization ──
    // If not local and it's a video track, set preferred layers based on tile size
    if (!isLocal && activeVideoTrack?.kind === 'video' && !consumerResumedRef.current) {
      const store = useMeetingStore.getState();
      const consumer = track
        ? Object.values(store.consumers || {}).find(c => c && c.track?.id === track.id)
        : null;
      if (consumer && consumer.appData?.source !== 'screen') {
        let spatialLayer = 2; // Default High (720p)
        if (size === 'small') spatialLayer = 0; // Low (180p)
        if (size === 'normal') spatialLayer = 1; // Medium (360p)
        
        console.log(`[TILE] resuming and setting preferred spatial layer ${spatialLayer} for consumer ${consumer.consumerId} (size=${size})`);
        
        // Resume consumer first, then set layer
        socketMeeting.resumeConsumer(consumer.consumerId)
          .then(() => {
            return socketMeeting.setPreferredLayers(consumer.consumerId, spatialLayer, 2);
          })
          .then(() => {
            consumerResumedRef.current = true;
            console.log(`[TILE] ✅ Consumer ${consumer.consumerId} resumed and layer set`);
          })
          .catch(err => {
            console.warn(`[TILE] Failed to resume/set layer:`, err.message);
          });
      }
    }

    return () => {
      // Don't pause on unmount - let next mount handle resume
      // This prevents flicker when tiles reorder
      if (el) {
        el.srcObject = null;
      }
      consumerResumedRef.current = false;
    };
  }, [activeVideoTrack, track, userId, isLocal, size]);

  const localMicOn = useMeetingStore((s) => s.isMicOn);
  const hasVideo = !!activeVideoTrack;
  const micOn = isLocal ? localMicOn : (!!mediaState?.mic || isSpeaking);

  const initials = typeof name === 'string'
    ? name
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => w[0] || '')
        .slice(0, 2)
        .join('')
        .toUpperCase() || '?'
    : '?';

  return (
    <div
      data-testid={`tile-${userId}`}
      className={[
        'participant-tile',
        isSpeaking ? 'speaking' : '',
        isPinned ? 'pinned' : '',
        `size-${size}`,
      ].filter(Boolean).join(' ')}
      onClick={() => onPin?.(userId)}
      role="button"
      tabIndex={0}
      aria-label={`${name || 'Participant'}${isPinned ? ' (pinned)' : ''}`}
      onKeyDown={(e) => e.key === 'Enter' && onPin?.(userId)}
    >
      {/* Video or avatar */}
      {hasVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={true}
          className={`tile-video ${isLocal ? 'local-mirrored' : ''}`}
          data-testid={`video-${userId}`}
          aria-label={`${name || 'Participant'} video`}
          onError={(e) => { 
            console.error(`[TILE] Video error for user ${userId}:`, e);
          }}
          // iOS: keep playing when backgrounded
          x-webkit-airplay="allow"
        />
      ) : (
        <div className="tile-avatar" aria-hidden="true">
          <div className="avatar-circle" style={{ background: getAvatarGradient(name) }}>
            <span className="avatar-initials">{initials}</span>
          </div>
        </div>
      )}

      {/* Pin / Unpin button */}
      <button 
        className={`tile-pin-btn ${isPinned ? 'pinned' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          onPin?.(userId);
        }}
        aria-label={isPinned ? 'Unpin participant' : 'Pin participant'}
        title={isPinned ? 'Unpin participant' : 'Pin participant'}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
          <path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6l1.8 1.8 1.8-1.8v-6H18v-2l-2-2z"/>
        </svg>
      </button>

      {/* Speaking ring */}
      {isSpeaking && <div className="speaking-ring" aria-hidden="true" />}

      {/* Name bar */}
      <div className="tile-nameplate">
        <span className="tile-name">
          {role && role !== 'student' && <span className="role-badge">{role}</span>}
          {name}{isLocal ? ' (You)' : ''}
        </span>
        <div className="tile-icons">
          {micOn ? (
            <svg className="mic-on" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.5" aria-label="Mic active">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          ) : (
            <svg className="mic-off" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2.5" aria-label="Mic muted">
              <line x1="1" y1="1" x2="23" y2="23" />
              <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
              <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2" />
            </svg>
          )}
        </div>
      </div>
    </div>
  );
});

export default ParticipantTile;
