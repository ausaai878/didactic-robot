import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';

export default function ProtectedRoute({ children, allowedRoles, requiredPermission }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const _hasHydrated = useAuthStore((state) => state._hasHydrated);
  
  if (!_hasHydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  
  if (allowedRoles) {
    const userRole = user?.role ? user.role.toLowerCase() : '';
    // sub_admin inherits admin permissions
    const effectiveRole = userRole === 'sub_admin' ? 'admin' : userRole;
    const normalizedRoles = allowedRoles.map(r => r.toLowerCase());
    
    if (!normalizedRoles.includes(userRole) && !normalizedRoles.includes(effectiveRole)) {
      return <Navigate to="/dashboard" replace />;
    }
  }

  // Permission check for sub_admin — null permissions = full access
  if (requiredPermission && user?.role === 'sub_admin') {
    const perms = user?.permissions;
    // perms null/undefined means full access (backward compatible)
    if (!perms) return children;

    const val = perms[requiredPermission];
    // missing/false/null => no access
    if (val === null || val === undefined || val === false) {
      return <Navigate to="/dashboard" replace />;
    }
    // legacy boolean true => full access
    if (val === true) return children;
    // new object => allow if read=true (read-only still loads pages)
    if (typeof val === 'object') {
      // Announcements is an access/no-access toggle; treat either read or write as access
      if (requiredPermission === 'announcements') {
        if (val.read === true || val.write === true) return children;
        return <Navigate to="/dashboard" replace />;
      }
      if (val.read === true) return children;
      return <Navigate to="/dashboard" replace />;
    }
  }
  
  return children;
}
