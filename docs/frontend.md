# Frontend Documentation

---

## 1. Tech Stack

| Library | Version |
|---------|---------|
| React | 19 |
| Vite | 8 |
| Tailwind CSS | 4 |
| React Router | v7 |
| Zustand | v5 |
| Axios | 1 |
| Socket.IO client | 4 |
| React Hot Toast | 2 |
| @jitsi/react-sdk | 1 |
| @tanstack/react-query | 5 |
| date-fns | 4 |

---

## 2. Project Structure

```
frontend/src/
├── App.jsx                  # Router, lazy imports, role-based routing
├── main.jsx                 # React root
├── index.css / App.css      # Global styles
├── pages/                   # One file per page (all lazy-loaded)
├── components/              # Shared UI components
├── features/                # Feature-specific sub-components
├── hooks/                   # Custom hooks
├── layouts/                 # Layout wrappers
├── stores/                  # Zustand stores
└── assets/                  # Static assets
```

---

## 3. Pages (Lazy-Loaded)

Every page is loaded with `React.lazy()` and wrapped in a `<Suspense>` boundary.

### Public

| Page | File | Description |
|------|------|-------------|
| Landing | `LandingPage.jsx` | Marketing landing page with demo request modal |
| Login | `LoginPage.jsx` | Login form |

### Student

| Page | File | Description |
|------|------|-------------|
| Student Dashboard | `StudentDashboard.jsx` | Batch cards, unread chat badges, live class alerts |
| Demo Dashboard | `DemoDashboardPage.jsx` | Limited dashboard for demo users with expiry countdown |
| Courses | `CoursesPage.jsx` | Course catalog with Razorpay enrollment |
| Live Class | `LiveClassPage.jsx` | Jitsi-embedded class view, recordings |
| Assignments | `AssignmentsPage.jsx` | View and submit assignments |
| Payments | `StudentPaymentsPage.jsx` | Payment history and top-up |
| Batch Chat | `BatchChatPage.jsx` | Batch-scoped persistent chat |
| H5P Content | `StudentH5PContent.jsx` | Interactive H5P exercises |
| Study Materials | `StudentStudyMaterials.jsx` | Batch study materials |
| Study Materials Redirect | `StudentStudyMaterialsRedirect.jsx` | Redirects to correct batch materials |

### Teacher

| Page | File | Description |
|------|------|-------------|
| Teacher Dashboard | `TeacherDashboard.jsx` | Batch overview, upcoming classes |
| Teacher Live Class | `TeacherLiveClassPage.jsx` | Class management + Jitsi host |
| Teacher Assignments | `TeacherAssignmentsPage.jsx` | Create and grade assignments |
| Teacher H5P | `TeacherH5PManagement.jsx` | H5P content management |
| Teacher Study Materials | `TeacherStudyMaterials.jsx` | Study material management |
| Teacher Demo Batches | `TeacherDemoBatchesPage.jsx` | Demo batch management |

### Admin

| Page | File | Description |
|------|------|-------------|
| Admin Dashboard | `AdminDashboard.jsx` | Overview stats |
| Admin Users | `AdminUsersPage.jsx` | User management |
| Admin Courses | `AdminCoursesPage.jsx` | Course management |
| Admin Payments | `AdminPaymentsPage.jsx` | Payment management |
| Admin Demo Requests | `AdminDemoRequestsPage.jsx` | Full demo request lifecycle |
| Admin Recordings | `AdminRecordingsPage.jsx` | Recording management (48h window) |
| Admin Batches | `AdminBatchesPage.jsx` | Batch list with regular/demo toggle |
| Admin Batch Details | `AdminBatchDetailsPage.jsx` | Single batch — teachers, students, analytics, recordings |

---

## 4. Route Table

| Path | Component | Roles | Notes |
|------|-----------|-------|-------|
| `/` | `LandingPage` | Public | |
| `/login` | `LoginPage` | Public | |
| `/logout` | `LogoutHandler` | Any | Calls `logout()`, redirects to `/` |
| `/dashboard` | `DashboardRouter` | Any auth | Routes to role-specific dashboard |
| `/dashboard/users` | `AdminUsersPage` | admin, sub_admin | Permission: `users` |
| `/dashboard/payments` | `AdminPaymentsPage` | admin, sub_admin | Permission: `payments` |
| `/dashboard/demo-requests` | `AdminDemoRequestsPage` | admin, sub_admin | Permission: `demo_requests` |
| `/dashboard/recordings` | `AdminRecordingsPage` | admin, sub_admin | Permission: `recordings` |
| `/admin/batches` | `AdminBatchesPage` | admin, sub_admin | Permission: `batches` |
| `/admin/batches/:id` | `AdminBatchDetailsPage` | admin, sub_admin | Permission: `batches` |
| `/dashboard/my-payments` | `StudentPaymentsPage` | student | |
| `/dashboard/courses` | `CoursesPageRouter` | Any auth | Admin → `AdminCoursesPage`, others → `CoursesPage` |
| `/dashboard/classes` | `LiveClassPageRouter` | student, teacher | Teacher → `TeacherLiveClassPage`, student → `LiveClassPage` |
| `/dashboard/assignments` | `AssignmentsPageRouter` | student, teacher | Teacher → `TeacherAssignmentsPage`, student → `AssignmentsPage` |
| `/dashboard/classes/:classId/chat` | — | — | **Redirects to `/dashboard/classes`** |
| `/dashboard/courses/:courseId/chat` | — | — | **Redirects to `/dashboard/courses`** |
| `/dashboard/batches/:batchId/chat` | `BatchChatPage` | Any auth | Active batch chat |
| `/dashboard/courses/:courseId/h5p` | `StudentH5PContent` | student | |
| `/dashboard/h5p` | `StudentH5PContent` | student | |
| `/dashboard/h5p/manage` | `TeacherH5PManagement` | teacher, admin | |
| `/dashboard/courses/:courseId/h5p/manage` | `TeacherH5PManagement` | teacher, admin | |
| `/dashboard/batches/:batchId/materials` | `StudentStudyMaterials` | student | |
| `/dashboard/study-materials` | `StudentStudyMaterialsRedirect` | student | |
| `/dashboard/study-materials/manage` | `TeacherStudyMaterials` | teacher, admin | |
| `/dashboard/batches/:batchId/materials/manage` | `TeacherStudyMaterials` | teacher, admin | |
| `/dashboard/demo-batches` | `TeacherDemoBatchesPage` | teacher | |
| `*` | — | — | Redirects to `/` |

---

## 5. Role-Based Routing

`DashboardRouter` at `/dashboard` renders different components based on the authenticated user's role:

| Condition | Component |
|-----------|-----------|
| `user.is_demo === true` | `DemoDashboardPage` |
| `role === 'admin'` or `'sub_admin'` | `AdminDashboard` |
| `role === 'teacher'` | `TeacherDashboard` |
| `role === 'student'` | `StudentDashboard` |

Similarly, `/dashboard/courses`, `/dashboard/classes`, and `/dashboard/assignments` each have a router component that selects the correct page based on role.

---

## 6. Auth Store (Zustand)

**File:** `stores/authStore.js`

Persisted to `localStorage` via Zustand's `persist` middleware.

| Field / Action | Description |
|----------------|-------------|
| `user` | Current user object (`{ id, name, email, role, is_demo, ... }`) |
| `isAuthenticated` | True when user is set |
| `login(user)` | Sets user and `isAuthenticated: true` |
| `logout()` | Clears user and `isAuthenticated: false` |
| `updateUser(data)` | Merges partial update into current user |

The JWT token is stored separately in `localStorage` under key `token` and read by the Axios request interceptor.

---

## 7. API Service

**File:** `services/api.js`

Single Axios instance with:
- **Base URL:** `VITE_API_URL` env var
- **Request interceptor:** Reads `token` from `localStorage`, adds `Authorization: Bearer <token>`
- **Response interceptor:** On 401 with `SESSION_INVALIDATED`, `Token expired`, or `logged in on another device` → hard logout (clear localStorage + redirect to `/login`). Transient 401s pass through to the caller.

---

## 8. Demo User Flow

1. User submits a demo request on the landing page (`DemoRequestModal`).
2. Admin approves the request, creates a demo account with `is_demo = true` and 48-hour `demo_expires_at`.
3. Demo user logs in → `DashboardRouter` detects `user.is_demo = true` → renders `DemoDashboardPage`.
4. `DemoDashboardPage` shows expiry countdown, batch info, and a feedback form.
5. After the demo, admin can convert the user to a regular student via the admin panel or by recording a payment.
6. If not converted, the account is automatically deleted by the hourly cron when `demo_expires_at < NOW()`.

---

## 9. Live Class Flow

### Student (`LiveClassPage.jsx`)

1. Fetches `/live-classes/my-classes` on mount and polls every 20 seconds.
2. `effectiveStatus(cls)` overrides DB status to `completed` if `scheduled_at + duration < now`.
3. `canJoinClass()` returns true if `status === 'live'` OR `minutesUntil <= 5`.
4. On join: POSTs to `/live-classes/:id/join`, receives `jitsi_room_name`, renders Jitsi via `<iframe>`.
5. Polls every 20s — auto-leaves if class becomes `completed`.

### Teacher (`TeacherLiveClassPage.jsx`)

1. Fetches `/live-classes/teacher-classes` on mount.
2. `canStartClass()` returns true if `minutesUntil <= 5`.
3. On start: POSTs to `/live-classes/:id/join`, renders Jitsi via `<iframe>`.
4. "End Class" button: hangs up Jitsi, POSTs to `/live-classes/:id/stop-recording`, then PUTs `{ status: 'completed' }`.

---

## 10. Recordings

Recordings are **always enabled** — there is no settings toggle or feature flag.

- Students can view recordings for their batch via the batch recordings endpoint.
- Recordings are automatically deleted after 48 hours by the backend cron job.
- Each batch retains at most 20 recordings (enforced by the Sunday 2am cron).
- `AdminRecordingsPage` shows all recordings within the 48-hour window, grouped by batch in collapsible drawers.

---

## 11. Batch Chat

The only active chat system is **batch chat** (`BatchChatPage`, `BatchChat.jsx`).

- Route: `/dashboard/batches/:batchId/chat`
- Real-time via Socket.IO (`join-batch-chat`, `send-batch-message`, `new-batch-message` events).
- Unread count tracked by `hooks/useBatchChatUnread.js`.
- Messages older than 48 hours are purged automatically.
- Chat is disabled (button greyed out) when `batch.access_status === 'locked'` or `batch.is_active === false`.

The old per-class chat routes (`/dashboard/classes/:classId/chat` and `/dashboard/courses/:courseId/chat`) now redirect to `/dashboard/classes` and `/dashboard/courses` respectively.

---

## 12. Environment Variables

Set at build time via Vite. Baked into the frontend bundle.

| Variable | Required | Description |
|----------|----------|-------------|
| `VITE_API_URL` | Yes | Backend API base URL (e.g. `https://queenaxe.com/api`) |
| `VITE_JITSI_DOMAIN` | Yes | Jitsi server domain (e.g. `meet.queenaxe.com`) |
| `VITE_RAZORPAY_KEY_ID` | Yes | Razorpay publishable key |

---

## 13. Docker Setup

**File:** `frontend/Dockerfile`

Multi-stage build:

1. **Builder stage** (`node:20-alpine`) — installs dependencies, injects `VITE_*` build args, runs `npm run build`, outputs to `/app/dist`.
2. **Production stage** (`nginx:alpine`) — copies `dist/` to `/usr/share/nginx/html`, copies `nginx.conf`.

### Nginx (`frontend/nginx.conf`)

- SPA routing: all unmatched paths fall through to `index.html`.
- Static assets cached for 1 year with `Cache-Control: public, immutable`.
- Gzip compression enabled.
- Proxies `/api`, `/socket.io`, `/class-recordings`, `/uploads` to `http://backend:5001`.
- WebSocket upgrade headers set for `/socket.io`.
- Range request headers forwarded for `/class-recordings` (video seeking).
