import { useMemo, useCallback, useRef, useEffect, useState } from 'react';
import ParticipantTile from './ParticipantTile';
import useMeetingStore from '../../stores/meetingStore';
import { useAuthStore } from '../../stores/authStore';

function getGridCols(count, containerWidth = 1024) {
  const isLandscape = typeof window !== 'undefined' && window.innerWidth > window.innerHeight;
  const w = containerWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024);
  
  if (count <= 1) return 1;

  // In landscape mode, prioritize side-by-side columns to use horizontal space efficiently
  if (isLandscape) {
    if (count === 2) return 2;
    if (count <= 4) return 2;
    if (count <= 6) return 3;
    return 3;
  }
  
  // Dynamic columns based on container width AND participant count
  if (w < 480) {
    // Mobile portrait: stack 2 participants vertically (1 column), use 2 columns for 3+
    if (count === 2) return 1;
    return 2;
  } else if (w < 768) {
    // Tablet portrait: max 2 columns
    return count <= 2 ? count : 2;
  } else if (w < 1024) {
    // Tablet landscape: 3 columns
    return Math.min(3, count <= 4 ? 2 : 3);
  } else if (w < 1440) {
    // Desktop small: 4 columns
    if (count <= 2) return 2;
    if (count <= 4) return 2;
    if (count <= 6) return 3;
    return 4;
  } else {
    // Desktop large: up to 5 columns
    if (count <= 2) return 2;
    if (count <= 4) return 2;
    if (count <= 6) return 3;
    if (count <= 12) return 4;
    return 5;
  }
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
    tilesPerPage,
    pinnedUserId,
    isMicOn,
    isCamOn,
    isScreenSharing,
    activeSpeakers,
    layout,
  } = store;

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

    // Filter tiles so student users in presentation mode only see themselves and hosts/teachers
    const isPresentationMode = store.classInfo?.isPresentationMode === true;
    const isStudent = user?.role === 'student';
    if (isPresentationMode && isStudent) {
      return tiles.filter(t => 
        t.isLocal || 
        ['teacher', 'admin', 'sub_admin'].includes(t.role)
      );
    }

    return tiles;
  }, [peers, storeConsumers, user, localVideoTrack, isMicOn, isCamOn, isScreenSharing, store.classInfo]);

  // Layout Logic:
  // If in 'screen' mode, we usually have one big shared screen and others in a sidebar.
  // However, if the screen share just stopped, we must ensure we show everyone in grid.
  const isScreenMode = layout === 'screen' && store.screenShareProducerId;
  const displayLayout = isScreenMode ? 'screen' : 'grid';
  const isScreenLayout = displayLayout === 'screen';

  const speakerId = activeSpeakers?.[0]?.userId;

  // Google Meet style: only use active speaker sidebar layout automatically
  // if there are more than 4 participants. Otherwise, show a balanced grid.
  const useSpeakerLayout = !pinnedUserId && allTiles.length > 4;

  let displayTiles = allTiles;
  let pinnedTile = null;
  
  // Determine tile size based on layout logic
  let tileSize = 'normal'; // Default value

  if (pinnedUserId) {
    pinnedTile = allTiles.find((t) => String(t.userId) === String(pinnedUserId));
    displayTiles = allTiles.filter((t) => String(t.userId) !== String(pinnedUserId));
    tileSize = 'large';
  } else if (useSpeakerLayout) {
    // Pick active speaker as main tile, or first tile
    const mainUserId = speakerId || allTiles[0]?.userId;
    pinnedTile = allTiles.find((t) => String(t.userId) === String(mainUserId)) || allTiles[0];
    displayTiles = allTiles.filter((t) => String(t.userId) !== String(pinnedTile?.userId));
    tileSize = 'normal';
  } else if (isScreenLayout) {
    tileSize = 'small';
  } else if (allTiles.length === 1) {
    tileSize = 'large';
  } else {
    tileSize = 'normal';
  }

  // Sort displayTiles: active speakers first
  displayTiles.sort((a, b) => {
    const aSpeaker = activeSpeakers.findIndex(s => String(s.userId) === String(a.userId));
    const bSpeaker = activeSpeakers.findIndex(s => String(s.userId) === String(b.userId));
    if (aSpeaker !== -1 && bSpeaker !== -1) return aSpeaker - bSpeaker;
    if (aSpeaker !== -1) return -1;
    if (bSpeaker !== -1) return 1;
    // Keep local user at the beginning if not speaking
    if (a.isLocal) return -1;
    if (b.isLocal) return 1;
    return 0;
  });

  const totalPages = Math.max(1, Math.ceil(displayTiles.length / tilesPerPage));
  const safePage = Math.min(currentPage, totalPages - 1);
  const visibleTiles = displayTiles.slice(
    safePage * tilesPerPage,
    (safePage + 1) * tilesPerPage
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
        <div className="meet-grid" style={{ '--grid-cols': columns }}>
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
