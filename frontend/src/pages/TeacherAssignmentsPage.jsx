import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import api from '../services/api';
import { useAuthStore } from '../stores/authStore';
import { fileUrl } from '../utils/fileUrl';

export default function TeacherAssignmentsPage() {
  const user = useAuthStore((state) => state.user);
  const [assignments, setAssignments] = useState([]);
  const [batches, setBatches] = useState([]);
  const [courses, setCourses] = useState([]);
  const [selectedCourse, setSelectedCourse] = useState('');
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState(null);
  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [gradingSubmission, setGradingSubmission] = useState(null);
  const [gradeForm, setGradeForm] = useState({ grade: '', feedback: '', letter_grade: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [assignmentFile, setAssignmentFile] = useState(null);
  const [editFile, setEditFile] = useState(null);
  const [batchFilter, setBatchFilter] = useState('all');
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewType, setPreviewType] = useState(null);
  const fileInputRef = useRef(null);
  const editFileInputRef = useRef(null);
  const [formData, setFormData] = useState({
    batch_id: '',
    title: '',
    description: '',
    due_date: '',
    points: 100
  });
  
  useEffect(() => {
    if (user) fetchData();
  }, [user]);
  
  const fetchData = async () => {
    try {
      if (!user?.id) { setLoading(false); return; }
      const [assignmentsRes, batchesRes, coursesRes] = await Promise.all([
        api.get('/assignments/teacher-assignments').catch(() => ({ data: { assignments: [] } })),
        api.get(`/batches/teacher/${user.id}/batches`).catch(() => ({ data: { batches: [] } })),
        api.get('/courses').catch(() => ({ data: { courses: [] } }))
      ]);
      setAssignments(assignmentsRes.data.assignments || []);
      setBatches(batchesRes.data.batches || []);

      // Extract unique languages from batches
      const uniqueLanguages = [];
      const seenLangs = new Set();
      batchesRes.data.batches?.forEach(batch => {
        if (batch.language && !seenLangs.has(batch.language)) {
          seenLangs.add(batch.language);
          uniqueLanguages.push({
            id: batch.language,
            title: batch.language
          });
        }
      });
      setCourses(uniqueLanguages);
    } catch (error) {
      toast.error('Failed to load data');
    } finally {
      setLoading(false);
    }
  };
  
  const handleCreateAssignment = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (assignmentFile) {
        const formDataWithFile = new FormData();
        formDataWithFile.append('batch_id', formData.batch_id);
        formDataWithFile.append('title', formData.title);
        formDataWithFile.append('description', formData.description);
        formDataWithFile.append('due_date', formData.due_date);
        formDataWithFile.append('points', formData.points);
        formDataWithFile.append('file', assignmentFile);
        await api.post('/assignments', formDataWithFile, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
      } else {
        await api.post('/assignments', formData);
      }
      toast.success('Assignment created successfully!');
      setShowCreateModal(false);
      resetForm();
      setAssignmentFile(null);
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to create assignment');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditAssignment = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (editFile) {
        const formDataWithFile = new FormData();
        formDataWithFile.append('title', formData.title);
        formDataWithFile.append('description', formData.description);
        formDataWithFile.append('due_date', formData.due_date);
        formDataWithFile.append('points', formData.points);
        formDataWithFile.append('file', editFile);
        await api.put(`/assignments/${editingAssignment.id}`, formDataWithFile, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
      } else {
        await api.put(`/assignments/${editingAssignment.id}`, formData);
      }
      toast.success('Assignment updated successfully!');
      setEditingAssignment(null);
      resetForm();
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to update assignment');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseAssignment = async (assignment) => {
    if (!confirm(`Close assignment "${assignment.title}"? Students will no longer be able to submit.`)) return;
    try {
      await api.put(`/assignments/${assignment.id}`, { due_date: new Date(Date.now() - 1000).toISOString() });
      toast.success('Assignment closed');
      fetchData();
    } catch (error) {
      toast.error('Failed to close assignment');
    }
  };

  const handleDeleteAssignment = async (assignment) => {
    if (!confirm(`Delete assignment "${assignment.title}"? This cannot be undone.`)) return;
    try {
      await api.delete(`/assignments/${assignment.id}`);
      toast.success('Assignment deleted');
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to delete assignment');
    }
  };

  const openEditModal = (assignment) => {
    setEditingAssignment(assignment);
    const dueDate = new Date(assignment.due_date);
    const formatted = dueDate.toISOString().slice(0, 16);
    setFormData({
      batch_id: assignment.batch_id,
      title: assignment.title,
      description: assignment.description,
      due_date: formatted,
      points: assignment.points
    });
  };

  const resetForm = () => {
    setFormData({ batch_id: '', title: '', description: '', due_date: '', points: 100 });
    setAssignmentFile(null);
    setEditFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (editFileInputRef.current) editFileInputRef.current.value = '';
  };
  
  const viewSubmissions = async (assignment) => {
    setSelectedAssignment(assignment);
    setLoadingSubmissions(true);
    setSubmissions([]);
    try {
      const response = await api.get(`/assignments/${assignment.id}/submissions`);
      setSubmissions(response.data.submissions || []);
    } catch (error) {
      toast.error('Failed to load submissions');
    } finally {
      setLoadingSubmissions(false);
    }
  };
  
  const handleGradeSubmission = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await api.post(`/assignments/submissions/${gradingSubmission.id}/grade`, gradeForm);
      toast.success('Submission graded successfully!');
      setGradingSubmission(null);
      setGradeForm({ grade: '', feedback: '', letter_grade: '' });
      viewSubmissions(selectedAssignment);
    } catch (error) {
      toast.error('Failed to grade submission');
    } finally {
      setIsSubmitting(false);
    }
  };

  const getBatchName = (batchId) => {
    const batch = batches.find(b => b.id === batchId || b.id === parseInt(batchId));
    return batch?.name || '';
  };
  
  const openPreview = (url) => {
    const ext = url.split('?')[0].split('.').pop().toLowerCase();
    const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'];
    const videoExts = ['mp4', 'webm', 'mov'];
    const audioExts = ['mp3', 'wav', 'ogg', 'm4a'];
    if (imageExts.includes(ext)) setPreviewType('image');
    else if (videoExts.includes(ext)) setPreviewType('video');
    else if (audioExts.includes(ext)) setPreviewType('audio');
    else if (ext === 'pdf') setPreviewType('pdf');
    else setPreviewType('other');
    setPreviewUrl(url);
  };

  if (loading) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto">
          <div className="text-center py-12">
            <div className="text-4xl mb-4">📝</div>
            <div className="text-on-surface-variant">Loading assignments...</div>
          </div>
        </div>
      </DashboardLayout>
    );
  }
  
  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto">
        <div className="flex justify-between items-center mb-8">
          <div>
            <h1 className="text-3xl font-black mb-2">Assignment Management</h1>
            <p className="text-on-surface-variant">Create and manage assignments for your batches</p>
          </div>
          <Button onClick={() => { resetForm(); setShowCreateModal(true); }}>
            + Create Assignment
          </Button>
        </div>

        {/* Batch Filter */}
        {batches.length > 0 && (
          <div className="mb-6 flex items-center gap-3">
            <label className="text-sm font-bold whitespace-nowrap">Filter by Batch:</label>
            <select
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              className="px-4 py-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-sm"
            >
              <option value="all">All Batches</option>
              {batches.map(batch => (
                <option key={batch.id} value={batch.id}>
                  {batch.name} — {batch.language} {batch.level}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Assignments List */}
        {(() => {
          const filteredAssignments = batchFilter !== 'all'
            ? assignments.filter(a => String(a.batch_id) === String(batchFilter))
            : assignments;

          if (filteredAssignments.length === 0) {
            return (
              <Card className="p-12 text-center">
                <div className="text-4xl mb-4">📝</div>
                <h3 className="text-xl font-bold mb-2">
                  {batchFilter !== 'all' ? 'No assignments for this batch' : 'No assignments yet'}
                </h3>
                <p className="text-on-surface-variant mb-4">
                  {batchFilter !== 'all' ? 'Create an assignment or select a different batch' : 'Create your first assignment to get started'}
                </p>
                <Button onClick={() => setShowCreateModal(true)}>Create Assignment</Button>
              </Card>
            );
          }

          return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {filteredAssignments.map((assignment) => {
              const dueDate = new Date(assignment.due_date);
              const isPast = dueDate < new Date();
              const allGraded = (parseInt(assignment.submission_count) || 0) > 0 &&
                (parseInt(assignment.pending_count) || 0) === 0;
              const batchName = assignment.batch_name || getBatchName(assignment.batch_id);
              
              return (
                <Card key={assignment.id} className="p-6 hover:shadow-2xl transition-all">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-start gap-3">
                      <div className="text-4xl">📝</div>
                      <div>
                        {/* Batch name first, then assignment title */}
                        <p className="text-xs font-bold text-primary mb-0.5 uppercase tracking-wide">
                          {batchName}
                        </p>
                        <h3 className="text-lg font-bold">{assignment.title}</h3>
                      </div>
                    </div>
                    <span className={`px-2 py-1 ${isPast ? 'bg-slate-100 text-slate-700' : 'bg-emerald-100 text-emerald-700'} text-[9px] font-bold rounded-full uppercase`}>
                      {isPast ? 'Closed' : 'Active'}
                    </span>
                  </div>
                  
                  <p className="text-sm text-on-surface-variant mb-4 line-clamp-2">
                    {assignment.description}
                  </p>

                  {assignment.file_url && (
                    <div className="mb-4 p-2 bg-blue-50 rounded-lg flex items-center gap-2">
                      <span className="text-lg">📎</span>
                      <span className="text-xs font-bold text-blue-700 flex-1">File attached</span>
                      <button
                        onClick={(e) => { e.stopPropagation(); openPreview(fileUrl(assignment.file_url)); }}
                        className="text-xs font-bold text-blue-600 hover:underline"
                      >
                        👁 Preview
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-4 mb-4">
                    <div>
                      <div className="text-xs text-on-surface-variant">Due Date</div>
                      <div className="text-sm font-bold">{dueDate.toLocaleDateString()}</div>
                    </div>
                    <div>
                      <div className="text-xs text-on-surface-variant">Total Marks</div>
                      <div className="text-sm font-bold">{assignment.points}</div>
                    </div>
                    <div>
                      <div className="text-xs text-on-surface-variant">Submissions</div>
                      <div className="text-sm font-bold">{assignment.submission_count || 0}</div>
                    </div>
                    <div>
                      <div className="text-xs text-on-surface-variant">Pending</div>
                      <div className="text-sm font-bold text-amber-600">{assignment.pending_count || 0}</div>
                    </div>
                  </div>
                  
                  <div className="flex gap-2 flex-wrap">
                    <Button 
                      size="sm" 
                      className="flex-1"
                      onClick={() => viewSubmissions(assignment)}
                    >
                      View Submissions
                    </Button>
                    <Button 
                      size="sm" 
                      variant="secondary"
                      onClick={() => openEditModal(assignment)}
                    >
                      Edit
                    </Button>
                    <button
                      onClick={() => handleDeleteAssignment(assignment)}
                      className="px-3 py-1 text-xs text-red-600 hover:bg-red-50 rounded-lg font-bold transition-all"
                    >
                      Delete
                    </button>
                    {isPast && (
                      <button
                        onClick={() => handleCloseAssignment(assignment)}
                        className="px-3 py-1 text-xs text-gray-500 hover:bg-gray-50 rounded-lg font-bold transition-all border border-gray-200"
                      >
                        Close
                      </button>
                    )}
                    {allGraded && !isPast && (
                      <button
                        onClick={() => handleCloseAssignment(assignment)}
                        className="px-3 py-1 text-xs text-green-600 hover:bg-green-50 rounded-lg font-bold transition-all border border-green-200"
                        title="All submissions graded — close assignment"
                      >
                        ✓ Close
                      </button>
                    )}
                  </div>
                </Card>
              );
            })}
            </div>
          );
        })()}
        {/* Create Assignment Modal */}
        {showCreateModal && (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-white/60"
            onClick={() => setShowCreateModal(false)}
          >
            <Card 
              className="max-w-2xl w-full p-6 bg-white shadow-2xl max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
              style={{ maxHeight: 'calc(100vh - 2rem)' }}
            >
              <h2 className="text-2xl font-black mb-6">Create New Assignment</h2>
              <form onSubmit={handleCreateAssignment} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-2">Batch <span className="text-red-500">*</span></label>
                  <select 
                    required
                    value={formData.batch_id}
                    onChange={(e) => setFormData({...formData, batch_id: e.target.value})}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                  >
                    <option value="">Select a batch</option>
                    {batches.map(batch => (
                      <option key={batch.id} value={batch.id}>
                        {batch.name} - {batch.language} ({batch.level})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">Title <span className="text-red-500">*</span></label>
                  <input 
                    type="text" required
                    value={formData.title}
                    onChange={(e) => setFormData({...formData, title: e.target.value})}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    placeholder="e.g., Spanish Essay: Mi Familia"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">Description <span className="text-red-500">*</span></label>
                  <textarea
                    rows="4" required
                    value={formData.description}
                    onChange={(e) => setFormData({...formData, description: e.target.value})}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    placeholder="Assignment instructions..."
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold mb-2">Due Date <span className="text-red-500">*</span></label>
                    <input
                      type="datetime-local" required
                      value={formData.due_date}
                      onChange={(e) => setFormData({...formData, due_date: e.target.value})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-2">Total Marks <span className="text-red-500">*</span></label>
                    <input
                      type="number" required min="1"
                      value={formData.points}
                      onChange={(e) => setFormData({...formData, points: parseInt(e.target.value)})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">Assignment File <span className="text-on-surface-variant font-normal">(optional)</span></label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    onChange={(e) => setAssignmentFile(e.target.files[0] || null)}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    accept=".pdf,.doc,.docx,.txt,.zip,.mp3,.mp4"
                  />
                  <p className="text-xs text-on-surface-variant mt-1">Upload materials for students (PDF, Word, audio, video)</p>
                  {assignmentFile && (
                    <p className="text-sm font-bold text-primary mt-1">Selected: {assignmentFile.name}</p>
                  )}
                </div>
                <div className="flex gap-4">
                  <Button type="submit" className="flex-1" disabled={isSubmitting}>
                    {isSubmitting ? 'Creating...' : 'Create Assignment'}
                  </Button>
                  <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowCreateModal(false)}>Cancel</Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Edit Assignment Modal */}
        {editingAssignment && (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-white/60"
            onClick={() => { setEditingAssignment(null); resetForm(); }}
          >
            <Card 
              className="max-w-2xl w-full p-6 bg-white shadow-2xl max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
              style={{ maxHeight: 'calc(100vh - 2rem)' }}
            >
              <h2 className="text-2xl font-black mb-6">Edit Assignment</h2>
              <form onSubmit={handleEditAssignment} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-2">Batch</label>
                  <select
                    required
                    value={formData.batch_id}
                    onChange={(e) => setFormData({...formData, batch_id: e.target.value})}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    disabled={editingAssignment}
                  >
                    <option value="">Select a batch</option>
                    {batches.map(batch => (
                      <option key={batch.id} value={batch.id}>
                        {batch.name} - {batch.language} ({batch.level})
                      </option>
                    ))}
                  </select>
                  {editingAssignment && (
                    <p className="text-xs text-on-surface-variant mt-1">Batch cannot be changed after creation</p>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">Title</label>
                  <input 
                    type="text" required
                    value={formData.title}
                    onChange={(e) => setFormData({...formData, title: e.target.value})}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">Description</label>
                  <textarea
                    rows="4" required
                    value={formData.description}
                    onChange={(e) => setFormData({...formData, description: e.target.value})}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold mb-2">Due Date</label>
                    <input
                      type="datetime-local" required
                      value={formData.due_date}
                      onChange={(e) => setFormData({...formData, due_date: e.target.value})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-2">Total Marks</label>
                    <input
                      type="number" required min="1"
                      value={formData.points}
                      onChange={(e) => setFormData({...formData, points: parseInt(e.target.value)})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">Assignment File (optional)</label>
                  <input
                    ref={editFileInputRef}
                    type="file"
                    onChange={(e) => setEditFile(e.target.files[0] || null)}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    accept=".pdf,.doc,.docx,.txt,.zip,.mp3,.mp4"
                  />
                  <p className="text-xs text-on-surface-variant mt-1">Upload new file to replace existing one</p>
                  {editingAssignment?.file_url && !editFile && (
                    <p className="text-sm font-bold text-green-600 mt-1">Current file attached</p>
                  )}
                  {editFile && (
                    <p className="text-sm font-bold text-primary mt-1">New file selected: {editFile.name}</p>
                  )}
                </div>
                <div className="flex gap-4">
                  <Button type="submit" className="flex-1" disabled={isSubmitting}>
                    {isSubmitting ? 'Updating...' : 'Update Assignment'}
                  </Button>
                  <Button type="button" variant="secondary" className="flex-1" onClick={() => { setEditingAssignment(null); resetForm(); }}>Cancel</Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Submissions Modal */}
        {selectedAssignment && (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-white/60"
            onClick={() => { setSelectedAssignment(null); setSubmissions([]); }}
          >
            <Card 
              className="max-w-6xl w-full p-8 max-h-[90vh] overflow-y-auto bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
              style={{ maxHeight: 'calc(100vh - 2rem)' }}
            >
              <div className="flex justify-between items-start mb-6">
                <div>
                  <p className="text-xs font-bold text-primary uppercase tracking-wide mb-1">
                    {selectedAssignment.batch_name || getBatchName(selectedAssignment.batch_id)}
                  </p>
                  <h2 className="text-2xl font-black mb-1">{selectedAssignment.title}</h2>
                  <p className="text-on-surface-variant text-sm">
                    {submissions.length} Submission{submissions.length !== 1 ? 's' : ''}
                  </p>
                </div>
                <button 
                  onClick={() => { setSelectedAssignment(null); setSubmissions([]); }}
                  className="text-2xl hover:bg-surface-container rounded-full w-10 h-10 flex items-center justify-center"
                >×</button>
              </div>
              
              {loadingSubmissions ? (
                <div className="text-center py-12">
                  <div className="text-4xl mb-4">⏳</div>
                  <div className="text-on-surface-variant">Loading submissions...</div>
                </div>
              ) : submissions.length === 0 ? (
                <div className="text-center py-12">
                  <div className="text-4xl mb-4">📭</div>
                  <h3 className="text-xl font-bold mb-2">No submissions yet</h3>
                </div>
              ) : (
                <div className="space-y-4">
                  {submissions.map((submission) => (
                    <Card key={submission.id} className="p-6 bg-surface-container">
                      <div className="flex items-start justify-between mb-4">
                        <div>
                          <h3 className="font-bold text-lg">{submission.student_name}</h3>
                          <p className="text-xs text-on-surface-variant mt-1">
                            Submitted: {new Date(submission.submitted_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                          </p>
                        </div>
                        {submission.grade !== null ? (
                          <div className="text-right">
                            <div className="text-2xl font-black text-primary">
                              {submission.grade}/{selectedAssignment.points}
                            </div>
                            {submission.letter_grade && (
                              <div className="text-sm font-bold text-blue-600">Grade: {submission.letter_grade}</div>
                            )}
                            <span className="text-xs bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full">Graded</span>
                          </div>
                        ) : (
                          <span className="text-xs bg-amber-100 text-amber-700 px-2 py-1 rounded-full">Pending</span>
                        )}
                      </div>
                      
                      {submission.comments && (
                        <div className="mb-4 p-3 bg-white rounded-lg">
                          <p className="text-xs font-bold text-on-surface-variant mb-1">Student Comments:</p>
                          <p className="text-sm">{submission.comments}</p>
                        </div>
                      )}
                      
                      {/* View submission file */}
                      {submission.file_url && (
                        <div className="mb-4">
                          <p className="text-xs font-bold text-on-surface-variant mb-1">Submitted File:</p>
                          <div className="flex gap-3 items-center">
                            <button
                              onClick={() => openPreview(fileUrl(submission.file_url))}
                              className="inline-flex items-center gap-2 text-blue-600 hover:underline text-sm font-bold"
                            >
                              👁 Preview
                            </button>
                            <a 
                              href={fileUrl(submission.file_url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 text-primary hover:underline text-sm font-bold"
                            >
                              📎 Open File
                            </a>
                          </div>
                        </div>
                      )}
                      
                      {submission.feedback && (
                        <div className="mb-4 p-3 bg-blue-50 rounded-lg">
                          <p className="text-xs font-bold text-blue-900 mb-1">Your Feedback:</p>
                          <p className="text-sm text-blue-800">{submission.feedback}</p>
                        </div>
                      )}
                      
                      <Button 
                        size="sm"
                        onClick={() => {
                          setGradingSubmission(submission);
                          setGradeForm({
                            grade: submission.grade || '',
                            feedback: submission.feedback || '',
                            letter_grade: submission.letter_grade || ''
                          });
                        }}
                      >
                        {submission.grade !== null ? 'Update Marks' : 'Give Marks'}
                      </Button>
                    </Card>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}
        
        {/* Grading Modal */}
        {gradingSubmission && (
          <div 
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 backdrop-blur-sm bg-white/60"
            onClick={() => { setGradingSubmission(null); setGradeForm({ grade: '', feedback: '', letter_grade: '' }); }}
          >
            <Card 
              className="max-w-2xl w-full p-8 bg-white shadow-2xl max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
              style={{ maxHeight: 'calc(100vh - 2rem)' }}
            >
              <h2 className="text-2xl font-black mb-6">Give Marks & Feedback</h2>
              <div className="mb-6">
                <p className="text-sm text-on-surface-variant">Student: <span className="font-bold">{gradingSubmission.student_name}</span></p>
                <p className="text-sm text-on-surface-variant">Assignment: <span className="font-bold">{selectedAssignment?.title}</span></p>
              </div>
              
              <form onSubmit={handleGradeSubmission} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold mb-2">
                      Marks (out of {selectedAssignment?.points})
                    </label>
                    <input 
                      type="number" required
                      min="0" max={selectedAssignment?.points}
                      value={gradeForm.grade}
                      onChange={(e) => setGradeForm({...gradeForm, grade: e.target.value})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                      placeholder={`0-${selectedAssignment?.points}`}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-2">
                      Grade (optional, e.g. A, B+, C)
                    </label>
                    <input 
                      type="text"
                      value={gradeForm.letter_grade}
                      onChange={(e) => setGradeForm({...gradeForm, letter_grade: e.target.value})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                      placeholder="e.g. A, B+, Pass"
                      maxLength={5}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">Feedback</label>
                  <textarea 
                    rows="6"
                    value={gradeForm.feedback}
                    onChange={(e) => setGradeForm({...gradeForm, feedback: e.target.value})}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                    placeholder="Provide feedback to the student..."
                  />
                </div>
                <div className="flex gap-4">
                  <Button type="submit" className="flex-1" disabled={isSubmitting}>
                    {isSubmitting ? 'Submitting...' : 'Submit Marks'}
                  </Button>
                  <Button 
                    type="button" variant="secondary" className="flex-1"
                    onClick={() => { setGradingSubmission(null); setGradeForm({ grade: '', feedback: '', letter_grade: '' }); }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* File Preview Modal */}
        {previewUrl && (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80"
            onClick={() => { setPreviewUrl(null); setPreviewType(null); }}
          >
            <div
              className="relative max-w-4xl w-full max-h-[90vh] bg-white rounded-2xl overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center px-4 py-3 border-b">
                <p className="font-bold text-sm">File Preview</p>
                <div className="flex gap-3 items-center">
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    download
                    className="text-sm font-bold text-primary hover:underline"
                  >
                    ⬇ Download
                  </a>
                  <button
                    onClick={() => { setPreviewUrl(null); setPreviewType(null); }}
                    className="text-2xl hover:bg-surface-container rounded-full w-8 h-8 flex items-center justify-center"
                  >×</button>
                </div>
              </div>
              <div className="overflow-auto max-h-[80vh] flex items-center justify-center bg-gray-50 p-4">
                {previewType === 'image' && (
                  <img src={previewUrl} alt="Preview" className="max-w-full max-h-[70vh] object-contain rounded-lg" />
                )}
                {previewType === 'pdf' && (
                  <iframe 
                    src={typeof window !== 'undefined' && window.AndroidBridge ? `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(previewUrl)}` : previewUrl} 
                    className="w-full h-[70vh] rounded-lg" 
                    title="PDF Preview" 
                  />
                )}
                {previewType === 'video' && (
                  <video src={previewUrl} controls className="max-w-full max-h-[70vh] rounded-lg" />
                )}
                {previewType === 'audio' && (
                  <audio src={previewUrl} controls className="w-full" />
                )}
                {previewType === 'other' && (
                  <div className="text-center py-12">
                    <div className="text-5xl mb-4">📄</div>
                    <p className="font-bold mb-2">Preview not available for this file type</p>
                    <a href={previewUrl} target="_blank" rel="noopener noreferrer" download
                      className="text-primary font-bold hover:underline">
                      ⬇ Download to view
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
