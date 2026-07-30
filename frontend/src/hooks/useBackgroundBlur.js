/**
 * useBackgroundBlur.js — Web Worker + Transformers.js Selfie Segmentation pipeline.
 *
 * Usage:
 *   const { blurredStream } = useBackgroundBlur(originalStream, producer);
 *
 * Pipeline (WebCodecs):
 *   originalStream → MediaStreamTrackProcessor → VideoFrame → offscreen sourceCanvas → Web Worker (256x256) → composited main canvas → blurred stream
 *
 * Pipeline (Fallback):
 *   originalStream → tiny visible <video> (forces active decode) → offscreen sourceCanvas → Web Worker (256x256) → composited main canvas → blurred stream
 */

import { useRef, useState, useCallback, useEffect } from 'react';
import useMeetingStore from '../stores/meetingStore';

// Web Worker code as a string (uses Transformers.js v3)
const workerCode = `
import { AutoModel, AutoProcessor, RawImage, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.0-alpha.19';

env.allowLocalModels = false;

let model = null;
let processor = null;
let loggedKeys = false;

async function init() {
  try {
    console.log('[Worker] Loading model and processor...');
    const model_id = 'onnx-community/mediapipe_selfie_segmentation';
    model = await AutoModel.from_pretrained(model_id, { dtype: 'fp32' });
    processor = await AutoProcessor.from_pretrained(model_id);
    self.postMessage({ type: 'ready' });
    console.log('[Worker] Model loaded successfully.');
  } catch (err) {
    self.postMessage({ type: 'error', error: err.message });
  }
}

self.onmessage = async (e) => {
  const { type, imageBitmap } = e.data;

  if (type === 'init') {
    await init();
    return;
  }

  if (type === 'process') {
    if (!model || !processor) {
      self.postMessage({ type: 'error', error: 'Model not initialized' });
      return;
    }

    try {
      const width = imageBitmap.width;
      const height = imageBitmap.height;

      // Draw ImageBitmap to an OffscreenCanvas to get pixel data
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(imageBitmap, 0, 0);
      imageBitmap.close();

      const imgData = ctx.getImageData(0, 0, width, height);
      
      // Convert to RawImage for Transformers.js input representation
      const rawImage = new RawImage(imgData.data, width, height, 4);

      // Diagnostic: Calculate average input pixel brightness
      let pixelSum = 0;
      for (let i = 0; i < imgData.data.length; i += 4) {
        pixelSum += imgData.data[i] + imgData.data[i + 1] + imgData.data[i + 2];
      }
      const avgBrightness = pixelSum / (width * height * 3);
      console.log('[Worker] Input average RGB brightness:', avgBrightness.toFixed(2));

      const inputs = await processor(rawImage);
      const outputs = await model(inputs);

      if (!loggedKeys) {
        console.log('[Worker] Model outputs keys:', Object.keys(outputs));
        loggedKeys = true;
      }

      const alphas = outputs.alphas;
      if (!alphas) {
        throw new Error('Alphas tensor not found in output');
      }

      console.log('[Worker] Alphas shape:', alphas.dims, 'data length:', alphas.data.length, 'first 5 values:', Array.from(alphas.data.slice(0, 5)));

      // Copy the Float32Array out of WebAssembly memory so it is fully transferable
      const maskData = new Float32Array(alphas.data);
      self.postMessage({
        type: 'result',
        maskData
      }, [maskData.buffer]);
    } catch (err) {
      self.postMessage({ type: 'error', error: err.message });
    }
  }
};
`;

export function useBackgroundBlur(originalStream, producerRef, isEnabledOverride = null) {
  const isLocalBlurOn = useMeetingStore((state) => state.isBackgroundBlurOn);
  const isBackgroundBlurOn = isEnabledOverride !== null ? isEnabledOverride : isLocalBlurOn;
  const [isActive, setIsActive] = useState(false);
  const [strength, setStrengthState] = useState(
    () => parseInt(localStorage.getItem('blurStrength') || '15', 10)
  );
  const [isLoading, setIsLoading] = useState(false);
  const [blurredStream, setBlurredStream] = useState(null);

  const canvasRef = useRef(null);
  const sourceCanvasRef = useRef(null);
  const canvasStreamRef = useRef(null);
  const hiddenVideoRef = useRef(null);
  const trackReaderRef = useRef(null);
  const rafRef = useRef(null);
  
  const strengthRef = useRef(strength);
  const activeRef = useRef(false);
  const syncInProgressRef = useRef(false);
  const activeStreamRef = useRef(originalStream);
  const lastStreamRef = useRef(originalStream);
  
  const workerRef = useRef(null);
  const isWorkerReadyRef = useRef(false);
  
  const maskCanvasRef = useRef(null);
  const blurCanvasRef = useRef(null);
  const fgCanvasRef = useRef(null);
  
  const processingRef = useRef(false);
  const lastFrameTimeRef = useRef(0);
  const lastResultTimeRef = useRef(0);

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

  // ── Worker Message Listener ──────────────────────────────────────────────────
  const onWorkerMessage = useCallback((e) => {
    const { type, maskData, error } = e.data;

    if (type === 'ready') {
      console.log('✅ Transformers.js Web Worker initialized.');
      isWorkerReadyRef.current = true;
      setIsActive(true);
      setIsLoading(false);
      return;
    }

    if (type === 'error') {
      console.error('[Worker Error]:', error);
      setIsLoading(false);
      processingRef.current = false;
      return;
    }

    if (type === 'result') {
      processingRef.current = false;
      lastResultTimeRef.current = Date.now();

      const sourceCanvas = sourceCanvasRef.current;
      const canvas = canvasRef.current;
      if (!sourceCanvas || !canvas) return;

      const { width, height } = sourceCanvas;
      if (width < 100 || height < 100) return;

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      const modelWidth = 256;
      const modelHeight = 256;

      // Diagnostic logging to verify mask values
      if (Math.random() < 0.02) {
        const avg = maskData.reduce((sum, val) => sum + val, 0) / maskData.length;
        console.log('[BLUR] Segmentation mask average confidence:', avg.toFixed(3));
      }

      // Draw mask to maskCanvas
      let maskCanvas = maskCanvasRef.current;
      if (!maskCanvas) {
        maskCanvas = document.createElement('canvas');
        maskCanvasRef.current = maskCanvas;
      }
      if (maskCanvas.width !== modelWidth || maskCanvas.height !== modelHeight) {
        maskCanvas.width = modelWidth;
        maskCanvas.height = modelHeight;
      }
      const mctx = maskCanvas.getContext('2d');
      const maskImgData = mctx.createImageData(modelWidth, modelHeight);
      const maskPixels = maskImgData.data;

      const channelSize = modelWidth * modelHeight;
      for (let i = 0; i < channelSize; i++) {
        const rawVal = maskData[i];
        // The model output is already a sigmoid-activated probability map (0.0 to 1.0)
        const alpha = Math.max(0, Math.min(255, Math.round(rawVal * 255)));
        const idx = i * 4;
        maskPixels[idx] = 0;
        maskPixels[idx + 1] = 0;
        maskPixels[idx + 2] = 0;
        maskPixels[idx + 3] = alpha;
      }
      mctx.putImageData(maskImgData, 0, 0);

      // Draw foreground cutout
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
      fgCtx.drawImage(maskCanvas, 0, 0, width, height);
      fgCtx.globalCompositeOperation = 'source-in';
      fgCtx.drawImage(sourceCanvas, 0, 0, width, height);
      fgCtx.restore();

      // Draw blurred background canvas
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
      bctx.drawImage(sourceCanvas, 0, 0, sw, sh);

      const ctx = canvas.getContext('2d');
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      try {
        ctx.filter = `blur(${strengthRef.current}px)`;
      } catch (_) {
        ctx.filter = 'none';
      }
      ctx.drawImage(blurCanvas, 0, 0, width, height);
      ctx.filter = 'none';
      ctx.drawImage(fgCanvas, 0, 0, width, height);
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
    if (track) track.enabled = true;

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
    processingRef.current = false;
    lastResultTimeRef.current = 0;

    // Clean up readers and video elements
    if (trackReaderRef.current) {
      try {
        trackReaderRef.current.cancel();
      } catch (_) {}
      trackReaderRef.current = null;
    }
    const oldVideo = document.getElementById('hidden-blur-decoder-video');
    if (oldVideo) {
      try {
        oldVideo.pause();
        oldVideo.srcObject = null;
        oldVideo.parentNode.removeChild(oldVideo);
      } catch (_) {}
    }
    if (canvasStreamRef.current) {
      canvasStreamRef.current.getTracks().forEach((t) => t.stop());
      canvasStreamRef.current = null;
    }

    // Get hardware camera track dimensions instantly (prevents 0x0 crashes)
    const activeTrack = originalStream.getVideoTracks()[0];
    const settings = activeTrack?.getSettings() || {};
    const width = settings.width || 1280;
    const height = settings.height || 720;
    console.log(`[BLUR] Hardware camera track settings dimensions: ${width}x${height}`);

    // Create persistent offscreen source canvas
    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = width;
    sourceCanvas.height = height;
    sourceCanvasRef.current = sourceCanvas;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvasRef.current = canvas;

    const useWebCodecs = (typeof MediaStreamTrackProcessor !== 'undefined');

    if (useWebCodecs) {
      console.log('✅ WebCodecs MediaStreamTrackProcessor supported. Initializing processor...');
      try {
        const trackProcessor = new MediaStreamTrackProcessor({ track: activeTrack });
        const reader = trackProcessor.readable.getReader();
        trackReaderRef.current = reader;

        const readFrames = async () => {
          try {
            const sCtx = sourceCanvas.getContext('2d');
            while (activeRef.current) {
              const { done, value: videoFrame } = await reader.read();
              if (done) break;

              // Copy the frame pixels into our offscreen canvas at full resolution
              sCtx.drawImage(videoFrame, 0, 0, width, height);

              const now = Date.now();
              // Throttle input to 25fps gate
              if (now - lastFrameTimeRef.current >= 40 && !processingRef.current && workerRef.current && isWorkerReadyRef.current) {
                processingRef.current = true;
                lastFrameTimeRef.current = now;

                // Scale to 256x256 ImageBitmap for ML inference
                createImageBitmap(videoFrame, { resizeWidth: 256, resizeHeight: 256 })
                  .then((imageBitmap) => {
                    if (workerRef.current) {
                      workerRef.current.postMessage({ type: 'process', imageBitmap }, [imageBitmap]);
                    } else {
                      imageBitmap.close();
                      processingRef.current = false;
                    }
                    videoFrame.close();
                  })
                  .catch((err) => {
                    console.warn('[BLUR] Failed to create ImageBitmap from VideoFrame:', err);
                    processingRef.current = false;
                    videoFrame.close();
                  });
              } else {
                videoFrame.close();
              }
            }
          } catch (err) {
            console.warn('[BLUR] MediaStreamTrackProcessor frame read error:', err.message);
          }
        };
        activeRef.current = true;
        readFrames();
      } catch (procErr) {
        console.error('[BLUR] Failed to initialize MediaStreamTrackProcessor:', procErr);
      }
    } else {
      console.log('⚠️ MediaStreamTrackProcessor not supported. Using tiny-video decoder fallback...');
      // Fallback: Create a visible tiny video element placed on top of page to bypass culling
      const video = document.createElement('video');
      video.id = 'hidden-blur-decoder-video';
      video.srcObject = originalStream;
      video.autoplay = true;
      video.playsInline = true;
      video.muted = true;
      video.setAttribute('autoplay', '');
      video.setAttribute('muted', '');
      video.setAttribute('playsinline', '');
      
      video.style.position = 'fixed';
      video.style.left = '0px';
      video.style.top = '0px';
      video.style.width = '10px';
      video.style.height = '10px';
      video.style.opacity = '0.05';
      video.style.zIndex = '99999';
      video.style.pointerEvents = 'none';
      video.style.objectFit = 'cover';
      document.body.appendChild(video);
      
      try {
        await video.play();
        console.log('✅ Fallback video playback started successfully');
      } catch (playErr) {
        console.warn('⚠️ video.play() failed on video element:', playErr);
      }
      hiddenVideoRef.current = video;
    }

    // Initialize the Web Worker
    if (workerRef.current) {
      workerRef.current.terminate();
    }
    isWorkerReadyRef.current = false;

    try {
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      const worker = new Worker(blobUrl, { type: 'module' });
      
      worker.onmessage = onWorkerMessage;
      worker.postMessage({ type: 'init' });
      workerRef.current = worker;
    } catch (workerErr) {
      console.error('❌ Failed to spawn Web Worker:', workerErr);
      setIsLoading(false);
    }
  }, [originalStream, onWorkerMessage]);

  // ── Stop blur ───────────────────────────────────────────────────────────────
  const stop = useCallback(async () => {
    setIsActive(false);
    processingRef.current = false;

    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    isWorkerReadyRef.current = false;

    if (trackReaderRef.current) {
      try {
        trackReaderRef.current.cancel();
      } catch (_) {}
      trackReaderRef.current = null;
    }

    const oldVideo = document.getElementById('hidden-blur-decoder-video');
    if (oldVideo) {
      try {
        oldVideo.pause();
        oldVideo.srcObject = null;
        oldVideo.parentNode.removeChild(oldVideo);
      } catch (_) {}
    }
    hiddenVideoRef.current = null;
    sourceCanvasRef.current = null;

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

  // ── Unified Reactive Pipeline Sync Effect ──────────────────────────────────
  useEffect(() => {
    const hasStream = !!originalStream;
    const streamChanged = originalStream !== lastStreamRef.current;
    lastStreamRef.current = originalStream;

    if (isBackgroundBlurOn && hasStream) {
      if (streamChanged || !isActive) {
        console.log('[BLUR-SYNC] Starting/Restarting background blur pipeline...');
        start().then(() => {
          applyBlurredTrack();
        });
      }
    } else {
      if (isActive) {
        console.log('[BLUR-SYNC] Stopping background blur pipeline...');
        stop();
        // Restore raw camera track on camera producer when blur is turned OFF
        const producer = producerRef?.current?.['cam'];
        const rawTrack = originalStream?.getVideoTracks()[0];
        if (producer && !producer.closed && rawTrack && rawTrack.readyState === 'live') {
          console.log('[BLUR-SYNC] Restoring raw camera track on producer...');
          producer.replaceTrack({ track: rawTrack }).catch((err) => {
            console.warn('[BLUR-SYNC] Failed to restore raw track on producer:', err.message);
          });
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBackgroundBlurOn, originalStream, isActive]);

  // ── Fallback Render Loop ────────────────────────────────────────────────────
  useEffect(() => {
    if (!isActive) return;

    // Run fallback loop only if WebCodecs is not active
    const useWebCodecs = (typeof MediaStreamTrackProcessor !== 'undefined');
    if (useWebCodecs) return;

    activeRef.current = true;
    const sendFrame = async () => {
      if (!activeRef.current) return;

      rafRef.current = requestAnimationFrame(sendFrame);

      // Auto-sync track on the producer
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

      const video = hiddenVideoRef.current;
      const sourceCanvas = sourceCanvasRef.current;
      const canvas = canvasRef.current;
      if (!video || !sourceCanvas || !canvas) return;

      try {
        const now = Date.now();
        const timeSinceLastResult = now - lastResultTimeRef.current;
        
        if (processingRef.current && now - lastFrameTimeRef.current > 1500) {
          console.warn('[BLUR] Fallback processing gate timed out, resetting');
          processingRef.current = false;
        }

        // Draw unblurred frame fallback to source canvas and main canvas if slow
        const { videoWidth: w, videoHeight: h } = video;
        if (w > 100 && h > 100) {
          if (sourceCanvas.width !== w || sourceCanvas.height !== h) {
            sourceCanvas.width = w;
            sourceCanvas.height = h;
          }
          const sCtx = sourceCanvas.getContext('2d');
          sCtx.drawImage(video, 0, 0, w, h);

          if (timeSinceLastResult > 200) {
            if (canvas.width !== w || canvas.height !== h) {
              canvas.width = w;
              canvas.height = h;
            }
            const ctx = canvas.getContext('2d');
            ctx.drawImage(sourceCanvas, 0, 0, w, h);
          }
        }

        // Throttle input to 25fps gate
        if (now - lastFrameTimeRef.current >= 40 && !processingRef.current && workerRef.current && isWorkerReadyRef.current && video.readyState >= 2 && video.videoWidth > 0) {
          processingRef.current = true;
          lastFrameTimeRef.current = now;
          
          createImageBitmap(video, { resizeWidth: 256, resizeHeight: 256 })
            .then((imageBitmap) => {
              if (workerRef.current) {
                workerRef.current.postMessage({ type: 'process', imageBitmap }, [imageBitmap]);
              } else {
                imageBitmap.close();
                processingRef.current = false;
              }
            })
            .catch((err) => {
              console.warn('[BLUR] Failed to create ImageBitmap:', err);
              processingRef.current = false;
            });
        }
      } catch (err) {
        console.warn('[BLUR-FRAME] Fallback sendFrame error:', err.message);
        processingRef.current = false;
      }
    };

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(sendFrame);

    return () => {
      activeRef.current = false;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, originalStream]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      activeRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (workerRef.current) {
        workerRef.current.terminate();
      }
      if (trackReaderRef.current) {
        try {
          trackReaderRef.current.cancel();
        } catch (_) {}
      }
      const oldVideo = document.getElementById('hidden-blur-decoder-video');
      if (oldVideo) {
        try {
          oldVideo.pause();
          oldVideo.srcObject = null;
          oldVideo.parentNode.removeChild(oldVideo);
        } catch (_) {}
      }
      if (canvasStreamRef.current) {
        canvasStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      maskCanvasRef.current = null;
      blurCanvasRef.current = null;
      fgCanvasRef.current = null;
      sourceCanvasRef.current = null;
    };
  }, []);

  return {
    isActive,
    isLoading,
    blurredStream,
    strength,
    setStrength,
  };
}

export default useBackgroundBlur;
