/**
 * useBackgroundBlur.js — MediaPipe Selfie Segmentation pipeline.
 *
 * Usage:
 *   const { blurredStream, toggle, isActive, setStrength } = useBackgroundBlur(originalStream, producer);
 *
 * Pipeline:
 *   originalStream → hidden <video> → canvas @30fps → blurred track → producer.replaceTrack
 */

import { useRef, useState, useCallback, useEffect } from 'react';

let SelfieSegmentation = null;

async function loadMediaPipe() {
  if (typeof window === 'undefined') return null;
  if (window.SelfieSegmentation) {
    SelfieSegmentation = window.SelfieSegmentation;
    return SelfieSegmentation;
  }
  if (SelfieSegmentation) return SelfieSegmentation;

  // 1. Try local script loading first
  try {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/models/selfie_segmentation/selfie_segmentation.js';
      script.onload = () => resolve();
      script.onerror = (err) => reject(err);
      document.head.appendChild(script);
    });
    if (window.SelfieSegmentation) {
      SelfieSegmentation = window.SelfieSegmentation;
      console.log('✅ SelfieSegmentation loaded successfully from local UMD script.');
      return SelfieSegmentation;
    }
  } catch (err) {
    console.warn('⚠️ Local UMD script loading failed. Retrying with CDN...', err);
  }

  // 2. Try loading via CDN script tag as a secondary fallback
  try {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation/selfie_segmentation.js';
      script.onload = () => resolve();
      script.onerror = (err) => reject(err);
      document.head.appendChild(script);
    });
    if (window.SelfieSegmentation) {
      SelfieSegmentation = window.SelfieSegmentation;
      console.log('✅ SelfieSegmentation loaded successfully from CDN UMD script.');
      return SelfieSegmentation;
    }
  } catch (cdnErr) {
    console.error('❌ Both local and CDN UMD script loading failed:', cdnErr);
  }

  // 3. Last resort fallback: standard bundler dynamic import
  try {
    const module = await import('@mediapipe/selfie_segmentation');
    SelfieSegmentation = module.SelfieSegmentation || module.default?.SelfieSegmentation || module.default || window.SelfieSegmentation;
    return SelfieSegmentation;
  } catch (err) {
    console.error('MediaPipe dynamic import failed:', err.message);
    return null;
  }
}

export function useBackgroundBlur(originalStream, producerRef) {
  const [isActive, setIsActive] = useState(false);
  const [strength, setStrengthState] = useState(
    () => parseInt(localStorage.getItem('blurStrength') || '10', 10)
  );
  const [isLoading, setIsLoading] = useState(false);
  const [blurredStream, setBlurredStream] = useState(null);

  const canvasRef = useRef(null);
  const canvasStreamRef = useRef(null);
  const hiddenVideoRef = useRef(null);
  const segmentationRef = useRef(null);
  const rafRef = useRef(null);
  const strengthRef = useRef(strength);
  const activeRef = useRef(false);
  const syncInProgressRef = useRef(false);
  const activeStreamRef = useRef(originalStream);
  const blurCanvasRef = useRef(null);
  const fgCanvasRef = useRef(null);

  useEffect(() => {
    activeStreamRef.current = originalStream;
  }, [originalStream]);

  useEffect(() => {
    strengthRef.current = strength;
    localStorage.setItem('blurStrength', String(strength));
  }, [strength]);

  const setStrength = useCallback((v) => {
    setStrengthState(v);
  }, []);

  // ── Core compositing ────────────────────────────────────────────────────────
  const onResults = useCallback((results) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    
    // Lock dimensions to prevent WebRTC track resize failures
    const width = canvas.width;
    const height = canvas.height;

    // 1. Prepare helper offscreen canvas for foreground person cutout
    let fgCanvas = fgCanvasRef.current;
    if (!fgCanvas) {
      fgCanvas = document.createElement('canvas');
      fgCanvasRef.current = fgCanvas;
    }
    if (fgCanvas.width !== width || fgCanvas.height !== height) {
      fgCanvas.width = width;
      fgCanvas.height = height;
    }
    const fgCtx = fgCanvas.getContext('2d');
    fgCtx.save();
    fgCtx.clearRect(0, 0, width, height);
    fgCtx.drawImage(results.segmentationMask, 0, 0, width, height);
    fgCtx.globalCompositeOperation = 'source-in';
    fgCtx.drawImage(results.image, 0, 0, width, height);
    fgCtx.restore();

    // 2. Prepare helper offscreen canvas for optimized hybrid background blur
    let blurCanvas = blurCanvasRef.current;
    if (!blurCanvas) {
      blurCanvas = document.createElement('canvas');
      blurCanvasRef.current = blurCanvas;
    }
    const factor = Math.max(0.015, 0.15 - (strengthRef.current * 0.003));
    const sw = Math.max(16, Math.floor(width * factor));
    const sh = Math.max(12, Math.floor(height * factor));
    if (blurCanvas.width !== sw || blurCanvas.height !== sh) {
      blurCanvas.width = sw;
      blurCanvas.height = sh;
    }
    const bctx = blurCanvas.getContext('2d');
    bctx.drawImage(results.image, 0, 0, sw, sh);

    // 3. Composite both streams cleanly onto the main canvas
    try {
      ctx.save();
      ctx.clearRect(0, 0, width, height);

      // Draw the blurred background first (source-over, perfectly safe and performant)
      try {
        ctx.filter = `blur(${strengthRef.current}px)`;
      } catch (_) {
        ctx.filter = 'none';
      }
      ctx.drawImage(blurCanvas, 0, 0, width, height);

      // Reset filter and draw the sharp foreground cutout on top
      ctx.filter = 'none';
      ctx.drawImage(fgCanvas, 0, 0, width, height);

      ctx.restore();
    } catch (err) {
      console.error('Error drawing background blur:', err);
      // Fallback: draw original frame cleanly so it doesn't go black
      ctx.save();
      ctx.filter = 'none';
      ctx.drawImage(results.image, 0, 0, width, height);
      ctx.restore();
    }
  }, []);

  // ── Apply blurred track to the camera producer ──────────────────────────────
  const applyBlurredTrack = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvasStreamRef.current) {
      canvasStreamRef.current.getTracks().forEach((t) => t.stop());
    }
    const newStream = canvas.captureStream(30);
    canvasStreamRef.current = newStream;
    setBlurredStream(newStream);
    const track = newStream.getVideoTracks()[0];
    const producer = producerRef?.current?.['cam'];
    if (producer && !producer.closed && track && track.readyState === 'live' && !syncInProgressRef.current) {
      syncInProgressRef.current = true;
      producer.replaceTrack({ track })
        .catch((err) => {
          console.warn('[BLUR-TRACK] replaceTrack failed:', err.message);
        })
        .finally(() => {
          syncInProgressRef.current = false;
        });
    }
  }, [producerRef]);

  // ── Start blur ──────────────────────────────────────────────────────────────
  const start = useCallback(async () => {
    if (!originalStream) return;
    setIsLoading(true);

    // Clean up any stale instances first to prevent memory leaks/device lockups
    if (segmentationRef.current) {
      try { segmentationRef.current.close(); } catch (_) {}
      segmentationRef.current = null;
    }
    if (hiddenVideoRef.current) {
      try {
        hiddenVideoRef.current.pause();
        hiddenVideoRef.current.srcObject = null;
        if (hiddenVideoRef.current.parentNode) {
          hiddenVideoRef.current.parentNode.removeChild(hiddenVideoRef.current);
        }
      } catch (_) {}
      hiddenVideoRef.current = null;
    }
    if (canvasStreamRef.current) {
      canvasStreamRef.current.getTracks().forEach((t) => t.stop());
      canvasStreamRef.current = null;
    }

    // 1. Create and play video immediately to capture and preserve user gesture token!
    const video = document.createElement('video');
    video.srcObject = originalStream;
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;
    video.setAttribute('autoplay', '');
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    
    // Position inside viewport (visible size, extremely low opacity) so it isn't suspended/throttled by browser layout engines
    video.style.position = 'fixed';
    video.style.left = '0px';
    video.style.top = '0px';
    video.style.width = '320px';
    video.style.height = '240px';
    video.style.opacity = '0.001';
    video.style.pointerEvents = 'none';
    video.style.zIndex = '-99999';
    document.body.appendChild(video);
    
    try {
      await video.play();
      console.log('✅ Background video playback started successfully');
    } catch (playErr) {
      console.warn('⚠️ video.play() failed on video element:', playErr);
    }
    hiddenVideoRef.current = video;

    // 2. Load MediaPipe library
    const Seg = await loadMediaPipe();
    if (!Seg) {
      setIsLoading(false);
      return;
    }

    // Wait until video has resolved dimensions (looping check up to 3 seconds)
    let checks = 0;
    while ((!video.videoWidth || !video.videoHeight || video.readyState < 2) && checks < 30) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      checks++;
    }
    console.log(`[BLUR] Video dimensions resolved: ${video.videoWidth}x${video.videoHeight} after ${checks * 100}ms`);

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;

    // Pre-seed the canvas immediately with original stream frame so it's not empty/transparent
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvasRef.current = canvas;

    let segmentation = null;
    let initialized = false;

    // Primary: try local models first
    try {
      segmentation = new Seg({
        locateFile: (file) => `${window.location.origin}/models/selfie_segmentation/${file}`,
      });
      segmentation.setOptions({ modelSelection: 0, selfieMode: false });
      segmentation.onResults(onResults);
      await segmentation.initialize();
      initialized = true;
      console.log('✅ Background blur initialized successfully using local models.');
    } catch (err) {
      console.warn('⚠️ Local background blur model initialization failed. Retrying with CDN...', err);
      if (segmentation) {
        try { segmentation.close(); } catch (_) {}
      }
      
      // Fallback: try CDN
      try {
        segmentation = new Seg({
          locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/${file}`,
        });
        segmentation.setOptions({ modelSelection: 0, selfieMode: false });
        segmentation.onResults(onResults);
        await segmentation.initialize();
        initialized = true;
        console.log('✅ Background blur initialized successfully using CDN models.');
      } catch (cdnErr) {
        console.error('❌ Both local and CDN background blur model initialization failed:', cdnErr);
        initialized = false;
      }
    }

    if (!initialized) {
      setIsLoading(false);
      return;
    }
    segmentationRef.current = segmentation;

    // Do NOT call applyBlurredTrack() here yet!
    // We will call it in the sendFrame loop once the first frame has been drawn.
    setIsActive(true);
    setIsLoading(false);
  }, [originalStream, onResults]);

  // ── Stop blur ───────────────────────────────────────────────────────────────
  const stop = useCallback(async () => {
    setIsActive(false);

    if (segmentationRef.current) {
      try { segmentationRef.current.close(); } catch (_) {}
      segmentationRef.current = null;
    }

    if (hiddenVideoRef.current) {
      try {
        hiddenVideoRef.current.pause();
        hiddenVideoRef.current.srcObject = null;
        if (hiddenVideoRef.current.parentNode) {
          hiddenVideoRef.current.parentNode.removeChild(hiddenVideoRef.current);
        }
      } catch (_) {}
      hiddenVideoRef.current = null;
    }

    const producer = producerRef?.current?.['cam'];
    if (producer && !producer.closed && originalStream) {
      const originalTrack = originalStream.getVideoTracks()[0];
      if (originalTrack && originalTrack.readyState === 'live' && !syncInProgressRef.current) {
        syncInProgressRef.current = true;
        await producer.replaceTrack({ track: originalTrack })
          .catch((err) => {
            console.warn('[STOP-BLUR] replaceTrack failed:', err.message);
          })
          .finally(() => {
            syncInProgressRef.current = false;
          });
      }
    }

    if (canvasStreamRef.current) {
      canvasStreamRef.current.getTracks().forEach((t) => t.stop());
      canvasStreamRef.current = null;
    }
    canvasRef.current = null;
    setBlurredStream(null);
  }, [originalStream, producerRef]);

  const toggle = useCallback(async () => {
    if (isActive) {
      await stop();
    } else {
      await start();
    }
  }, [isActive, start, stop]);

  // ── Unified rendering loop & stream changes synchronizer ─────────────────────
  useEffect(() => {
    if (!isActive || !originalStream || !hiddenVideoRef.current || !segmentationRef.current) {
      activeRef.current = false;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const video = hiddenVideoRef.current;
    if (video.srcObject !== originalStream) {
      video.srcObject = originalStream;
      video.play().catch(() => {});
    }

    activeRef.current = true;
    const sendFrame = async () => {
      if (!activeRef.current) return;

      // Auto-sync track on the producer in case the producer was recreated/changed
      const producer = producerRef?.current?.['cam'];
      const canvasTrack = canvasStreamRef.current?.getVideoTracks()[0];
      if (producer && !producer.closed && canvasTrack && canvasTrack.readyState === 'live' && !syncInProgressRef.current) {
        if (!producer.track || producer.track.id !== canvasTrack.id) {
          console.log('[AUTO-SYNC] Replacing track on camera producer in loop');
          syncInProgressRef.current = true;
          producer.replaceTrack({ track: canvasTrack })
            .catch((err) => {
              console.warn('[AUTO-SYNC] replaceTrack failed:', err.message);
            })
            .finally(() => {
              syncInProgressRef.current = false;
            });
        }
      }

      try {
        if (segmentationRef.current && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          await segmentationRef.current.send({ image: video });
        } else {
          // If video is not ready yet, draw original frame directly so it's not black
          const canvas = canvasRef.current;
          if (canvas && video.videoWidth > 0 && video.videoHeight > 0) {
            if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          }
        }
      } catch (err) {
        console.error('Error sending frame to MediaPipe:', err);
        // Fallback: draw original frame directly to canvas so the screen is never black
        const canvas = canvasRef.current;
        if (canvas && video.videoWidth > 0 && video.videoHeight > 0) {
          try {
            if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          } catch (_) {}
        }
      }
      
      // Initialize the canvas track after the first frame has been drawn on the canvas
      if (!canvasStreamRef.current && canvasRef.current) {
        console.log('[BLUR] Initializing canvas capture stream in sendFrame');
        applyBlurredTrack();
      }
      
      if (activeRef.current) {
        rafRef.current = requestAnimationFrame(sendFrame);
      }
    };

    // Pre-cancel any active animation frame
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(sendFrame);

    return () => {
      activeRef.current = false;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isActive, originalStream, producerRef, onResults, applyBlurredTrack]);

  // ── Auto-restart pipeline when active stream changes ────────────────────────
  useEffect(() => {
    if (!isActive) return;

    if (originalStream) {
      console.log('[BLUR-SYNC] Active camera stream updated while blur active, restarting...');
      start();
    } else {
      console.log('[BLUR-SYNC] Active camera stream became null, clearing video elements...');
      if (hiddenVideoRef.current) {
        try {
          hiddenVideoRef.current.pause();
          hiddenVideoRef.current.srcObject = null;
          if (hiddenVideoRef.current.parentNode) {
            hiddenVideoRef.current.parentNode.removeChild(hiddenVideoRef.current);
          }
        } catch (_) {}
        hiddenVideoRef.current = null;
      }
      if (canvasStreamRef.current) {
        canvasStreamRef.current.getTracks().forEach((t) => t.stop());
        canvasStreamRef.current = null;
      }
      setBlurredStream(null);
    }
  }, [originalStream]);

  // Cleanup on unmount & Preload MediaPipe libraries when hook mounts (when website/meeting loads)
  useEffect(() => {
    loadMediaPipe().catch(console.error);

    return () => {
      activeRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (segmentationRef.current) {
        try { segmentationRef.current.close(); } catch (_) {}
      }
      if (hiddenVideoRef.current) {
        try {
          hiddenVideoRef.current.pause();
          hiddenVideoRef.current.srcObject = null;
          if (hiddenVideoRef.current.parentNode) {
            hiddenVideoRef.current.parentNode.removeChild(hiddenVideoRef.current);
          }
        } catch (_) {}
      }
      if (canvasStreamRef.current) {
        canvasStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      blurCanvasRef.current = null;
    };
  }, []);

  return {
    isActive,
    isLoading,
    blurredStream,
    strength,
    setStrength,
    toggle,
  };
}

export default useBackgroundBlur;
