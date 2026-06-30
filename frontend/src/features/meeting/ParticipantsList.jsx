import useMeetingStore from '../../stores/meetingStore';
import { useAuthStore } from '../../stores/authStore';

export default function ParticipantsList({ meeting }) {
  const store = useMeetingStore();
  const { user } = useAuthStore();
  const { peers, isParticipantsOpen, isModerator, handQueue } = store;
  const isMod = isModerator || user?.role === 'teacher' || user?.role === 'admin';

  const allPeers = [
    { 
      userId: String(user?.id), 
      name: user?.name, 
      role: user?.role, 
      isLocal: true,
      mediaState: { mic: store.isMicOn, cam: store.isCamOn, screen: store.isScreenSharing }
    },
    ...(peers || []).filter((p) => p && p.userId),
  ];

  const hasHand = (userId) => (handQueue || []).some((h) => h && h.userId && String(h.userId) === String(userId));

  const getInitial = (name) => (name || '?')[0].toUpperCase();

  return (
    <>
      <div className="meet-panel-header">
        <div className="flex flex-col gap-1">
          <h3>Participants ({allPeers.length})</h3>
          {isMod && allPeers.length > 1 && (
            <button 
              className="text-[10px] font-bold text-amber-500 hover:text-amber-400 transition-colors flex items-center gap-1 uppercase tracking-wider"
              onClick={() => {
                if (window.confirm('Mute all students?')) {
                  meeting?.muteAllStudents?.();
                }
              }}
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <line x1="1" y1="1" x2="23" y2="23" /><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" /><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2" />
              </svg>
              Mute All Students
            </button>
          )}
        </div>
        <button
          className="meet-panel-close"
          data-testid="close-participants-btn"
          onClick={() => store.setParticipantsOpen(false)}
          aria-label="Close participants panel"
        >✕</button>
      </div>

      <div className="meet-panel-body">
        {allPeers.map((peer) => (
          <div
            key={peer.userId}
            className={`meet-peer${hasHand(peer.userId) ? ' has-hand' : ''}`}
            data-testid={`participant-${peer.userId}`}
          >
            <div className="meet-peer-avatar">{getInitial(peer.name)}</div>
            <div className="meet-peer-info">
              <span className="meet-peer-name">
                {peer.name}{peer.isLocal ? ' (You)' : ''}
                {hasHand(peer.userId) && (
                  <span className="meet-hand-icon" title="Hand raised" aria-label="Hand raised">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="#facc15" aria-hidden="true">
                      <path d="M18 11V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v0M14 10V4a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v2M10 10.5V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>
                    </svg>
                  </span>
                )}
              </span>
              <span className="meet-peer-role">{peer.role}</span>
            </div>
            <div className="meet-peer-icons">
              {!peer.mediaState?.mic ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" aria-label="Muted">
                  <line x1="1" y1="1" x2="23" y2="23" />
                  <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
                  <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2" aria-label="Unmuted">
                  <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" y1="19" x2="12" y2="23" />
                  <line x1="8" y1="23" x2="16" y2="23" />
                </svg>
              )}
            </div>
            {isMod && !peer.isLocal && (
              <div className="meet-peer-actions">
                {!peer.mediaState?.mic ? (
                  <button
                    className="meet-peer-unmute"
                    data-testid={`ask-unmute-${peer.userId}`}
                    onClick={() => meeting?.requestUnmute(peer.userId)}
                    aria-label={`Ask ${peer.name} to unmute`}
                    title="Ask to Unmute"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      <line x1="12" y1="19" x2="12" y2="23" />
                      <line x1="8" y1="23" x2="16" y2="23" />
                    </svg>
                  </button>
                ) : (
                  <button
                    className="meet-peer-mute"
                    data-testid={`mute-participant-${peer.userId}`}
                    onClick={() => meeting?.muteParticipant(peer.userId)}
                    aria-label={`Mute ${peer.name}`}
                    title="Mute"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <line x1="1" y1="1" x2="23" y2="23" />
                      <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
                      <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2" />
                    </svg>
                  </button>
                )}
                <button
                  className="meet-peer-remove"
                  data-testid={`remove-participant-${peer.userId}`}
                  onClick={() => meeting?.removeParticipant(peer.userId)}
                  aria-label={`Remove ${peer.name}`}
                  title="Remove"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
