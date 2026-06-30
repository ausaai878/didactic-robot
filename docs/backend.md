# Backend Documentation

---

## 1. Tech Stack

| Component | Version |
|-----------|---------|
| Runtime | Node.js 20 |
| Framework | Express 5 |
| Database | PostgreSQL 15 |
| Real-time | Socket.IO 4 |
| Scheduler | node-cron 3 |
| Auth | jsonwebtoken 9, bcryptjs 3 |
| File uploads | multer 2 |
| Payments | razorpay 2 |
| DB client | pg 8 |

No Google APIs or googleapis package.

---

## 2. Entry Point & Port

**File:** `backend/src/server.js`

In Docker the server listens on **port 5001** (`PORT=5001` in `docker-compose.yml`). The default fallback in code is 5000, but Docker always sets 5001.

Startup sequence:

1. Validate required environment variables — exit if any are missing.
2. Run DB migrations (`runMigrations()`).
3. Run startup recording cleanup and class expiry check.
4. Start cron jobs.
5. Start HTTP + Socket.IO server.

---

## 3. Authentication & Middleware

### JWT Auth (`backend/src/middleware/auth.js`)

Every protected route uses the `auth` middleware:

1. Extracts `Bearer <token>` from the `Authorization` header.
2. Verifies the JWT signature with `JWT_SECRET`.
3. Loads the user from the DB and checks:
   - `is_active = false` → 401 `ACCOUNT_DEACTIVATED`
   - `is_demo = true` and `demo_expires_at < NOW()` → 401 `DEMO_EXPIRED`
4. Performs a **single-session check** against the `user_sessions` table using a SHA-256 hash of the token. If a newer session exists for the user, the old token is rejected with `SESSION_INVALIDATED`.
5. Attaches `req.user` and calls `next()`.

### Role Authorization (`authorize(...roles)`)

`sub_admin` is treated as `admin` for all authorization checks.

Roles: `student`, `teacher`, `admin`, `sub_admin`

### Other Middleware

| File | Purpose |
|------|---------|
| `middleware/upload.js` | multer config for file uploads |
| `middleware/privacy.js` | Strips contact info from batch student lists for non-admin roles |

---

## 4. API Routes

All routes are mounted under `/api`.

### Auth — `/api/auth`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/login` | Public | Login, returns JWT |
| POST | `/logout` | ✓ | Invalidate session |
| GET | `/me` | ✓ | Get current user |
| PUT | `/profile` | ✓ | Update profile |
| PUT | `/change-password` | ✓ | Change password |

### Courses — `/api/courses`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/public` | Public | Landing page course list |
| GET | `/` | ✓ | All courses |
| GET | `/my-courses` | ✓ | Enrolled courses |
| GET | `/:id` | ✓ | Single course |
| POST | `/:id/enroll` | ✓ | Enroll in course |
| PUT | `/:id/progress` | ✓ | Update progress |
| POST | `/` | teacher/admin | Create course |
| PUT | `/:id` | teacher/admin | Update course |
| DELETE | `/:id` | teacher/admin | Delete course |
| PATCH | `/:id/status` | admin | Publish/draft |

### Assignments — `/api/assignments`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/my-assignments` | ✓ | Student's assignments |
| GET | `/teacher-assignments` | teacher/admin | Teacher's assignments |
| GET | `/course/:courseId` | ✓ | Assignments for a course |
| GET | `/:id/submissions` | teacher/admin | View submissions |
| POST | `/:id/submit` | ✓ | Submit assignment (file upload) |
| POST | `/` | teacher/admin | Create assignment |
| PUT | `/:id` | teacher/admin | Update assignment |
| DELETE | `/:id` | teacher/admin | Delete assignment |
| POST | `/submissions/:id/grade` | teacher/admin | Grade submission |

### Live Classes — `/api/live-classes`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/` | ✓ | All classes |
| GET | `/my-classes` | ✓ | Student's classes |
| GET | `/teacher-classes` | teacher/admin | Teacher's classes |
| GET | `/:id` | ✓ | Single class |
| POST | `/:id/join` | ✓ | Join class (starts Jibri recording) |
| POST | `/:id/leave` | ✓ | Leave class |
| POST | `/:id/stop-recording` | teacher/admin | Stop Jibri recording |
| POST | `/` | teacher/admin | Create class |
| PUT | `/:id` | teacher/admin | Update class |
| DELETE | `/:id` | teacher/admin | Delete class |

### Announcements — `/api/announcements`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/my-announcements` | ✓ | Student's announcements |
| GET | `/batch/:batchId` | ✓ | Batch announcements |
| POST | `/` | teacher/admin | Create announcement |
| POST | `/admin-note` | admin/sub_admin | Create admin note |
| PUT | `/:id` | teacher/admin | Update |
| DELETE | `/:id` | teacher/admin | Delete |

### Admin — `/api/admin`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/users` | admin | All non-demo users |
| POST | `/users` | admin | Create user |
| PUT | `/users/:id` | admin | Update user |
| DELETE | `/users/:id` | admin | Delete user |
| POST | `/users/:id/suspend` | admin | Suspend user |
| POST | `/users/:id/unsuspend` | admin | Unsuspend user |
| POST | `/users/:id/convert-to-student` | admin | Convert demo user to student |
| GET | `/enrollments` | admin | All enrollments |
| POST | `/enrollments` | admin | Create enrollment |
| DELETE | `/enrollments/:id` | admin | Delete enrollment |
| PUT | `/enrollments/:id/activate` | admin | Activate enrollment |
| PUT | `/enrollments/:id/deactivate` | admin | Deactivate enrollment |
| PUT | `/enrollments/:id/payment-status` | admin | Update payment status |
| GET | `/payments` | admin | All payments |
| POST | `/payments` | admin | Record payment |
| PUT | `/payments/:id/notes` | admin | Update payment notes |
| POST | `/courses` | admin | Create course |
| PUT | `/courses/:id` | admin | Update course |
| DELETE | `/courses/:id` | admin | Delete course |

### Payments — `/api/payments`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/create-batch-order` | ✓ | Create Razorpay order for batch |
| POST | `/verify-batch` | ✓ | Verify payment and enroll |
| POST | `/webhook` | Public | Razorpay webhook |
| GET | `/:payment_id` | ✓ | Payment details |
| POST | `/refund` | admin | Refund payment |

### Recordings — `/api/recordings`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/all` | admin | All recordings (last 48h) |
| POST | `/purge-expired` | admin | Purge expired recordings immediately |
| GET | `/batch/:batchId` | ✓ | Recordings for a batch |
| POST | `/class/:classId/start` | ✓ | Start recording (metadata) |
| POST | `/class/:classId/stop` | ✓ | Stop recording |
| POST | `/class/:classId/upload` | ✓ | Upload recording file |
| GET | `/class/:classId` | ✓ | Recordings for a class |
| GET | `/course/:courseId` | ✓ | Recordings for a course |
| GET | `/:recordingId/download` | ✓ | Download recording |
| DELETE | `/:recordingId` | ✓ | Delete recording |
| POST | `/jibri-upload` | Secret header | Jibri finalize webhook |

Recordings are **always enabled** — there is no database toggle or settings flag.

### Demo Requests — `/api/demo-requests`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/` | Public | Submit demo request |
| POST | `/feedback` | ✓ | Submit demo feedback |
| GET | `/demo-dashboard` | ✓ | Demo student dashboard data |
| GET | `/available-teachers` | admin | Teachers available for demos |
| GET | `/teacher-demo-batches` | teacher/admin | Demo batches for teacher |
| GET | `/` | admin | All demo requests |
| GET | `/scheduled` | admin | Scheduled demos |
| POST | `/:id/approve` | admin | Approve request |
| POST | `/:id/reject` | admin | Reject request |
| POST | `/:id/reschedule` | admin | Reschedule demo |
| POST | `/:id/schedule-with-batch` | admin | Schedule with batch |
| POST | `/:id/mark-demo-taken` | admin | Mark demo as taken |
| PUT | `/:id/notes` | admin | Update notes |
| POST | `/:id/mark-converted` | admin | Mark converted to user |
| DELETE | `/:id` | admin | Delete request |
| POST | `/cleanup-expired` | admin | Clean up expired demo accounts |
| POST | `/cleanup-old` | admin | Clean up old requests |

### Batches — `/api/batches`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/` | ✓ | All batches |
| GET | `/:id` | ✓ | Single batch |
| GET | `/:id/stats` | ✓ | Batch statistics |
| GET | `/:id/analytics` | admin/sub_admin | Batch analytics |
| POST | `/` | admin | Create batch |
| PUT | `/:id` | admin | Update batch |
| DELETE | `/:id` | admin | Delete batch |
| GET | `/:id/teachers` | ✓ | Batch teachers |
| POST | `/:id/teachers` | admin | Assign teacher |
| DELETE | `/:id/teachers/:teacher_id` | admin | Remove teacher |
| GET | `/:id/students` | ✓ | Batch students |
| POST | `/:id/students` | admin | Assign student |
| DELETE | `/:id/students/:student_id` | admin | Remove student |
| PUT | `/:id/students/:student_id` | admin/teacher | Update student progress |
| PATCH | `/:id/students/:student_id/units` | admin | Update student units |

### Batch Chat — `/api/batch-chat`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/:batchId/messages` | ✓ | Get messages (paginated) |
| POST | `/:batchId/messages` | ✓ | Send message |
| DELETE | `/:batchId/messages/:messageId` | ✓ | Delete message |
| GET | `/:batchId/stats` | ✓ | Chat statistics |
| DELETE | `/:batchId/clear` | admin | Clear all messages |

Students with `access_status = 'locked'` (batch on hold) or in a deactivated batch cannot send messages.

### Languages — `/api/languages`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/` | Public | All published languages with levels |
| GET | `/:id` | Public | Single language |
| GET | `/:id/levels` | Public | Levels for a language |
| POST | `/` | admin | Create language |
| PUT | `/:id` | admin | Update language |
| DELETE | `/:id` | admin | Delete language |
| POST | `/:id/levels` | admin | Add level |
| PUT | `/:id/levels/:levelId` | admin | Update level |
| DELETE | `/:id/levels/:levelId` | admin | Delete level |
| POST | `/:id/teachers` | admin | Assign teacher to language |
| DELETE | `/:id/teachers/:teacherId` | admin | Remove teacher from language |
| GET | `/:id/teachers` | ✓ | Teachers for a language |

### H5P — `/api/h5p`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/content-types` | Public | Available H5P content types |
| GET | `/course/:courseId` | ✓ | H5P content for a course |
| GET | `/batch/:batchId` | ✓ | H5P content for a batch |
| GET | `/:id` | ✓ | Single H5P content |
| POST | `/:id/submit` | ✓ | Submit H5P result |
| GET | `/:id/statistics` | teacher/admin | H5P statistics |
| GET | `/progress/:courseId` | ✓ | User H5P progress |
| POST | `/` | teacher/admin | Create H5P content |
| PUT | `/:id` | teacher/admin | Update H5P content |
| DELETE | `/:id` | teacher/admin | Delete H5P content |

### Study Materials — `/api/study-materials`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/batch/:batchId` | ✓ | Materials for a batch |
| GET | `/:id` | ✓ | Single material |
| POST | `/` | teacher/admin | Upload material |
| PUT | `/:id` | teacher/admin | Update material |
| DELETE | `/:id` | teacher/admin | Delete material |
| POST | `/:id/record-download` | ✓ | Record a download |

### Class Units — `/api/class-units`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/consume` | admin/teacher | Consume a class unit |
| GET | `/status/:batch_student_id` | ✓ | Unit status for a batch student |
| GET | `/my-batch/:batch_id` | ✓ | Student's own unit status |
| POST | `/add` | admin | Add units after payment |
| GET | `/check-access/:batch_id/:live_class_id` | ✓ | Check if student can join |
| GET | `/history/:batch_student_id` | ✓ | Unit consumption history |

### Health

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/health` | Public | Liveness check |
| GET | `/api/health/cache` | Public | In-process cache stats |

### Static File Serving

| Path | Description |
|------|-------------|
| `GET /uploads/:filename` | Uploaded files (PDFs, images) — served inline |
| `GET /class-recordings/:filename` | Video recordings — supports HTTP range requests; `?download=1` sends as attachment |

---

## 5. Socket.IO Events

### Connection Management

| Event (client → server) | Description |
|--------------------------|-------------|
| `register-user` | Maps userId → socketId. Disconnects any previous socket for the same user. |
| `disconnect` | Cleans up the userId → socketId map. |

### Batch Chat

| Event | Direction | Description |
|-------|-----------|-------------|
| `join-batch-chat` | client → server | Join room `batch-{batchId}` |
| `leave-batch-chat` | client → server | Leave room |
| `send-batch-message` | client → server | Broadcast message (content-filtered) |
| `batch-typing` | client → server | Typing indicator |
| `new-batch-message` | server → client | Incoming message |
| `user-joined-batch` / `user-left-batch` | server → client | Presence events |

### Live Class (socket room only — no DB persistence)

| Event | Direction | Description |
|-------|-----------|-------------|
| `join-class` | client → server | Join room `class-{classId}` |
| `leave-class` | client → server | Leave room |
| `send-chat-message` | client → server | Broadcast to class room (content-filtered) |
| `typing` | client → server | Typing indicator |
| `new-chat-message` | server → client | Incoming message |
| `user-joined` / `user-left` | server → client | Presence events |
| `message-blocked` | server → client | Message rejected by content filter |

### Notifications

| Event | Direction | Description |
|-------|-----------|-------------|
| `join-user-room` | client → server | Join personal room `user-{userId}` |
| `session-invalidated` | server → client | Sent when user logs in on another device |
| `units-updated` | server → client | Emitted after class unit deduction |

---

## 6. Batch Chat Storage

Batch chat uses a **dual-storage** approach:

1. **Primary — JSON files** (`backend/chat_data/batch_{batchId}.json`): Fast reads/writes via `utils/chatStorage.js`.
2. **Secondary — `batch_chat_messages` DB table**: Persistence and stats queries.

Messages older than 48 hours are purged from both stores by the hourly cron job.

> The `class_chat_messages` table still exists in the database as a legacy artifact but is not used by any application code.

---

## 7. Cron Jobs

| Schedule | Job | Description |
|----------|-----|-------------|
| `0 * * * *` | Demo account cleanup | Deletes expired demo users (`demo_expires_at < NOW()`) |
| `30 * * * *` | H5P DB health check | Verifies H5P tables are accessible |
| `0 * * * *` | H5P health check | Fetches and runs H5P essential pack script |
| `0 */6 * * *` | Demo batch cleanup | Deletes demo batches 30+ days past end date; also deletes empty demo batches older than 48h |
| `0 2 * * *` | Demo request cleanup | Deletes demo requests older than 30 days |
| `0 */6 * * *` | Recording cleanup | Deletes recordings (file + DB row) older than 48 hours |
| `0 * * * *` | Batch chat cleanup | Purges chat messages older than 48h from JSON files |
| `*/15 * * * *` | Class expiry | Marks live/scheduled classes as completed when past end time; triggers unit consumption |
| `*/60 * * * * *` | Cache warmer | Warms `batches:all` cache key if cold |
| `0 2 * * 0` | Recordings-per-batch limit | Keeps only the last 20 recordings per batch |
| `0 4 * * *` | Class history limit | Keeps only the last 20 completed/cancelled classes per batch |

---

## 8. File Storage

All file storage is **local to the VPS** — no cloud storage.

| Path (container) | Host bind mount | Contents |
|------------------|-----------------|----------|
| `/app/uploads` | `./backend/uploads` | Assignment files, study materials, thumbnails |
| `/app/class-recordings` | `./backend/class-recordings` | Jibri video recordings (`.mp4` / `.webm`) |

Recordings are served with HTTP range request support for in-browser video seeking.

---

## 9. Jibri Integration

5 Jibri instances run on the VPS host (outside Docker) on HTTP API ports 2222–2226.

**Recording flow:**

1. Teacher joins a class → `JibriPoolService.startRecording()` polls instances for `busyStatus = IDLE`.
2. POSTs `startService` to the idle instance with the Jitsi room URL and session ID `lms-{classId}-{timestamp}`.
3. Jibri records the session to a local directory on the host.
4. Teacher ends class → `stopRecordingForClass(classId)` POSTs `stopService` to the correct instance.
5. Jibri runs `finalize.sh` on the host.

**Finalize script (`backend/jibri/finalize.sh`):**

- Finds the recording file (`.mp4` preferred, falls back to `.webm`).
- POSTs it to `POST /api/recordings/jibri-upload` with header `x-jibri-secret: {JIBRI_FINALIZE_SECRET}`.
- On success (HTTP 200/201): deletes the local file.
- On failure: keeps the local file and logs to `/var/log/jitsi/jibri/finalize.log`.

There is **no Google Drive upload** — recordings go to local VPS storage only.

---

## 10. Razorpay Payment Integration

- **Mode:** Live production mode (`rzp_live_*` keys).
- **Primary flow:** `POST /api/payments/create-batch-order` → Razorpay checkout → `POST /api/payments/verify-batch`.
- **Payment options:** Full payment, 50% partial, or monthly installments (when `batch.payment_months > 0`).
- **Webhook:** `POST /api/payments/webhook` — requires `RAZORPAY_WEBHOOK_SECRET`.
- **Demo conversion:** When a demo user's payment is verified, they are automatically converted to a regular student.

---

## 11. Environment Variables

### Required

```env
DB_HOST=
DB_PORT=5432
DB_NAME=language_lms
DB_USER=
DB_PASSWORD=
JWT_SECRET=
FRONTEND_URL=
```

### Recommended

```env
BACKEND_URL=          # Used by Jibri finalize.sh to build upload URL
JITSI_DOMAIN=         # Jitsi server domain
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
```

### Optional

```env
PORT=5001
NODE_ENV=production
JWT_EXPIRE=7d
JITSI_APP_ID=language_lms
JITSI_APP_SECRET=     # Enables JWT auth on Jitsi when set
RAZORPAY_WEBHOOK_SECRET=
JIBRI_HOST=172.18.0.1 # Docker bridge gateway to VPS host
JIBRI_FINALIZE_SECRET=jibrifinalize123
```

---

## 12. Docker Setup

**File:** `docker-compose.yml`

Four services on a shared `lms-network` bridge network:

| Service | Container | Image | Host Port |
|---------|-----------|-------|-----------|
| `postgres` | `lms-postgres` | `postgres:15-alpine` | Internal only |
| `backend` | `lms-backend` | Built from `./backend/Dockerfile` | `5001:5001` |
| `frontend` | `lms-frontend` | Built from `./frontend/Dockerfile` | `3000:80` |
| `certbot` | `lms-certbot` | `certbot/certbot` | Internal |

**Volumes:**

| Volume | Type | Description |
|--------|------|-------------|
| `postgres_data` | Named | PostgreSQL data |
| `certbot_www` | Named | ACME challenge files |
| `certbot_conf` | Named | Let's Encrypt certificates |
| `./backend/uploads` | Bind | Uploaded files |
| `./backend/class-recordings` | Bind | Video recordings |

**Startup order:** `postgres` (health-checked) → `backend` (runs migrations) → `frontend`.
