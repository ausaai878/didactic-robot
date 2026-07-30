import { useMemo, useCallback, useRef, useEffect, useState } from 'react';
import ParticipantTile from './ParticipantTile';
import useMeetingStore from '../../stores/meetingStore';
import { useAuthStore } from '../../stores/authStore';

function getGridCols(count, containerWidth = 1024) {
  const isMobile = containerWidth < 768 || (typeof window !== 'undefined' && window.innerWidth < 768);
  if (count <= 1) return 1;
  if (count === 2) return isMobile ? 1 : 2;
  if (count <= 4) return 2; // 2x2 grid
  if (count <= 6) return 3; // 3x2 grid
  return 4; // 4x2 grid (8 tiles on desktop)
}

// ── Debounced 2-Second Active Speaker Threshold & Decay Hold Hook ─────────────
function useDebouncedActiveSpeakers(rawActiveSpeakers = [], thresholdMs = 2000, holdMs = 2000) {
  const [stableSpeakers, setStableSpeakers] = useState([]);
  const startTimesRef = useRef(new Map());
  const holdTimesRef = useRef(new Map());

  useEffect(() => {
    const now = Date.now();
    const currentActiveIds = new Set(
      (rawActiveSpeakers || [])
        .filter((s) => s && s.userId && (s.level > 0.05 || s.audioLevel > 0.05))
        .map((s) => String(s.userId))
    );

    // Track speech start times & refresh hold times
    for (const userId of currentActiveIds) {
      if (!startTimesRef.current.has(userId)) {
        startTimesRef.current.set(userId, now);
      }
      holdTimesRef.current.set(userId, now);
    }

    const qualifiedIds = new Set();
    startTimesRef.current.forEach((startTime, userId) => {
      const isSpeakingNow = currentActiveIds.has(userId);
      const speakingDuration = now - startTime;
      const lastSpokeTime = holdTimesRef.current.get(userId) || 0;
      const timeSinceLastSpoke = now - lastSpokeTime;

      if (isSpeakingNow) {
        if (speakingDuration >= thresholdMs) {
          qualifiedIds.add(userId);
        }
      } else {
        if (timeSinceLastSpoke < holdMs) {
          qualifiedIds.add(userId);
        } else {
          startTimesRef.current.delete(userId);
          holdTimesRef.current.delete(userId);
        }
      }
    });

    setStableSpeakers(Array.from(qualifiedIds));

    // Cleanup timer for decay hold expiration
    const timer = setInterval(() => {
      const nowTick = Date.now();
      let changed = false;
      startTimesRef.current.forEach((startTime, userId) => {
        const isSpeakingNow = currentActiveIds.has(userId);
        const lastSpokeTime = holdTimesRef.current.get(userId) || 0;
        if (!isSpeakingNow && nowTick - lastSpokeTime >= holdMs) {
          startTimesRef.current.delete(userId);
          holdTimesRef.current.delete(userId);
          changed = true;
        }
      });
      if (changed) {
        const remaining = Array.from(startTimesRef.current.keys()).filter((id) => {
          const lastSpoke = holdTimesRef.current.get(id) || 0;
          return nowTick - lastSpoke < holdMs;
        });
        setStableSpeakers(remaining);
      }
    }, 500);

    return () => clearInterval(timer);
  }, [rawActiveSpeakers, thresholdMs, holdMs]);

  return stableSpeakers;
}

export default function TileGrid({ localVideoTrack, meeting, activeSpeakerView = true }) {
  const { user } = useAuthStore();
  const store = useMeetingStore();
  const containerRef = useRef(null);
  const [containerWidth, setContainerWidth] = useState(1024);
  
  const {
    peers,
    consumers: storeConsumers,
    currentPage,
    pinnedUserId,
    isMicOn,
    isCamOn,
    isScreenSharing,
    activeSpeakers,
    layout,
  } = store;

  // 2-Second Debounced Stable Speakers (prevents fast flickering)
  const stableSpeakers = useDebouncedActiveSpeakers(activeSpeakers, 2000, 2000);

  // Measure container width for responsive layout
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    
    if (typeof ResizeObserver === 'undefined') {
      const handleResize = () => {
        if (containerRef.current) {
          setContainerWidth(containerRef.current.clientWidth || window.innerWidth || 1024);
        }
      };
      window.addEventListener('resize', handleResize);
      handleResize();
      return () => window.removeEventListener('resize', handleResize);
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(entry.contentRect.width);
      }
    });
    
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const allTiles = useMemo(() => {
    const tiles = [];
    if (user?.id) {
      tiles.push({
        userId: String(user.id),
        name: user.name || 'You',
        role: user.role,
        isLocal: true,
        track: localVideoTrack,
        mediaState: { mic: isMicOn, cam: isCamOn, screen: isScreenSharing },
      });
    }
    for (const peer of (peers || [])) {
      if (!peer || !peer.userId) continue;
      let videoTrack = null;
      for (const [, c] of Object.entries(storeConsumers || {})) {
        if (c && c.userId && String(c.userId) === String(peer.userId) && c.kind === 'video' && c.appData?.source !== 'screen') {
          videoTrack = c.track;
          break;
        }
      }
      tiles.push({
        userId: peer.userId,
        name: peer.name,
        role: peer.role,
        isLocal: false,
        track: videoTrack,
        mediaState: peer.mediaState || {},
      });
    }

    // Filter tiles so student users in English classes only see themselves and hosts/teachers
    const isEnglish = store.classInfo?.language?.toLowerCase() === 'english';
    const isStudent = user?.role === 'student';
    if (isEnglish && isStudent) {
      return tiles.filter(t => 
        t.isLocal || 
        ['teacher', 'admin', 'sub_admin'].includes(t.role)
      );
    }

    return tiles;
  }, [peers, storeConsumers, user, localVideoTrack, isMicOn, isCamOn, isScreenSharing, store.classInfo]);

  // Layout Logic:
  const isScreenMode = layout === 'screen' && store.screenShareProducerId;
  const displayLayout = isScreenMode ? 'screen' : 'grid';
  const isScreenLayout = displayLayout === 'screen';

  let displayTiles = [...allTiles];
  let pinnedTile = null;
  
  // Determine tile size based on layout logic
  let tileSize = 'normal';

  if (pinnedUserId) {
    pinnedTile = allTiles.find((t) => String(t.userId) === String(pinnedUserId));
    displayTiles = allTiles.filter((t) => String(t.userId) !== String(pinnedUserId));
    tileSize = 'large';
  } else if (isScreenLayout) {
    tileSize = 'small';
  } else if (allTiles.length === 1) {
    tileSize = 'large';
  } else {
    tileSize = 'normal';
  }

  // Sort displayTiles:
  // 1. Host/Teacher ALWAYS on top (Page 1)
  // 2. Local User (You) next
  // 3. Stable active speakers (debounced >=2s speech)
  // 4. Other participants
  displayTiles.sort((a, b) => {
    const aIsHost = ['teacher', 'admin', 'sub_admin'].includes(a.role);
    const bIsHost = ['teacher', 'admin', 'sub_admin'].includes(b.role);
    if (aIsHost && !bIsHost) return -1;
    if (bIsHost && !aIsHost) return 1;

    if (a.isLocal && !b.isLocal) return -1;
    if (b.isLocal && !a.isLocal) return 1;

    const aSpeaker = stableSpeakers.indexOf(String(a.userId));
    const bSpeaker = stableSpeakers.indexOf(String(b.userId));
    if (aSpeaker !== -1 && bSpeaker !== -1) return aSpeaker - bSpeaker;
    if (aSpeaker !== -1) return -1;
    if (bSpeaker !== -1) return 1;

    return 0;
  });

  // Responsive max tiles per view: Mobile = 4, Desktop/Laptop = 8
  const isMobile = containerWidth < 768 || (typeof window !== 'undefined' && window.innerWidth < 768);
  const effectiveTilesPerPage = isMobile ? 4 : 8;

  const totalPages = Math.max(1, Math.ceil(displayTiles.length / effectiveTilesPerPage));
  const safePage = Math.min(currentPage, totalPages - 1);
  const visibleTiles = displayTiles.slice(
    safePage * effectiveTilesPerPage,
    (safePage + 1) * effectiveTilesPerPage
  );
  const columns = getGridCols(visibleTiles.length, containerWidth);

  const handlePin = useCallback(
    (userId) => {
      store.setPinnedUser(
        store.pinnedUserId && String(store.pinnedUserId) === String(userId) ? null : userId
      );
    },
    [store]
  );

  return (
    <div className={`meet-grid-container layout-${displayLayout}`} data-testid="tile-grid" ref={containerRef}>

      {/* Speaker layout: large main tile + strip — used for pinned OR 2+ participants */}
      {pinnedTile && (
        <div className="meet-speaker-layout" style={{ flex: 1, minHeight: 0 }}>
          <div className="meet-speaker-main">
            <ParticipantTile
              key={pinnedTile.userId}
              userId={pinnedTile.userId}
              name={pinnedTile.name}
              role={pinnedTile.role}
              isLocal={pinnedTile.isLocal}
              track={pinnedTile.track}
              mediaState={pinnedTile.mediaState}
              onPin={handlePin}
              isPinned={!!pinnedUserId}
              size="large"
            />
          </div>
          {visibleTiles.length > 0 && (
            <div className="meet-speaker-strip">
              {visibleTiles.map((tile) => (
                <ParticipantTile
                  key={tile.userId}
                  userId={tile.userId}
                  name={tile.name}
                  role={tile.role}
                  isLocal={tile.isLocal}
                  track={tile.track}
                  mediaState={tile.mediaState}
                  onPin={handlePin}
                  isPinned={false}
                  size="small"
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Flat grid: only when 1 tile (solo view) */}
      {!pinnedTile && (
        <div className={`meet-grid tiles-${visibleTiles.length}`} style={{ '--grid-cols': columns }}>
          {visibleTiles.map((tile) => (
            <ParticipantTile
              key={tile.userId}
              userId={tile.userId}
              name={tile.name}
              role={tile.role}
              isLocal={tile.isLocal}
              track={tile.track}
              mediaState={tile.mediaState}
              onPin={handlePin}
              isPinned={false}
              size={tileSize}
            />
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="meet-pagination" data-testid="tile-pagination">
          <button
            className="meet-page-btn"
            data-testid="tile-prev-page"
            onClick={() => store.setPage(Math.max(0, safePage - 1))}
            disabled={safePage === 0}
            aria-label="Previous page"
          >‹</button>
          <span className="meet-page-info" aria-live="polite">
            {safePage + 1} / {totalPages}
          </span>
          <button
            className="meet-page-btn"
            data-testid="tile-next-page"
            onClick={() => store.setPage(Math.min(totalPages - 1, safePage + 1))}
            disabled={safePage === totalPages - 1}
            aria-label="Next page"
          >›</button>
        </div>
      )}
    </div>
  );
}
