# Restoration and Fix Prompt: Background Blur Streaming & Recording

This document explains what changes were made to resolve the recording and background blur streaming issues, why the previous approaches caused stalls/black screens, and the precise, minimal code change required to make background blur stream reliably to remote participants.

---

## 1. What We Were Trying to Do (The Goal)
1. **Live Class Recording**: Fix recording inaccuracies (inaccurate duration, black screen for second participant, missing audio).
2. **Background Blur Streaming**: Ensure that when a participant turns ON background blur:
   - The local user sees their blurred video preview.
   - Remote users in the meeting receive the blurred stream instead of the raw unblurred hardware camera track.
   - Restoring the normal unblurred stream when background blur is turned OFF.

---

## 2. What Was Changed & Solved

### A. Recording Service (Backend)
The backend direct RTP recording was successfully fixed and remains 100% correct:
- **Audio Preservation**: Stopped deleting/closing audio recording sessions when users mute themselves. This keeps the OPUS transcoding pipeline active so FFmpeg does not crash or restart.
- **Duration Gaps**: Injected H.264 keyframe (PLI) request intervals every 3 seconds to keep video sync accurate.
- **Dynamic Stream Mapping**: Added a lightweight `ffprobe` packet check to ignore empty streams and dynamically map active participant grids, resolving the `Could not open encoder before EOF` crashes.

### B. Background Blur (Frontend)
We reverted all custom producer-swap hacks (`replaceCameraProducerTrack` and `replaceInProgressRef` refs) from `useMeeting.js` and `MeetingRoom.jsx` back to their clean original baseline signatures. All blur sync logic was concentrated in `useBackgroundBlur.js` to ensure the core meeting state is not corrupted.

---

## 3. Why the Black Screen Stall Occurred
1. **Empty Canvas Capture**: When the user toggles background blur ON, the worker starts loading the ML model (takes 3-5 seconds). Previously, the code called `applyBlurredTrack()` immediately on pipeline startup.
2. This captured a stream from a **blank/black canvas** and immediately bound it to the `<video>` element.
3. The browser's media player stalled/rejected the play request with an `AbortError` (`interrupted by a new load request`) because the canvas track had no active frames. Once a player enters a stalled state, it does not automatically resume even when the canvas starts drawing frames.

---

## 4. The Absolute Solution: Defer Stream Until Frame is Ready

To fix this, we must only capture the canvas stream and swap the video track **after the first blurred frame is actually drawn** to the canvas (i.e. when the segmentation processor returns its first output).

Here is the exact code modification for [useBackgroundBlur.js](file:///Users/sachin/Downloads/lms_code_new/frontend/src/hooks/useBackgroundBlur.js):

### Step 1: Add a `isFrameReady` State
Add a new state in `useBackgroundBlur.js` to track when the first blurred frame has rendered:
```javascript
const [isFrameReady, setIsFrameReady] = useState(false);
```

### Step 2: Set `isFrameReady` to True on First Result
In the `onWorkerMessage` result callback, set `isFrameReady` to `true`:
```javascript
    if (type === 'result') {
      processingRef.current = false;
      lastResultTimeRef.current = Date.now();
      setIsFrameReady(true); // <-- Set ready
```

### Step 3: Reset `isFrameReady` in `stop()`
In the `stop` callback, reset the state:
```javascript
    setIsFrameReady(false); // <-- Reset on stop
```

### Step 4: Defer Stream Capture & Active Sync
Modify the pipeline effect to only call `applyBlurredTrack` once `isFrameReady` is `true`:
```javascript
  // ── Sync track to producer reactively ──────────────────────────────────────
  useEffect(() => {
    const producer = producerRef?.current?.['cam'];
    const canvasTrack = blurredStream?.getVideoTracks()[0];
    
    if (syncInProgressRef.current) return;

    if (isBackgroundBlurOn && producer && !producer.closed && canvasTrack && canvasTrack.readyState === 'live' && isFrameReady) {
      if (!producer.track || producer.track.id !== canvasTrack.id) {
        console.log('[BLUR-SYNC] Replacing camera producer track with blurred canvas track');
        syncInProgressRef.current = true;
        producer.replaceTrack({ track: canvasTrack })
          .then(() => {
            console.log('[BLUR-SYNC] replaceTrack to blurred track succeeded');
          })
          .catch((err) => {
            console.warn('[BLUR-SYNC] replaceTrack to blurred failed:', err.message);
          })
          .finally(() => {
            syncInProgressRef.current = false;
          });
      }
    }
  }, [localCamProducerId, isBackgroundBlurOn, originalStream, blurredStream, producerRef, isFrameReady]);

  // ── Unified Reactive Pipeline Sync Effect ──────────────────────────────────
  useEffect(() => {
    const hasStream = !!originalStream;
    const streamChanged = originalStream !== lastStreamRef.current;
    lastStreamRef.current = originalStream;

    if (isBackgroundBlurOn && hasStream) {
      if (streamChanged || !isActive) {
        console.log('[BLUR-SYNC] Starting background blur pipeline...');
        start();
      }
    } else {
      if (isActive) {
        console.log('[BLUR-SYNC] Stopping background blur pipeline...');
        stop();
      }
    }
  }, [isBackgroundBlurOn, originalStream, isActive]);

  // ── Apply blurred track to state once active and first frame is drawn ────────
  useEffect(() => {
    if (isBackgroundBlurOn && isFrameReady) {
      console.log('[BLUR-SYNC] Frame ready, applying blurred stream');
      applyBlurredTrack();
    }
  }, [isBackgroundBlurOn, isFrameReady, applyBlurredTrack]);
```
