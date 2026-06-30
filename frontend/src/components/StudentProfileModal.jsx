import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import Card from './Card';
import Badge from './Badge';
import Button from './Button';
import { useAuthStore } from '../stores/authStore';

export default function StudentProfileModal({ userId, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('enrollments');
  const [actionLoading, setActionLoading] = useState(false);
  const [showAssignBatch, setShowAssignBatch] = useState(false);
  const [showSuspendModal, setShowSuspendModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [showPwd1, setShowPwd1] = useState(false);
  const [showPwd2, setShowPwd2] = useState(false);
  const [selectedBatch, setSelectedBatch] = useState('');
  const [suspensionForm, setSuspensionForm] = useState({ days: '7', reason: '' });
  const [passwordForm, setPasswordForm] = useState({ password: '', confirmPassword: '' });
  const [phoneForm, setPhoneForm] = useState('');
  const [lastSetPassword, setLastSetPassword] = useState(null); // shown in activity after change

  useEffect(() => {
    api.get(`/admin/users/${userId}/profile`)
      .then(r => {
        console.log('Profile data received:', r.data);
        setData(r.data);
      })
      .catch((err) => {
        console.error('Profile fetch error:', err);
        toast.error('Failed to load profile');
      })
      .finally(() => setLoading(false));
  }, [userId]);

  const fmt = (d) => d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : '—';
  const fmtTime = (d) => d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '—';

  const handleAssignToBatch = async () => {
    if (!selectedBatch) return toast.error('Select a batch');
    setActionLoading(true);
    try {
      const endpoint = data.user.role === 'teacher'
        ? `/batches/${selectedBatch}/teachers`
        : `/batches/${selectedBatch}/students`;
      const payload = data.user.role === 'teacher'
        ? { teacher_id: data.user.id }
        : { student_id: data.user.id };
      await api.post(endpoint, payload);
      toast.success(`${data.user.role === 'teacher' ? 'Teacher' : 'Student'} assigned to batch`);
      setShowAssignBatch(false);
      setSelectedBatch('');
      // Refresh data
      const refresh = await api.get(`/admin/users/${userId}/profile`);
      setData(refresh.data);
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to assign');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSuspend = async () => {
    if (!suspensionForm.reason) return toast.error('Enter suspension reason');
    setActionLoading(true);
    try {
      await api.post(`/admin/users/${data.user.id}/suspend`, suspensionForm);
      toast.success('User suspended');
      setShowSuspendModal(false);
      const refresh = await api.get(`/admin/users/${userId}/profile`);
      setData(refresh.data);
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to suspend');
    } finally {
      setActionLoading(false);
    }
  };

  const handleUnsuspend = async () => {
    if (!confirm('Remove suspension from this user?')) return;
    setActionLoading(true);
    try {
      await api.post(`/admin/users/${data.user.id}/unsuspend`);
      toast.success('User unsuspended');
      const refresh = await api.get(`/admin/users/${userId}/profile`);
      setData(refresh.data);
    } catch (error) {
      toast.error('Failed to unsuspend');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm('Delete this user? This cannot be undone.')) return;
    setActionLoading(true);
    try {
      await api.delete(`/admin/users/${data.user.id}`);
      toast.success('User deleted');
      onClose();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to delete');
    } finally {
      setActionLoading(false);
    }
  };

  const handlePasswordChange = async () => {
    if (!passwordForm.password || passwordForm.password.length < 6) {
      return toast.error('Password must be at least 6 characters');
    }
    if (passwordForm.password !== passwordForm.confirmPassword) {
      return toast.error('Passwords do not match');
    }
    setActionLoading(true);
    try {
      const plain = passwordForm.password;
      await api.put(`/admin/users/${data.user.id}/password`, { password: plain });
      toast.success('Password updated successfully');
      setLastSetPassword({ password: plain, changedAt: new Date().toISOString() });
      setShowPasswordModal(false);
      setPasswordForm({ password: '', confirmPassword: '' });
      const refresh = await api.get(`/admin/users/${userId}/profile`);
      setData(refresh.data);
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to update password');
    } finally {
      setActionLoading(false);
    }
  };

  const handlePhoneChange = async () => {
    setActionLoading(true);
    try {
      await api.put(`/admin/users/${data.user.id}`, { phone: phoneForm.trim() || null });
      toast.success('Phone number updated');
      setShowPhoneModal(false);
      const refresh = await api.get(`/admin/users/${userId}/profile`);
      setData(refresh.data);
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to update phone number');
    } finally {
      setActionLoading(false);
    }
  };

  const isTeacher = data?.user?.role === 'teacher';
  const currentUser = useAuthStore(s => s.user);
  const isPartner = currentUser?.role === 'channel_partner';
  const isSubAdmin = currentUser?.role === 'sub_admin';
  const isAdmin = currentUser?.role === 'admin';

  // Partners cannot modify anyone. 
  // Sub-admins cannot modify admin accounts.
  const canModifyTarget = isAdmin || (isSubAdmin && data?.user?.role !== 'admin' && data?.user?.role !== 'sub_admin' && data?.user?.role !== 'channel_partner');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/60"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-gray-100 flex items-start justify-between">
          {loading || !data ? (
            <div className="text-on-surface-variant text-sm">Loading profile...</div>
          ) : (
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-full bg-gray-800 flex items-center justify-center text-white font-black text-xl shrink-0">
                {data.user.name?.charAt(0).toUpperCase()}
              </div>
              <div>
                <h2 className="text-xl font-black">{data.user.name}</h2>
                <p className="text-sm text-on-surface-variant">{data.user.email}</p>
                {data.user.phone && (
                  <p className="text-sm text-on-surface-variant">📞 {data.user.phone}</p>
                )}
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                    data.user.role === 'admin' ? 'bg-red-100 text-red-700' :
                    data.user.role === 'teacher' ? 'bg-blue-100 text-blue-700' :
                    'bg-green-100 text-green-700'
                  }`}>{data.user.role === 'sub_admin' ? 'Manager' : data.user.role === 'channel_partner' ? 'Partner' : data.user.role}</span>
                  {data.user.is_suspended && (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">Suspended</span>
                  )}
                  {data.user.is_demo && (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">Demo</span>
                  )}
                  <span className="text-xs text-on-surface-variant">Joined {fmt(data.user.created_at)}</span>
                </div>
              </div>
            </div>
          )}
          <button onClick={onClose} className="text-2xl text-gray-400 hover:text-gray-700 w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100">×</button>
        </div>

        {!loading && data && (
          <>
            {/* Immutable fields notice */}
            <div className="px-5 py-2 bg-amber-50 border-b border-amber-100">
              <p className="text-xs text-amber-700 font-medium">
                🔒 Name, email, and role are immutable and cannot be changed.
              </p>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-gray-100 bg-gray-50">
              {data.user.role === 'teacher' && !data.user.is_suspended && !isPartner && (
                <Button size="sm" variant="secondary" className="text-amber-600" onClick={() => setShowSuspendModal(true)} disabled={actionLoading}>
                  Suspend
                </Button>
              )}
              {data.user.is_suspended && !isPartner && (
                <Button size="sm" variant="secondary" className="text-emerald-600" onClick={handleUnsuspend} disabled={actionLoading}>
                  Unsuspend
                </Button>
              )}
              {canModifyTarget && !isPartner && (
                <Button size="sm" variant="secondary" onClick={() => { setPhoneForm(data.user.phone || ''); setShowPhoneModal(true); }} disabled={actionLoading}>
                  Edit Phone
                </Button>
              )}
              {canModifyTarget && !isPartner && (
                <Button size="sm" variant="secondary" onClick={() => setShowPasswordModal(true)} disabled={actionLoading}>
                  Change Password
                </Button>
              )}
              {canModifyTarget && !isPartner && (
                <Button size="sm" variant="secondary" className="text-red-600" onClick={handleDelete} disabled={actionLoading}>
                  Delete User
                </Button>
              )}
              {isPartner && (
                <span className="text-xs text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg font-medium">
                  ℹ️ Channel Partners have view-only access to profiles.
                </span>
              )}
              {!canModifyTarget && !isPartner && (
                <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg font-medium">
                  🔒 You do not have permission to modify this account.
                </span>
              )}
            </div>

            {/* Password set by admin — shown inline after a password change, not buried in a tab */}
            {lastSetPassword && (
              <div className="mx-5 mb-3 p-3 rounded-xl bg-green-50 border border-green-200">
                <p className="text-xs font-bold text-green-800 mb-2 flex items-center gap-1">
                  🔑 Password set by admin
                  <span className="text-[10px] font-normal text-green-600 ml-1">{fmtTime(lastSetPassword.changedAt)}</span>
                </p>
                <div className="flex items-center gap-3">
                  <code className="flex-1 px-3 py-2 bg-white border border-green-200 rounded-lg text-sm font-mono font-bold text-green-900 select-all">
                    {lastSetPassword.password}
                  </code>
                  <button
                    onClick={() => { navigator.clipboard.writeText(lastSetPassword.password); toast.success('Password copied'); }}
                    className="px-3 py-2 text-xs bg-green-600 text-white rounded-lg font-bold hover:bg-green-700 transition-colors shrink-0"
                  >Copy</button>
                </div>
                <p className="text-[10px] text-green-600 mt-1.5">Share this with the user. Only visible this session.</p>
              </div>
            )}

            {/* Tabs — role-aware: admins see no tabs, teachers see batches only, students see enrollments only (demo and attendance removed) */}
            {data.user.role !== 'admin' && data.user.role !== 'sub_admin' && (
              <div className="flex gap-1 px-5 pt-4 border-b border-gray-100">
                {[
                  ...(isTeacher
                    ? [{ key: 'enrollments', label: `Assigned Batches (${data.teacherBatches?.length || 0})` }]
                    : [
                        { key: 'enrollments', label: `Batch Enrollments (${data.paidEnrollments?.length || 0})` },
                      ]
                  ),
                ].map(t => (
                  <button key={t.key} onClick={() => setTab(t.key)}
                    className={`px-4 py-2 text-xs font-bold rounded-t-lg transition-all ${tab === t.key ? 'bg-gray-800 text-white' : 'text-on-surface-variant hover:bg-gray-100'}`}>
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            {/* Tab content */}
            {data.user.role === 'admin' || data.user.role === 'sub_admin' ? (
              <div className="flex-1 flex items-center justify-center p-8 text-center text-on-surface-variant">
                <div>
                  <div className="text-3xl mb-2">{data.user.role === 'admin' ? '👑' : '💼'}</div>
                  <p className="text-sm font-bold">{data.user.role === 'admin' ? 'Admin Account' : 'Manager Account'}</p>
                  <p className="text-xs mt-1">Enrollment and activity data is not applicable for {data.user.role === 'admin' ? 'admin' : 'manager'} accounts.</p>
                </div>
              </div>
            ) : (
            <div className="flex-1 overflow-y-auto p-5">

              {/* ── PAID ENROLLMENTS / TEACHER BATCHES ── */}
              {tab === 'enrollments' && (
                <div className="space-y-3">
                  {isTeacher ? (
                    // Teacher: show assigned batches
                    data.teacherBatches?.length === 0 ? (
                      <div className="text-center py-10 text-on-surface-variant">
                        <div className="text-3xl mb-2">📚</div>
                        <p className="text-sm">No batches assigned yet</p>
                      </div>
                    ) : (
                      data.teacherBatches.map((b, i) => (
                        <div key={i} className="p-4 rounded-xl border border-blue-100 bg-blue-50 hover:bg-white transition-all">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1 flex-wrap">
                                <span className="font-bold text-sm">{b.language} {b.level}</span>
                                <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">{b.batch_name}</span>
                                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                                  b.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'
                                }`}>{b.is_active ? 'Active' : 'Inactive'}</span>
                              </div>
                              <div className="flex gap-4 mt-2 text-xs text-on-surface-variant">
                                <span>📅 Start: {fmt(b.start_date)}</span>
                                <span>Assigned: {fmt(b.assigned_at)}</span>
                              </div>
                              <div className="mt-2 flex items-center gap-2">
                                <span className="text-xs bg-gray-200 text-gray-700 px-2 py-0.5 rounded-full">
                                  👨‍🎓 {b.student_count || 0} students
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))
                    )
                  ) : (
                    // Student: show paid enrollments
                    data.paidEnrollments?.length === 0 ? (
                      <div className="text-center py-10 text-on-surface-variant">
                        <div className="text-3xl mb-2">📚</div>
                        <p className="text-sm">No paid enrollments yet</p>
                      </div>
                    ) : (
                      data.paidEnrollments.map((e, i) => (
                        <div key={i} className="p-4 rounded-xl border border-gray-100 bg-gray-50 hover:bg-white transition-all">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1 flex-wrap">
                                <span className="font-bold text-sm">{e.language} {e.level}</span>
                                <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full">{e.batch_name}</span>
                                {/* batch_is_active reflects whether the batch itself is active/deactivated */}
                                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                                  e.batch_is_active ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-500'
                                }`}>
                                  {e.batch_is_active ? 'active' : 'deactivated'}
                                </span>
                              </div>
                              <div className="flex gap-4 mt-2 text-xs text-on-surface-variant">
                                <span>📅 Start: {fmt(e.start_date)}</span>
                                <span>Enrolled: {fmt(e.enrolled_at)}</span>
                              </div>
                              {e.progress > 0 && (
                                <div className="mt-2">
                                  <div className="flex justify-between text-xs mb-1">
                                    <span className="text-on-surface-variant">Progress</span>
                                    <span className="font-bold">{e.progress}%</span>
                                  </div>
                                  <div className="w-full bg-gray-200 rounded-full h-1.5">
                                    <div className="bg-green-500 h-1.5 rounded-full" style={{ width: `${e.progress}%` }}></div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      ))
                    )
                  )}
                </div>
              )}

              {/* ── DEMO SESSIONS tab removed ── */}

              {/* ── ATTENDANCE LOGS tab removed ── */}

              {/* ── ACTIVITY tab removed — not actionable for any role ── */}
            </div>
            )}

            {/* Assign Batch Modal */}
            {showAssignBatch && data && (
              <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50" onClick={() => setShowAssignBatch(false)}>
                <Card className="max-w-md w-full p-6 bg-white" onClick={e => e.stopPropagation()}>
                  <h3 className="text-lg font-black mb-4">Assign to Batch</h3>
                  <div className="mb-4">
                    <label className="block text-xs font-bold mb-2">Select Batch</label>
                    <select
                      value={selectedBatch}
                      onChange={e => setSelectedBatch(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-outline-variant"
                    >
                      <option value="">Choose a batch...</option>
                      <BatchOptions />
                    </select>
                  </div>
                  <div className="flex gap-3">
                    <Button className="flex-1" onClick={handleAssignToBatch} disabled={!selectedBatch || actionLoading}>
                      {actionLoading ? 'Assigning...' : 'Assign'}
                    </Button>
                    <Button variant="secondary" className="flex-1" onClick={() => setShowAssignBatch(false)}>Cancel</Button>
                  </div>
                </Card>
              </div>
            )}

            {/* Suspend Modal */}
            {showSuspendModal && data && (
              <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50" onClick={() => setShowSuspendModal(false)}>
                <Card className="max-w-md w-full p-6 bg-white" onClick={e => e.stopPropagation()}>
                  <h3 className="text-lg font-black mb-4">Suspend {data.user.name}</h3>
                  <div className="mb-4">
                    <label className="block text-xs font-bold mb-2">Duration (Days)</label>
                    <select
                      value={suspensionForm.days}
                      onChange={e => setSuspensionForm({ ...suspensionForm, days: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-outline-variant"
                    >
                      <option value="1">1 Day</option>
                      <option value="3">3 Days</option>
                      <option value="7">7 Days</option>
                      <option value="14">14 Days</option>
                      <option value="30">30 Days</option>
                      <option value="90">90 Days</option>
                    </select>
                  </div>
                  <div className="mb-4">
                    <label className="block text-xs font-bold mb-2">Reason</label>
                    <textarea
                      required
                      value={suspensionForm.reason}
                      onChange={e => setSuspensionForm({ ...suspensionForm, reason: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-outline-variant"
                      placeholder="Why is this user being suspended?"
                      rows={3}
                    />
                  </div>
                  <div className="flex gap-3">
                    <Button className="flex-1 bg-amber-600" onClick={handleSuspend} disabled={actionLoading}>
                      {actionLoading ? 'Suspending...' : 'Suspend'}
                    </Button>
                    <Button variant="secondary" className="flex-1" onClick={() => setShowSuspendModal(false)}>Cancel</Button>
                  </div>
                </Card>
              </div>
            )}

            {/* Phone Edit Modal */}
            {showPhoneModal && data && (
              <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50" onClick={() => setShowPhoneModal(false)}>
                <Card className="max-w-md w-full p-6 bg-white" onClick={e => e.stopPropagation()}>
                  <h3 className="text-lg font-black mb-4">Edit Phone for {data.user.name}</h3>
                  <div className="mb-4">
                    <label className="block text-xs font-bold mb-2">Phone Number</label>
                    <input
                      type="tel"
                      value={phoneForm}
                      onChange={e => setPhoneForm(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-outline-variant"
                      placeholder="+91 98765 43210"
                    />
                    <p className="text-xs text-on-surface-variant mt-1">Leave blank to remove the phone number.</p>
                  </div>
                  <div className="flex gap-3">
                    <Button className="flex-1" onClick={handlePhoneChange} disabled={actionLoading}>
                      {actionLoading ? 'Saving...' : 'Save Phone'}
                    </Button>
                    <Button variant="secondary" className="flex-1" onClick={() => setShowPhoneModal(false)}>Cancel</Button>
                  </div>
                </Card>
              </div>
            )}

            {/* Password Change Modal */}
            {showPasswordModal && data && (
              <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50" onClick={() => setShowPasswordModal(false)}>
                <Card className="max-w-md w-full p-6 bg-white" onClick={e => e.stopPropagation()}>
                  <h3 className="text-lg font-black mb-4">Change Password for {data.user.name}</h3>
                  <div className="mb-4">
                    <label className="block text-xs font-bold mb-2">New Password</label>
                    <div className="relative">
                      <input
                        type={showPwd1 ? 'text' : 'password'}
                        value={passwordForm.password}
                        onChange={e => setPasswordForm({ ...passwordForm, password: e.target.value })}
                        className="w-full px-3 py-2 pr-10 rounded-lg border border-outline-variant"
                        placeholder="Min 6 characters"
                      />
                      <button type="button" tabIndex={-1} onClick={() => setShowPwd1(v => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                        {showPwd1 ? <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 4.411m0 0L21 21" /></svg> : <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>}
                      </button>
                    </div>
                  </div>
                  <div className="mb-4">
                    <label className="block text-xs font-bold mb-2">Confirm Password</label>
                    <div className="relative">
                      <input
                        type={showPwd2 ? 'text' : 'password'}
                        value={passwordForm.confirmPassword}
                        onChange={e => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                        className="w-full px-3 py-2 pr-10 rounded-lg border border-outline-variant"
                        placeholder="Re-enter password"
                      />
                      <button type="button" tabIndex={-1} onClick={() => setShowPwd2(v => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                        {showPwd2 ? <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 4.411m0 0L21 21" /></svg> : <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>}
                      </button>
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <Button className="flex-1" onClick={handlePasswordChange} disabled={actionLoading}>
                      {actionLoading ? 'Updating...' : 'Update Password'}
                    </Button>
                    <Button variant="secondary" className="flex-1" onClick={() => setShowPasswordModal(false)}>Cancel</Button>
                  </div>
                </Card>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// Helper to fetch and render batch options
function BatchOptions() {
  const [batches, setBatches] = useState([]);
  useEffect(() => {
    api.get('/batches').then(r => setBatches(r.data.batches || [])).catch(() => {});
  }, []);
  return (
    <>
      {batches.map(b => (
        <option key={b.id} value={b.id}>{b.name} — {b.language} {b.level}</option>
      ))}
    </>
  );
}
