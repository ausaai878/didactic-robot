import { useState, useCallback, useRef, useEffect } from 'react';

const PIP_STYLES = `
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: 100%; height: 100%; overflow: hidden; background: #0b0b0d; font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, sans-serif; }
#pip-root { position: relative; width: 100%; height: 100%; display: flex; flex-direction: column; background: #0b0b0d; }
#pip-root .meet-speaker-layout,
#pip-root .meet-screen-layout,
#pip-root .meet-grid-container {
  display: flex !important;
  flex-direction: column !important;
  flex: 1 !important;
  width: 100% !important;
  height: 100% !important;
  min-height: 0 !important;
}
#pip-root .meet-speaker-strip,
#pip-root .meet-screen-strip,
#pip-root .meet-active-speaker-badge,
#pip-root .meet-screen-label,
#pip-root .stop-share-btn,
#pip-root .meet-pagination,
#pip-root .meet-dock-wrapper {
  display: none !important;
}
#pip-root .meet-speaker-main,
#pip-root .meet-screen-main {
  flex: 1 !important;
  width: 100% !important;
  height: 100% !important;
  min-height: 0 !important;
  position: relative !important;
}
#pip-root .meet-grid {
  display: flex !important;
  flex: 1 !important;
  width: 100% !important;
  height: 100% !important;
  min-height: 0 !important;
}
#pip-root .meet-grid > :not(:first-child) {
  display: none !important;
}
#pip-root .meet-grid > :first-child {
  flex: 1 !important;
  width: 100% !important;
  height: 100% !important;
}
#pip-root .participant-tile {
  width: 100% !important;
  height: 100% !important;
  aspect-ratio: auto !important;
  border-radius: 0 !important;
  border: none !important;
  box-shadow: none !important;
}
#pip-root .pip-controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 6px;
  background: #0b0b0d;
  border-top: 1px solid rgba(255,255,255,0.08);
  height: 48px;
  flex-shrink: 0;
}
#pip-root .pip-circle-btn {
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  background: rgba(255,255,255,0.08);
  color: #fff;
  outline: none;
}
#pip-root .pip-circle-btn:hover {
  background: rgba(255,255,255,0.14);
  transform: scale(1.05);
}
#pip-root .pip-circle-btn:active {
  transform: scale(0.95);
}
#pip-root .pip-circle-btn.active {
  background: #fff;
  color: #111112;
}
#pip-root .pip-circle-btn.active:hover {
  background: #e8eaed;
}
#pip-root .pip-circle-btn.danger {
  background: #ea4335;
  color: #fff;
  border-radius: 20px;
  width: 52px;
}
#pip-root .pip-circle-btn.danger:hover {
  background: #c5221f;
}
@keyframes pip-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.7; } }
`;

const SVG_ICONS = {
  MicOn: `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm-1-9c0-.55.45-1 1-1s1 .45 1 1v6c0 .55-.45 1-1 1s-1-.45-1-1V5z"/><path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/></svg>`,
  MicOff: `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.34 3 3 3 .23 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z"/></svg>`,
  CamOn: `<svg width="18" height="18" viewBox="0 -6 46 46" fill="currentColor" aria-hidden="true"><path d="M43,41H5a4,4,0,0,1-4-4V15a4,4,0,0,1,4-4H6A2,2,0,0,1,8,9h2a2,2,0,0,1,2,2h2a3.7,3.7,0,0,0,2-1l2-2a2.781,2.781,0,0,1,2-1h8a2.549,2.549,0,0,1,2,1l2,2a3.7,3.7,0,0,0,2,1h9a4,4,0,0,1,4,4V37A4,4,0,0,1,43,41Zm2-26a2,2,0,0,0-2-2l-9.221-.013a5.632,5.632,0,0,1-3.193-1.573l-2.13-2.13-.1-.151A.6.6,0,0,0,28,9H20a.817.817,0,0,0-.424.231l-.075.1-2.087,2.086a5.63,5.63,0,0,1-3.193,1.573l-4.151.006c-.024,0-.047.008-.07.008H8c-.014,0-.026,0-.04,0L5,13a2,2,0,0,0-2,2V37a2,2,0,0,0,2,2H43a2,2,0,0,0,2-2ZM24,37A11,11,0,1,1,35,26,11,11,0,0,1,24,37Zm0-20a9,9,0,1,0,9,9A9,9,0,0,0,24,17Zm0,14a5,5,0,1,1,5-5A5,5,0,0,1,24,31Zm0-8a3,3,0,1,0,3,3A3,3,0,0,0,24,23ZM10,19H6a1,1,0,0,1-1-1V16a1,1,0,0,1,1-1h4a1,1,0,0,1,1,1v2A1,1,0,0,1,10,19Z" transform="translate(-1 -7)" fill-rule="evenodd"/></svg>`,
  CamOff: `<svg width="18" height="18" viewBox="0 -6 46 46" fill="currentColor" aria-hidden="true"><path d="M43,41H5a4,4,0,0,1-4-4V15a4,4,0,0,1,4-4H6A2,2,0,0,1,8,9h2a2,2,0,0,1,2,2h2a3.7,3.7,0,0,0,2-1l2-2a2.781,2.781,0,0,1,2-1h8a2.549,2.549,0,0,1,2,1l2,2a3.7,3.7,0,0,0,2,1h9a4,4,0,0,1,4,4V37A4,4,0,0,1,43,41Zm2-26a2,2,0,0,0-2-2l-9.221-.013a5.632,5.632,0,0,1-3.193-1.573l-2.13-2.13-.1-.151A.6.6,0,0,0,28,9H20a.817.817,0,0,0-.424.231l-.075.1-2.087,2.086a5.63,5.63,0,0,1-3.193,1.573l-4.151.006c-.024,0-.047.008-.07.008H8c-.014,0-.026,0-.04,0L5,13a2,2,0,0,0-2,2V37a2,2,0,0,0,2,2H43a2,2,0,0,0,2-2ZM24,37A11,11,0,1,1,35,26,11,11,0,0,1,24,37Zm0-20a9,9,0,1,0,9,9A9,9,0,0,0,24,17Zm0,14a5,5,0,1,1,5-5A5,5,0,0,1,24,31Zm0-8a3,3,0,1,0,3,3A3,3,0,0,0,24,23ZM10,19H6a1,1,0,0,1-1-1V16a1,1,0,0,1,1-1h4a1,1,0,0,1,1,1v2A1,1,0,0,1,10,19Z" transform="translate(-1 -7)" fill-rule="evenodd" opacity="0.5"/><line x1="0" y1="0" x2="46" y2="40" stroke="currentColor" stroke-width="4" /></svg>`,
  Screen: `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20 18c1.1 0 1.99-.9 1.99-2L22 6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 16V6h16v10H4z"/></svg>`,
  Leave: `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M10.09 15.59L11.5 17l5-5-5-5-1.41 1.41L12.67 11H3v2h9.67l-2.58 2.59zM19 3H5c-1.11 0-2 .9-2 2v4h2V5h14v14H5v-4H3v4c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/></svg>`
};

function hasDocumentPiP() {
  return typeof window !== 'undefined' && 'documentPictureInPicture' in window;
}

function hasElementPiP() {
  return (
    typeof HTMLVideoElement !== 'undefined' &&
    'requestPictureInPicture' in HTMLVideoElement.prototype
  );
}

export function usePiP({ isMicOn, isCamOn, isScreenSharing, onToggleMic, onToggleCamera, onToggleScreenShare, onLeaveClass } = {}) {
  const [isSupported, setIsSupported] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const pipWindowRef = useRef(null);
  const restoreRef = useRef(null);

  const onToggleMicRef = useRef(onToggleMic);
  const onToggleCameraRef = useRef(onToggleCamera);
  const onToggleScreenShareRef = useRef(onToggleScreenShare);
  const onLeaveClassRef = useRef(onLeaveClass);

  onToggleMicRef.current = onToggleMic;
  onToggleCameraRef.current = onToggleCamera;
  onToggleScreenShareRef.current = onToggleScreenShare;
  onLeaveClassRef.current = onLeaveClass;

  useEffect(() => {
    setIsSupported(hasDocumentPiP() || hasElementPiP());
  }, []);

  const injectStyles = useCallback((doc) => {
    const existing = doc.getElementById('pip-styles');
    if (existing) return;
    const style = doc.createElement('style');
    style.id = 'pip-styles';
    style.textContent = PIP_STYLES;
    doc.head.appendChild(style);
  }, []);

  // Sync control states into the PiP window if active
  useEffect(() => {
    const pipWin = pipWindowRef.current;
    if (!pipWin) return;

    const micBtn = pipWin.document.querySelector('.pip-circle-btn.mic-btn');
    if (micBtn) {
      if (isMicOn) {
        micBtn.innerHTML = SVG_ICONS.MicOn;
        micBtn.className = 'pip-circle-btn mic-btn active';
      } else {
        micBtn.innerHTML = SVG_ICONS.MicOff;
        micBtn.className = 'pip-circle-btn mic-btn';
      }
    }

    const camBtn = pipWin.document.querySelector('.pip-circle-btn.cam-btn');
    if (camBtn) {
      if (isCamOn) {
        camBtn.innerHTML = SVG_ICONS.CamOn;
        camBtn.className = 'pip-circle-btn cam-btn active';
      } else {
        camBtn.innerHTML = SVG_ICONS.CamOff;
        camBtn.className = 'pip-circle-btn cam-btn';
      }
    }

    const screenBtn = pipWin.document.querySelector('.pip-circle-btn.screen-btn');
    if (screenBtn) {
      if (isScreenSharing) {
        screenBtn.className = 'pip-circle-btn screen-btn active';
      } else {
        screenBtn.className = 'pip-circle-btn screen-btn';
      }
    }
  }, [isMicOn, isCamOn, isScreenSharing]);

  const enterDocumentPiP = useCallback(async (containerEl) => {
    if (!hasDocumentPiP() || !containerEl) return;
    try {
      const pipWindow = await window.documentPictureInPicture.requestWindow({
        width: 360,
        height: 240,
      });

      pipWindowRef.current = pipWindow;

      // Copy all stylesheets from the main document to the PiP window document
      const stylesheets = Array.from(document.styleSheets);
      stylesheets.forEach(stylesheet => {
        try {
          let cssRulesText = '';
          if (stylesheet.cssRules) {
            cssRulesText = Array.from(stylesheet.cssRules).map(rule => rule.cssText).join('\n');
          }
          const newStyle = pipWindow.document.createElement('style');
          newStyle.textContent = cssRulesText;
          pipWindow.document.head.appendChild(newStyle);
        } catch (e) {
          // Fallback if cssRules access is restricted (e.g. cross-origin link tags)
          if (stylesheet.ownerNode) {
            pipWindow.document.head.appendChild(stylesheet.ownerNode.cloneNode(true));
          }
        }
      });

      // Inject custom overrides
      injectStyles(pipWindow.document);

      // Create #pip-root element
      const pipRoot = pipWindow.document.createElement('div');
      pipRoot.id = 'pip-root';

      // Store references to restore DOM element back later
      const parentEl = containerEl.parentNode;
      const nextSibling = containerEl.nextSibling;
      restoreRef.current = { parentEl, nextSibling, containerEl };

      // Move containerEl inside pipRoot
      pipRoot.appendChild(containerEl);

      // Create toolbar controls
      const controls = pipWindow.document.createElement('div');
      controls.className = 'pip-controls';

      // Mic Button
      const micBtn = pipWindow.document.createElement('button');
      micBtn.className = isMicOn ? 'pip-circle-btn mic-btn active' : 'pip-circle-btn mic-btn';
      micBtn.innerHTML = isMicOn ? SVG_ICONS.MicOn : SVG_ICONS.MicOff;
      micBtn.title = 'Toggle Microphone';
      micBtn.addEventListener('click', () => {
        onToggleMicRef.current?.();
      });
      controls.appendChild(micBtn);

      // Camera Button
      const camBtn = pipWindow.document.createElement('button');
      camBtn.className = isCamOn ? 'pip-circle-btn cam-btn active' : 'pip-circle-btn cam-btn';
      camBtn.innerHTML = isCamOn ? SVG_ICONS.CamOn : SVG_ICONS.CamOff;
      camBtn.title = 'Toggle Camera';
      camBtn.addEventListener('click', () => {
        onToggleCameraRef.current?.();
      });
      controls.appendChild(camBtn);

      // Screen Share Button
      const screenBtn = pipWindow.document.createElement('button');
      screenBtn.className = isScreenSharing ? 'pip-circle-btn screen-btn active' : 'pip-circle-btn screen-btn';
      screenBtn.innerHTML = SVG_ICONS.Screen;
      screenBtn.title = 'Toggle Screen Share';
      screenBtn.addEventListener('click', () => {
        onToggleScreenShareRef.current?.();
      });
      controls.appendChild(screenBtn);

      // Leave Button
      const leaveBtn = pipWindow.document.createElement('button');
      leaveBtn.className = 'pip-circle-btn leave-btn danger';
      leaveBtn.innerHTML = SVG_ICONS.Leave;
      leaveBtn.title = 'Leave Class';
      leaveBtn.addEventListener('click', () => {
        onLeaveClassRef.current?.();
        try { pipWindow.close(); } catch (_) {}
      });
      controls.appendChild(leaveBtn);

      // Append controls to pipRoot
      pipRoot.appendChild(controls);

      // Append pipRoot to the body
      pipWindow.document.body.appendChild(pipRoot);

      setIsActive(true);

      const handleCleanup = () => {
        setIsActive(false);
        pipWindowRef.current = null;
        
        // Restore container to its original parent
        if (restoreRef.current) {
          const { parentEl: p, nextSibling: s, containerEl: c } = restoreRef.current;
          if (p && c) {
            if (s && s.parentNode === p) {
              p.insertBefore(c, s);
            } else {
              p.appendChild(c);
            }
          }
          restoreRef.current = null;
        }
      };

      pipWindow.addEventListener('pagehide', handleCleanup);
    } catch (err) {
      console.warn('[PiP] Document PiP failed, trying Element PiP fallback:', err.message);
      const video = containerEl?.querySelector('video');
      if (video) {
        try { await video.requestPictureInPicture(); } catch (_) {}
      }
    }
  }, [injectStyles, isMicOn, isCamOn, isScreenSharing]);

  const enterElementPiP = useCallback((containerEl) => {
    const video = containerEl?.querySelector('video');
    if (!video) return;
    video.requestPictureInPicture().then(() => {
      setIsActive(true);
      video.addEventListener('leavepictureinpicture', () => setIsActive(false), { once: true });
    }).catch(() => {});
  }, []);

  const enterPiP = useCallback((containerEl) => {
    if (!containerEl) return;
    if (hasDocumentPiP()) {
      enterDocumentPiP(containerEl);
    } else {
      enterElementPiP(containerEl);
    }
  }, [enterDocumentPiP, enterElementPiP]);

  const exitPiP = useCallback(() => {
    if (pipWindowRef.current) {
      pipWindowRef.current.close();
      pipWindowRef.current = null;
    } else if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
    }
    setIsActive(false);
  }, []);

  useEffect(() => {
    return () => {
      if (pipWindowRef.current) {
        try { pipWindowRef.current.close(); } catch (_) {}
      }
    };
  }, []);

  return { isSupported, isActive, enterPiP, exitPiP };
}

export default usePiP;
