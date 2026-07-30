import { useEffect, useCallback, useState } from 'react';
import useMeetingStore from '../../stores/meetingStore';
import { useAuthStore } from '../../stores/authStore';

const canScreenShare = () =>
  (typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function') ||
  (typeof window !== 'undefined' && !!window.AndroidBridge);

const Icons = {
  PiP: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z"/>
    </svg>
  ),
  MicOn: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm-1-9c0-.55.45-1 1-1s1 .45 1 1v6c0 .55-.45 1-1 1s-1-.45-1-1V5z"/>
      <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>
    </svg>
  ),
  MicOff: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.34 3 3 3 .23 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z"/>
    </svg>
  ),
  CamOn: () => (
    <svg viewBox="0 -6 46 46" fill="currentColor" aria-hidden="true">
      <path d="M43,41H5a4,4,0,0,1-4-4V15a4,4,0,0,1,4-4H6A2,2,0,0,1,8,9h2a2,2,0,0,1,2,2h2a3.7,3.7,0,0,0,2-1l2-2a2.781,2.781,0,0,1,2-1h8a2.549,2.549,0,0,1,2,1l2,2a3.7,3.7,0,0,0,2,1h9a4,4,0,0,1,4,4V37A4,4,0,0,1,43,41Zm2-26a2,2,0,0,0-2-2l-9.221-.013a5.632,5.632,0,0,1-3.193-1.573l-2.13-2.13-.1-.151A.6.6,0,0,0,28,9H20a.817.817,0,0,0-.424.231l-.075.1-2.087,2.086a5.63,5.63,0,0,1-3.193,1.573l-4.151.006c-.024,0-.047.008-.07.008H8c-.014,0-.026,0-.04,0L5,13a2,2,0,0,0-2,2V37a2,2,0,0,0,2,2H43a2,2,0,0,0,2-2ZM24,37A11,11,0,1,1,35,26,11,11,0,0,1,24,37Zm0-20a9,9,0,1,0,9,9A9,9,0,0,0,24,17Zm0,14a5,5,0,1,1,5-5A5,5,0,0,1,24,31Zm0-8a3,3,0,1,0,3,3A3,3,0,0,0,24,23ZM10,19H6a1,1,0,0,1-1-1V16a1,1,0,0,1,1-1h4a1,1,0,0,1,1,1v2A1,1,0,0,1,10,19Z" transform="translate(-1 -7)" fill-rule="evenodd"/>
    </svg>
  ),
  CamOff: () => (
    <svg viewBox="0 -6 46 46" fill="currentColor" aria-hidden="true">
      <path d="M43,41H5a4,4,0,0,1-4-4V15a4,4,0,0,1,4-4H6A2,2,0,0,1,8,9h2a2,2,0,0,1,2,2h2a3.7,3.7,0,0,0,2-1l2-2a2.781,2.781,0,0,1,2-1h8a2.549,2.549,0,0,1,2,1l2,2a3.7,3.7,0,0,0,2,1h9a4,4,0,0,1,4,4V37A4,4,0,0,1,43,41Zm2-26a2,2,0,0,0-2-2l-9.221-.013a5.632,5.632,0,0,1-3.193-1.573l-2.13-2.13-.1-.151A.6.6,0,0,0,28,9H20a.817.817,0,0,0-.424.231l-.075.1-2.087,2.086a5.63,5.63,0,0,1-3.193,1.573l-4.151.006c-.024,0-.047.008-.07.008H8c-.014,0-.026,0-.04,0L5,13a2,2,0,0,0-2,2V37a2,2,0,0,0,2,2H43a2,2,0,0,0,2-2ZM24,37A11,11,0,1,1,35,26,11,11,0,0,1,24,37Zm0-20a9,9,0,1,0,9,9A9,9,0,0,0,24,17Zm0,14a5,5,0,1,1,5-5A5,5,0,0,1,24,31Zm0-8a3,3,0,1,0,3,3A3,3,0,0,0,24,23ZM10,19H6a1,1,0,0,1-1-1V16a1,1,0,0,1,1-1h4a1,1,0,0,1,1,1v2A1,1,0,0,1,10,19Z" transform="translate(-1 -7)" fill-rule="evenodd" opacity="0.5"/>
      <line x1="0" y1="0" x2="46" y2="40" stroke="currentColor" strokeWidth="4" />
    </svg>
  ),
  Screen: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20 18c1.1 0 1.99-.9 1.99-2L22 6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 16V6h16v10H4z"/>
    </svg>
  ),
  Blur: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M6 13c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1zm0 4c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1zm0-8c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1zm-3 5.5c-.28 0-.5.22-.5.5s.22.5.5.5.5-.22.5-.5-.22-.5-.5-.5zM6 5c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1zm15 5.5c.28 0 .5-.22.5-.5s-.22-.5-.5-.5-.5.22-.5.5.22.5.5.5zM14 7c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm0-4c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm-4 0c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm8 8c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm0 4c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm0-8c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm0 12c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm-4 0c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm4-16c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm-8 12c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm0 4c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm-4-8c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1zm8-4c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm0 6c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm-4-10c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm-4 8c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1z"/>
    </svg>
  ),
  Hand: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M21 7c0-1.1-.9-2-2-2h-2V3c0-1.1-.9-2-2-2s-2 .9-2 2v7.47l-1.21-2.09c-.55-.95-1.77-1.28-2.72-.72-.95.55-1.28 1.77-.72 2.72l3.23 5.6C12.18 17.88 13.97 19 16 19h2c2.76 0 5-2.24 5-5V7zm-2 7c0 1.65-1.35 3-3 3h-2c-1.15 0-2.24-.63-2.82-1.63l-3.22-5.6 1.73 2.99V3c0-.55.45-1 1-1s1 .45 1 1v6h2V3c0-.55.45-1 1-1s1 .45 1 1v6h2V7c0-.55.45-1 1-1s1 .45 1 1v7z"/>
    </svg>
  ),
  People: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>
    </svg>
  ),
  Chat: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/>
    </svg>
  ),

  Leave: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M10.09 15.59L11.5 17l5-5-5-5-1.41 1.41L12.67 11H3v2h9.67l-2.58 2.59zM19 3H5c-1.11 0-2 .9-2 2v4h2V5h14v14H5v-4H3v4c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/>
    </svg>
  ),

  More: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/>
    </svg>
  ),
};

function DockBtn({ icon: Icon, label, onClick, active, danger, disabled, testId, badge, badgeMax }) {
  const cls = ['dock-btn', active ? 'active' : '', danger ? 'danger' : ''].filter(Boolean).join(' ');
  const displayBadge = badgeMax ? (badge > badgeMax ? `${badgeMax}+` : badge) : badge;
  return (
    <button
      className={cls}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      aria-label={label}
      aria-pressed={active !== undefined ? active : undefined}
      title={label}
      type="button"
    >
      <span className="dock-icon"><Icon /></span>
      {badge > 0 && <span className="dock-badge">{displayBadge}</span>}
      <span className="dock-label">{label}</span>
    </button>
  );
}

function DockSeparator() {
  return <div className="dock-separator" aria-hidden="true" />;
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

function MoreOptionsModal({ onClose, meeting, store, user, screenShareAvailable, isModerator, isOwnHandUp, onMobileShareClick }) {
  const isStudent = user?.role === 'student';
  const isEnglishClass = store.classInfo?.language?.toLowerCase() === 'english';
  const hideControls = isStudent && isEnglishClass;
  const isInsideAndroid = typeof window !== 'undefined' && !!window.AndroidBridge;

  const isTeacherSharingScreen = store.screenShareProducerId && (
    (store.screenShareUserId === String(user?.id) && (user?.role === 'teacher' || user?.role === 'admin')) ||
    (store.peers || []).some(p => String(p.userId) === String(store.screenShareUserId) && (p.role === 'teacher' || p.role === 'admin'))
  );
  const isTeacherOrAdmin = user?.role === 'teacher' || user?.role === 'admin';
  const shouldHideScreenShareForUser = isTeacherSharingScreen && !isTeacherOrAdmin;

  return (
    <div className="meet-options-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="meet-options-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h3>More Options</h3>
          <button className="sheet-close" onClick={onClose} aria-label="Close options">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </div>
        <div className="sheet-content">
          {!hideControls && screenShareAvailable && !shouldHideScreenShareForUser && (
            <button
              className={`sheet-option-btn ${store.isScreenSharing ? 'active' : ''}`}
              onClick={() => {
                if (isInsideAndroid) {
                  store.isScreenSharing ? meeting?.stopScreenShare() : onMobileShareClick();
                } else {
                  store.isScreenSharing ? meeting?.stopScreenShare() : meeting?.startScreenShare();
                }
                onClose();
              }}
              type="button"
            >
              <span className="option-icon"><Icons.Screen /></span>
              <span className="option-label">{store.isScreenSharing ? 'Stop Screen Share' : 'Share This Screen'}</span>
            </button>
          )}

          {!hideControls && !store.isScreenSharing && !isInsideAndroid && !shouldHideScreenShareForUser && (
            <button
              className="sheet-option-btn"
              onClick={() => {
                onMobileShareClick();
                onClose();
              }}
              type="button"
            >
              <span className="option-icon"><Icons.Screen /></span>
              <span className="option-label">Share from Mobile App</span>
            </button>
          )}

          {!hideControls && (
            <button
              className={`sheet-option-btn ${store.isBackgroundBlurOn ? 'active' : ''}`}
              onClick={() => {
                meeting?.toggleBackgroundBlur();
                onClose();
              }}
              type="button"
            >
              <span className="option-icon"><Icons.Blur /></span>
              <span className="option-label">{store.isBackgroundBlurOn ? 'Blur On' : 'Blur Off'}</span>
            </button>
          )}

          {!isModerator && !hideControls && (
            <button
              className={`sheet-option-btn ${isOwnHandUp ? 'active' : ''}`}
              onClick={() => {
                isOwnHandUp ? meeting?.lowerHand() : meeting?.raiseHand();
                onClose();
              }}
              type="button"
            >
              <span className="option-icon"><Icons.Hand /></span>
              <span className="option-label">{isOwnHandUp ? 'Lower Hand' : 'Raise Hand'}</span>
            </button>
          )}

          {!hideControls && (
            <button
              className={`sheet-option-btn ${store.isParticipantsOpen ? 'active' : ''}`}
              onClick={() => {
                const nextVal = !store.isParticipantsOpen;
                store.setParticipantsOpen(nextVal);
                if (nextVal) store.setChatOpen(false);
                onClose();
              }}
              type="button"
            >
              <span className="option-icon"><Icons.People /></span>
              <span className="option-label">Participants</span>
              <span className="option-badge">{store.peers.length + 1}</span>
            </button>
          )}

          <button
            className={`sheet-option-btn ${store.isChatOpen ? 'active' : ''}`}
            onClick={() => {
              const nextVal = !store.isChatOpen;
              store.setChatOpen(nextVal);
              if (nextVal) store.setParticipantsOpen(false);
              onClose();
            }}
            type="button"
          >
            <span className="option-icon"><Icons.Chat /></span>
            <span className="option-label">Chat</span>
            {store.unreadChatCount > 0 && (
              <span className="option-badge highlight">{store.unreadChatCount}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function MediaControlBar({
  meeting,
  isModerator,
  onMobileShareClick,
  isPiPSupported,
  isPiPActive,
  onPiPToggle,
}) {
  const store = useMeetingStore();
  const { user } = useAuthStore();
  const [showEndModal, setShowEndModal] = useState(false);
  const [showOptionsModal, setShowOptionsModal] = useState(false);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth <= 768 : false);
  const handInQueue = store.handQueue.some((h) => String(h.userId) === String(user?.id));
  const screenShareAvailable = canScreenShare();
  const isOwnHandUp = handInQueue;

  const isStudent = user?.role === 'student';
  const isEnglishClass = store.classInfo?.language?.toLowerCase() === 'english';
  const hideControls = isStudent && isEnglishClass;

  const isTeacherSharingScreen = store.screenShareProducerId && (
    (store.screenShareUserId === String(user?.id) && (user?.role === 'teacher' || user?.role === 'admin')) ||
    (store.peers || []).some(p => String(p.userId) === String(store.screenShareUserId) && (p.role === 'teacher' || p.role === 'admin'))
  );
  const isTeacherOrAdmin = user?.role === 'teacher' || user?.role === 'admin';
  const shouldHideScreenShareForUser = isTeacherSharingScreen && !isTeacherOrAdmin;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleKey = useCallback((e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    switch (e.key.toLowerCase()) {
      case 'm':
        if (!hideControls) meeting?.toggleMic();
        break;
      case 'e':
        if (!hideControls) meeting?.toggleCamera();
        break;
      case 'd':
        if (isModerator) setShowEndModal(true);
        else meeting?.leaveClass();
        break;
      case 'escape': setShowEndModal(false); break;
      default: break;
    }
  }, [meeting, isModerator, hideControls]);

  useEffect(() => {
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [handleKey]);

  return (
    <>
      {showEndModal && (
        <EndClassModal
          onConfirm={() => { setShowEndModal(false); meeting?.endClass(); }}
          onCancel={() => setShowEndModal(false)}
        />
      )}

      {showOptionsModal && (
        <MoreOptionsModal
          onClose={() => setShowOptionsModal(false)}
          meeting={meeting}
          store={store}
          user={user}
          screenShareAvailable={screenShareAvailable}
          isModerator={isModerator}
          isOwnHandUp={isOwnHandUp}
          onMobileShareClick={onMobileShareClick}
        />
      )}

      <div className="meet-dock-wrapper" data-testid="media-control-bar">
        <div className="meet-dock" role="toolbar" aria-label="Meeting controls">
          {isMobile ? (
            <>
              {!hideControls && (
                <DockBtn
                  icon={store.isMicOn ? Icons.MicOn : Icons.MicOff}
                  label={store.isMicOn ? 'Mute' : (store.isMutedByTeacher ? 'Muted by Host' : 'Unmute')}
                  onClick={() => meeting?.toggleMic()}
                  active={store.isMicOn}
                  testId="meeting-mute-btn"
                />
              )}

              {!hideControls && (
                <DockBtn
                  icon={store.isCamOn ? Icons.CamOn : Icons.CamOff}
                  label={store.isCamOn ? 'Stop Camera' : 'Start Camera'}
                  onClick={() => meeting?.toggleCamera()}
                  active={store.isCamOn}
                  testId="meeting-cam-btn"
                />
              )}

              {!hideControls && (typeof window !== 'undefined' && window.AndroidBridge) && !shouldHideScreenShareForUser && (
                <DockBtn
                  icon={Icons.Screen}
                  label={store.isScreenSharing ? 'Stop Share' : 'Share Screen'}
                  onClick={() => store.isScreenSharing ? meeting?.stopScreenShare() : onMobileShareClick()}
                  active={store.isScreenSharing}
                  testId="meeting-screenshare-btn"
                />
              )}

              <DockBtn
                icon={Icons.More}
                label="More Options"
                onClick={() => setShowOptionsModal(true)}
                active={showOptionsModal}
                testId="meeting-more-btn"
                badge={store.unreadChatCount}
                badgeMax={9}
              />

              <DockSeparator />

              {isModerator ? (
                <>
                  <DockBtn
                    icon={Icons.Leave}
                    label="Leave"
                    onClick={() => meeting?.leaveClass()}
                    testId="meeting-leave-only-btn"
                  />
                  <DockBtn
                    icon={Icons.Leave}
                    label="End"
                    onClick={() => setShowEndModal(true)}
                    danger
                    testId="meeting-end-class-btn"
                  />
                </>
              ) : (
                <DockBtn
                  icon={Icons.Leave}
                  label="Leave"
                  onClick={() => meeting?.leaveClass()}
                  danger
                  testId="meeting-leave-btn"
                />
              )}
            </>
          ) : (
            <>
              {!hideControls && (
                <DockBtn
                  icon={store.isMicOn ? Icons.MicOn : Icons.MicOff}
                  label={store.isMicOn ? 'Mute' : (store.isMutedByTeacher ? 'Muted by Host' : 'Unmute')}
                  onClick={() => meeting?.toggleMic()}
                  active={store.isMicOn}
                  testId="meeting-mute-btn"
                />
              )}

              {!hideControls && (
                <DockBtn
                  icon={store.isCamOn ? Icons.CamOn : Icons.CamOff}
                  label={store.isCamOn ? 'Stop Camera' : 'Start Camera'}
                  onClick={() => meeting?.toggleCamera()}
                  active={store.isCamOn}
                  testId="meeting-cam-btn"
                />
              )}

              {!hideControls && <DockSeparator />}

              {!hideControls && screenShareAvailable && !shouldHideScreenShareForUser && (
                <DockBtn
                  icon={Icons.Screen}
                  label={store.isScreenSharing ? 'Stop Share' : 'Share Screen'}
                  onClick={() => {
                    if (store.isScreenSharing) {
                      meeting?.stopScreenShare();
                    } else {
                      const isInsideAndroid = typeof window !== 'undefined' && !!window.AndroidBridge;
                      if (isInsideAndroid) {
                        onMobileShareClick();
                      } else {
                        meeting?.startScreenShare();
                      }
                    }
                  }}
                  active={store.isScreenSharing}
                  testId="meeting-screenshare-btn"
                />
              )}

              {!hideControls && (
                <DockBtn
                  icon={Icons.Blur}
                  label={store.isBackgroundBlurOn ? 'Blur On' : 'Blur Off'}
                  onClick={() => meeting?.toggleBackgroundBlur()}
                  active={store.isBackgroundBlurOn}
                  testId="meeting-blur-btn"
                />
              )}

              {!hideControls && isPiPSupported && (
                <DockBtn
                  icon={Icons.PiP}
                  label={isPiPActive ? 'Exit PiP' : 'Picture in Picture'}
                  onClick={onPiPToggle}
                  active={isPiPActive}
                  testId="meeting-pip-btn"
                />
              )}

              {!hideControls && <DockSeparator />}

              {!isModerator && !hideControls && (
                <DockBtn
                  icon={Icons.Hand}
                  label={isOwnHandUp ? 'Lower Hand' : 'Raise Hand'}
                  onClick={() => isOwnHandUp ? meeting?.lowerHand() : meeting?.raiseHand()}
                  active={isOwnHandUp}
                  testId="raise-hand-btn"
                />
              )}

              {!hideControls && (
                <DockBtn
                  icon={Icons.People}
                  label="Participants"
                  onClick={() => {
                    const nextVal = !store.isParticipantsOpen;
                    store.setParticipantsOpen(nextVal);
                    if (nextVal) store.setChatOpen(false);
                  }}
                  active={store.isParticipantsOpen}
                  testId="meeting-participants-btn"
                  badge={store.peers.length + 1}
                />
              )}

              <DockBtn
                icon={Icons.Chat}
                label="Chat"
                onClick={() => {
                  const nextVal = !store.isChatOpen;
                  store.setChatOpen(nextVal);
                  if (nextVal) store.setParticipantsOpen(false);
                }}
                active={store.isChatOpen}
                testId="meeting-chat-btn"
                badge={store.unreadChatCount}
                badgeMax={9}
              />

              <DockSeparator />

              {isModerator ? (
                <>
                  <DockBtn
                    icon={Icons.Leave}
                    label="Leave"
                    onClick={() => meeting?.leaveClass()}
                    testId="meeting-leave-only-btn"
                  />
                  <DockBtn
                    icon={Icons.Leave}
                    label="End Class"
                    onClick={() => setShowEndModal(true)}
                    danger
                    testId="meeting-end-class-btn"
                  />
                </>
              ) : (
                <DockBtn
                  icon={Icons.Leave}
                  label="Leave"
                  onClick={() => meeting?.leaveClass()}
                  danger
                  testId="meeting-leave-btn"
                />
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
