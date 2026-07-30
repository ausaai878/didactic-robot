import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { lazy, Suspense, useEffect } from 'react';
import { Toaster } from 'react-hot-toast';
import ProtectedRoute from './components/ProtectedRoute';
import { useAuthStore } from './stores/authStore';

// ─── Lazy-loaded pages ────────────────────────────────────────────────────────
// Each page becomes its own JS chunk. The browser only downloads the code for
// the page the user is actually visiting, not the entire app upfront.
// This cuts initial bundle size significantly and speeds up first load.

const LandingPage               = lazy(() => import('./pages/LandingPage'));
const LoginPage                 = lazy(() => import('./pages/LoginPage'));
const StudentDashboard          = lazy(() => import('./pages/StudentDashboard'));
const TeacherDashboard          = lazy(() => import('./pages/TeacherDashboard'));
const AdminDashboard            = lazy(() => import('./pages/AdminDashboard'));
const CoursesPage               = lazy(() => import('./pages/CoursesPage'));
const LiveClassPage             = lazy(() => import('./pages/LiveClassPage'));
const AssignmentsPage           = lazy(() => import('./pages/AssignmentsPage'));
const TeacherAssignmentsPage    = lazy(() => import('./pages/TeacherAssignmentsPage'));
const TeacherLiveClassPage      = lazy(() => import('./pages/TeacherLiveClassPage'));
const AdminUsersPage            = lazy(() => import('./pages/AdminUsersPage'));
const AdminDeviceLocksPage      = lazy(() => import('./pages/AdminDeviceLocksPage'));
const AdminCoursesPage          = lazy(() => import('./pages/AdminCoursesPage'));
const AdminPaymentsPage         = lazy(() => import('./pages/AdminPaymentsPage'));
const AdminDemoRequestsPage     = lazy(() => import('./pages/AdminDemoRequestsPage'));
const AdminRecordingsPage       = lazy(() => import('./pages/AdminRecordingsPage'));
const AdminBatchesPage          = lazy(() => import('./pages/AdminBatchesPage'));
const AdminBatchDetailsPage     = lazy(() => import('./pages/AdminBatchDetailsPage'));
const StudentPaymentsPage       = lazy(() => import('./pages/StudentPaymentsPage'));
const BatchChatPage             = lazy(() => import('./pages/BatchChatPage'));
const DemoDashboardPage         = lazy(() => import('./pages/DemoDashboardPage'));
const StudentH5PContent         = lazy(() => import('./pages/StudentH5PContent'));
const TeacherH5PManagement      = lazy(() => import('./pages/TeacherH5PManagement'));
const StudentStudyMaterials     = lazy(() => import('./pages/StudentStudyMaterials'));
const StudentStudyMaterialsRedirect = lazy(() => import('./pages/StudentStudyMaterialsRedirect'));
const TeacherStudyMaterials     = lazy(() => import('./pages/TeacherStudyMaterials'));
const TeacherDemoBatchesPage    = lazy(() => import('./pages/TeacherDemoBatchesPage'));

// ─── Minimal page-level loading fallback ─────────────────────────────────────
// Shown while a lazy chunk is downloading. Keeps the screen from going blank.
function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-3">
        <div className="w-8 h-8 border-4 border-primary/30 border-t-primary rounded-full animate-spin" />
        <span className="text-xs text-on-surface-variant font-medium">Loading...</span>
      </div>
    </div>
  );
}

// ─── Role-based routing helpers ───────────────────────────────────────────────

function LogoutHandler() {
  const logout = useAuthStore((state) => state.logout);

  useEffect(() => {
    logout();
  }, [logout]);

  return <Navigate to="/" replace />;
}

function DashboardRouter() {
  const user = useAuthStore((state) => state.user);
  const _hasHydrated = useAuthStore((state) => state._hasHydrated);

  if (!_hasHydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  if (user.is_demo) return <DemoDashboardPage />;

  if (user.role === 'admin' || user.role === 'sub_admin' || user.role === 'channel_partner') return <AdminDashboard />;
  if (user.role === 'teacher') return <TeacherDashboard />;
  return <StudentDashboard />;
}

function CoursesPageRouter() {
  const user = useAuthStore((state) => state.user);
  const _hasHydrated = useAuthStore((state) => state._hasHydrated);

  if (!_hasHydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  if (user.role === 'admin' || user.role === 'sub_admin') return <AdminCoursesPage />;
  return <CoursesPage />;
}

function LiveClassPageRouter() {
  const user = useAuthStore((state) => state.user);
  const _hasHydrated = useAuthStore((state) => state._hasHydrated);

  if (!_hasHydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  if (user.role === 'teacher') return <TeacherLiveClassPage />;
  return <LiveClassPage />;
}

function AssignmentsPageRouter() {
  const user = useAuthStore((state) => state.user);
  const _hasHydrated = useAuthStore((state) => state._hasHydrated);

  if (!_hasHydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  if (user.role === 'teacher') return <TeacherAssignmentsPage />;
  return <AssignmentsPage />;
}

// ─── App ──────────────────────────────────────────────────────────────────────

function App() {
  return (
    <BrowserRouter>
      <Toaster position="top-right" toastOptions={{ duration: 500 }} />
      {/* Suspense wraps all lazy routes — shows PageLoader while chunk downloads */}
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />

          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardRouter />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/users"
            element={
              <ProtectedRoute allowedRoles={['admin', 'sub_admin']} requiredPermission="users">
                <AdminUsersPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/device-locks"
            element={
              <ProtectedRoute allowedRoles={['admin', 'sub_admin']} requiredPermission="users">
                <AdminDeviceLocksPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/payments"
            element={
              <ProtectedRoute allowedRoles={['admin', 'sub_admin', 'channel_partner']} requiredPermission="payments">
                <AdminPaymentsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/demo-requests"
            element={
              <ProtectedRoute allowedRoles={['admin', 'sub_admin']} requiredPermission="demo_requests">
                <AdminDemoRequestsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/recordings"
            element={
              <ProtectedRoute allowedRoles={['admin', 'sub_admin']} requiredPermission="recordings">
                <AdminRecordingsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/admin/batches"
            element={
              <ProtectedRoute allowedRoles={['admin', 'sub_admin', 'channel_partner']} requiredPermission="batches">
                <AdminBatchesPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/admin/batches/:id"
            element={
              <ProtectedRoute allowedRoles={['admin', 'sub_admin', 'channel_partner']} requiredPermission="batches">
                <AdminBatchDetailsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/my-payments"
            element={
              <ProtectedRoute allowedRoles={['student']}>
                <StudentPaymentsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/courses"
            element={
              <ProtectedRoute>
                <CoursesPageRouter />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/classes"
            element={
              <ProtectedRoute allowedRoles={['student', 'teacher']}>
                <LiveClassPageRouter />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/assignments"
            element={
              <ProtectedRoute allowedRoles={['student', 'teacher']}>
                <AssignmentsPageRouter />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/classes/:classId/chat"
            element={<Navigate to="/dashboard/classes" replace />}
          />

          <Route
            path="/dashboard/courses/:courseId/chat"
            element={<Navigate to="/dashboard/courses" replace />}
          />

          <Route
            path="/dashboard/batches/:batchId/chat"
            element={
              <ProtectedRoute allowedRoles={['student', 'teacher', 'admin', 'sub_admin', 'channel_partner']}>
                <BatchChatPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/courses/:courseId/h5p"
            element={
              <ProtectedRoute allowedRoles={['student']}>
                <StudentH5PContent />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/h5p"
            element={
              <ProtectedRoute allowedRoles={['student']}>
                <StudentH5PContent />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/h5p/manage"
            element={
              <ProtectedRoute allowedRoles={['teacher', 'admin']}>
                <TeacherH5PManagement />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/courses/:courseId/h5p/manage"
            element={
              <ProtectedRoute allowedRoles={['teacher', 'admin']}>
                <TeacherH5PManagement />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/batches/:batchId/materials"
            element={
              <ProtectedRoute allowedRoles={['student']}>
                <StudentStudyMaterials />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/study-materials"
            element={
              <ProtectedRoute allowedRoles={['student']}>
                <StudentStudyMaterialsRedirect />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/study-materials/manage"
            element={
              <ProtectedRoute allowedRoles={['teacher', 'admin']}>
                <TeacherStudyMaterials />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/batches/:batchId/materials/manage"
            element={
              <ProtectedRoute allowedRoles={['teacher', 'admin']}>
                <TeacherStudyMaterials />
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/demo-batches"
            element={
              <ProtectedRoute allowedRoles={['teacher']}>
                <TeacherDemoBatchesPage />
              </ProtectedRoute>
            }
          />

          <Route path="/logout" element={<LogoutHandler />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
