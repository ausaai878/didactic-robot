import { useState, useEffect } from 'react';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import LoadingSpinner from '../components/LoadingSpinner';
import H5PViewer from '../components/H5P/H5PViewer';
import { useAuthStore } from '../stores/authStore';
import api from '../services/api';
import toast from 'react-hot-toast';

export default function TeacherH5PManagement() {
  const user = useAuthStore(s => s.user);
  const [batches, setBatches] = useState([]);
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [contents, setContents] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [loadingContents, setLoadingContents] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', content_json: '', is_quiz: false, is_lesson: true });
  const [editingContent, setEditingContent] = useState(null);
  const [previewContent, setPreviewContent] = useState(null);

  useEffect(() => { fetchBatches(); }, []); // eslint-disable-line
  useEffect(() => { if (selectedBatch) fetchContents(); }, [selectedBatch]); // eslint-disable-line

  const fetchBatches = async () => {
    try {
      const res = user.role === 'admin'
        ? await api.get('/batches')
        : await api.get(`/batches/teacher/${user.id}/batches`);
      setBatches(res.data.batches || []);
    } catch { toast.error('Failed to load batches'); }
    finally { setLoadingBatches(false); }
  };

  const fetchContents = async () => {
    if (!selectedBatch) return;
    setLoadingContents(true);
    try {
      const res = await api.get(`/h5p/batch/${selectedBatch.id}`);
      setContents(res.data.h5pContent || []);
    } catch { toast.error('Failed to load H5P content'); }
    finally { setLoadingContents(false); }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedBatch) return toast.error('Please select a batch first');
    if (!form.title.trim()) return toast.error('Title is required');
    setSubmitting(true);
    try {
      if (editingContent) {
        await api.put(`/h5p/${editingContent.id}`, {
          title: form.title,
          description: form.description,
          content_json: form.content_json || '{}',
          is_quiz: form.is_quiz,
          is_lesson: form.is_lesson,
        });
        toast.success('H5P content updated!');
      } else {
        await api.post('/h5p/', {
          batch_id: selectedBatch.id,
          title: form.title,
          description: form.description,
          content_json: form.content_json || '{}',
          is_quiz: form.is_quiz,
          is_lesson: form.is_lesson,
          is_published: true,
        });
        toast.success('H5P content created!');
      }
      setForm({ title: '', description: '', content_json: '', is_quiz: false, is_lesson: true });
      setEditingContent(null);
      setShowForm(false);
      fetchContents();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save content');
    } finally { setSubmitting(false); }
  };

  const handleEdit = (content) => {
    setEditingContent(content);
    setForm({
      title: content.title,
      description: content.description || '',
      content_json: content.content_json ? JSON.stringify(content.content_json, null, 2) : '',
      is_quiz: content.is_quiz || false,
      is_lesson: content.is_lesson || false,
    });
    setShowForm(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this H5P content?')) return;
    try {
      await api.delete(`/h5p/${id}`);
      toast.success('Deleted');
      setContents(contents.filter(c => c.id !== id));
    } catch { toast.error('Failed to delete'); }
  };

  const handlePublishToggle = async (content) => {
    try {
      await api.put(`/h5p/${content.id}`, { is_published: !content.is_published });
      toast.success(content.is_published ? 'Unpublished' : 'Published');
      fetchContents();
    } catch { toast.error('Failed to update'); }
  };

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-4">
        <div className="mb-6 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-black mb-1">H5P Interactive Content</h1>
            <p className="text-sm text-gray-500">Create interactive quizzes and lessons for your batches</p>
          </div>
          {selectedBatch && (
            <Button onClick={() => { setEditingContent(null); setForm({ title: '', description: '', content_json: '', is_quiz: false, is_lesson: true }); setShowForm(!showForm); }}>
              {showForm ? 'View Content' : '+ Add Content'}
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
            <h3 className="text-lg font-bold mb-1">Select a batch to manage H5P content</h3>
            <p className="text-sm text-gray-400">Choose a batch from above to view or add interactive content</p>
          </Card>
        ) : showForm ? (
          <Card className="p-5">
            <h3 className="text-base font-bold mb-4">{editingContent ? `Edit: ${editingContent.title}` : `Add H5P Content to: ${selectedBatch.name}`}</h3>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold mb-1 text-gray-600">Title *</label>
                <input type="text" required value={form.title}
                  onChange={e => setForm({ ...form, title: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                  placeholder="e.g. Vocabulary Quiz - Unit 1" />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-gray-600">Description</label>
                <textarea rows={2} value={form.description}
                  onChange={e => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-300 resize-none"
                  placeholder="Brief description of this activity" />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-gray-600">Content JSON (optional)</label>
                <textarea rows={4} value={form.content_json}
                  onChange={e => setForm({ ...form, content_json: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-mono focus:outline-none focus:ring-2 focus:ring-gray-300 resize-none"
                  placeholder='{"params": {}, "library": "H5P.MultiChoice 1.16"}' />
              </div>
              <div className="flex gap-6">
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={form.is_quiz}
                    onChange={e => setForm({ ...form, is_quiz: e.target.checked })} />
                  Is Quiz
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={form.is_lesson}
                    onChange={e => setForm({ ...form, is_lesson: e.target.checked })} />
                  Is Lesson
                </label>
              </div>
              <div className="flex gap-3">
                <Button type="submit" disabled={submitting} className="flex-1">
                  {submitting ? 'Saving...' : editingContent ? 'Update Content' : 'Create H5P Content'}
                </Button>
                <Button type="button" variant="secondary" onClick={() => { setShowForm(false); setEditingContent(null); }}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        ) : (
          <Card className="p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">Content for: {selectedBatch.name}</h3>
              <span className="text-xs text-gray-400">{contents.length} items</span>
            </div>
            {loadingContents ? (
              <LoadingSpinner />
            ) : contents.length === 0 ? (
              <div className="text-center py-10">
                <div className="text-3xl mb-2">🎯</div>
                <p className="text-sm text-gray-400 mb-3">No H5P content yet for this batch</p>
                <Button size="sm" onClick={() => setShowForm(true)}>Add First Content</Button>
              </div>
            ) : (
              <div className="space-y-3">
                {contents.map(c => (
                  <div key={c.id} className="p-4 rounded-xl border border-gray-100 hover:border-gray-200 transition-all">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <h4 className="font-bold text-sm">{c.title}</h4>
                          {c.is_quiz && <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-bold">Quiz</span>}
                          {c.is_lesson && <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-bold">Lesson</span>}
                          <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${c.is_published ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                            {c.is_published ? 'Published' : 'Draft'}
                          </span>
                        </div>
                        {c.description && <p className="text-xs text-gray-400">{c.description}</p>}
                        <p className="text-xs text-gray-300 mt-1">{new Date(c.created_at).toLocaleDateString()}</p>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button onClick={() => setPreviewContent(c)}
                          className="px-3 py-1 text-xs bg-green-50 text-green-700 rounded-lg font-bold hover:bg-green-100">
                          View
                        </button>
                        <button onClick={() => handleEdit(c)}
                          className="px-3 py-1 text-xs bg-blue-50 text-blue-600 rounded-lg font-bold hover:bg-blue-100">
                          Edit
                        </button>
                        <button onClick={() => handlePublishToggle(c)}
                          className={`px-3 py-1 text-xs rounded-lg font-bold ${c.is_published ? 'bg-gray-100 text-gray-600 hover:bg-gray-200' : 'bg-green-50 text-green-700 hover:bg-green-100'}`}>
                          {c.is_published ? 'Unpublish' : 'Publish'}
                        </button>
                        <button onClick={() => handleDelete(c.id)}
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

      {/* H5P Preview Modal */}
      {previewContent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50" onClick={() => setPreviewContent(null)}>
          <Card className="max-w-4xl w-full max-h-[90vh] overflow-y-auto bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h2 className="text-xl font-black">{previewContent.title}</h2>
                  <p className="text-sm text-gray-500">{previewContent.description || 'No description'}</p>
                </div>
                <button onClick={() => setPreviewContent(null)} className="text-2xl w-8 h-8 flex items-center justify-center hover:bg-gray-100 rounded-full">
                  ×
                </button>
              </div>
              <div className="border rounded-xl overflow-hidden">
                <H5PViewer
                  content={previewContent}
                  onComplete={({ score }) => {
                    toast.success(`Preview completed! Score: ${Math.round(score * 100)}%`);
                  }}
                />
              </div>
              <div className="mt-4">
                <Button className="w-full" onClick={() => setPreviewContent(null)}>
                  Close Preview
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </DashboardLayout>
  );
}
