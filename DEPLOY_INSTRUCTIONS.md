# Deployment Instructions

## Quick Deploy to VPS

### Method 1: Using the deploy script (if sshpass is installed)

```bash
./deploy.sh
```

### Method 2: Manual Deployment (Recommended)

#### Step 1: SSH into VPS
```bash
ssh root@31.97.60.80
# Password: /WnV+be@qyL2cH5U
```

#### Step 2: Navigate to project directory
```bash
cd /root/lms-app
```

#### Step 3: Pull latest changes (if using git)
```bash
git pull origin main
```

Or manually copy files using SCP from your local machine:
```bash
# From your local machine (not on VPS):
scp -r backend root@31.97.60.80:/root/lms-app/
scp -r frontend root@31.97.60.80:/root/lms-app/
scp docker-compose.yml root@31.97.60.80:/root/lms-app/
```

#### Step 4: Rebuild and restart containers (on VPS)
```bash
cd /root/lms-app

# Stop containers
docker-compose down

# Rebuild with no cache to ensure latest code
docker-compose build --no-cache backend frontend

# Start containers
docker-compose up -d

# Check logs
docker-compose logs -f backend
```

#### Step 5: Verify deployment
```bash
# Check container status
docker-compose ps

# Check backend logs
docker-compose logs --tail=100 backend

# Check if recording service is working
docker-compose exec backend ls -lah /app/class-recordings/
```

## Testing Recording Fixes

### 1. Start a test meeting
- Go to https://web.queenaxe.com
- Create a test class
- Join as teacher (with camera and mic)
- Start recording

### 2. Have student join
- Open in incognito/different browser
- Join as student
- Turn on camera and mic

### 3. Test screen sharing with audio
- Click screen share button
- **IMPORTANT**: Check "Share audio" checkbox in browser dialog
- Share a tab/window that has audio playing (YouTube, etc.)

### 4. Let meeting run for at least 5 minutes
- Talk, move around, interact
- The recording should capture:
  - All participant cameras (teacher + students)
  - All audio (mics + screen audio)
  - Full meeting duration
  - Proper grid layout

### 5. End the meeting and check recording
```bash
# On VPS
cd /root/lms-app
docker-compose exec backend ls -lah /app/class-recordings/

# Download and test the recording
# The file should be: class{classId}_final.mp4
```

## What's Fixed

### ✅ Recording Improvements
1. **Multi-participant grid layout** - All cameras visible (up to 9 participants)
2. **Screen share composite** - Screen as main view, cameras in strip at bottom
3. **Better audio mixing** - All audio sources (mic + screen audio) properly mixed
4. **Full duration capture** - FFmpeg won't exit early, captures entire meeting
5. **Better error recovery** - Continues on decode errors, auto-restarts if needed
6. **Improved timestamps** - Accurate recording duration

### ✅ Screen Share Audio
1. **Better constraints** - `restrictOwnAudio: false` to allow tab audio
2. **Audio level detection** - Tests if audio track has actual data
3. **Better logging** - Shows audio track status in console
4. **Separate audio producer** - Screen audio sent as `screenAudio` source

### ✅ Join Sound Notification
- Plays subtle sound when participant joins
- Shows toast notification with 👋 icon

### ✅ UI Already Fixed
- Mic icons always visible (green/red)
- Role badges (purple "TEACHER" badge)
- Screen share strip improved
- Speaking ring animation

## Troubleshooting

### Recording file missing or corrupted
```bash
# Check FFmpeg logs
docker-compose logs backend | grep FFmpeg

# Check recording service logs
docker-compose logs backend | grep RECORDING

# Check file size
docker-compose exec backend ls -lh /app/class-recordings/
```

### Screen audio not working
1. Check browser console for audio track status
2. Ensure "Share audio" is checked in browser dialog
3. Only works in Chrome/Edge (not Firefox/Safari)
4. Test with a tab that's actually playing audio

### Partial duration recording
1. Check FFmpeg didn't exit early: `docker-compose logs backend | grep "Process exited"`
2. Verify keyframe requests: `docker-compose logs backend | grep keyframe`
3. Check for H.264 errors: `docker-compose logs backend | grep "non-existing PPS"`

## VPS Access
- Host: `31.97.60.80`
- User: `root`
- Password: `/WnV+be@qyL2cH5U`
- Project: `/root/lms-app`
- Domain: `https://web.queenaxe.com`
- Database: `language_lms`

## Quick Commands

```bash
# SSH into VPS
ssh root@31.97.60.80

# View live logs
cd /root/lms-app && docker-compose logs -f backend

# Restart backend only
docker-compose restart backend

# Full rebuild (if major changes)
docker-compose down && docker-compose build --no-cache && docker-compose up -d

# Check recording directory
docker-compose exec backend ls -lah /app/class-recordings/

# Check database recordings
docker-compose exec postgres psql -U postgres -d language_lms -c "SELECT id, class_id, status, file_name, duration, file_size FROM class_recordings ORDER BY id DESC LIMIT 10;"
```
