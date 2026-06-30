import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import { SkeletonListPage } from '../components/Skeleton';
import api from '../services/api';
import { fileUrl } from '../utils/fileUrl';

export default function AssignmentsPage() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all');
  const [batchFilter, setBatchFilter] = useState('all');
  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [comments, setComments] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewType, setPreviewType] = useState(null);
  
  useEffect(() => {
    fetchAssignments();
  }, []);
  
  const fetchAssignments = async () => {
    try {
      const response = await api.get('/assignments/my-assignments');
      setAssignments(response.data.assignments || []);
    } catch (error) {
      console.error('Error fetching assignments:', error);
      toast.error('Failed to load assignments');
    } finally {
      setLoading(false);
    }
  };
  
  const getStatusColor = (status) => {
    const colors = {
      'pending': 'amber',
      'submitted': 'blue',
      'completed': 'emerald',
    };
    return colors[status] || 'slate';
  };
  
  const getStatusLabel = (assignment) => {
    if (assignment.submission_id) return 'Submitted';
    return 'Pending';
  };
  
  const uniqueBatches = [...new Map(
    assignments.map(a => [a.batch_id, { id: a.batch_id, name: a.batch_name }])
  ).values()];

  const filteredAssignments = assignments
    .filter(a => {
      if (filter === 'pending') return !a.submission_id;
      if (filter === 'submitted') return !!a.submission_id;
      return true;
    })
    .filter(a => batchFilter === 'all' || String(a.batch_id) === String(batchFilter));
  
  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!selectedFile) {
      toast.error('Please select a file to upload');
      return;
    }
    
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('comments', comments);
      
      await api.post(`/assignments/${selectedAssignment.id}/submit`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      
      toast.success('Assignment submitted successfully!');
      setSelectedFile(null);
      setSelectedFileName('');
      setComments('');
      fetchAssignments();
      setSelectedAssignment(null);
    } catch (error) {
      console.error('Error submitting assignment:', error);
      toast.error(error.response?.data?.error || 'Failed to submit assignment');
    } finally {
      setSubmitting(false);
    }
  };
  
  const openPreview = (url, label) => {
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
          <SkeletonListPage rows={5} />
        </div>
      </DashboardLayout>
    );
  }
  
  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-black mb-2">Assignments</h1>
          <p className="text-on-surface-variant">Track and submit your course assignments</p>
        </div>
        
        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          <Card className="p-4">
            <div className="text-3xl font-black text-primary mb-1">
              {assignments.filter(a => !a.submission_id).length}
            </div>
            <div className="text-sm text-on-surface-variant">Pending</div>
          </Card>
          <Card className="p-4">
            <div className="text-3xl font-black text-blue-600 mb-1">
              {assignments.filter(a => a.submission_id).length}
            </div>
            <div className="text-sm text-on-surface-variant">Submitted</div>
          </Card>
          <Card className="p-4">
            <div className="text-3xl font-black text-emerald-600 mb-1">
              {assignments.length}
            </div>
            <div className="text-sm text-on-surface-variant">Total</div>
          </Card>
        </div>
        
        {/* Filter Tabs */}
        <div className="flex flex-wrap gap-3 mb-4 overflow-x-auto">
          {['all', 'pending', 'submitted'].map((filterOption) => (
            <button
              key={filterOption}
              onClick={() => setFilter(filterOption)}
              className={`px-6 py-2 rounded-full font-bold text-sm transition-all whitespace-nowrap ${
                filter === filterOption
                  ? 'bg-gray-800 text-white'
                  : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
              }`}
            >
              {filterOption.charAt(0).toUpperCase() + filterOption.slice(1)}
            </button>
          ))}
        </div>

        {/* Batch Filter */}
        {uniqueBatches.length > 1 && (
          <div className="mb-8 flex items-center gap-3">
            <label className="text-sm font-bold whitespace-nowrap">Filter by Batch:</label>
            <select
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              className="px-4 py-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-sm"
            >
              <option value="all">All Batches</option>
              {uniqueBatches.map(b => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
        )}
        
        {/* Assignments List */}
        {filteredAssignments.length === 0 ? (
          <Card className="p-12 text-center">
            <div className="text-4xl mb-4">📝</div>
            <h3 className="text-xl font-bold mb-2">No assignments found</h3>
            <p className="text-on-surface-variant">
              {filter === 'pending' 
                ? "You don't have any pending assignments" 
                : filter === 'submitted'
                ? "You haven't submitted any assignments yet"
                : "No assignments available"}
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {filteredAssignments.map((assignment) => {
              const dueDate = new Date(assignment.due_date);
              const now = new Date();
              const daysUntilDue = Math.ceil((dueDate - now) / (1000 * 60 * 60 * 24));
              const isUrgent = daysUntilDue <= 2 && !assignment.submission_id;
              const status = assignment.submission_id ? 'submitted' : 'pending';
              const isCompleted = assignment.batch_status === 'completed' || (assignment.batch_end_date && new Date(assignment.batch_end_date) < new Date());
              const isLocked = assignment.batch_access_status === 'locked' && !assignment.batch_is_demo && !assignment.batch_name?.toLowerCase().includes('demo') && !isCompleted;
              const isDeactivated = assignment.batch_status === 'deactivated';
              
              return (
                <Card 
                  key={assignment.id} 
                  className={`p-6 hover:shadow-2xl transition-all cursor-pointer ${isLocked || isDeactivated ? 'border border-amber-200' : ''}`}
                  onClick={() => setSelectedAssignment(assignment)}
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-start gap-3">
                      <div className="text-4xl">📝</div>
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className={`px-2 py-1 bg-${getStatusColor(status)}-100 text-${getStatusColor(status)}-700 text-[9px] font-bold rounded-full uppercase`}>
                            {getStatusLabel(assignment)}
                          </span>
                          {isUrgent && (
                            <span className="px-2 py-1 bg-red-100 text-red-700 text-[9px] font-bold rounded-full uppercase">
                              Urgent
                            </span>
                          )}
                          {isDeactivated && (
                            <span className="px-2 py-1 bg-red-100 text-red-700 text-[9px] font-bold rounded-full uppercase">
                              🚫 Restricted Access
                            </span>
                          )}
                          {isCompleted && (
                            <span className="px-2 py-1 bg-green-100 text-green-700 text-[9px] font-bold rounded-full uppercase">
                              🎓 Batch Completed
                            </span>
                          )}
                          {isLocked && !isDeactivated && (
                            <span className="px-2 py-1 bg-amber-100 text-amber-700 text-[9px] font-bold rounded-full uppercase">
                              ⏸ Batch On Hold
                            </span>
                          )}
                        </div>
                        <h3 className="text-lg font-bold mb-1">{assignment.title}</h3>
                        <p className="text-xs text-on-surface-variant">{assignment.batch_name}</p>
                      </div>
                    </div>
                  </div>
                  
                  <p className="text-sm text-on-surface-variant mb-4 line-clamp-2">
                    {assignment.description}
                  </p>
                  
                  <div className="flex items-center justify-between mb-4">
                    <div className="text-sm">
                      <span className="text-on-surface-variant">Due: </span>
                      <span className={`font-bold ${isUrgent ? 'text-error' : ''}`}>
                        {dueDate.toLocaleDateString()}
                      </span>
                    </div>
                    <div className="text-sm">
                      <span className="text-on-surface-variant">Marks: </span>
                      <span className="font-bold">{assignment.points}</span>
                    </div>
                  </div>
                  
                  <div className="flex gap-2">
                    {assignment.submission_id ? (
                      <Button size="sm" variant="secondary" className="flex-1" disabled>
                        Submitted ✓
                      </Button>
                    ) : isLocked ? (
                      <button
                        onClick={(e) => { e.stopPropagation(); navigate('/dashboard/my-payments'); }}
                        className="flex-1 px-3 py-2 text-xs font-bold rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition-colors"
                      >
                        Pay to Unlock Batch
                      </button>
                    ) : (
                      <Button 
                        size="sm" 
                        className="flex-1"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedAssignment(assignment);
                        }}
                      >
                        Submit
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
        
        {/* Assignment Detail Modal */}
        {selectedAssignment && (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-white/60"
            onClick={() => setSelectedAssignment(null)}
          >
            <Card 
              className="max-w-2xl w-full p-8 max-h-[90vh] overflow-y-auto bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-start mb-6">
                <div>
                  <h2 className="text-2xl font-black mb-2">{selectedAssignment.title}</h2>
                  <p className="text-on-surface-variant">{selectedAssignment.batch_name}</p>
                </div>
                <button 
                  onClick={() => setSelectedAssignment(null)}
                  className="text-2xl hover:bg-surface-container rounded-full w-10 h-10 flex items-center justify-center"
                >
                  ×
                </button>
              </div>
              
              <div className="space-y-4 mb-6">
                <div>
                  <h3 className="font-bold mb-2">Description</h3>
                  <p className="text-on-surface-variant">{selectedAssignment.description}</p>
                </div>

                {selectedAssignment.attachment_url && (
                  <div className="p-3 rounded-lg border border-outline-variant bg-surface-container-lowest flex items-center gap-3">
                    <span className="text-xl">📄</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold">Assignment Attachment</p>
                      <p className="text-xs text-on-surface-variant">Uploaded by your instructor</p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        onClick={() => openPreview(fileUrl(selectedAssignment.attachment_url), 'Attachment')}
                        className="text-sm font-bold text-blue-600 hover:underline whitespace-nowrap"
                      >
                        👁 Preview
                      </button>
                      <a
                        href={fileUrl(selectedAssignment.attachment_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        download
                        className="text-sm font-bold text-primary hover:underline whitespace-nowrap"
                      >
                        ⬇ Download
                      </a>
                    </div>
                  </div>
                )}
                
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <h3 className="font-bold mb-1">Due Date</h3>
                    <p className="text-on-surface-variant">
                      {new Date(selectedAssignment.due_date).toLocaleDateString()}
                    </p>
                  </div>
                  <div>
                    <h3 className="font-bold mb-1">Total Marks</h3>
                    <p className="text-on-surface-variant">{selectedAssignment.points}</p>
                  </div>
                </div>
              </div>
              
              {!selectedAssignment.submission_id && (
                <div className="border-t pt-6">
                  {selectedAssignment.batch_status === 'deactivated' ? (
                    <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-center">
                      <p className="font-bold text-red-800 mb-2">🚫 Access Restricted</p>
                      <p className="text-sm text-red-700 mb-3">You are restricted from this batch, or Contact Us for Help.</p>
                      <button 
                        onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with restricted assignments in batch: ${selectedAssignment.batch_name}`), '_blank')}
                        className="px-6 py-2 bg-red-500 text-white font-bold rounded-lg hover:bg-red-600 transition-colors text-sm">
                        Contact Us for Help
                      </button>
                    </div>
                  ) : (selectedAssignment.batch_access_status === 'locked' && selectedAssignment.batch_status !== 'completed' && !(selectedAssignment.batch_end_date && new Date(selectedAssignment.batch_end_date) < new Date())) ? (
                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-center">
                      <p className="font-bold text-amber-800 mb-2">⏸ Batch On Hold</p>
                      <p className="text-sm text-amber-700 mb-3">Assignments are unavailable while your batch is on hold. Please contact admin to replenish credits.</p>
                      <button 
                        onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with my batch on hold: ${selectedAssignment.batch_name}. I want to unlock assignments.`), '_blank')}
                        className="px-6 py-2 bg-amber-500 text-white font-bold rounded-lg hover:bg-amber-600 transition-colors text-sm">
                        Contact Admin to Unlock
                      </button>
                    </div>
                  ) : (
                    <>
                      <h3 className="font-bold mb-4">Submit Your Work</h3>
                      <form onSubmit={handleSubmit} className="space-y-4">
                        <div>
                          <label className="block text-sm font-bold mb-2">Upload File *</label>
                          <label className="flex items-center gap-3 w-full px-4 py-3 rounded-lg border-2 border-dashed border-outline-variant bg-surface-container-lowest cursor-pointer hover:border-primary hover:bg-primary/5 transition-all">
                            <span className="text-2xl">📎</span>
                            <div className="flex-1 min-w-0">
                              {selectedFile ? (
                                <div>
                                  <p className="text-sm font-bold text-primary truncate">{selectedFile.name}</p>
                                  <p className="text-xs text-on-surface-variant">
                                    {(selectedFile.size / 1024).toFixed(1)} KB · Click to change
                                  </p>
                                </div>
                              ) : (
                                <div>
                                  <p className="text-sm font-bold">Choose a file</p>
                                  <p className="text-xs text-on-surface-variant">PDF, Word, images, audio, video, any file type</p>
                                </div>
                              )}
                            </div>
                            <input
                              type="file"
                              required
                              className="hidden"
                              onChange={(e) => setSelectedFile(e.target.files[0] || null)}
                            />
                          </label>
                        </div>
                        <div>
                          <label className="block text-sm font-bold mb-2">Comments (Optional)</label>
                          <textarea 
                            rows="4"
                            value={comments}
                            onChange={(e) => setComments(e.target.value)}
                            className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                            placeholder="Add any comments for your instructor..."
                          />
                        </div>
                        <Button type="submit" className="w-full" disabled={submitting}>
                          {submitting ? 'Submitting...' : 'Submit Assignment'}
                        </Button>
                      </form>
                    </>
                  )}
                </div>
              )}
              
              {selectedAssignment.submission_id && (
                <div className="border-t pt-6">
                  <h3 className="font-bold mb-4">Your Submission</h3>
                  <div className="space-y-3">
                    <div>
                      <p className="text-sm text-on-surface-variant">Submitted on:</p>
                      <p className="font-bold">{new Date(selectedAssignment.submitted_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}</p>
                    </div>
                    {selectedAssignment.file_url && (
                      <div>
                        <p className="text-sm text-on-surface-variant mb-2">Submitted File:</p>
                        <div className="flex gap-3 items-center">
                          <button
                            onClick={() => openPreview(fileUrl(selectedAssignment.file_url), 'Submission')}
                            className="inline-flex items-center gap-2 text-blue-600 hover:underline font-bold text-sm"
                          >
                            👁 Preview
                          </button>
                          <a 
                            href={fileUrl(selectedAssignment.file_url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 text-primary hover:underline font-bold text-sm"
                          >
                            📎 Open File
                          </a>
                        </div>
                      </div>
                    )}
                    {selectedAssignment.grade !== null ? (
                      <div className="p-4 bg-emerald-50 rounded-lg border border-emerald-200">
                        <p className="text-sm text-emerald-900 font-bold mb-1">
                          ✅ Marks: {selectedAssignment.grade}/{selectedAssignment.points}
                          {selectedAssignment.letter_grade && ` • Grade: ${selectedAssignment.letter_grade}`}
                        </p>
                        {selectedAssignment.feedback && (
                          <>
                            <p className="text-xs text-emerald-800 font-bold mt-3 mb-1">Feedback from Teacher:</p>
                            <p className="text-sm text-emerald-800">{selectedAssignment.feedback}</p>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="p-3 bg-amber-50 rounded-lg border border-amber-200">
                        <p className="text-sm text-amber-800">⏳ Awaiting marks and feedback from your teacher</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </Card>
          </div>
        )}
        {/* File Preview Modal */}
        {previewUrl && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80"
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
