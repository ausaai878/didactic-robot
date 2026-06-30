# Mobile Screen Share - JWT-Based Redesign

## Overview
Complete redesign to remove the code-based system and implement JWT-based authentication with automatic meeting integration.

## Architecture Changes

### Old System (Code-Based)
- Mobile app connects to `/mobile-share` namespace
- User enters 6-digit code
- Web app shows modal with code
- Separate WebRTC signaling through mobile-share socket
- Manual connection flow

### New System (JWT-Based)
- Mobile app connects to `/meeting` namespace (same as web participants)
- JWT token for authentication
- Auto-join meeting room using classId
- Screen + audio produced as regular mediasoup tracks
- No modal, no code - seamless integration

## Implementation Plan

### 1. Android App Changes
- **MainActivity.kt**: Replace code input with JWT + classId inputs
- **ScreenCaptureService.kt**: 
  - Connect to `/meeting` namespace with JWT
  - Join room using `joinRoom` event (like web participants)
  - Capture screen + audio using MediaProjection
  - Send tracks via WebRTC (mediasoup-client equivalent)
  - Handle mediasoup signaling (createWebRtcTransport, produce, etc.)

### 2. Backend Changes
- **meetingSocket.js**: Already supports JWT authentication
- No changes needed - mobile joins as regular participant
- Screen share handled by existing `newProducer` broadcast

### 3. Frontend Changes
- **Remove**: Mobile share hook, modal, code generation
- **MeetingRoom.jsx**: Remove mobile share button and modal
- **MediaControlBar.jsx**: Remove mobile share button
- Screen share from mobile appears automatically (existing logic)

## Benefits
1. ✅ No code entry - seamless UX
2. ✅ JWT authentication - secure
3. ✅ Automatic connection - no manual steps
4. ✅ Full integration - mobile is just another participant
5. ✅ Screen + audio works automatically
6. ✅ Recording includes mobile screen (existing logic)
7. ✅ Persistent connection with existing reconnection logic

## Technical Details

### Android WebRTC Integration
Since we don't have mediasoup-client for Android, we need to:
1. Implement WebRTC signaling manually
2. Create PeerConnection with mediasoup's configuration
3. Handle ICE candidates
4. Produce screen video track + screen audio track
5. Send signaling through Socket.IO `/meeting` namespace

### Signaling Flow
```
1. Android connects to /meeting with JWT
2. Android emits: joinRoom({ classId })
3. Server responds with rtpCapabilities
4. Android loads device capabilities
5. Android emits: createWebRtcTransport({ direction: 'send' })
6. Server responds with transport parameters
7. Android creates PeerConnection with transport params
8. Android emits: connectWebRtcTransport({ dtlsParameters })
9. Android captures screen + audio
10. Android adds tracks to PeerConnection
11. Android emits: produce({ kind, rtpParameters, appData: { source: 'screen' } })
12. Server broadcasts: newProducer (web participants auto-consume)
```

## Current Status
- **Backend**: Ready (no changes needed)
- **Frontend**: Needs cleanup (remove mobile-share code)
- **Android**: Needs complete rewrite

## Next Steps
1. ✅ Update MainActivity.kt (JWT + classId inputs)
2. ⏳ Rewrite ScreenCaptureService.kt (mediasoup signaling)
3. ⏳ Clean up frontend (remove mobile-share code)
4. ⏳ Test end-to-end flow
