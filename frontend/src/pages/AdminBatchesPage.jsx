import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import Badge from '../components/Badge';
import { SkeletonListPage } from '../components/Skeleton';
import api from '../services/api';
import { usePermissions } from '../hooks/usePermissions';
import { useAuthStore } from '../stores/authStore';

export default function AdminBatchesPage() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const isPartner = user?.role === 'channel_partner';
  const [batchTypeFilter, setBatchTypeFilter] = useState(isPartner ? 'all' : 'live'); // 'live' | 'upcoming' | 'demo' | 'all'
  const [batches, setBatches] = useState([]);
  const [allBatches, setAllBatches] = useState([]); // unfiltered, for dropdown options
  const [languages, setLanguages] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingBatch, setEditingBatch] = useState(null);
  const [filters, setFilters] = useState({ language: '', level: '', is_active: '', teacher: '', search: '' });
  const [formData, setFormData] = useState({
    name: '', language_id: '', level_id: '', start_date: '', end_date: '', max_students: 30,
    teacher_id: '', description: '', total_classes: '', price: 0, is_demo_batch: false, payment_months: 0,
    min_class_duration_minutes: 0,
  });
  const [formLevels, setFormLevels] = useState([]);
  const [filteredTeachers, setFilteredTeachers] = useState([]); // teachers filtered by language+level
  const [loadingTeachers, setLoadingTeachers] = useState(false);
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [noteBatch, setNoteBatch] = useState(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteMessage, setNoteMessage] = useState('');
  const [sendingNote, setSendingNote] = useState(false);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchData(); }, []);

  const { canWrite } = usePermissions();
  const canAnnouncements = canWrite('announcements');

  const fetchData = async () => {
    try {
      const [batchesRes, langRes, teachersRes] = await Promise.all([
        api.get('/batches'),
        api.get('/languages'),
        api.get('/admin/all-teachers').catch(() => ({ data: { teachers: [] } }))
      ]);
      const all = batchesRes.data.batches || [];
      setAllBatches(all);
      setBatches(all);
      setLanguages(langRes.data.languages || []);
      setTeachers(teachersRes.data.teachers || []);
    } catch (error) {
      toast.error('Failed to load batches');
    } finally {
      setLoading(false);
    }
  };

  // When language changes in form, load its levels and reset teacher
  const handleFormLanguageChange = (langId) => {
    setFormData({ ...formData, language_id: langId, level_id: '', teacher_id: '' });
    const lang = languages.find(l => l.id === parseInt(langId));
    setFormLevels(lang?.levels || []);
    setFilteredTeachers([]); // reset until level is also selected
  };

  // When level changes, fetch teachers qualified for this language+level
  const handleFormLevelChange = async (levelId) => {
    setFormData(prev => ({ ...prev, level_id: levelId, teacher_id: '' }));
    if (!formData.language_id || !levelId) {
      setFilteredTeachers([]);
      return;
    }
    setLoadingTeachers(true);
    try {
      const res = await api.get('/admin/teachers/by-language-level', {
        params: { language_id: formData.language_id, level_id: levelId }
      });
      setFilteredTeachers(res.data.teachers || []);
    } catch {
      setFilteredTeachers(teachers); // fallback to all teachers on error
    } finally {
      setLoadingTeachers(false);
    }
  };

  const handleCreateBatch = async (e) => {
    e.preventDefault();

    // Frontend validation: demo batches cannot exceed 48 hours
    if (formData.is_demo_batch && formData.start_date && formData.end_date) {
      const startMs = new Date(formData.start_date).getTime();
      const endMs = new Date(formData.end_date).getTime();
      const diffHours = (endMs - startMs) / (1000 * 60 * 60);
      if (diffHours > 48) {
        toast.error('Demo batches cannot exceed 48 hours. Please select an end date within 48 hours of the start date.');
        return;
      }
    }

    try {
      await api.post('/batches', {
        name: formData.name,
        language_id: formData.language_id,
        level_id: formData.level_id,
        start_date: formData.start_date,
        end_date: formData.end_date,
        max_students: formData.max_students,
        teacher_id: formData.teacher_id || undefined,
        description: formData.description || undefined,
        total_classes: parseInt(formData.total_classes) || 0,
        price: formData.price || 0,
        is_demo_batch: formData.is_demo_batch || false,
        payment_months: formData.payment_months || 0,
        min_class_duration_minutes: formData.min_class_duration_minutes || 0,
      });
      toast.success('Batch created!');
      setShowCreateModal(false);
      setFormData({ name: '', language_id: '', level_id: '', start_date: '', end_date: '', max_students: 30, teacher_id: '', description: '', total_classes: '', price: 0, is_demo_batch: false, payment_months: 0, min_class_duration_minutes: 0 });
      setFormLevels([]);
      setFilteredTeachers([]);
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to create batch');
    }
  };

  const handleEditBatch = (batch) => {
    setEditingBatch(batch);
    setFormData({
      name: batch.name,
      language_id: '',
      level_id: '',
      start_date: batch.start_date ? batch.start_date.split('T')[0] : '',
      end_date: batch.end_date ? batch.end_date.split('T')[0] : '',
      max_students: batch.max_students,
      teacher_id: batch.teachers?.[0]?.id || '',
      description: batch.description || ''
    });
  };

  const handleUpdateBatch = async (e) => {
    e.preventDefault();

    // Frontend validation: demo batches cannot exceed 48 hours
    if (editingBatch?.is_demo_batch && formData.start_date && formData.end_date) {
      const startMs = new Date(formData.start_date).getTime();
      const endMs = new Date(formData.end_date).getTime();
      const diffHours = (endMs - startMs) / (1000 * 60 * 60);
      if (diffHours > 48) {
        toast.error('Demo batches cannot exceed 48 hours. Please select an end date within 48 hours of the start date.');
        return;
      }
    }

    try {
      await api.put(`/batches/${editingBatch.id}`, {
        name: formData.name,
        start_date: formData.start_date,
        end_date: formData.end_date,
        max_students: formData.max_students
      });
      // Update teacher if changed
      if (formData.teacher_id) {
        try {
          await api.post(`/batches/${editingBatch.id}/teachers`, { teacher_id: parseInt(formData.teacher_id) });
        } catch (_) {}
      }
      toast.success('Batch updated!');
      setEditingBatch(null);
      setFormData({ name: '', language_id: '', level_id: '', start_date: '', end_date: '', max_students: 30, teacher_id: '', description: '' });
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to update batch');
    }
  };

  const handleDeleteBatch = async (id) => {
    if (!confirm('Delete this batch?')) return;
    try {
      await api.delete(`/batches/${id}`);
      toast.success('Batch deleted');
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to delete batch');
    }
  };

  const handleToggleActive = async (batch) => {
    try {
      await api.put(`/batches/${batch.id}`, { is_active: !batch.is_active });
      toast.success(`Batch ${batch.is_active ? 'deactivated' : 'activated'}`);
      fetchData();
    } catch (error) {
      toast.error('Failed to update batch');
    }
  };

  const openNoteModal = (batch) => {
    setNoteBatch(batch);
    setNoteTitle('');
    setNoteMessage('');
    setShowNoteModal(true);
  };

  const handleSendNote = async (e) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteMessage.trim()) {
      toast.error('Please fill in both title and message');
      return;
    }
    setSendingNote(true);
    try {
      await api.post('/announcements/admin-note', {
        title: noteTitle,
        content: noteMessage,
        batch_id: noteBatch.id
      });
      toast.success('Note sent to batch students!');
      setShowNoteModal(false);
      setNoteBatch(null);
      setNoteTitle('');
      setNoteMessage('');
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to send note');
    } finally {
      setSendingNote(false);
    }
  };

  // Unique languages and levels from ALL batches (not filtered) for dropdown options
  // Normalized to handle trailing spaces or case differences
  const filterLanguages = [...new Set(
    allBatches
      .map(b => b.language?.trim())
      .filter(Boolean)
  )].sort((a, b) => a.localeCompare(b));

  const filterLevels = [...new Set(
    allBatches
      .filter(b => !filters.language || b.language?.trim() === filters.language)
      .map(b => b.level?.trim()).filter(Boolean)
  )].sort((a, b) => a.localeCompare(b));

  // Unique teachers from all batches for filter dropdown
  const filterTeachers = [...new Map(
    allBatches
      .flatMap(b => b.teachers || [])
      .filter(Boolean)
      .map(t => [t.id, t])
  ).values()];

  // Client-side filtering
  const filteredBatches = allBatches.filter(b => {
    const now = new Date();
    const startDate = new Date(b.start_date);
    const endDate = new Date(b.end_date);
    const isLive = startDate <= now && endDate > now;
    const isUpcoming = startDate > now;
    
    // Batch type filter
    if (batchTypeFilter === 'live' && (b.is_demo_batch || !isLive)) return false;
    if (batchTypeFilter === 'upcoming' && (b.is_demo_batch || !isUpcoming)) return false;
    if (batchTypeFilter === 'demo' && !b.is_demo_batch) return false;
    // 'all' shows everything
    
    if (filters.language && b.language?.trim() !== filters.language) return false;
    if (filters.level && b.level?.trim() !== filters.level) return false;
    if (filters.is_active === 'true' && !b.is_active) return false;
    if (filters.is_active === 'false' && b.is_active) return false;
    // Teacher filter: check if any of the batch's teachers match
    if (filters.teacher) {
      const teacherId = parseInt(filters.teacher);
      const hasTeacher = (b.teachers || []).some(t => t.id === teacherId);
      if (!hasTeacher) return false;
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      if (!b.name?.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const getBatchStatus = (batch) => {
    const now = new Date();
    if (new Date(batch.end_date) < now) return { label: 'Completed', color: 'bg-gray-100 text-gray-600' };
    if (new Date(batch.start_date) > now) return { label: 'Upcoming', color: 'bg-blue-100 text-blue-700' };
    return { label: 'Live', color: 'bg-green-100 text-green-700' };
  };

  if (loading) return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <SkeletonListPage rows={7} />
      </div>
    </DashboardLayout>
  );

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black mb-1">
              {isPartner ? 'My Assigned Batches' : 'Batch Management'}
            </h1>
            <p className="text-sm text-on-surface-variant">
              {isPartner ? 'View and monitor your assigned batch ecosystems' : 'Create batches by selecting language then level'}
            </p>
          </div>
          {canWrite('batches') && !isPartner && (
            <Button onClick={() => setShowCreateModal(true)}>+ Create Batch</Button>
          )}
        </div>

        {/* Batch Type Filters: Live / Upcoming / Demo / All */}
        <div className="flex gap-2 mb-5 flex-wrap">
          {[
            { key: 'live', label: '🔴 Live Batches', desc: 'Currently running' },
            { key: 'upcoming', label: '📅 Upcoming Batches', desc: 'Future batches' },
            { key: 'demo', label: '🎓 Demo Batches', desc: 'Demo / trial batches' },
            { key: 'all', label: 'All Batches', desc: '' },
          ].map(t => (
            <button key={t.key} onClick={() => setBatchTypeFilter(t.key)}
              className={`px-5 py-2 rounded-full font-bold text-sm transition-all ${batchTypeFilter === t.key ? 'bg-gray-800 text-white' : 'bg-surface-container text-on-surface hover:bg-surface-container-high'}`}>
              {t.label}
              {t.desc && <span className="ml-1 text-xs opacity-60 hidden sm:inline">— {t.desc}</span>}
            </button>
          ))}
        </div>

        {/* Filters */}
        <Card className="p-4 mb-5">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <select value={filters.language} onChange={e => setFilters({ ...filters, language: e.target.value, level: '', teacher: '' })}
              className="px-3 py-2 text-sm rounded-lg border border-outline-variant">
              <option value="">All Languages</option>
              {filterLanguages.map(l => <option key={l} value={l}>{l}</option>)}
            </select>
            <select value={filters.level} onChange={e => setFilters({ ...filters, level: e.target.value })}
              className="px-3 py-2 text-sm rounded-lg border border-outline-variant">
              <option value="">All Levels</option>
              {filterLevels.map(l => <option key={l} value={l}>{l}</option>)}
            </select>
            <select value={filters.teacher} onChange={e => setFilters({ ...filters, teacher: e.target.value })}
              className="px-3 py-2 text-sm rounded-lg border border-outline-variant">
              <option value="">All Teachers</option>
              {filterTeachers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <select value={filters.is_active} onChange={e => setFilters({ ...filters, is_active: e.target.value })}
              className="px-3 py-2 text-sm rounded-lg border border-outline-variant">
              <option value="">All Status</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
            <input value={filters.search} onChange={e => setFilters({ ...filters, search: e.target.value })}
              placeholder="Search..." className="px-3 py-2 text-sm rounded-lg border border-outline-variant" />
          </div>
        </Card>

        {/* Batches */}
        {filteredBatches.length === 0 ? (
          <Card className="p-12 text-center">
            <div className="text-4xl mb-3">📚</div>
            <h3 className="text-xl font-bold mb-2">
              {allBatches.length === 0 ? 'No batches found' : 'No batches match your filters'}
            </h3>
            <p className="text-on-surface-variant mb-4">
              {allBatches.length === 0 ? 'Create your first batch to get started' : 'Try adjusting your filters'}
            </p>
            {allBatches.length === 0 && <Button onClick={() => setShowCreateModal(true)}>Create Batch</Button>}
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {filteredBatches.map(batch => {
              const status = getBatchStatus(batch);
              return (
                <Card key={batch.id} className="p-4 sm:p-5 hover:shadow-lg transition-shadow">
                  <div className="flex flex-col sm:flex-row items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <h3 className="font-black text-lg">{batch.name}</h3>
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${status.color}`}>{status.label}</span>
                        <Badge variant={batch.is_active ? 'primary' : 'default'} className="text-xs">
                          {batch.is_active ? 'Active' : 'Inactive'}
                        </Badge>
                        {batch.is_demo_batch && (
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">Demo</span>
                        )}
                        <span className="text-xs bg-surface-container px-2 py-0.5 rounded-full font-bold">
                          {batch.language} • {batch.level}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div><span className="text-on-surface-variant">Start</span><p className="font-bold">{new Date(batch.start_date).toLocaleDateString()}</p></div>
                        <div><span className="text-on-surface-variant">Students</span><p className="font-bold">{batch.student_count}/{batch.max_students}</p></div>
                        <div><span className="text-on-surface-variant">Teachers</span><p className="font-bold">{batch.teacher_count}</p></div>
                      </div>
                      {batch.teachers?.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {batch.teachers.map(t => (
                            <span key={t.id} className="text-[10px] bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">{t.name}</span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex sm:flex-col gap-2 w-full sm:w-auto">
                      <Button size="sm" className="flex-1 sm:flex-none text-xs" onClick={() => navigate(`/admin/batches/${batch.id}`)}>Manage</Button>
                      {canWrite('batches') && !isPartner && (
                        <>
                          <Button size="sm" variant="secondary" className="flex-1 sm:flex-none text-xs" onClick={() => handleEditBatch(batch)}>Edit</Button>
                          <Button size="sm" variant="secondary" className="flex-1 sm:flex-none text-xs" onClick={() => handleToggleActive(batch)}>
                            {batch.is_active ? 'Deactivate' : 'Activate'}
                          </Button>
                          <button onClick={() => handleDeleteBatch(batch.id)}
                            className="flex-1 sm:flex-none px-3 py-1 text-xs text-red-600 hover:bg-red-50 rounded-lg font-bold">Delete</button>
                        </>
                      )}
                      {canAnnouncements && (
                        <Button size="sm" variant="secondary" className="flex-1 sm:flex-none text-xs" onClick={() => openNoteModal(batch)}>
                          Send Note
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        {/* Create Batch Modal */}
        {showCreateModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50"
            onClick={() => setShowCreateModal(false)}>
            <Card className="max-w-lg w-full p-6 bg-white max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <h2 className="text-xl font-black mb-5">Create New Batch</h2>
              <form onSubmit={handleCreateBatch} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-1">Batch Name *</label>
                  <input required value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })}
                    placeholder="e.g. April 2026 Morning" className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                </div>

                <div>
                  <label className="block text-sm font-bold mb-1">Language *</label>
                  <select required value={formData.language_id} onChange={e => handleFormLanguageChange(e.target.value)}
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm">
                    <option value="">Select language...</option>
                    {languages.map(l => <option key={l.id} value={l.id}>{l.icon} {l.name}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-bold mb-1">Level *</label>
                  <select required value={formData.level_id} onChange={e => handleFormLevelChange(e.target.value)}
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm"
                    disabled={!formData.language_id}>
                    <option value="">{formData.language_id ? 'Select level...' : 'Select language first'}</option>
                    {formLevels.map(lv => (
                      <option key={lv.id} value={lv.id}>{lv.level}{lv.duration ? ` — ${lv.duration}` : ''}</option>
                    ))}
                  </select>
                  {formData.language_id && formLevels.length === 0 && (
                    <p className="text-xs text-amber-600 mt-1">No levels found. Add levels to this language first in Course Management.</p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-bold mb-1">Start Date <span className="text-red-500">*</span></label>
                  <input required type="date" value={formData.start_date} onChange={e => setFormData({ ...formData, start_date: e.target.value })}
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                </div>

                {/* End date only shown for demo batches — regular batches auto-expire after all classes complete */}
                {formData.is_demo_batch && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <p className="text-xs text-amber-700 font-bold italic">
                      Note: Demo batches automatically expire exactly 48 hours after the start date.
                    </p>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-bold mb-1">Max Students</label>
                  <input type="number" min="1" max="100" value={formData.max_students}
                    onChange={e => setFormData({ ...formData, max_students: parseInt(e.target.value) })}
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                </div>

                <div>
                  <label className="block text-sm font-bold mb-1">Assign Teacher (optional)</label>
                  {!formData.language_id || !formData.level_id ? (
                    <div className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm bg-gray-50 text-on-surface-variant">
                      Select language and level first
                    </div>
                  ) : loadingTeachers ? (
                    <div className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm bg-gray-50 text-on-surface-variant">
                      Loading qualified teachers...
                    </div>
                  ) : (
                    <>
                      <select value={formData.teacher_id}
                        onChange={e => setFormData({ ...formData, teacher_id: e.target.value })}
                        className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm">
                        <option value="">Select teacher...</option>
                        {filteredTeachers.map(t => (
                          <option key={t.id} value={t.id}>{t.name} ({t.email})</option>
                        ))}
                      </select>
                      {filteredTeachers.length === 0 && (
                        <p className="text-xs text-amber-600 mt-1">
                          No teachers assigned to this language + level yet. Assign teachers first in User Management.
                        </p>
                      )}
                      {filteredTeachers.length > 0 && (
                        <p className="text-xs text-green-600 mt-1">
                          {filteredTeachers.length} qualified teacher{filteredTeachers.length > 1 ? 's' : ''} available
                        </p>
                      )}
                    </>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-bold mb-1">Description (optional)</label>
                  <textarea rows="2" value={formData.description}
                    onChange={e => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Batch description..."
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                </div>

                <div className="flex items-center gap-3 p-3 bg-surface-container rounded-lg">
                  <input type="checkbox" id="is_demo_batch" checked={formData.is_demo_batch}
                    onChange={e => setFormData({ ...formData, is_demo_batch: e.target.checked })}
                    className="w-4 h-4 accent-primary" />
                  <label htmlFor="is_demo_batch" className="text-sm font-bold cursor-pointer">
                    Demo Batch <span className="text-xs font-normal text-on-surface-variant">(won't appear in student enrollment)</span>
                  </label>
                </div>

                {/* Pricing fields — hidden for demo batches */}
                {!formData.is_demo_batch && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-bold mb-1">Total Classes <span className="text-red-500">*</span></label>
                        <input type="number" min={1} value={formData.total_classes}
                          onChange={(e) => setFormData({ ...formData, total_classes: e.target.value })}
                          className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                        <p className="text-xs text-on-surface-variant mt-1">Number of classes in this batch (required for regular batches)</p>
                      </div>
                      <div>
                        <label className="block text-sm font-bold mb-1">Batch Price (₹) <span className="text-red-500">*</span></label>
                        <input type="number" min={0} value={formData.price}
                          onChange={(e) => setFormData({ ...formData, price: parseFloat(e.target.value) || 0 })}
                          className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                        <p className="text-xs text-on-surface-variant mt-1">Full batch price in INR</p>
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-bold mb-1">
                        Min. Class Duration for Credit Deduction
                        <span className="text-xs font-normal text-on-surface-variant ml-1">(minutes, 0 = always deduct)</span>
                      </label>
                      <input type="number" min={0} max={120} value={formData.min_class_duration_minutes}
                        onChange={e => setFormData({ ...formData, min_class_duration_minutes: parseInt(e.target.value) || 0 })}
                        className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm"
                        placeholder="e.g. 30" />
                      <p className="text-xs text-on-surface-variant mt-1">
                        A class credit is only deducted if the class ran for at least this many minutes.
                        {formData.min_class_duration_minutes > 0 && (
                          <span className="ml-1 text-primary font-bold">
                            → Deduct only if class ≥ {formData.min_class_duration_minutes} min
                          </span>
                        )}
                      </p>
                    </div>

                    <div>
                      <label className="block text-sm font-bold mb-1">Monthly Payment Plan <span className="text-xs font-normal text-on-surface-variant">(optional)</span></label>
                      <input type="number" min={0} max={24} value={formData.payment_months}
                        onChange={e => setFormData({ ...formData, payment_months: parseInt(e.target.value) || 0 })}
                        className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm"
                        placeholder="0 = no monthly plan" />
                      <p className="text-xs text-on-surface-variant mt-1">
                        Number of months to split payment. 0 = disable monthly option.
                        {formData.payment_months > 0 && formData.price > 0 && (
                          <span className="ml-1 text-primary font-bold">
                            → ₹{(Math.floor((formData.price / formData.payment_months) * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/month
                          </span>
                        )}
                      </p>
                    </div>
                  </>
                )}

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <Button type="submit" className="flex-1">Create Batch</Button>
                  <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowCreateModal(false)}>Cancel</Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Edit Batch Modal */}
        {editingBatch && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50"
            onClick={() => setEditingBatch(null)}>
            <Card className="max-w-lg w-full p-6 bg-white max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <h2 className="text-xl font-black mb-2">Edit Batch</h2>
              <p className="text-xs text-on-surface-variant mb-4">Language and level cannot be changed after creation.</p>
              <form onSubmit={handleUpdateBatch} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-1">Batch Name *</label>
                  <input required value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })}
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                </div>

                <div>
                  <label className="block text-sm font-bold mb-1">Start Date *</label>
                  <input required type="date" value={formData.start_date}
                    onChange={e => setFormData({ ...formData, start_date: e.target.value })}
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                </div>

                {/* End date only editable for demo batches */}
                {editingBatch?.is_demo_batch && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <p className="text-xs text-amber-700 font-bold italic">
                      Note: Demo batches automatically expire exactly 48 hours after the start date.
                    </p>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-bold mb-1">Max Students</label>
                  <input type="number" min="1" max="100" value={formData.max_students}
                    onChange={e => setFormData({ ...formData, max_students: parseInt(e.target.value) })}
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                </div>

                <div>
                  <label className="block text-sm font-bold mb-1">Assign / Change Teacher</label>
                  <select value={formData.teacher_id}
                    onChange={e => setFormData({ ...formData, teacher_id: e.target.value })}
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm">
                    <option value="">Keep current teacher</option>
                    {teachers.map(t => (
                      <option key={t.id} value={t.id}>{t.name} ({t.email})</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <Button type="submit" className="flex-1">Update Batch</Button>
                  <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditingBatch(null)}>Cancel</Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Send Note Modal */}
        {showNoteModal && noteBatch && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50"
            onClick={() => setShowNoteModal(false)}>
            <Card className="max-w-lg w-full p-6 bg-white max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <h2 className="text-xl font-black mb-2">Send Note to Batch</h2>
              <p className="text-sm text-on-surface-variant mb-4">
                Send a note to all students in <strong>{noteBatch.name}</strong>
              </p>
              <form onSubmit={handleSendNote} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-1">Title *</label>
                  <input required value={noteTitle} onChange={e => setNoteTitle(e.target.value)}
                    placeholder="e.g., Class Schedule Change"
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-bold mb-1">Message *</label>
                  <textarea required rows="4" value={noteMessage} onChange={e => setNoteMessage(e.target.value)}
                    placeholder="Enter your note message..."
                    className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm" />
                </div>
                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <Button type="submit" className="flex-1" disabled={sendingNote}>
                    {sendingNote ? 'Sending...' : 'Send Note'}
                  </Button>
                  <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowNoteModal(false)}>Cancel</Button>
                </div>
              </form>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
