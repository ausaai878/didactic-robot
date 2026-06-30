import { useState, useEffect } from 'react';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import LoadingSpinner from '../components/LoadingSpinner';
import { useAuthStore } from '../stores/authStore';
import api from '../services/api';
import toast from 'react-hot-toast';

export default function TeacherStudyMaterials() {
  const user = useAuthStore(s => s.user);
  const [batches, setBatches] = useState([]);
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [materials, setMaterials] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [loadingMaterials, setLoadingMaterials] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadType, setUploadType] = useState('file');
  const [form, setForm] = useState({ title: '', description: '', type: 'pdf', external_url: '', file: null });

  useEffect(() => { fetchBatches(); }, []); // eslint-disable-line
  useEffect(() => { if (selectedBatch) fetchMaterials(); }, [selectedBatch]); // eslint-disable-line

  const fetchBatches = async () => {
    try {
      const res = user.role === 'admin'
        ? await api.get('/batches')
        : await api.get(`/batches/teacher/${user.id}/batches`);
      setBatches(res.data.batches || []);
    } catch { toast.error('Failed to load batches'); }
    finally { setLoadingBatches(false); }
  };

  const fetchMaterials = async () => {
    if (!selectedBatch) return;
    setLoadingMaterials(true);
    try {
      const res = await api.get(`/study-materials/batch/${selectedBatch.id}`);
      setMaterials(res.data.materials || []);
    } catch { toast.error('Failed to load materials'); }
    finally { setLoadingMaterials(false); }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedBatch) return toast.error('Please select a batch first');
    if (!form.title.trim()) return toast.error('Title is required');
    setSubmitting(true);
    try {
      const data = new FormData();
      data.append('title', form.title);
      data.append('description', form.description);
      data.append('type', form.type);
      data.append('batch_id', selectedBatch.id);
      if (uploadType === 'file' && form.file) {
        data.append('file', form.file);
      } else if (uploadType === 'link' && form.external_url) {
        data.append('external_url', form.external_url);
      }
      await api.post('/study-materials', data, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      toast.success('Material uploaded!');
      setForm({ title: '', description: '', type: 'pdf', external_url: '', file: null });
      setShowForm(false);
      fetchMaterials();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Upload failed');
    } finally { setSubmitting(false); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this material?')) return;
    try {
      await api.delete(`/study-materials/${id}`);
      toast.success('Deleted');
      setMaterials(materials.filter(m => m.id !== id));
    } catch { toast.error('Failed to delete'); }
  };

  const getTypeIcon = (type) => {
    const icons = { pdf: '📄', ppt: '📊', video: '🎥', audio: '🎵', image: '🖼️', link: '🔗', document: '📝', other: '📎' };
    return icons[type] || '📎';
  };

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-4">
        <div className="mb-6 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-black mb-1">Study Materials</h1>
            <p className="text-sm text-gray-500">Share learning resources with your students</p>
          </div>
          {selectedBatch && (
            <Button onClick={() => setShowForm(!showForm)}>
              {showForm ? 'View Materials' : '+ Upload Material'}
            </Button>
          )}
        </div>

        {/* Batch Selector */}
        <Card className="p-4 mb-5">
          <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Select Batch</p>
          {loadingBatches ? (
            <LoadingSpinner />
          ) : batches.length === 0 ? (
            <p className="text-sm text-gray-400">No batches assigned</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {batches.map(b => (
                <button key={b.id}
                  onClick={() => { setSelectedBatch(b); setShowForm(false); }}
                  className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${
                    selectedBatch?.id === b.id
                      ? 'bg-gray-800 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}>
                  {b.name}
                  <span className="ml-1 text-xs opacity-70">{b.language} {b.level}</span>
                </button>
              ))}
            </div>
          )}
        </Card>

        {!selectedBatch ? (
          <Card className="p-12 text-center">
            <div className="text-4xl mb-3">📚</div>
            <h3 className="text-lg font-bold mb-1">Select a batch to manage study materials</h3>
            <p className="text-sm text-gray-400">Choose a batch from above to view or upload materials</p>
          </Card>
        ) : showForm ? (
          <Card className="p-5">
            <h3 className="text-base font-bold mb-4">Upload Material to: {selectedBatch.name}</h3>

            {/* Upload type toggle */}
            <div className="flex gap-2 mb-4">
              {['file', 'link'].map(t => (
                <button key={t} onClick={() => setUploadType(t)}
                  className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${uploadType === t ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                  {t === 'file' ? '📁 Upload File' : '🔗 External Link'}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold mb-1 text-gray-600">Title *</label>
                <input type="text" required value={form.title}
                  onChange={e => setForm({ ...form, title: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                  placeholder="e.g. Unit 1 Notes" />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-gray-600">Description</label>
                <textarea rows={2} value={form.description}
                  onChange={e => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-300 resize-none"
                  placeholder="Brief description (optional)" />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-gray-600">Type</label>
                <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-300">
                  <option value="pdf">PDF Document</option>
                  <option value="ppt">PowerPoint</option>
                  <option value="video">Video</option>
                  <option value="audio">Audio</option>
                  <option value="image">Image</option>
                  <option value="document">Word Document</option>
                  <option value="link">External Link</option>
                  <option value="other">Other</option>
                </select>
              </div>

              {uploadType === 'file' ? (
                <div>
                  <label className="block text-xs font-bold mb-1 text-gray-600">File *</label>
                  <input type="file" required
                    onChange={e => setForm({ ...form, file: e.target.files[0] })}
                    accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.zip,.mp3,.mp4,.jpg,.jpeg,.png"
                    className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-bold file:bg-gray-100 file:text-gray-700 hover:file:bg-gray-200" />
                  {form.file && <p className="text-xs text-green-600 font-bold mt-1">Selected: {form.file.name}</p>}
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold mb-1 text-gray-600">URL *</label>
                  <input type="url" required value={form.external_url}
                    onChange={e => setForm({ ...form, external_url: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                    placeholder="https://..." />
                </div>
              )}

              <div className="flex gap-3">
                <Button type="submit" disabled={submitting} className="flex-1">
                  {submitting ? 'Uploading...' : 'Upload Material'}
                </Button>
                <Button type="button" variant="secondary" onClick={() => setShowForm(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        ) : (
          <Card className="p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">Materials for: {selectedBatch.name}</h3>
              <span className="text-xs text-gray-400">{materials.length} items</span>
            </div>
            {loadingMaterials ? (
              <LoadingSpinner />
            ) : materials.length === 0 ? (
              <div className="text-center py-10">
                <div className="text-3xl mb-2">📂</div>
                <p className="text-sm text-gray-400 mb-3">No materials yet for this batch</p>
                <Button size="sm" onClick={() => setShowForm(true)}>Upload First Material</Button>
              </div>
            ) : (
              <div className="space-y-3">
                {materials.map(m => (
                  <div key={m.id} className="p-4 rounded-xl border border-gray-100 hover:border-gray-200 transition-all">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        <span className="text-2xl shrink-0">{getTypeIcon(m.type)}</span>
                        <div className="min-w-0">
                          <h4 className="font-bold text-sm truncate">{m.title}</h4>
                          {m.description && <p className="text-xs text-gray-400 mt-0.5">{m.description}</p>}
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">{m.type}</span>
                            <span className="text-xs text-gray-300">{new Date(m.created_at).toLocaleDateString()}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        {(m.file_url || m.external_url) && (
                          <a href={m.file_url || m.external_url} target="_blank" rel="noreferrer"
                            className="px-3 py-1 text-xs bg-blue-50 text-blue-700 rounded-lg font-bold hover:bg-blue-100">
                            View
                          </a>
                        )}
                        <button onClick={() => handleDelete(m.id)}
                          className="px-3 py-1 text-xs bg-red-50 text-red-600 rounded-lg font-bold hover:bg-red-100">
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
}
