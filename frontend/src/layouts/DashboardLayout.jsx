import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { useAuthStore } from '../stores/authStore';
import { HomeIcon, UsersIcon, BookIcon, VideoIcon, DocumentIcon, CreditCardIcon, LogoutIcon, LockIcon } from '../components/Icon';
import api from '../services/api';

// Reusable password input with show/hide toggle
function PasswordInput({ label, value, onChange, placeholder, required }) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className="block text-xs font-bold mb-1 text-gray-600">{label}</label>
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          required={required}
          value={value}
          onChange={onChange}
          className="w-full px-3 py-2.5 pr-10 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
          placeholder={placeholder}
        />
        <button type="button" tabIndex={-1} onClick={() => setShow(v => !v)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
          {show
            ? <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 4.411m0 0L21 21" /></svg>
            : <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
          }
        </button>
      </div>
    </div>
  );
}

function LogoutConfirmModal({ onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-sm bg-black/50">
      <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full">
        <div className="text-center mb-4">
          <div className="text-4xl mb-3">👋</div>
          <h3 className="text-lg font-black mb-2">Confirm Logout</h3>
          <p className="text-sm text-on-surface-variant">Are you sure you want to log out?</p>
        </div>
        <div className="flex gap-3">
          <button onClick={onConfirm} className="flex-1 py-2 bg-red-500 text-white rounded-lg font-bold text-sm hover:bg-red-600 transition-colors">
            Yes, Logout
          </button>
          <button onClick={onCancel} className="flex-1 py-2 bg-gray-100 text-gray-700 rounded-lg font-bold text-sm hover:bg-gray-200 transition-colors">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function ChangePasswordModal({ onClose }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.newPassword.length < 6) return toast.error('New password must be at least 6 characters');
    if (form.newPassword !== form.confirmPassword) return toast.error('Passwords do not match');
    setLoading(true);
    try {
      await api.put('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      toast.success('Password changed successfully');
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to change password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-sm bg-black/50" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-5">
          <h3 className="text-lg font-black">Change Password</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-xl w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100">×</button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <PasswordInput
            label="Current Password"
            value={form.currentPassword}
            onChange={e => setForm({ ...form, currentPassword: e.target.value })}
            placeholder="Enter current password"
            required
          />
          <PasswordInput
            label="New Password"
            value={form.newPassword}
            onChange={e => setForm({ ...form, newPassword: e.target.value })}
            placeholder="Min 6 characters"
            required
          />
          <PasswordInput
            label="Confirm New Password"
            value={form.confirmPassword}
            onChange={e => setForm({ ...form, confirmPassword: e.target.value })}
            placeholder="Re-enter new password"
            required
          />
          <div className="flex gap-3 pt-1">
            <button type="submit" disabled={loading}
              className="flex-1 py-2.5 bg-gray-800 text-white rounded-lg font-bold text-sm hover:bg-gray-700 transition-colors disabled:opacity-50">
              {loading ? 'Updating...' : 'Update Password'}
            </button>
            <button type="button" onClick={onClose}
              className="flex-1 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-bold text-sm hover:bg-gray-200 transition-colors">
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Sidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  
  const showDeviceLocks = () => {
    if (user?.role === 'admin') return true;
    if (user?.role === 'sub_admin') {
      const perms = user?.permissions;
      if (!perms) return true; // null = full admin access
      const val = perms.users;
      if (val === null || val === undefined || val === false) return false;
      if (val === true) return true;
      if (typeof val === 'object') return val.read === true;
    }
    return false;
  };
  
  const getMenuItems = () => {
    if (user?.role === 'admin' || user?.role === 'sub_admin') {
      // For sub_admin, filter by their permissions object.
      // null permissions = full access (same as admin).
      const perms = user?.permissions; // null means full access
      const can = (key) => {
        if (!perms) return true; // null = full admin access
        const val = perms[key];
        if (val === null || val === undefined || val === false) return false;
        if (val === true) return true;
        // New read/write structure — nav visibility requires at least read access
        if (typeof val === 'object') return val.read === true;
        return false;
      };

      const items = [
        { icon: HomeIcon, label: 'Dashboard', path: '/dashboard', always: true },
        { icon: UsersIcon, label: 'Users', path: '/dashboard/users', permKey: 'users' },
        { icon: BookIcon, label: 'Courses', path: '/dashboard/courses', permKey: 'batches' },
        { icon: BookIcon, label: 'Batches', path: '/admin/batches', permKey: 'batches' },
        { icon: CreditCardIcon, label: 'Payments', path: '/dashboard/payments', permKey: 'payments' },
        { icon: DocumentIcon, label: 'Demo Requests', path: '/dashboard/demo-requests', permKey: 'demo_requests' },
        { icon: VideoIcon, label: 'Recordings', path: '/dashboard/recordings', permKey: 'recordings' },
      ];

      return items.filter(item => item.always || can(item.permKey));
    } else if (user?.role === 'channel_partner') {
      return [
        { icon: HomeIcon, label: 'Dashboard', path: '/dashboard' },
        { icon: BookIcon, label: 'My Batches', path: '/admin/batches' },
        { icon: CreditCardIcon, label: 'Payments', path: '/dashboard/payments' },
      ];
    } else if (user?.role === 'teacher') {
      return [
        { icon: HomeIcon, label: 'Dashboard', path: '/dashboard' },
        { icon: BookIcon, label: 'My Batches', path: '/dashboard/courses' },
        { icon: VideoIcon, label: 'Live Classes', path: '/dashboard/classes' },
        { icon: DocumentIcon, label: 'Assignments', path: '/dashboard/assignments' },
        { icon: DocumentIcon, label: 'Study Materials', path: '/dashboard/study-materials/manage' },
        { icon: DocumentIcon, label: 'H5P Content', path: '/dashboard/h5p/manage' },
      ];
    } else {
      return [
        { icon: HomeIcon, label: 'Home', path: '/dashboard' },
        { icon: BookIcon, label: 'My Courses', path: '/dashboard/courses' },
        { icon: VideoIcon, label: 'Live Classes', path: '/dashboard/classes' },
        { icon: DocumentIcon, label: 'Assignments', path: '/dashboard/assignments' },
        { icon: DocumentIcon, label: 'Interactive Learning', path: '/dashboard/h5p' },
        { icon: DocumentIcon, label: 'Study Materials', path: '/dashboard/study-materials' },
        { icon: CreditCardIcon, label: 'My Payments', path: '/dashboard/my-payments' },
      ];
    }
  };
  
  const menuItems = getMenuItems();
  const isActive = (path) => {
    if (path === '/dashboard') return location.pathname === '/dashboard';
    // Study Materials — matches both /dashboard/study-materials and /dashboard/batches/:id/materials
    if (path === '/dashboard/study-materials') {
      return location.pathname === '/dashboard/study-materials' ||
             location.pathname.startsWith('/dashboard/study-materials/') ||
             /^\/dashboard\/batches\/\d+\/materials/.test(location.pathname);
    }
    // Study Materials manage (teacher)
    if (path === '/dashboard/study-materials/manage') {
      return location.pathname === '/dashboard/study-materials/manage' ||
             /^\/dashboard\/batches\/\d+\/materials\/manage/.test(location.pathname);
    }
    return location.pathname === path || location.pathname.startsWith(path + '/');
  };
  
  const getUserInitials = () => {
    if (typeof user?.name !== 'string') return '?';
    return user.name.trim().split(/\s+/).filter(Boolean).map(n => n[0] || '').join('').toUpperCase() || '?';
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };
  
  return (
    <>
      {showLogoutConfirm && (
        <LogoutConfirmModal
          onConfirm={handleLogout}
          onCancel={() => setShowLogoutConfirm(false)}
        />
      )}
      {showChangePassword && (
        <ChangePasswordModal onClose={() => setShowChangePassword(false)} />
      )}

      {/* Mobile Menu Button */}
      <button
        onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
        className="lg:hidden fixed top-4 right-4 z-[60] bg-gray-800 text-white p-2.5 rounded-xl shadow-xl hover:bg-gray-700 transition-all border-2 border-white"
        aria-label="Toggle menu"
      >
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
          {isMobileMenuOpen ? (
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          ) : (
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          )}
        </svg>
      </button>

      {/* Overlay */}
      {isMobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 bg-black/50 z-40" onClick={() => setIsMobileMenuOpen(false)} />
      )}

      {/* Sidebar */}
      <aside className={`bg-white h-screen w-64 fixed left-0 top-0 overflow-y-auto shadow-lg z-50 flex flex-col py-8 transition-transform duration-300 ${
        isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
      }`}>
        <div className="px-8 mb-10">
          <img src="/logo_horizontal.png" alt="EduSuite OS" className="h-16 w-full object-contain" />
        </div>
      
        <div className="px-4 mb-8">
          <div className="flex items-center gap-3 p-3 bg-surface-container rounded-2xl">
            <div className="w-10 h-10 rounded-full bg-gray-800 flex items-center justify-center text-white font-bold text-xs">
              {getUserInitials()}
            </div>
            <div className="flex flex-col">
              <span className="text-on-surface font-bold text-sm">{user?.name || 'User'}</span>
              <span className="text-on-surface-variant text-[10px] truncate max-w-[120px]">{user?.email || ''}</span>
              {user?.phone && <span className="text-on-surface-variant text-[10px]">{user.phone}</span>}
            </div>
          </div>
        </div>
      
        <nav className="flex-1 space-y-1">
          {menuItems.map((item) => {
            const IconComponent = item.icon;
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={() => setIsMobileMenuOpen(false)}
                className={`flex items-center gap-3 px-4 py-3 mx-2 transition-all ${
                  isActive(item.path)
                    ? 'bg-gray-800 text-white rounded-full font-bold'
                    : 'text-gray-700 hover:text-gray-900 hover:bg-gray-100 rounded-full'
                }`}
              >
                <IconComponent className="w-5 h-5" />
                <span className="text-xs font-bold uppercase tracking-widest">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      
        <div className="mt-auto space-y-1">
          {showDeviceLocks() && (
            <Link
              to="/dashboard/device-locks"
              onClick={() => setIsMobileMenuOpen(false)}
              className={`w-full flex items-center gap-3 px-4 py-3 mx-2 rounded-full transition-all duration-200 ${
                isActive('/dashboard/device-locks')
                  ? 'bg-gray-800 text-white font-bold'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
              }`}
              style={{ width: 'calc(100% - 16px)' }}
            >
              <LockIcon className="w-5 h-5" />
              <span className="text-xs font-bold uppercase tracking-widest">Device Locks</span>
            </Link>
          )}

          <button
            onClick={() => setShowChangePassword(true)}
            className="w-full flex items-center gap-3 text-gray-600 hover:bg-gray-100 px-4 py-3 mx-2 rounded-full transition-all duration-200"
            style={{ width: 'calc(100% - 16px)' }}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
            </svg>
            <span className="text-xs font-bold uppercase tracking-widest">Change Password</span>
          </button>
          <button
            onClick={() => setShowLogoutConfirm(true)}
            className="w-full flex items-center gap-3 text-error hover:bg-error/10 px-4 py-3 mx-2 rounded-full transition-all duration-200"
            style={{ width: 'calc(100% - 16px)' }}
          >
            <LogoutIcon className="w-5 h-5" />
            <span className="text-xs font-bold uppercase tracking-widest">Logout</span>
          </button>
        </div>
      </aside>
    </>
  );
}

export default function DashboardLayout({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth <= 768 : false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const showFloatingBackButton = isMobile && (window.history.length <= 1) && location.pathname !== '/dashboard';

  return (
    <div className="bg-background text-on-background antialiased overflow-x-hidden w-full">
      <Sidebar />
      <main className="lg:ml-64 min-h-screen overflow-x-hidden">
        <div className="p-4 md:p-8 w-full max-w-full">
          {children}
        </div>
      </main>

      {showFloatingBackButton && (
        <button
          onClick={() => navigate('/dashboard')}
          className="fixed bottom-4 left-4 z-[99] bg-gray-800 text-white p-3 rounded-full shadow-2xl flex items-center justify-center border-2 border-white hover:bg-gray-700 active:scale-95 transition-all"
          title="Back to Dashboard"
          aria-label="Back to Dashboard"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={3}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
      )}
    </div>
  );
}
