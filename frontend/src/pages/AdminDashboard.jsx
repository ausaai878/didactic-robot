import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import Badge from '../components/Badge';
import api from '../services/api';
import { useAuthStore } from '../stores/authStore';

export default function AdminDashboard() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const isPartner = user?.role === 'channel_partner';
  const isSubAdmin = user?.role === 'sub_admin';
  const [stats, setStats] = useState({
    totalUsers: 0,
    students: 0,
    teachers: 0,
    activeBatches: 0,
    totalLanguages: 0,
    totalLevels: 0,
    demoTaken: 0,
    pendingDemos: 0,
    totalEnrollments: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const requests = [
        api.get('/admin/users').catch(() => ({ data: { users: [] } })),
        api.get('/batches').catch(() => ({ data: { batches: [] } })),
        api.get('/languages').catch(() => ({ data: { languages: [] } })),
      ];

      // Only admins and sub-admins can see demo requests
      if (user?.role === 'admin' || user?.role === 'sub_admin') {
        requests.push(api.get('/demo-requests').catch(() => ({ data: { requests: [] } })));
      } else {
        // For partners, push a dummy resolved promise to keep indices consistent if needed, 
        // but here we'll handle by index or destructuring.
        requests.push(Promise.resolve({ data: { requests: [] } }));
      }

      const [usersRes, batchesRes, langRes, demoRes] = await Promise.all(requests);

      const allUsers = usersRes.data.users || [];
      const batches = batchesRes.data.batches || [];
      const languages = langRes.data.languages || [];
      const demoRequests = demoRes.data.requests || [];

      const totalLevels = languages.reduce((sum, lang) => sum + (lang.levels?.length || 0), 0);
      const demoTaken = demoRequests.filter(r => ['approved', 'scheduled', 'demo_taken'].includes(r.status)).length;
      const pendingDemos = demoRequests.filter(r => r.status === 'pending').length;
      
      // Calculate total enrollments from demo requests that were converted to regular users (leads converted to sales)
      const totalEnrollments = demoRequests.filter(r => r.converted_to_user === true).length;

      setStats({
        totalUsers: allUsers.length,
        students: allUsers.filter(u => u.role === 'student' && !u.is_demo).length,
        teachers: allUsers.filter(u => u.role === 'teacher').length,
        activeBatches: batches.filter(b => b.is_active && !b.is_demo_batch).length,
        totalLanguages: languages.length,
        totalLevels,
        demoTaken,
        pendingDemos,
        totalEnrollments,
      });
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  };

  const perms = user?.permissions;
  const can = (key) => {
    if (!key) return true;
    if (user?.role === 'admin') return true;
    if (!perms) return true; // null = full admin access
    const val = perms[key];
    if (val === null || val === undefined || val === false) return false;
    if (val === true) return true;
    if (typeof val === 'object') return val.read === true;
    return false;
  };

  const quickLinks = [
    {
      title: 'User Management',
      description: 'Manage students, teachers, and managers',
      icon: '👥',
      path: '/dashboard/users',
      color: 'bg-blue-50 border-blue-200',
      hideForPartner: true,
      permKey: 'users'
    },
    {
      title: 'Device Locks',
      description: 'Manage student IP locks',
      icon: '🔒',
      path: '/dashboard/device-locks',
      color: 'bg-cyan-50 border-cyan-200',
      hideForPartner: true,
      permKey: 'users'
    },
    {
      title: 'Course Management',
      description: 'Add languages and levels',
      icon: '📚',
      path: '/dashboard/courses',
      color: 'bg-green-50 border-green-200',
      hideForPartner: true,
      permKey: 'courses'
    },
    {
      title: 'Batch Management',
      description: 'Create and manage batches',
      icon: '🎓',
      path: '/admin/batches',
      color: 'bg-purple-50 border-purple-200',
      permKey: 'batches'
    },
    {
      title: 'Payment Management',
      description: 'Track student payments',
      icon: '💰',
      path: '/dashboard/payments',
      color: 'bg-amber-50 border-amber-200',
      permKey: 'payments'
    },
    {
      title: 'Demo Requests',
      description: 'Manage demo account requests',
      icon: '🎓',
      path: '/dashboard/demo-requests',
      color: 'bg-rose-50 border-rose-200',
      hideForPartner: true,
      permKey: 'demo_requests'
    },
    {
      title: 'Class Recordings',
      description: 'Manage class recording files',
      icon: '📹',
      path: '/dashboard/recordings',
      color: 'bg-indigo-50 border-indigo-200',
      hideForPartner: true,
      permKey: 'recordings'
    }
  ].filter(link => {
    if (isPartner && link.hideForPartner) return false;
    return can(link.permKey);
  });

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <div className="mb-6 sm:mb-8">
          <h1 className="text-2xl sm:text-3xl font-black mb-2">
            {isPartner ? 'Partner Dashboard' : isSubAdmin ? 'Manager Dashboard' : 'Admin Dashboard'}
          </h1>
          <p className="text-sm sm:text-base text-on-surface-variant">
            {isPartner ? 'Monitor your assigned batches and students' : isSubAdmin ? 'Manage assigned sections and users' : 'Manage your language learning platform'}
          </p>
        </div>

        {/* Main Layout: Left = Quick Links, Right = System Overview + Quick Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-8">
          {/* Left Section - Quick Links */}
          <div className="lg:col-span-8 space-y-6">
            <Card className="p-6">
              <h3 className="text-lg font-bold mb-6">Quick Links</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                {quickLinks.map((link, idx) => (
                  <button
                    key={idx}
                    onClick={() => navigate(link.path)}
                    className={`p-4 rounded-xl border-2 ${link.color} hover:opacity-80 transition-opacity text-left group`}
                  >
                    <div className="flex items-start justify-between mb-2">
                      <span className="text-3xl">{link.icon}</span>
                      {link.badge && (
                        <span className="bg-red-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">
                          {link.badge}
                        </span>
                      )}
                    </div>
                    <h4 className="font-bold text-sm mb-1 group-hover:text-primary">{link.title}</h4>
                    <p className="text-xs text-on-surface-variant">{link.description}</p>
                  </button>
                ))}
              </div>
            </Card>
          </div>

          {/* Right Section - System Overview + Quick Actions */}
          <div className="lg:col-span-4 space-y-6">
            {/* System Overview - Tabular */}
            <Card className="p-6">
              <h3 className="text-lg font-bold mb-4">
                {isPartner ? 'Partner Overview' : 'System Overview'}
              </h3>
              <div className="space-y-0">
                {[
                  { label: 'Total Users', value: stats.totalUsers, logic: 'Total registered accounts (excluding demo users)', hideForPartner: true },
                  { label: 'Students', value: stats.students, logic: 'Total users with "student" role (excluding demo users)' },
                  { label: 'Teachers', value: stats.teachers, logic: 'Total users with "teacher" role', hideForPartner: true },
                  { label: 'Total Enrollments', value: stats.totalEnrollments, logic: 'Count of demo requests converted to regular students (Sales Conversion)', hideForPartner: true },
                  { label: 'Languages', value: stats.totalLanguages, logic: 'Total languages registered in the system', hideForPartner: true },
                  { label: 'Total Levels', value: stats.totalLevels, logic: 'Total curriculum levels across all languages', hideForPartner: true },
                  { label: 'Active Batches', value: stats.activeBatches, logic: 'Total live/ongoing batches (excluding demo batches)' },
                  { label: 'Demo Taken', value: stats.demoTaken, logic: 'Total demos scheduled, approved, or completed', hideForPartner: true },
                  { label: 'Pending Demos', value: stats.pendingDemos, logic: 'Total demo requests awaiting admin action', hideForPartner: true },
                ].filter(row => !isPartner || !row.hideForPartner).map((row, idx) => (
                  <div 
                    key={idx} 
                    className={`flex justify-between items-center py-3 ${idx > 0 ? 'border-t border-gray-100' : ''} cursor-help group relative`}
                    title={row.logic}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-on-surface-variant group-hover:text-primary transition-colors">{row.label}</span>
                      <span className="text-[10px] opacity-0 group-hover:opacity-100 transition-opacity bg-surface-container px-1.5 py-0.5 rounded text-primary font-bold">INFO</span>
                    </div>
                    <span className="text-sm font-bold">{row.value}</span>
                  </div>
                ))}
              </div>
              {!isPartner && (
                <p className="text-[10px] text-on-surface-variant mt-4 text-center opacity-60">
                  💡 Hover over a metric to see its calculation logic.
                </p>
              )}
            </Card>

            {/* Quick Actions */}
            <Card className="p-6">
              <h3 className="text-lg font-bold mb-4">Quick Actions</h3>
              <div className="space-y-2">
                {!isPartner && (
                  <>
                    <Button className="w-full" size="sm" onClick={() => navigate('/dashboard/users')}>
                      👥 Manage Users
                    </Button>
                    <Button className="w-full" size="sm" onClick={() => navigate('/dashboard/courses')}>
                      📚 Manage Courses
                    </Button>
                  </>
                )}
                <Button className="w-full" size="sm" onClick={() => navigate('/admin/batches')}>
                  🎓 {isPartner ? 'My Batches' : 'Manage Batches'}
                </Button>
                <Button className="w-full" size="sm" onClick={() => navigate('/dashboard/payments')}>
                  💰 {isPartner ? 'View Payments' : 'View Payments'}
                </Button>
                {!isPartner && (
                  <Button className="w-full" size="sm" variant="secondary" onClick={() => navigate('/dashboard/demo-requests')}>
                    🎓 Demo Requests
                  </Button>
                )}
              </div>
            </Card>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}