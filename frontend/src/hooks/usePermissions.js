import { useAuthStore } from '../stores/authStore';

/**
 * Returns permission helpers for the current user.
 *
 * Usage:
 *   const { canRead, canWrite, isAdmin } = usePermissions();
 *   if (!canWrite('batches')) return null; // hide write controls
 *
 * Permission structure (sub_admin):
 *   { users: { read: true, write: false }, batches: { read: true, write: true }, ... }
 *   Legacy: { users: true } → treated as read+write
 *   Missing/false/null → no access
 *
 * Full admins (role === 'admin') always return true for everything.
 */
export function usePermissions() {
  const user = useAuthStore((state) => state.user);

  const isAdmin = user?.role === 'admin';
  const isSubAdmin = user?.role === 'sub_admin';
  const perms = user?.permissions ?? null;

  const isAnnouncements = (module) => module === 'announcements';

  /**
   * Check if user can read a module.
   * Full admins always return true.
   * Sub-admins: requires read=true in permissions.
   * Other roles: always true (they have their own route guards).
   */
  const canRead = (module) => {
    if (!isSubAdmin) return true; // admins and other roles pass through
    if (!perms) return true;      // null = full access
    const val = perms[module];
    if (val === null || val === undefined || val === false) return false;
    if (val === true) return true;
    if (typeof val === 'object') {
      // Announcements is a single Access/No Access toggle
      if (isAnnouncements(module)) return val.read === true || val.write === true;
      return val.read === true;
    }
    return false;
  };

  /**
   * Check if user can write (create/edit/delete/action) in a module.
   * Full admins always return true.
   * Sub-admins: requires write=true in permissions.
   */
  const canWrite = (module) => {
    if (!isSubAdmin) return true;
    if (!perms) return true;
    const val = perms[module];
    if (val === null || val === undefined || val === false) return false;
    if (val === true) return true;
    if (typeof val === 'object') {
      // Announcements is Access/No Access; access implies write for the module
      if (isAnnouncements(module)) return val.read === true || val.write === true;
      return val.write === true;
    }
    return false;
  };

  return { canRead, canWrite, isAdmin, isSubAdmin };
}
