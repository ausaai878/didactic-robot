import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import Badge from '../components/Badge';
import { SkeletonListPage } from '../components/Skeleton';
import api from '../services/api';
import { usePermissions } from '../hooks/usePermissions';

export default function AdminDeviceLocksPage() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const { canWrite } = usePermissions();

  const fetchUsers = async () => {
    try {
      const res = await api.get('/admin/users');
      setUsers(res.data.users || []);
    } catch (error) {
      console.error('Error fetching users:', error);
      toast.error('Failed to load user lock details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleResetDevice = async (userId, name) => {
    if (!confirm(`Are you sure you want to unlock device restrictions for ${name || 'this student'}?`)) return;
    try {
      await api.post(`/admin/users/${userId}/reset-device`);
      toast.success(`Device lock reset successfully for ${name}!`);
      fetchUsers();
    } catch (error) {
      console.error('Error resetting device lock:', error);
      toast.error(error.response?.data?.error || 'Failed to reset device lock');
    }
  };

  // Filter users to only show students who have a locked device ID
  const lockedStudents = users.filter(user => {
    const isLockedStudent = user.role === 'student' && user.locked_device_id;
    if (!isLockedStudent) return false;

    if (search) {
      const q = search.toLowerCase();
      return (
        user.name?.toLowerCase().includes(q) ||
        user.email?.toLowerCase().includes(q) ||
        user.device_name?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  if (loading) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
          <SkeletonListPage rows={6} />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        {/* Header */}
        <div className="mb-6 sm:mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black mb-2 flex items-center gap-2">
              <span>🔒</span> Device Locks
            </h1>
            <p className="text-sm sm:text-base text-on-surface-variant">
              Manage registered student devices. Students trying to login from other devices are blocked.
            </p>
          </div>
          
          {/* Active Locks Counter */}
          <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-3 flex items-center gap-3 self-start sm:self-auto">
            <span className="text-2xl">🛡️</span>
            <div>
              <div className="text-xs text-amber-800 uppercase tracking-widest font-bold">Active Locks</div>
              <div className="text-xl font-black text-amber-950">
                {users.filter(u => u.role === 'student' && u.locked_device_id).length} Students
              </div>
            </div>
          </div>
        </div>

        {/* Search */}
        <Card className="p-4 sm:p-5 mb-6">
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔍</span>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by student name, email, or device name…"
              className="w-full pl-9 pr-4 py-2.5 text-sm rounded-lg border border-gray-200 bg-gray-50 text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-300"
            />
            {search && (
              <button 
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-lg leading-none"
              >
                ×
              </button>
            )}
          </div>
        </Card>

        {/* Locks Grid/List */}
        {lockedStudents.length === 0 ? (
          <Card className="p-12 text-center border border-dashed border-gray-200">
            <div className="w-16 h-16 bg-green-50 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4 border border-green-100 text-2xl">
              ✅
            </div>
            <h3 className="text-lg font-bold text-gray-900 mb-1">No Active Device Locks</h3>
            <p className="text-sm text-gray-500 max-w-sm mx-auto">
              {search 
                ? "No locked students match your search criteria. Try a different query." 
                : "Every student's account is currently free to pair with their next login device."}
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {lockedStudents.map(student => {
              const initials = student.name?.split(' ').map(n => n[0]).join('') || '?';
              return (
                <Card key={student.id} className="p-5 flex items-start gap-4 hover:shadow-md transition-all border border-gray-100">
                  <div className="w-12 h-12 rounded-full bg-gray-800 flex items-center justify-center text-white font-bold text-base flex-shrink-0">
                    {initials}
                  </div>
                  
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-base truncate text-gray-900">{student.name}</h4>
                    <p className="text-xs text-gray-500 truncate mb-1">{student.email}</p>
                    {student.phone && (
                      <p className="text-xs text-gray-400 mb-3">📞 {student.phone}</p>
                    )}
                    
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-gray-50 mt-2">
                      <div className="inline-flex items-center gap-1.5 bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 rounded-full text-xs font-semibold">
                        <span>🔒</span> {student.device_name || 'Registered Device'}
                      </div>
                      
                      {canWrite('users') && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleResetDevice(student.id, student.name)}
                          className="text-xs !bg-red-50 hover:!bg-red-100 !text-red-600 !border-red-200 self-start sm:self-auto"
                        >
                          Unlock Device
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
