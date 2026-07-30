import { useRef, useEffect, useMemo } from 'react';
import { useAuthStore } from '../../stores/authStore';

export default function AudioRenderer({ consumers }) {
  const { user } = useAuthStore();
  const audioRefs = useRef({});
  const audioCtxRef = useRef(null);
  const playAttempts = useRef({});

  // Initialize AudioContext and force resume on user interaction
  useEffect(() => {
    if (!audioCtxRef.current) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          audioCtxRef.current = new AC();
          // Set optimal latency for live communication
          if (audioCtxRef.current.baseLatency !== undefined) {
            console.log('[AUDIO] Base latency:', audioCtxRef.current.baseLatency);
          }
          console.log('[AUDIO] AudioContext created, state:', audioCtxRef.current.state);
        }
      } catch (err) {
        console.error('[AUDIO] Failed to initialize AudioContext:', err);
      }
    }
    const ctx = audioCtxRef.current;
    
    const resumeAudio = () => {
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().then(() => {
          console.log('[AUDIO] AudioContext resumed');
        }).catch((err) => {
          console.error('[AUDIO] Failed to resume AudioContext:', err);
        });
      }
      // Force all audio elements to play
      Object.values(audioRefs.current).forEach(el => {
        if (el && el.paused) {
          el.play().catch(() => {});
        }
      });
    };
    
    // Multiple event listeners to catch any user interaction
    document.addEventListener('click', resumeAudio);
    document.addEventListener('touchstart', resumeAudio);
    document.addEventListener('keydown', resumeAudio);
    
    return () => {
      document.removeEventListener('click', resumeAudio);
      document.removeEventListener('touchstart', resumeAudio);
      document.removeEventListener('keydown', resumeAudio);
    };
  }, []);

  const audioConsumers = useMemo(
    () => Object.entries(consumers || {}).filter(([, c]) => {
      if (!c || c.kind !== 'audio') return false;
      // CRITICAL ECHO PREVENTION: Never play local user's own mic or screen audio back into local speakers!
      if (user?.id && String(c.userId) === String(user.id)) return false;
      return true;
    }),
    [consumers, user?.id]
  );

  // Attach audio tracks and force play
  useEffect(() => {
    for (const [producerId, c] of audioConsumers) {
      const el = audioRefs.current[producerId];
      if (el && c.track) {
        const currentTrackId = el.srcObject?.getAudioTracks()?.[0]?.id;
        if (currentTrackId !== c.track.id) {
          console.log(`[AUDIO] Attaching audio track for producer ${producerId}`, {
            source: c.appData?.source,
            userId: c.userId,
            trackId: c.track.id,
            enabled: c.track.enabled,
            readyState: c.track.readyState
          });
          if (c.track) {
            try {
              const stream = new MediaStream([c.track]);
              el.srcObject = stream;
              el.volume = 1.0;
            } catch (err) {
              console.error(`[AUDIO] Failed to create MediaStream for producer ${producerId}:`, err);
            }
          }
          
          // Aggressive play retry
          const attemptPlay = (retries = 0) => {
            el.play()
              .then(() => {
                console.log(`[AUDIO] ✅ Playing audio for producer ${producerId}`);
                playAttempts.current[producerId] = true;
              })
              .catch((err) => {
                if (retries < 5) {
                  console.warn(`[AUDIO] Play failed for ${producerId}, retry ${retries + 1}/5:`, err.message);
                  setTimeout(() => attemptPlay(retries + 1), 200 * (retries + 1));
                } else {
                  console.error(`[AUDIO] ❌ Play failed after 5 retries for ${producerId}:`, err.message);
                }
              });
          };
          
          // Start playing immediately and retry
          setTimeout(() => attemptPlay(), 100);
        }
      }
    }
  }, [audioConsumers]);

  // Cleanup removed consumers
  useEffect(() => {
    for (const pid of Object.keys(audioRefs.current)) {
      if (!consumers || !consumers[pid]) {
        delete audioRefs.current[pid];
        delete playAttempts.current[pid];
      }
    }
  }, [consumers]);

  // Periodic health check - ensure all audio is playing
  useEffect(() => {
    const healthCheck = setInterval(() => {
      Object.entries(audioRefs.current).forEach(([pid, el]) => {
        if (el && el.paused && el.srcObject) {
          console.warn(`[AUDIO] Audio element ${pid} is paused, attempting to resume`);
          el.play().catch(() => {});
        }
      });
    }, 2000);
    
    return () => clearInterval(healthCheck);
  }, []);

  return (
    <div 
      style={{ position: 'absolute', width: '1px', height: '1px', opacity: 0, overflow: 'hidden', pointerEvents: 'none' }} 
      aria-hidden="true" 
      data-testid="audio-renderer"
    >
      {audioConsumers.map(([producerId, consumer]) => (
        <audio
          key={producerId}
          ref={(el) => { 
            if (el) {
              audioRefs.current[producerId] = el;
              // Set audio attributes
              el.volume = 1.0;
              el.muted = false;
              if (consumer.track) {
                const currentTrackId = el.srcObject?.getAudioTracks()?.[0]?.id;
                if (currentTrackId !== consumer.track.id) {
                  try {
                    el.srcObject = new MediaStream([consumer.track]);
                    el.play().catch((err) => {
                      console.warn(`[AUDIO-PLAY-REF] Play failed for ${producerId}:`, err.message);
                    });
                  } catch (err) {
                    console.error('[AUDIO-REF-ATTACH] Error attaching:', err);
                  }
                }
              }
            }
          }}
          autoPlay
          playsInline
          onPlay={() => {
            console.log(`[AUDIO] onPlay event for producer ${producerId}`);
            const ctx = audioCtxRef.current;
            if (ctx && ctx.state === 'suspended') {
              ctx.resume().catch(() => {});
            }
          }}
          onPause={(e) => {
            console.warn(`[AUDIO] Audio paused for ${producerId}, attempting resume`);
            // Auto-resume if paused
            setTimeout(() => {
              if (e.target.paused && e.target.srcObject) {
                e.target.play().catch(() => {});
              }
            }, 100);
          }}
          onError={(e) => {
            console.error(`[AUDIO] Audio error for producer ${producerId}:`, e);
          }}
        />
      ))}
    </div>
  );
}
