import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import Badge from '../components/Badge';
import { SkeletonListPage } from '../components/Skeleton';
import api from '../services/api';
import StudentProfileModal from '../components/StudentProfileModal';
import { usePermissions } from '../hooks/usePermissions';
import { useAuthStore } from '../stores/authStore';

export default function AdminUsersPage() {
  const navigate = useNavigate();
  const currentUser = useAuthStore(state => state.user);
  const [users, setUsers] = useState([]);
  const [batches, setBatches] = useState([]);
  const [courses, setCourses] = useState([]);
  const [demoCount, setDemoCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showAdminPwd, setShowAdminPwd] = useState(false);
  const [profileUserId, setProfileUserId] = useState(null);
  const [showSuspendModal, setShowSuspendModal] = useState(false);
  const [showBatchAssignModal, setShowBatchAssignModal] = useState(false);
  const [showTeacherAssignModal, setShowTeacherAssignModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedBatch, setSelectedBatch] = useState('');
  const [teacherAssignments, setTeacherAssignments] = useState([]);
  const [loadingAssignments, setLoadingAssignments] = useState(false);
  const [availableLanguages, setAvailableLanguages] = useState([]);
  const [filters, setFilters] = useState({
    role: 'admin',
    language: '',
    level: '',
    batch: '',
    status: '',
    search: '',
  });
  const [suspensionForm, setSuspensionForm] = useState({
    days: '7',
    reason: ''
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    role: 'student',
    phone: '',
    permissions: {
      users: true,
      batches: true,
      payments: false,
      recordings: true,
      demo_requests: true,
      announcements: true,
      courses: true,
    },
    assigned_batches: [] // New field for channel partner batch assignment
  });
  // Teacher assignment form
  const [assignmentLanguageId, setAssignmentLanguageId] = useState('');
  const [selectedLevelIds, setSelectedLevelIds] = useState([]); // multi-select via checkboxes
  const [assignFullLanguage, setAssignFullLanguage] = useState(false);
  // Sub-admin permissions modal
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [permissionsUser, setPermissionsUser] = useState(null);
  const [editPermissions, setEditPermissions] = useState({});

  // Channel Partner state
  const [showPartnerBatchModal, setShowPartnerBatchModal] = useState(false);
  const [partnerBatches, setPartnerBatches] = useState([]);
  const [availableBatchesForPartner, setAvailableBatchesForPartner] = useState([]);
  const [selectedPartner, setSelectedPartner] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [partnerBatchSearch, setPartnerBatchSearch] = useState('');

  const anyModalOpen = 
    showEditModal || 
    showCreateModal || 
    showSuspendModal || 
    showBatchAssignModal || 
    showTeacherAssignModal || 
    !!profileUserId || 
    showPermissionsModal || 
    showPartnerBatchModal;

  useEffect(() => {
    if (anyModalOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [anyModalOpen]);

  useEffect(() => {
    fetchData();
  }, []);

  const openPartnerBatchModal = async (user) => {
    setSelectedPartner(user);
    setShowPartnerBatchModal(true);
    setPartnerBatches([]);
    setPartnerBatchSearch('');
    
    try {
      // 1. Fetch all available batches for assignment
      const allRes = await api.get('/admin/batches-for-assignment');
      setAvailableBatchesForPartner(allRes.data.batches || []);
      
      // 2. Fetch already assigned batches for this partner
      const assignedRes = await api.get(`/admin/channel-partners/${user.id}/batches`);
      const assignedIds = (assignedRes.data.batches || []).map(b => b.id);
      setPartnerBatches(assignedIds);
    } catch (error) {
      console.error('Error fetching partner batches:', error);
      toast.error('Failed to load batch data');
    }
  };

  const handleSyncPartnerBatches = async () => {
    if (!selectedPartner) return;
    setIsSyncing(true);
    try {
      await api.put(`/admin/channel-partners/${selectedPartner.id}/batches/sync`, {
        batch_ids: partnerBatches
      });
      toast.success('Batch assignments updated successfully!');
      setShowPartnerBatchModal(false);
      fetchData();
    } catch (error) {
      console.error('Error syncing partner batches:', error);
      toast.error(error.response?.data?.error || 'Failed to update assignments');
    } finally {
      setIsSyncing(false);
    }
  };

  const fetchData = async () => {
    try {
      // Fetch users first, as it's the primary data for this page
      try {
        const usersRes = await api.get('/admin/users');
        setUsers(usersRes.data.users || []);
      } catch (err) {
        console.error('Error fetching users:', err);
        setUsers([]);
      }

      // Fetch supporting data
      const [batchesRes, coursesRes, availableRes, demoRes] = await Promise.all([
        api.get('/batches').catch(() => ({ data: { batches: [] } })),
        api.get('/courses/public').catch(() => ({ data: { courses: [] } })),
        api.get('/admin/available-assignments').catch(() => ({ data: { languages: [] } })),
        api.get('/demo-requests').catch(() => ({ data: { requests: [] } }))
      ]);

      const allBatches = batchesRes.data.batches || [];
      setBatches(allBatches.filter(b => b.is_demo_batch !== true && b.status !== 'archived'));
      setCourses(coursesRes.data.courses || []);
      setAvailableLanguages(availableRes.data.languages || []);
      const approved = (demoRes.data.requests || []).filter(r => r.status === 'approved').length;
      setDemoCount(approved);
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const payload = { ...formData };
      // Only send permissions for sub_admin role
      if (formData.role !== 'sub_admin') delete payload.permissions;
      
      const res = await api.post('/admin/users', payload);
      const newUser = res.data.user;

      toast.success('User created successfully!');
      setShowCreateModal(false);
      
      const assignedBatchesToSync = formData.assigned_batches;
      setFormData({ name: '', email: '', password: '', role: 'student', phone: '', permissions: { users: true, batches: true, payments: false, recordings: true, demo_requests: true, announcements: true, courses: true }, assigned_batches: [] });
      fetchData();

      if (newUser && newUser.role === 'channel_partner') {
        if (assignedBatchesToSync && assignedBatchesToSync.length > 0) {
          try {
            await api.put(`/admin/channel-partners/${newUser.id}/batches/sync`, {
              batch_ids: assignedBatchesToSync
            });
            toast.success('Partner batches assigned successfully!');
          } catch (syncErr) {
            console.error('Error syncing partner batches on creation:', syncErr);
            toast.error('User created, but batch assignment failed. Please assign manually.');
            openPartnerBatchModal(newUser);
          }
        }
      }
    } catch (error) {
      console.error('Error creating user:', error);
      toast.error(error.response?.data?.error || 'Failed to create user');
    } finally {
      setIsSubmitting(false);
    }
  };

  const [editFormData, setEditFormData] = useState({
    id: '',
    name: '',
    phone: '',
    password: '',
    role: '',
    assigned_batches: []
  });

  const openEditModal = async (user) => {
    setEditFormData({
      id: user.id,
      name: user.name || '',
      phone: user.phone || '',
      password: '',
      role: user.role || '',
      assigned_batches: []
    });
    
    // If channel partner, fetch their current batches
    if (user.role === 'channel_partner') {
      try {
        const res = await api.get(`/admin/channel-partners/${user.id}/batches`);
        const batchIds = (res.data.batches || []).map(b => b.id);
        setEditFormData(prev => ({ ...prev, assigned_batches: batchIds }));
      } catch (err) {
        console.error('Error fetching partner batches for edit:', err);
      }
    }

    // Ensure available batches are loaded
    if (availableBatchesForPartner.length === 0) {
      try {
        const res = await api.get('/admin/batches-for-assignment');
        setAvailableBatchesForPartner(res.data.batches || []);
      } catch (err) {
        console.error('Error fetching batches for assignment:', err);
      }
    }

    setShowEditModal(true);
  };

  const handleEditUser = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const payload = {
        phone: editFormData.phone,
        password: editFormData.password || undefined
      };
      
      await api.put(`/admin/users/${editFormData.id}`, payload);

      // If channel partner, sync batches
      if (editFormData.role === 'channel_partner') {
        await api.put(`/admin/channel-partners/${editFormData.id}/batches/sync`, {
          batch_ids: editFormData.assigned_batches
        });
      }

      toast.success('User updated successfully!');
      setShowEditModal(false);
      fetchData();
    } catch (error) {
      console.error('Error updating user:', error);
      toast.error(error.response?.data?.error || 'Failed to update user');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openCreateModal = async () => {
    setFormData({ name: '', email: '', password: '', role: 'student', phone: '', permissions: { users: true, batches: true, payments: false, recordings: true, demo_requests: true, announcements: true, courses: true }, assigned_batches: [] });
    setShowCreateModal(true);
    
    // Fetch batches for assignment in case they are needed
    try {
      const res = await api.get('/admin/batches-for-assignment');
      setAvailableBatchesForPartner(res.data.batches || []);
    } catch (err) {
      console.error('Error fetching batches for assignment:', err);
    }
  };

  const handleDeleteUser = async (userId) => {
    if (!confirm('Are you sure you want to delete this user?')) return;
    try {
      await api.delete(`/admin/users/${userId}`);
      // Remove immediately from local state — no reload needed
      setUsers(prev => prev.filter(u => u.id !== userId));
      toast.success('User deleted successfully!');
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to delete user');
    }
  };

  const handleSuspendTeacher = async (e) => {
    e.preventDefault();
    if (!selectedUser || isSubmitting) return;
    setIsSubmitting(true);

    try {
      await api.post(`/admin/users/${selectedUser.id}/suspend`, suspensionForm);
      toast.success('Teacher suspended successfully!');
      setShowSuspendModal(false);
      setSuspensionForm({ days: '7', reason: '' });
      fetchData();
    } catch (error) {
      console.error('Error suspending teacher:', error);
      toast.error(error.response?.data?.error || 'Failed to suspend teacher');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUnsuspendUser = async (userId) => {
    if (!confirm('Remove suspension from this user?')) return;

    try {
      await api.post(`/admin/users/${userId}/unsuspend`);
      toast.success('User unsuspended successfully!');
      fetchData();
    } catch (error) {
      console.error('Error unsuspending user:', error);
      toast.error('Failed to unsuspend user');
    }
  };

  const handleResetDevice = async (userId) => {
    if (!confirm("Are you sure you want to unlock this student's device restrictions?")) return;
    try {
      await api.post(`/admin/users/${userId}/reset-device`);
      toast.success('Student device lock reset successfully!');
      fetchData();
    } catch (error) {
      console.error('Error resetting device lock:', error);
      toast.error(error.response?.data?.error || 'Failed to reset device lock');
    }
  };


  const handleAssignToBatch = async () => {
    if (!selectedUser || !selectedBatch) {
      toast.error('Please select a batch');
      return;
    }

    try {
      const endpoint = selectedUser.role === 'teacher'
        ? `/batches/${selectedBatch}/teachers`
        : `/batches/${selectedBatch}/students`;

      const payload = selectedUser.role === 'teacher'
        ? { teacher_id: selectedUser.id }
        : { student_id: selectedUser.id };

      await api.post(endpoint, payload);
      toast.success(`${selectedUser.role === 'teacher' ? 'Teacher' : 'Student'} assigned to batch successfully!`);
      setShowBatchAssignModal(false);
      setSelectedBatch('');
      setSelectedUser(null);
      fetchData();
    } catch (error) {
      console.error('Error assigning to batch:', error);
      toast.error(error.response?.data?.error || 'Failed to assign to batch');
    }
  };

  const openBatchAssignModal = async (user) => {
    setSelectedBatch('');
    setShowBatchAssignModal(true);
    setSelectedUser({ ...user, assignedBatchIds: [], loading: true });

    try {
      const endpoint = user.role === 'teacher'
        ? `/batches/teacher/${user.id}/batches`
        : `/batches/student/${user.id}/batches`;
      const response = await api.get(endpoint);
      const assignedBatchIds = response.data.batches.map(b => b.id);

      setSelectedUser({ ...user, assignedBatchIds, loading: false });
    } catch (error) {
      console.error('Error fetching user batches:', error);
      setSelectedUser({ ...user, assignedBatchIds: [], loading: false });
    }
  };

  const openSuspendModal = (user) => {
    setSelectedUser(user);
    setSuspensionForm({ days: '7', reason: '' });
    setShowSuspendModal(true);
  };

  // Teacher Course/Level Assignment
  const openTeacherAssignModal = async (user) => {
    setSelectedUser(user);
    setShowTeacherAssignModal(true);
    setLoadingAssignments(true);
    setAssignmentLanguageId('');
    setSelectedLevelIds([]);
    setAssignFullLanguage(false);

    try {
      const response = await api.get(`/admin/teachers/${user.id}/assignments`);
      setTeacherAssignments(response.data.assignments || []);
    } catch (error) {
      console.error('Error fetching teacher assignments:', error);
      setTeacherAssignments([]);
    } finally {
      setLoadingAssignments(false);
    }
  };

  const handleAddTeacherAssignment = async () => {
    if (!selectedUser || !assignmentLanguageId) {
      toast.error('Please select a language');
      return;
    }

    try {
      // Sync: send the desired level_ids — backend adds missing, removes unchecked
      const res = await api.put(`/admin/teachers/${selectedUser.id}/assignments/sync`, {
        language_id: parseInt(assignmentLanguageId),
        level_ids: selectedLevelIds.map(id => parseInt(id)),
      });

      const { added, removed } = res.data;
      if (added === 0 && removed === 0) {
        toast.success('No changes — assignments already up to date');
      } else {
        const parts = [];
        if (added > 0) parts.push(`${added} level${added > 1 ? 's' : ''} added`);
        if (removed > 0) parts.push(`${removed} level${removed > 1 ? 's' : ''} removed`);
        toast.success(parts.join(', '));
      }

      // Refresh assignments from server response
      setTeacherAssignments(res.data.assignments || []);

      // Reset form
      setAssignmentLanguageId('');
      setSelectedLevelIds([]);
      setAssignFullLanguage(false);
    } catch (error) {
      console.error('Error syncing assignment:', error);
      toast.error(error.response?.data?.error || 'Failed to update assignment');
    }
  };

  const handleRemoveTeacherAssignment = async (assignmentId) => {
    if (!selectedUser) return;

    try {
      await api.delete(`/admin/teachers/${selectedUser.id}/assignments/${assignmentId}`);
      toast.success('Assignment removed successfully!');
      setTeacherAssignments(teacherAssignments.filter(a => a.id !== assignmentId));
    } catch (error) {
      console.error('Error removing assignment:', error);
      toast.error(error.response?.data?.error || 'Failed to remove assignment');
    }
  };

  // Sub-admin permissions — upgrade openPermissionsModal to use read/write structure
  const openPermissionsModal = (user) => {
    setPermissionsUser(user);
    // Migrate legacy boolean permissions to read/write structure
    const raw = user.permissions || {};
    const MODULES = ['users', 'batches', 'payments', 'recordings', 'demo_requests', 'courses'];
    const normalized = {};
    MODULES.forEach(key => {
      const val = raw[key];
      if (val === null || val === undefined || val === false) {
        normalized[key] = { read: false, write: false };
      } else if (val === true) {
        normalized[key] = { read: true, write: true };
      } else if (typeof val === 'object') {
        normalized[key] = { read: val.read !== false, write: val.write !== false };
      } else {
        normalized[key] = { read: true, write: true };
      }
    });
    // Announcements is Access / No Access (single toggle).
    // Backward compatible: boolean true, or object with either read/write true => access.
    const aVal = raw.announcements;
    const announcementsAccess =
      aVal === true ||
      (typeof aVal === 'object' && (aVal?.read === true || aVal?.write === true));
    normalized.announcements = announcementsAccess;
    setEditPermissions(normalized);
    setShowPermissionsModal(true);
  };

  const handleSavePermissions = async () => {
    if (!permissionsUser) return;
    try {
      await api.put(`/admin/users/${permissionsUser.id}`, { permissions: editPermissions });
      toast.success('Permissions updated!');
      setShowPermissionsModal(false);
      setPermissionsUser(null);
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update permissions');
    }
  };

  // Get levels for selected language
  const selectedLanguageLevels = availableLanguages.find(l => l.language_id === parseInt(assignmentLanguageId))?.levels || [];

  const { canWrite } = usePermissions();

  if (loading) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto">
          <SkeletonListPage rows={8} />
        </div>
      </DashboardLayout>
    );
  }

  const filteredUsers = users.filter(user => {
    if (filters.role && user.role !== filters.role) return false;
    if (filters.status === 'suspended' && !user.is_suspended) return false;
    if (filters.status === 'active' && user.is_suspended) return false;

    if (filters.search) {
      const q = filters.search.toLowerCase();
      if (!user.name?.toLowerCase().includes(q) && !user.email?.toLowerCase().includes(q)) return false;
    }

    if (filters.batch) {
      const batchId = parseInt(filters.batch);
      const studentIds = user.student_batch_ids || [];
      const teacherIds = user.teacher_batch_ids || [];
      const allIds = [...studentIds, ...teacherIds];
      if (!allIds.includes(batchId)) return false;
    }

    if (filters.language) {
      const normalizedFilterLang = filters.language.toLowerCase();
      const langBatchIds = batches
        .filter(b => b.language?.trim().toLowerCase() === normalizedFilterLang)
        .map(b => b.id);
      if (langBatchIds.length === 0) return false;
      const studentIds = user.student_batch_ids || [];
      const teacherIds = user.teacher_batch_ids || [];
      const allIds = [...studentIds, ...teacherIds];
      if (!allIds.some(id => langBatchIds.includes(id))) return false;
    }

    return true;
  // Sort alphabetically by name
  }).sort((a, b) => (a.name || '').localeCompare(b.name || ''));

  // Build language list from batches (not courses) — deduped and normalized
  const normalizeLanguage = (lang) => {
    if (!lang) return null;
    const trimmed = lang.trim();
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  };
  
  const userLanguages = [...new Set(
    batches
      .map(b => normalizeLanguage(b.language))
      .filter(Boolean)
  )].sort();

  // Cascading filters: when language is selected, batch dropdown only shows batches for that language
  const filteredBatchesForDropdown = batches.filter(b => {
    if (filters.language) {
       const batchLang = normalizeLanguage(b.language);
       if (batchLang !== filters.language) return false;
    }
    return true;
  });

  const stats = {
    totalUsers: filteredUsers.length,
    students: filteredUsers.filter(u => u.role === 'student').length,
    teachers: filteredUsers.filter(u => u.role === 'teacher').length,
    admins: filteredUsers.filter(u => u.role === 'admin').length,
    suspended: filteredUsers.filter(u => u.is_suspended).length,
    demoTaken: demoCount,
  };

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <div className="mb-6 sm:mb-8">
          <h1 className="text-2xl sm:text-3xl font-black mb-2">User Management</h1>
          <p className="text-sm sm:text-base text-on-surface-variant">Manage all users in the system</p>
        </div>

        {/* Main Layout: Left = Filters + Users, Right = System Overview + Quick Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-8">
          {/* Left Section - Filters + Users */}
          <div className="lg:col-span-8 space-y-6">
            {/* Filters */}
            <Card className="p-4 sm:p-5">
              {/* Row 1 — Role pill buttons */}
              <div className="mb-4">
                <p className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant mb-2">Filter by Role</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { value: 'student',   label: 'Students' },
                    { value: 'teacher',   label: 'Teachers' },
                    { value: 'admin',     label: 'Admins' },
                    { value: 'sub_admin', label: 'Managers' },
                    { value: 'channel_partner', label: 'Partners' },
                  ].map(({ value, label }) => (
                    <button
                      key={value}
                      onClick={() => setFilters({ ...filters, role: filters.role === value ? '' : value })}
                      className={`px-4 py-2 rounded-full text-xs font-bold uppercase tracking-widest transition-all ${
                        filters.role === value
                          ? 'bg-gray-800 text-white shadow-sm'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Divider */}
              <div className="border-t border-gray-100 mb-4" />

              {/* Row 2 — Dropdowns + Search */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-widest text-on-surface-variant mb-1.5">Status</label>
                  <select
                    value={filters.status}
                    onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-200 bg-gray-50 text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-300"
                  >
                    <option value="">All Status</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-widest text-on-surface-variant mb-1.5">Language</label>
                  <select
                    value={filters.language}
                    onChange={(e) => setFilters({ ...filters, language: e.target.value, batch: '' })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-200 bg-gray-50 text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-300"
                  >
                    <option value="">All Languages</option>
                    {userLanguages.map(lang => (
                      <option key={lang} value={lang}>{lang}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-widest text-on-surface-variant mb-1.5">Batch</label>
                  <select
                    value={filters.batch}
                    onChange={(e) => setFilters({ ...filters, batch: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-200 bg-gray-50 text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-300"
                  >
                    <option value="">All Batches</option>
                    {filteredBatchesForDropdown.length > 0 && (
                      <optgroup label="Regular Batches">
                        {filteredBatchesForDropdown.map(batch => (
                          <option key={batch.id} value={batch.id}>
                            {batch.name} ({batch.language} {batch.level})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>

              {/* Search box */}
              <div className="mt-3">
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔍</span>
                  <input
                    type="text"
                    value={filters.search}
                    onChange={e => setFilters({ ...filters, search: e.target.value })}
                    placeholder="Search by name or email…"
                    className="w-full pl-9 pr-4 py-2 text-sm rounded-lg border border-gray-200 bg-gray-50 text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-300"
                  />
                  {filters.search && (
                    <button onClick={() => setFilters({ ...filters, search: '' })}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
                  )}
                </div>
              </div>

              {/* Active filter summary + clear */}
              {(filters.role || filters.status || filters.language || filters.batch || filters.search) && (
                <div className="mt-3 flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-on-surface-variant">
                    Showing {filteredUsers.length} user{filteredUsers.length !== 1 ? 's' : ''} · sorted A–Z
                  </span>
                  <button
                    onClick={() => setFilters({ role: 'admin', language: '', level: '', batch: '', status: '', search: '' })}
                    className="text-xs text-red-500 hover:text-red-700 font-bold underline"
                  >
                    Clear filters
                  </button>
                </div>
              )}
            </Card>

            {/* Users List */}
            <Card className="p-3 sm:p-6">
              <div className="space-y-3 sm:space-y-4">
                {filteredUsers.map((user) => (
                  <div key={user.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between p-3 sm:p-4 rounded-lg bg-surface-container hover:bg-surface-container-high transition-all gap-3">
                    <div className="flex items-center gap-3 sm:gap-4">
                      <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gray-800 flex items-center justify-center text-white font-bold text-sm sm:text-base flex-shrink-0">
                        {user.name?.split(' ').map(n => n[0]).join('') || '?'}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="font-bold text-sm sm:text-base truncate">{user.name}</h4>
                        <p className="text-xs sm:text-sm text-on-surface-variant truncate">{user.email}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={user.role === 'admin' ? 'primary' : user.role === 'teacher' ? 'secondary' : 'default'} className="text-xs">
                        {user.role === 'sub_admin' ? 'Manager' : user.role === 'channel_partner' ? 'Partner' : user.role}
                      </Badge>
                      {user.role === 'student' && user.locked_device_id && (
                        <Badge variant="warning" className="text-xs">
                          🔒 {user.device_name || 'Registered Device'}
                        </Badge>
                      )}
                      {user.is_suspended && (
                        <Badge variant="error" className="bg-red-100 text-red-700 text-xs">
                          Suspended
                        </Badge>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => setProfileUserId(user.id)} className="text-xs">
                        View Profile
                      </Button>
                      {user.role === 'student' && user.locked_device_id && canWrite('users') && (
                        <Button 
                          size="sm" 
                          variant="outline" 
                          onClick={() => handleResetDevice(user.id)} 
                          className="text-xs !bg-red-50 hover:!bg-red-100 !text-red-600 !border-red-200"
                        >
                          Unlock Device
                        </Button>
                      )}


                      {user.role === 'teacher' && canWrite('users') && (
                        <Button size="sm" onClick={() => openTeacherAssignModal(user)} className="text-xs">
                          Assign Course
                        </Button>
                      )}
                      {user.role === 'sub_admin' && canWrite('users') && (
                        <Button size="sm" variant="secondary" onClick={() => openPermissionsModal(user)} className="text-xs">
                          🔐 Permissions
                        </Button>
                      )}
                      {user.role === 'channel_partner' && currentUser?.role === 'admin' && (
                        <Button size="sm" onClick={() => openPartnerBatchModal(user)} className="text-xs">
                          📦 Assign Batches
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* Right Section - System Overview + Quick Actions */}
          <div className="lg:col-span-4 space-y-6">
            {/* System Overview - Tabular */}
            <Card className="p-6">
              <h3 className="text-lg font-bold mb-4">User Overview</h3>
              <div className="space-y-0">
                {[
                  { label: 'Total Users', value: stats.totalUsers },
                  { label: 'Students', value: stats.students },
                  { label: 'Teachers', value: stats.teachers },
                  { label: 'Admins', value: stats.admins },
                  { label: 'Suspended', value: stats.suspended },
                  { label: 'Demo Taken', value: stats.demoTaken },
                ].map((row, idx) => (
                  <div key={idx} className={`flex justify-between items-center py-3 ${idx > 0 ? 'border-t border-gray-100' : ''}`}>
                    <span className="text-sm text-on-surface-variant">{row.label}</span>
                    <span className="text-sm font-bold">{row.value}</span>
                  </div>
                ))}
              </div>
            </Card>

            {/* Quick Actions */}
            <Card className="p-6">
              <h3 className="text-lg font-bold mb-4">Quick Actions</h3>
              <div className="space-y-2">
                {canWrite('users') && (
                  <Button className="w-full" size="sm" onClick={openCreateModal}>
                    Add User
                  </Button>
                )}
                <Button className="w-full" size="sm" variant="secondary" onClick={() => navigate('/admin/batches')}>
                  Manage Batches
                </Button>
              </div>
            </Card>
          </div>
        </div>

        {/* Edit User Modal */}
        {showEditModal && (
          <div
            className="fixed inset-0 backdrop-blur-sm bg-white/60 z-50 flex items-center justify-center p-4"
            onClick={() => setShowEditModal(false)}
          >
            <Card
              className="max-w-2xl w-full max-h-[90vh] overflow-y-auto p-4 sm:p-8 bg-white"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-2xl font-black mb-6">Edit User: {editFormData.name}</h2>
              <form onSubmit={handleEditUser} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-2">Phone Number</label>
                  <input
                    type="tel"
                    value={editFormData.phone}
                    onChange={(e) => setEditFormData({...editFormData, phone: e.target.value})}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    placeholder="+91 98765 43210"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">New Password <span className="text-xs font-normal text-on-surface-variant">(leave blank to keep current)</span></label>
                  <div className="relative">
                    <input
                      type={showAdminPwd ? 'text' : 'password'}
                      value={editFormData.password}
                      onChange={(e) => setEditFormData({...editFormData, password: e.target.value})}
                      className="w-full px-4 py-3 pr-12 rounded-lg border border-outline-variant bg-surface-container-lowest"
                      placeholder="New password"
                    />
                    <button type="button" tabIndex={-1} onClick={() => setShowAdminPwd(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                      {showAdminPwd ? <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 4.411m0 0L21 21" /></svg> : <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>}
                    </button>
                  </div>
                </div>

                {editFormData.role === 'channel_partner' && (
                  <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
                    <p className="text-sm font-bold mb-3 text-blue-900">Assigned Batches</p>
                    <p className="text-xs text-blue-700 mb-3">Update which batches this channel partner can access.</p>
                    
                    <div className="mb-3">
                      <input 
                        type="text"
                        placeholder="Search batches..."
                        className="w-full px-3 py-2 text-xs rounded border border-blue-100 bg-white"
                        onChange={(e) => {
                          const q = e.target.value.toLowerCase();
                          const items = document.querySelectorAll('.edit-batch-assignment-item');
                          items.forEach(item => {
                            const name = item.getAttribute('data-name').toLowerCase();
                            item.style.display = name.includes(q) ? 'flex' : 'none';
                          });
                        }}
                      />
                    </div>

                    <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                      {availableBatchesForPartner.map(batch => (
                        <label 
                          key={batch.id} 
                          data-name={batch.name}
                          className="edit-batch-assignment-item flex items-center gap-2 cursor-pointer p-2 rounded hover:bg-white transition-colors"
                        >
                          <input
                            type="checkbox"
                            checked={editFormData.assigned_batches.includes(batch.id)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setEditFormData(prev => ({
                                ...prev,
                                assigned_batches: checked 
                                  ? [...prev.assigned_batches, batch.id]
                                  : prev.assigned_batches.filter(id => id !== batch.id)
                              }));
                            }}
                            className="w-4 h-4 accent-blue-600"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">{batch.name}</p>
                            <p className="text-[10px] text-on-surface-variant truncate">
                              {batch.language} {batch.level}
                            </p>
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:justify-end gap-3 mt-6 pt-4 border-t border-gray-100">
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full sm:w-auto"
                    onClick={() => setShowEditModal(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" className="w-full sm:w-auto" disabled={isSubmitting}>
                    {isSubmitting ? 'Saving...' : 'Save Changes'}
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Create User Modal */}
        {showCreateModal && (() => {
          const createModalWidthClass = (formData.role === 'sub_admin' || formData.role === 'channel_partner') ? 'max-w-4xl' : 'max-w-md';
          const isTwoColumn = formData.role === 'sub_admin' || formData.role === 'channel_partner';
          return (
            <div
              className="fixed inset-0 backdrop-blur-sm bg-white/60 z-50 flex items-center justify-center p-4"
              onClick={() => setShowCreateModal(false)}
            >
              <Card
                className={`${createModalWidthClass} w-full mx-4 max-h-[90vh] overflow-y-auto p-4 sm:p-8 bg-white`}
                onClick={(e) => e.stopPropagation()}
              >
                <h2 className="text-2xl font-black mb-6">Add New User</h2>
                <form onSubmit={handleCreateUser}>
                  <div className={isTwoColumn ? "lg:grid lg:grid-cols-2 lg:gap-x-8" : "space-y-4"}>
                    {/* Left column — basic fields */}
                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-bold mb-2">Name</label>
                        <input
                          type="text"
                          required
                          value={formData.name}
                          onChange={(e) => setFormData({...formData, name: e.target.value})}
                          className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                          placeholder="Full name"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-bold mb-2">Email</label>
                        <input
                          type="email"
                          required
                          value={formData.email}
                          onChange={(e) => setFormData({...formData, email: e.target.value})}
                          className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                          placeholder="email@example.com"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-bold mb-2">Phone Number <span className="text-xs font-normal text-on-surface-variant">(optional)</span></label>
                        <input
                          type="tel"
                          value={formData.phone}
                          onChange={(e) => setFormData({...formData, phone: e.target.value})}
                          className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                          placeholder="+91 98765 43210"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-bold mb-2">Password</label>
                        <div className="relative">
                          <input
                            type={showAdminPwd ? 'text' : 'password'}
                            required
                            value={formData.password}
                            onChange={(e) => setFormData({...formData, password: e.target.value})}
                            className="w-full px-4 py-3 pr-12 rounded-lg border border-outline-variant bg-surface-container-lowest"
                            placeholder="Password"
                          />
                          <button type="button" tabIndex={-1} onClick={() => setShowAdminPwd(v => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                            {showAdminPwd ? <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 4.411m0 0L21 21" /></svg> : <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-bold mb-2">Role</label>
                        <select
                          value={formData.role}
                          onChange={(e) => setFormData({...formData, role: e.target.value})}
                          className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                        >
                          <option value="student">Student</option>
                          <option value="teacher">Teacher</option>
                          {currentUser?.role === 'admin' && (
                            <>
                              <option value="sub_admin">Manager</option>
                              <option value="channel_partner">Channel Partner</option>
                            </>
                          )}
                        </select>
                        <p className="text-xs text-on-surface-variant mt-1">
                          Note: Admin accounts cannot be created from this interface. Managers and Channel Partners have limited access.
                        </p>
                      </div>
                    </div>

                    {/* Right column — role-specific options */}
                    {isTwoColumn && (
                      <div className="mt-4 lg:mt-0 space-y-4">
                        {formData.role === 'sub_admin' && (
                          <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg">
                            <p className="text-sm font-bold mb-3 text-amber-900">Manager Permissions</p>
                            <p className="text-xs text-amber-700 mb-3">Select which sections this manager can access. Unchecked sections will be hidden.</p>
                            <div className="grid grid-cols-2 gap-3">
                              {[
                                { key: 'users', label: 'User Management' },
                                { key: 'batches', label: 'Batch Management' },
                                { key: 'courses', label: 'Course Management' },
                                { key: 'payments', label: 'Payments & Revenue' },
                                { key: 'recordings', label: 'Class Recordings' },
                                { key: 'demo_requests', label: 'Demo Requests' },
                                { key: 'announcements', label: 'Announcements' },
                              ].map(perm => (
                                <label key={perm.key} className="flex items-center gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={formData.permissions[perm.key] || false}
                                    onChange={(e) => setFormData({
                                      ...formData,
                                      permissions: { ...formData.permissions, [perm.key]: e.target.checked }
                                    })}
                                    className="w-4 h-4 accent-primary"
                                  />
                                  <span className="text-sm">{perm.label}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        )}

                        {formData.role === 'channel_partner' && (
                          <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
                            <p className="text-sm font-bold mb-3 text-blue-900">Assign Batches</p>
                            <p className="text-xs text-blue-700 mb-3">Select the batches this channel partner can access during account creation.</p>
                            
                            <div className="mb-3">
                              <input
                                type="text"
                                placeholder="Search available batches..."
                                className="w-full px-3 py-2 text-xs rounded border border-blue-100 bg-white"
                                onChange={(e) => {
                                  const q = e.target.value.toLowerCase();
                                  const items = document.querySelectorAll('.create-partner-batch-item');
                                  items.forEach(item => {
                                    const name = item.getAttribute('data-name').toLowerCase();
                                    item.style.display = name.includes(q) ? 'flex' : 'none';
                                  });
                                }}
                              />
                            </div>

                            <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                              {availableBatchesForPartner.length === 0 ? (
                                <p className="text-xs text-on-surface-variant py-2">No active batches available.</p>
                              ) : (
                                availableBatchesForPartner.map(batch => (
                                  <label
                                    key={batch.id}
                                    data-name={batch.name}
                                    className="create-partner-batch-item flex items-center gap-2 cursor-pointer p-2 rounded hover:bg-white transition-colors"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={formData.assigned_batches.includes(batch.id)}
                                      onChange={(e) => {
                                        const checked = e.target.checked;
                                        setFormData(prev => ({
                                          ...prev,
                                          assigned_batches: checked
                                            ? [...prev.assigned_batches, batch.id]
                                            : prev.assigned_batches.filter(id => id !== batch.id)
                                        }));
                                      }}
                                      className="w-4 h-4 accent-blue-600"
                                    />
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold truncate">{batch.name}</p>
                                      <p className="text-[10px] text-on-surface-variant truncate">
                                        {batch.course_title} · {batch.language} {batch.level}
                                      </p>
                                    </div>
                                  </label>
                                ))
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:justify-end gap-3 mt-6 pt-4 border-t border-gray-100">
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full sm:w-auto"
                      onClick={() => setShowCreateModal(false)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" className="w-full sm:w-auto" disabled={isSubmitting}>
                      {isSubmitting ? 'Adding...' : 'Add User'}
                    </Button>
                  </div>
                </form>
              </Card>
            </div>
          );
        })()}

        {/* Suspend Teacher Modal */}
        {showSuspendModal && selectedUser && (
          <div
            className="fixed inset-0 backdrop-blur-sm bg-white/60 z-50 flex items-center justify-center p-4"
            onClick={() => setShowSuspendModal(false)}
          >
            <Card
              className="max-w-2xl w-full max-h-[90vh] overflow-y-auto p-4 sm:p-8 bg-white"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-2xl font-black mb-6">Suspend Teacher</h2>
              <div className="mb-6 p-4 bg-amber-50 rounded-lg border border-amber-200">
                <p className="text-sm text-amber-800 mb-2">
                  Warning: Suspending a teacher will temporarily restrict their access to the platform.
                </p>
                <p className="font-bold">{selectedUser.name}</p>
                <p className="text-sm text-on-surface-variant">{selectedUser.email}</p>
              </div>

              <form onSubmit={handleSuspendTeacher} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-2">Suspension Duration (Days)</label>
                  <select
                    value={suspensionForm.days}
                    onChange={(e) => setSuspensionForm({...suspensionForm, days: e.target.value})}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                  >
                    <option value="1">1 Day</option>
                    <option value="3">3 Days</option>
                    <option value="7">7 Days</option>
                    <option value="14">14 Days</option>
                    <option value="30">30 Days</option>
                    <option value="90">90 Days</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">Reason for Suspension</label>
                  <textarea
                    required
                    rows="4"
                    value={suspensionForm.reason}
                    onChange={(e) => setSuspensionForm({...suspensionForm, reason: e.target.value})}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    placeholder="Explain why this teacher is being suspended..."
                  />
                </div>
                <div className="flex flex-col sm:flex-row gap-4">
                  <Button type="submit" className="flex-1 bg-amber-600 hover:bg-amber-700" disabled={isSubmitting}>
                    {isSubmitting ? 'Suspending...' : 'Suspend Teacher'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="flex-1"
                    onClick={() => setShowSuspendModal(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Batch Assignment Modal */}
        {showBatchAssignModal && selectedUser && (
          <div
            className="fixed inset-0 backdrop-blur-sm bg-white/60 z-50 flex items-center justify-center p-4"
            onClick={() => setShowBatchAssignModal(false)}
          >
            <Card
              className="max-w-2xl w-full max-h-[90vh] overflow-y-auto p-4 sm:p-8 bg-white"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-xl sm:text-2xl font-black mb-4 sm:mb-6">Assign to Batch</h2>
              <div className="mb-4 sm:mb-6 p-3 sm:p-4 bg-blue-50 rounded-lg border border-blue-200">
                <p className="font-bold text-sm sm:text-base truncate">{selectedUser.name}</p>
                <p className="text-xs sm:text-sm text-on-surface-variant truncate">{selectedUser.email}</p>
                <Badge variant="default" className="mt-2 text-xs">{selectedUser.role}</Badge>
              </div>

              <div className="mb-4 sm:mb-6">
                <label className="block text-xs sm:text-sm font-bold mb-2">Select Batch</label>
                {selectedUser.loading ? (
                  <div className="text-center py-4 text-sm text-on-surface-variant">
                    Loading available batches...
                  </div>
                ) : (
                  <>
                    <select
                      value={selectedBatch}
                      onChange={(e) => setSelectedBatch(e.target.value)}
                      className="w-full px-3 sm:px-4 py-2 sm:py-3 text-sm rounded-lg border border-outline-variant bg-surface-container-lowest"
                      disabled={selectedUser.loading}
                    >
                      <option value="">Choose a batch...</option>
                      {batches
                        .filter(batch => !selectedUser.assignedBatchIds?.includes(batch.id))
                        .map(batch => (
                          <option key={batch.id} value={batch.id}>
                            {batch.name} - {batch.language} {batch.level}
                          </option>
                        ))}
                    </select>
                    {selectedUser.assignedBatchIds?.length > 0 && (
                      <p className="text-xs text-green-600 mt-2">
                        Already assigned to {selectedUser.assignedBatchIds.length} batch{selectedUser.assignedBatchIds.length !== 1 ? 'es' : ''}
                      </p>
                    )}
                    {batches.filter(batch => !selectedUser.assignedBatchIds?.includes(batch.id)).length === 0 && (
                      <p className="text-xs text-on-surface-variant mt-2">
                        {batches.length === 0
                          ? 'No batches available. Create a batch first.'
                          : 'Already assigned to all available batches.'}
                      </p>
                    )}
                  </>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
                <Button
                  className="flex-1 text-sm"
                  onClick={handleAssignToBatch}
                  disabled={!selectedBatch}
                >
                  Assign to Batch
                </Button>
                <Button
                  variant="secondary"
                  className="flex-1 text-sm"
                  onClick={() => setShowBatchAssignModal(false)}
                >
                  Cancel
                </Button>
              </div>
            </Card>
          </div>
        )}

        {/* Teacher Course/Level Assignment Modal */}
        {showTeacherAssignModal && selectedUser && (
          <div
            className="fixed inset-0 backdrop-blur-sm bg-white/60 z-50 flex items-center justify-center p-4"
            onClick={() => setShowTeacherAssignModal(false)}
          >
            <Card
              className="max-w-lg w-full p-6 bg-white max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-xl font-black mb-2">Assign Teacher to Courses</h2>
              <p className="text-sm text-on-surface-variant mb-6">
                Teacher: <span className="font-bold">{selectedUser?.name}</span>
              </p>

              {/* Current Assignments — read-only badges, no remove buttons */}
              <div className="mb-6">
                <h3 className="text-sm font-bold mb-3">Current Assignments</h3>
                {loadingAssignments ? (
                  <div className="text-center py-4 text-sm text-on-surface-variant">Loading...</div>
                ) : teacherAssignments.length === 0 ? (
                  <p className="text-xs text-on-surface-variant py-2">No assignments yet</p>
                ) : (
                  <div className="space-y-2">
                    {Object.values(
                      teacherAssignments.reduce((acc, a) => {
                        const key = a.language_id;
                        if (!acc[key]) acc[key] = { ...a, levels: [] };
                        if (a.level) acc[key].levels.push({ id: a.id, level: a.level, level_id: a.level_id });
                        else acc[key].isFullAccess = true;
                        return acc;
                      }, {})
                    ).map((group) => (
                      <div key={group.language_id} className="flex items-center gap-3 p-3 bg-surface-container rounded-lg">
                        <span className="text-xl">{group.language_icon || '🌍'}</span>
                        <div>
                          <p className="text-sm font-bold">{group.language_name}</p>
                          {group.isFullAccess ? (
                            <p className="text-xs text-primary font-medium">Full Language Access (All Levels)</p>
                          ) : (
                            <div className="flex flex-wrap gap-1 mt-0.5">
                              {group.levels.map(lv => (
                                <span key={lv.id} className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded-full font-bold">
                                  {lv.level}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add / Update Assignment */}
              <div className="border-t border-gray-200 pt-6">
                <h3 className="text-sm font-bold mb-3">Add New Assignment</h3>

                <div className="space-y-4">
                  {/* Language selector */}
                  <div>
                    <label className="block text-xs font-bold mb-2">Select Language</label>
                    <select
                      value={assignmentLanguageId}
                      onChange={(e) => {
                        const newLangId = e.target.value;
                        setAssignmentLanguageId(newLangId);
                        setAssignFullLanguage(false);

                        // Pre-populate checkboxes with already-assigned level IDs for this language
                        if (newLangId) {
                          const langId = parseInt(newLangId);
                          const alreadyAssigned = teacherAssignments
                            .filter(a => a.language_id === langId && a.level_id)
                            .map(a => String(a.level_id));
                          setSelectedLevelIds(alreadyAssigned);
                        } else {
                          setSelectedLevelIds([]);
                        }
                      }}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-outline-variant bg-surface-container-lowest"
                    >
                      <option value="">Choose a language...</option>
                      {availableLanguages.map((lang) => (
                        <option key={lang.language_id} value={lang.language_id}>
                          {lang.language_icon} {lang.language_name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Level checkboxes — shown whenever a language is selected */}
                  {assignmentLanguageId && (() => {
                    const levels = selectedLanguageLevels;
                    const allSelected = levels.length > 0 && selectedLevelIds.length === levels.length;

                    return (
                      <div>
                        <label className="text-xs font-bold block mb-2">Select Levels</label>
                        {levels.length === 0 ? (
                          <p className="text-xs text-on-surface-variant py-2">No levels available for this language.</p>
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            {/* Select All */}
                            <label className="col-span-2 flex items-center gap-2 p-2 rounded-lg bg-gray-50 border border-gray-200 cursor-pointer hover:bg-gray-100 transition-colors">
                              <input
                                type="checkbox"
                                checked={allSelected}
                                onChange={(e) =>
                                  setSelectedLevelIds(e.target.checked ? levels.map(lv => String(lv.id)) : [])
                                }
                                className="w-4 h-4 accent-primary"
                              />
                              <span className="text-xs font-bold">Select All</span>
                              {allSelected && (
                                <span className="ml-auto text-[10px] text-primary font-bold">→ All levels selected</span>
                              )}
                            </label>

                            {/* Individual level checkboxes */}
                            {levels.map((lv) => {
                              const checked = selectedLevelIds.includes(String(lv.id));
                              return (
                                <label
                                  key={lv.id}
                                  className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-all ${
                                    checked
                                      ? 'bg-primary/10 border-primary/40 text-primary'
                                      : 'bg-white border-gray-200 hover:bg-gray-50'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setSelectedLevelIds(prev =>
                                        e.target.checked
                                          ? [...prev, String(lv.id)]
                                          : prev.filter(id => id !== String(lv.id))
                                      )
                                    }
                                    className="w-4 h-4 accent-primary"
                                  />
                                  <div>
                                    <p className="text-xs font-bold">{lv.level}</p>
                                    {lv.duration && <p className="text-[10px] text-on-surface-variant">{lv.duration}</p>}
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        )}
                        {selectedLevelIds.length === 0 && levels.length > 0 && (
                          <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-2">
                            ⚠ No levels selected — saving will remove all access for this language.
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Submit button — always enabled when a language is selected */}
                <div className="flex gap-3 mt-5">
                  <Button
                    onClick={handleAddTeacherAssignment}
                    disabled={!assignmentLanguageId}
                  >
                    {!assignmentLanguageId
                      ? 'Save Changes'
                      : selectedLevelIds.length === 0
                        ? 'Remove All Access'
                        : selectedLevelIds.length === 1
                          ? 'Save 1 Level'
                          : `Save ${selectedLevelIds.length} Levels`}
                  </Button>
                  <Button variant="secondary" onClick={() => setShowTeacherAssignModal(false)}>
                    Close
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        )}

        {/* Student Profile Modal */}
        {profileUserId && (
          <StudentProfileModal
            userId={profileUserId}
            onClose={() => setProfileUserId(null)}
          />
        )}

        {/* Sub-Admin Permissions Modal */}
        {showPermissionsModal && permissionsUser && (
          <div className="fixed inset-0 backdrop-blur-sm bg-black/50 z-50 flex items-center justify-center p-4"
            onClick={() => setShowPermissionsModal(false)}>
            <Card className="max-w-lg w-full p-6 bg-white max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <h2 className="text-xl font-black mb-1">🔐 Manager Permissions</h2>
              <p className="text-sm text-on-surface-variant mb-4">{permissionsUser.name} — {permissionsUser.email}</p>
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg mb-5 text-xs text-blue-800">
                <strong>Read</strong> — can view data in this module.<br/>
                <strong>Write</strong> — can create, edit, delete, and take actions. Requires Read to be enabled.
              </div>
              <div className="space-y-2 mb-6">
                {[
                  { key: 'users',         label: 'User Management',    desc: 'Manage students, teachers, managers' },
                  { key: 'batches',       label: 'Batch Management',   desc: 'Create and manage batches' },
                  { key: 'courses',       label: 'Course Management',  desc: 'Manage courses, languages and levels' },
                  { key: 'payments',      label: 'Payments & Revenue', desc: 'View and record payments' },
                  { key: 'recordings',    label: 'Class Recordings',   desc: 'Access and manage recordings' },
                  { key: 'demo_requests', label: 'Demo Requests',      desc: 'Handle demo requests and approvals' },
                ].map(perm => {
                  const val = editPermissions[perm.key] || { read: false, write: false };
                  return (
                    <div key={perm.key} className="p-3 rounded-lg bg-surface-container">
                      <div className="flex items-start justify-between mb-2">
                        <div>
                          <p className="text-sm font-bold">{perm.label}</p>
                          <p className="text-xs text-on-surface-variant">{perm.desc}</p>
                        </div>
                      </div>
                      <div className="flex gap-4">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={val.read || false}
                            onChange={e => {
                              const newRead = e.target.checked;
                              setEditPermissions(p => ({
                                ...p,
                                [perm.key]: { read: newRead, write: newRead ? (p[perm.key]?.write || false) : false }
                              }));
                            }}
                            className="w-4 h-4 accent-blue-600" />
                          <span className="text-xs font-bold text-blue-700">Read</span>
                        </label>
                        <label className={`flex items-center gap-2 ${!val.read ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}>
                          <input type="checkbox" checked={val.write || false}
                            disabled={!val.read}
                            onChange={e => setEditPermissions(p => ({
                              ...p,
                              [perm.key]: { ...p[perm.key], write: e.target.checked }
                            }))}
                            className="w-4 h-4 accent-green-600" />
                          <span className="text-xs font-bold text-green-700">Write</span>
                        </label>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ml-auto ${
                          val.read && val.write ? 'bg-green-100 text-green-700' :
                          val.read ? 'bg-blue-100 text-blue-700' :
                          'bg-gray-100 text-gray-500'
                        }`}>
                          {val.read && val.write ? 'Full Access' : val.read ? 'Read Only' : 'Hidden'}
                        </span>
                      </div>
                    </div>
                  );
                })}

                {/* Announcements — single access toggle */}
                {(() => {
                  const val = editPermissions['announcements'];
                  const hasAccess = val === true;
                  return (
                    <div className="p-3 rounded-lg bg-surface-container">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-bold">Announcements</p>
                          <p className="text-xs text-on-surface-variant">Post announcements to students</p>
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={!!hasAccess}
                            onChange={e => setEditPermissions(p => ({
                              ...p,
                              announcements: e.target.checked
                            }))}
                            className="w-4 h-4 accent-primary" />
                          <span className={`text-xs font-bold ${hasAccess ? 'text-green-700' : 'text-gray-500'}`}>
                            {hasAccess ? 'Access' : 'No Access'}
                          </span>
                        </label>
                      </div>
                    </div>
                  );
                })()}
              </div>
              <div className="flex gap-3">
                <Button className="flex-1" onClick={handleSavePermissions}>Save Permissions</Button>
                <Button variant="secondary" className="flex-1" onClick={() => setShowPermissionsModal(false)}>Cancel</Button>
              </div>
            </Card>
          </div>
        )}

        {/* Channel Partner Batch Assignment Modal */}
        {showPartnerBatchModal && selectedPartner && (
          <div
            className="fixed inset-0 backdrop-blur-sm bg-white/60 z-50 flex items-center justify-center p-4"
            onClick={() => setShowPartnerBatchModal(false)}
          >
            <Card
              className="max-w-2xl w-full p-8 bg-white max-h-[90vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-2xl font-black mb-2">Assign Batches to Partner</h2>
              <p className="text-sm text-on-surface-variant mb-4">
                Partner: <span className="font-bold">{selectedPartner.name}</span> ({selectedPartner.email})
              </p>

              {/* Search input */}
              <div className="mb-4">
                <input
                  type="text"
                  placeholder="Search available batches..."
                  value={partnerBatchSearch}
                  onChange={(e) => setPartnerBatchSearch(e.target.value)}
                  className="w-full px-4 py-2 text-sm rounded-lg border border-outline-variant bg-surface-container-lowest focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>

              <div className="flex-1 overflow-y-auto mb-6 pr-2">
                <div className="space-y-3">
                  {availableBatchesForPartner.length === 0 ? (
                    <div className="text-center py-8 text-on-surface-variant border-2 border-dashed border-gray-200 rounded-xl">
                      No active batches available for assignment.
                    </div>
                  ) : (() => {
                    const filtered = availableBatchesForPartner.filter(batch => {
                      if (!partnerBatchSearch) return true;
                      const q = partnerBatchSearch.toLowerCase();
                      return (batch.name || '').toLowerCase().includes(q) || 
                             (batch.course_title || '').toLowerCase().includes(q) || 
                             (batch.language || '').toLowerCase().includes(q) || 
                             (batch.level || '').toLowerCase().includes(q);
                    });

                    if (filtered.length === 0) {
                      return (
                        <div className="text-center py-8 text-on-surface-variant border-2 border-dashed border-gray-200 rounded-xl">
                          No matching batches found.
                        </div>
                      );
                    }

                    return filtered.map(batch => (
                      <label
                        key={batch.id}
                        className={`flex items-center justify-between p-4 rounded-xl border-2 cursor-pointer transition-all ${
                          partnerBatches.includes(batch.id)
                            ? 'border-primary bg-primary/5 shadow-sm'
                            : 'border-gray-100 bg-gray-50 hover:border-gray-300'
                        }`}
                      >
                        <div className="flex items-center gap-4">
                          <input
                            type="checkbox"
                            checked={partnerBatches.includes(batch.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setPartnerBatches([...partnerBatches, batch.id]);
                              } else {
                                setPartnerBatches(partnerBatches.filter(id => id !== batch.id));
                              }
                            }}
                            className="w-5 h-5 accent-primary"
                          />
                          <div>
                            <p className="font-bold text-sm">{batch.name}</p>
                            <p className="text-xs text-on-surface-variant">
                              {batch.course_title} · {batch.language} {batch.level}
                            </p>
                          </div>
                        </div>
                        {batch.is_demo_batch && (
                          <Badge variant="secondary" className="text-[10px]">Demo Batch</Badge>
                        )}
                      </label>
                    ));
                  })()}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:justify-end gap-3 mt-6 pt-4 border-t border-gray-100">
                <Button
                  variant="secondary"
                  className="w-full sm:w-auto"
                  onClick={() => setShowPartnerBatchModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  className="w-full sm:w-auto"
                  onClick={handleSyncPartnerBatches}
                  disabled={isSyncing}
                >
                  {isSyncing ? 'Syncing...' : 'Update Assignments'}
                </Button>
              </div>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}