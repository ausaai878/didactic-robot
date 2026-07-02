import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Button from '../components/Button';
import Card from '../components/Card';
import api from '../services/api';
import { useAuthStore } from '../stores/authStore';
import MeetingRoom from '../features/meeting/MeetingRoom';

// Format a UTC DB timestamp for display in IST
function formatIST(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true
  }) + ' IST';
}

// Effective status: override DB status with time-based logic as a safety net.
function effectiveStatus(cls) {
  if (cls.status === 'completed' || cls.status === 'cancelled') return cls.status;
  if (cls.status === 'live') return 'live';
  const now = new Date();
  const start = new Date(cls.scheduled_at);
  // End time = start + duration + 15 minutes grace
  const endWithGrace = new Date(start.getTime() + ((cls.duration || 60) + 15) * 60 * 1000);
  
  if (endWithGrace < now) return 'completed';
  
  return 'scheduled';
}

// Helper: can teacher start class? (5 min before scheduled time)
function canStartClass(scheduledAt) {
  const now = new Date();
  const scheduled = new Date(scheduledAt);
  const minutesUntil = (scheduled - now) / (1000 * 60);
  return minutesUntil <= 5;
}

function formatDuration(minutes) {
  if (!minutes) return '—';
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}min` : `${h}h`;
}

export default function TeacherLiveClassPage() {
  const [searchParams] = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const [isInClass, setIsInClass] = useState(false);
  const [classInfo, setClassInfo] = useState(null);
  const [liveClasses, setLiveClasses] = useState([]);

  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingClass, setEditingClass] = useState(null);
  const [now, setNow] = useState(new Date());
  const [drawerBatch, setDrawerBatch] = useState(null);
  const [meetingLinkModal, setMeetingLinkModal] = useState(null); // { classId, current }
  const [meetingLinkInput, setMeetingLinkInput] = useState('');

  // Returns IST time 30 minutes from now as a datetime-local string
  const getISTDefault = () => {
    const now = new Date();
    const thirtyMinsLater = new Date(now.getTime() + 30 * 60 * 1000);
    const istString = thirtyMinsLater.toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' });
    return istString.slice(0, 16).replace(' ', 'T');
  };

  const [formData, setFormData] = useState({
    batch_id: '',
    title: '',
    description: '',
    scheduled_at: getISTDefault(),
    duration: 60,
    is_backlog: false,
    is_english_class: false
  });
  const navigate = useNavigate();
  const classId = searchParams.get('id');

  // Update "now" every minute to re-evaluate start button visibility
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (user) fetchData();
  }, [user]);
  
  const fetchData = async () => {
    try {
      if (!user?.id) { setLoading(false); return; }
      const [classesRes, batchesRes] = await Promise.all([
        api.get('/live-classes/teacher-classes').catch(() => ({ data: { classes: [] } })),
        api.get(`/batches/teacher/${user.id}/batches`).catch(() => ({ data: { batches: [] } }))
      ]);
      setLiveClasses(classesRes.data.classes || []);
      setBatches(batchesRes.data.batches || []);
      if (classId) {
        const found = classesRes.data.classes.find(c => c.id === parseInt(classId));
        if (found) setClassInfo(found);
      }
    } catch (error) {
      toast.error('Failed to load classes');
    } finally {
      setLoading(false);
    }
  };
  
  const handleScheduleClass = async (e) => {
    e.preventDefault();
    // Client-side: validate scheduled date is not before batch start date
    const selectedBatch = batches.find(b => String(b.id) === String(formData.batch_id));
    if (selectedBatch?.start_date) {
      const batchStart = new Date(selectedBatch.start_date);
      const scheduled = new Date(formData.scheduled_at);
      
      // For demo batches, allow scheduling up to 24 hours before the batch start date
      // to support recovery cases where the batch start was set slightly in the future.
      const threshold = selectedBatch.is_demo_batch 
        ? new Date(batchStart.getTime() - 24 * 60 * 60 * 1000)
        : batchStart;

      if (scheduled < threshold) {
        toast.error(`Class cannot be scheduled before the batch start date (${batchStart.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })})`);
        return;
      }
    }
    try {
      await api.post('/live-classes', formData);
      toast.success('Class scheduled successfully!');
      setShowScheduleModal(false);
      setFormData({ batch_id: '', title: '', description: '', scheduled_at: getISTDefault(), duration: 60, is_backlog: false, is_english_class: false });
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to schedule class');
    }
  };
  
  const handleEditClass = (classItem) => {
    setEditingClass(classItem);
    // DB stores UTC — convert to IST for the datetime-local input
    const d = new Date(classItem.scheduled_at);
    const istStr = d.toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' });
    setFormData({
      batch_id: classItem.batch_id,
      title: classItem.title,
      description: classItem.description || '',
      scheduled_at: istStr.slice(0, 16).replace(' ', 'T'),
      duration: classItem.duration,
      is_backlog: classItem.is_backlog || false,
      is_english_class: classItem.is_english_class || false
    });
    setShowEditModal(true);
  };
  
  const handleUpdateClass = async (e) => {
    e.preventDefault();
    try {
      // Send as-is — backend converts naive IST string to UTC
      await api.put(`/live-classes/${editingClass.id}`, formData);
      toast.success('Class updated successfully!');
      setShowEditModal(false);
      setEditingClass(null);
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to update class');
    }
  };
  
  const handleCancelClass = async (id) => {
    if (!confirm('Are you sure you want to cancel this class?')) return;
    try {
      await api.delete(`/live-classes/${id}`);
      toast.success('Class cancelled successfully!');
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to cancel class');
    }
  };
  
  const startClass = async (classData) => {
    if (!canStartClass(classData.scheduled_at) && classData.status !== 'live') {
      const scheduled = new Date(classData.scheduled_at);
      const minutesUntil = Math.ceil((scheduled - new Date()) / (1000 * 60));
      toast.error(`Class can only be started 5 minutes before the scheduled time. Starts in ${minutesUntil} minutes.`);
      return;
    }
    try {
      const response = await api.post(`/live-classes/${classData.id}/join`, {});
      const { 
        mediasoup_room_id, 
        external_meeting_link,
        use_external_meeting,
        meeting_platform,
        is_moderator 
      } = response.data;
      
      if (use_external_meeting) {
        setClassInfo({ 
          ...classData, 
          external_meeting_link, 
          use_external_meeting: true,
          meeting_platform: meeting_platform || 'External Meeting',
          is_moderator: true 
        });
        setIsInClass(true);
        if (external_meeting_link) {
          window.open(external_meeting_link, '_blank', 'noopener,noreferrer');
          toast.success('Class started! Meeting opened in a new tab.');
        }
        return;
      }
      
      setClassInfo({ ...classData, mediasoup_room_id, is_moderator: true });
      setIsInClass(true);
    } catch (error) {
      toast.error('Failed to start class: ' + (error.response?.data?.error || error.message));
    }
  };

  // Auto-join meeting if classId is in search query params
  useEffect(() => {
    if (!loading && classId && liveClasses.length > 0 && !isInClass) {
      const targetClass = liveClasses.find(c => String(c.id) === String(classId));
      if (targetClass) {
        const status = effectiveStatus(targetClass);
        if (status === 'live' || canStartClass(targetClass.scheduled_at)) {
          console.log('[AUTO-JOIN] Starting/rejoining class:', targetClass.id);
          // Clear query param so leaving doesn't trigger rejoin
          navigate('/dashboard/classes', { replace: true });
          startClass(targetClass);
        } else {
          toast.error('This class is not active or scheduled yet.');
          // Clear query param
          navigate('/dashboard/classes', { replace: true });
        }
      } else {
        // Clear query param if not found
        navigate('/dashboard/classes', { replace: true });
      }
    }
  }, [loading, classId, liveClasses, isInClass, navigate]);

  const handleTeacherLeave = () => {
    setIsInClass(false);
    setClassInfo(null);
    toast('You left the meeting.', { icon: 'ℹ️' });
  };

  const saveMeetingLink = async () => {
    if (!meetingLinkInput.trim()) { toast.error('Please enter a meeting link'); return; }
    try {
      new URL(meetingLinkInput.trim());
    } catch {
      toast.error('Invalid URL. Example: https://meet.google.com/abc-def-ghi');
      return;
    }
    try {
      await api.patch(`/live-classes/${meetingLinkModal.classId}/meeting-link`, {
        meeting_link: meetingLinkInput.trim(),
      });
      toast.success('Meeting link saved!');
      setLiveClasses(prev => prev.map(c =>
        c.id === meetingLinkModal.classId
          ? { ...c, external_meeting_link: meetingLinkInput.trim() }
          : c
      ));
      setMeetingLinkModal(null);
      setMeetingLinkInput('');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save meeting link');
    }
  };

  if (isInClass && classInfo) {
    // External meeting fallback (MediaSoup unavailable on Railway)
    if (classInfo.use_external_meeting) {
      return (
        <DashboardLayout>
          <div className="max-w-2xl mx-auto px-4 py-12 text-center">
            <div className="bg-white rounded-2xl shadow-xl p-8 border border-gray-100">
              <div className="text-5xl mb-4">🎥</div>
              <h2 className="text-2xl font-black mb-2">{classInfo.title || classInfo.batch_name || 'Live Class'}</h2>
              <p className="text-on-surface-variant mb-2">Class is live — students can join using the meeting link below</p>
              <p className="text-sm text-green-600 font-bold mb-6">🟢 Class marked as LIVE</p>

              <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6">
                <p className="text-sm font-bold text-blue-800 mb-2">📹 {classInfo.meeting_platform || 'External Meeting'}</p>
                {classInfo.external_meeting_link ? (
                  <>
                    <a
                      href={classInfo.external_meeting_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 underline break-all text-sm block mb-2"
                    >
                      {classInfo.external_meeting_link}
                    </a>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(classInfo.external_meeting_link);
                        toast.success('Meeting link copied!');
                      }}
                      className="text-xs bg-blue-100 hover:bg-blue-200 text-blue-700 px-3 py-1 rounded-full font-bold"
                    >
                      📋 Copy Link
                    </button>
                  </>
                ) : (
                  <p className="text-sm text-orange-600 font-bold">⚠️ No meeting link set. Use the admin panel to add one.</p>
                )}
              </div>

              <div className="flex flex-col gap-3">
                {classInfo.external_meeting_link && (
                  <a
                    href={classInfo.external_meeting_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 px-6 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl text-center transition-colors"
                  >
                    🚀 Open My Meeting Room
                  </a>
                )}
                <button
                  onClick={handleTeacherLeave}
                  className="w-full py-3 px-6 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl transition-colors"
                >
                  ← Back to Classes
                </button>
              </div>

              <div className="mt-6 p-4 bg-yellow-50 border border-yellow-200 rounded-xl text-left">
                <p className="text-xs font-bold text-yellow-800 mb-1">💡 How it works on Railway deployment:</p>
                <ol className="text-xs text-yellow-700 space-y-1 list-decimal list-inside">
                  <li>Share the meeting link with your students</li>
                  <li>Students will see this link when they click "Join Class"</li>
                  <li>To use a custom link (Zoom/Meet), ask admin to update it in class settings</li>
                </ol>
              </div>
            </div>
          </div>
        </DashboardLayout>
      );
    }

    return (
      <MeetingRoom
        classId={classInfo.id}
        batchId={classInfo.batch_id}
        isModerator={true}
        classInfo={classInfo}
        onEnded={handleTeacherLeave}
      />
    );
  }
  
  if (loading) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto">
          <div className="text-center py-12">
            <div className="text-4xl mb-4">🎥</div>
            <div className="text-on-surface-variant">Loading classes...</div>
          </div>
        </div>
      </DashboardLayout>
    );
  }
  
  const liveNow = liveClasses.filter(c => effectiveStatus(c) === 'live');
  const upcoming = liveClasses.filter(c => effectiveStatus(c) === 'scheduled');
  const past = liveClasses
    .filter(c => effectiveStatus(c) === 'completed' || effectiveStatus(c) === 'cancelled')
    .sort((a, b) => new Date(b.scheduled_at) - new Date(a.scheduled_at));
  
  return (
    <>
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto">
        <div className="flex justify-between items-center mb-8">
          <div>
            <h1 className="text-3xl font-black mb-2">Live Classes – Host Mode</h1>
            <p className="text-on-surface-variant">Schedule and host live classes for your students</p>
          </div>
          <Button onClick={() => setShowScheduleModal(true)}>📹 Schedule Class</Button>
        </div>
        
        {/* Live Now */}
        {liveNow.length > 0 && (
          <div className="mb-8">
            <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
              <span className="w-3 h-3 bg-red-500 rounded-full animate-pulse"></span>
              Live Now
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {liveNow.map((classItem) => (
                <Card key={classItem.id} className="p-6 border-2 border-red-500">
                  <div className="mb-3">
                    <div className="flex justify-between items-start mb-1">
                      <p className="text-xs font-bold text-primary uppercase tracking-wide">{classItem.batch_name}</p>
                      {classItem.is_backlog && (
                        <span className="text-[10px] font-black bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full border border-amber-200">
                          BACKLOG CLASS
                        </span>
                      )}
                    </div>
                    <h3 className="text-xl font-bold">{classItem.title}</h3>
                    {classItem.description && <p className="text-sm text-on-surface-variant mt-1">{classItem.description}</p>}
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={() => startClass(classItem)} className="flex-1 bg-red-600 hover:bg-red-700">
                      Join as Host
                    </Button>
                    <button onClick={() => {
                      setMeetingLinkModal({ classId: classItem.id, current: classItem.external_meeting_link });
                      setMeetingLinkInput(classItem.external_meeting_link || '');
                    }}
                      className="px-3 py-2 text-xs bg-purple-600 text-white rounded-lg font-bold hover:bg-purple-700 flex items-center gap-1">
                      🔗 Link
                    </button>
                    <button onClick={() => navigate(`/dashboard/batches/${classItem.batch_id}/chat`)}
                      className="px-3 py-2 text-xs bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 flex items-center gap-1 shadow-sm">
                      💬 Chat
                    </button>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}
        
        {/* Upcoming Classes */}
        {upcoming.length > 0 && (
          <div className="mb-8">
            <h2 className="text-xl font-bold mb-4">Upcoming Classes</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {upcoming.map((classItem) => {
                const canStart = canStartClass(classItem.scheduled_at);
                
                return (
                  <Card key={classItem.id} className="p-6">
                    <div className="mb-4">
                      <div className="flex justify-between items-start mb-1">
                        <p className="text-xs font-bold text-primary uppercase tracking-wide">{classItem.batch_name}</p>
                        {classItem.is_backlog && (
                          <span className="text-[10px] font-black bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full border border-amber-200">
                            BACKLOG CLASS
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg font-bold mb-1">{classItem.title}</h3>
                      {classItem.description && (
                        <p className="text-xs text-on-surface-variant line-clamp-2">{classItem.description}</p>
                      )}
                    </div>
                    
                    <div className="space-y-2 mb-4">
                      <div className="text-sm">
                        <span className="text-on-surface-variant">Scheduled: </span>
                        <span className="font-bold">{formatIST(classItem.scheduled_at)}</span>
                      </div>
                      <div className="text-sm">
                        <span className="text-on-surface-variant">Duration: </span>
                        <span className="font-bold">{classItem.duration} minutes</span>
                      </div>
                    </div>
                    
                    <div className="flex gap-2 flex-wrap">
                      {canStart ? (
                        <Button size="sm" className="flex-1" onClick={() => startClass(classItem)}>
                          🟢 Start Class
                        </Button>
                      ) : (
                        <div className="flex-1 px-3 py-2 text-xs text-center font-bold text-blue-700 bg-blue-50 rounded-lg border border-blue-200">
                          🕐 Upcoming
                        </div>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => handleEditClass(classItem)}>Edit</Button>
                      <button
                        onClick={() => {
                          setMeetingLinkModal({ classId: classItem.id, current: classItem.external_meeting_link });
                          setMeetingLinkInput(classItem.external_meeting_link || '');
                        }}
                        title="Set meeting link"
                        className="px-3 py-2 text-xs bg-purple-600 text-white rounded-lg font-bold hover:bg-purple-700 flex items-center gap-1">
                        🔗
                      </button>
                      <button onClick={() => navigate(`/dashboard/batches/${classItem.batch_id}/chat`)}
                        className="px-3 py-2 text-xs bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 flex items-center gap-1 shadow-sm">
                        💬 Chat
                      </button>
                      <button onClick={() => handleCancelClass(classItem.id)}
                        className="px-3 py-1 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-all">
                        Cancel
                      </button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        )}
        
        {liveClasses.length === 0 && (
          <Card className="p-12 text-center">
            <div className="text-4xl mb-4">🎥</div>
            <h3 className="text-xl font-bold mb-2">No classes scheduled</h3>
            <p className="text-on-surface-variant mb-4">Schedule your first live class to get started</p>
            <Button onClick={() => setShowScheduleModal(true)}>Schedule Class</Button>
          </Card>
        )}

        {/* Past Classes - Class Records grouped by batch */}
        {past.length > 0 && (
          <div className="mb-8">
            <h2 className="text-xl font-bold mb-6 text-gray-600">Class Records</h2>
            {(() => {
              // Group past classes by batch
              const byBatch = {};
              past.forEach(cls => {
                const key = cls.batch_id || 'no-batch';
                const label = cls.batch_name || 'No Batch';
                if (!byBatch[key]) byBatch[key] = { label, classes: [] };
                byBatch[key].classes.push(cls);
              });
              return (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {Object.entries(byBatch).map(([batchId, { label, classes }]) => (
                    <Card 
                      key={batchId} 
                      className="p-4 cursor-pointer hover:shadow-lg transition-all border-l-4 border-primary/30 hover:border-primary"
                      onClick={() => setDrawerBatch({ id: batchId, name: label, classes })}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="font-bold text-base text-primary truncate">{label}</h3>
                          <p className="text-xs text-on-surface-variant mt-1">
                            {classes.length} class{classes.length !== 1 ? 'es' : ''} completed
                          </p>
                          {classes[0] && (
                            <p className="text-xs text-green-600 mt-1">
                              Last: {formatIST(classes[0].scheduled_at)}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-2">
                          <span className="text-2xl">📁</span>
                          <span className="text-xs text-primary font-bold">View →</span>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              );
            })()}
          </div>
        )}
        
        {/* Class Records Drawer */}
        {drawerBatch && (
          <div className="fixed inset-0 z-50 flex justify-end" onClick={() => setDrawerBatch(null)}>
            <div className="absolute inset-0 bg-black/30 backdrop-blur-sm"></div>
            <div 
              className="relative w-full max-w-2xl h-full bg-white shadow-2xl overflow-y-auto animate-slide-in-right"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drawer Header */}
              <div className="sticky top-0 bg-white border-b px-6 py-4 flex items-center justify-between z-10">
                <div>
                  <h2 className="text-xl font-bold">{drawerBatch.name}</h2>
                  <p className="text-sm text-on-surface-variant">{drawerBatch.classes.length} class records</p>
                </div>
                <button 
                  onClick={() => setDrawerBatch(null)}
                  className="w-10 h-10 rounded-full hover:bg-gray-100 flex items-center justify-center text-2xl"
                >
                  ×
                </button>
              </div>
              
              {/* Drawer Content */}
              <div className="p-6">
                <div className="space-y-3">
                  {drawerBatch.classes.slice(0, 50).map((classItem) => (
                    <Card key={classItem.id} className="p-4">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-lg shrink-0">
                          🎬
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="font-bold text-sm truncate">{classItem.title}</h4>
                          <p className="text-xs text-on-surface-variant mt-0.5">
                            {formatIST(classItem.scheduled_at)}
                          </p>
                          <div className="flex items-center gap-3 mt-2">
                            {classItem.actual_duration_minutes ? (
                              <span className="text-xs font-bold text-green-600 bg-green-50 px-2 py-0.5 rounded-full">
                                ⏱ {formatDuration(classItem.actual_duration_minutes)}
                              </span>
                            ) : (
                              <span className="text-xs text-on-surface-variant">
                                {classItem.duration || 60} mins scheduled
                              </span>
                            )}
                            {classItem.status === 'cancelled' && (
                              <span className="text-xs font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded-full">
                                Cancelled
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
        
        {/* Schedule Modal */}
        {showScheduleModal && (
          <div className="fixed inset-0 backdrop-blur-sm bg-white/60 z-50 flex items-center justify-center p-4"
            onClick={() => setShowScheduleModal(false)}>
            <Card className="max-w-2xl w-full max-h-[90vh] flex flex-col p-6 sm:p-8 bg-white overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <h2 className="text-2xl font-black mb-6 flex-shrink-0">Schedule Live Class</h2>
              <form onSubmit={handleScheduleClass} className="flex flex-col flex-1 overflow-hidden">
                <div className="space-y-4 overflow-y-auto flex-1 pr-2 pb-4">
                  <div>
                    <label className="block text-sm font-bold mb-2">Batch</label>
                    <select required value={formData.batch_id}
                      onChange={(e) => setFormData({...formData, batch_id: e.target.value})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest">
                      <option value="">Select a batch</option>
                      {batches.map(batch => {
                        const count = parseInt(batch.student_count) || 0;
                        return (
                          <option key={batch.id} value={batch.id}>
                            {batch.name} — {batch.language} ({batch.level}) · {count} student{count !== 1 ? 's' : ''}
                          </option>
                        );
                      })}
                    </select>
                    {formData.batch_id && (() => {
                      const sel = batches.find(b => String(b.id) === String(formData.batch_id));
                      const count = parseInt(sel?.student_count) || 0;
                      const startDate = sel?.start_date ? new Date(sel.start_date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : null;
                      return (
                        <>
                          {startDate && (
                            <p className="text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 mt-2">
                              📅 Batch starts: <strong>{startDate}</strong> — classes cannot be scheduled before this date.
                            </p>
                          )}
                          {count === 0 && (
                            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-2">
                              ⚠️ This batch has no enrolled students — they won't see this class. Pick a batch with students.
                            </p>
                          )}
                        </>
                      );
                    })()}
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-2">Class Title</label>
                    <input type="text" required value={formData.title}
                      onChange={(e) => setFormData({...formData, title: e.target.value})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                      placeholder="e.g., Spanish Conversation Practice" />
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-2">Description</label>
                    <textarea rows="3" value={formData.description}
                      onChange={(e) => setFormData({...formData, description: e.target.value})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                      placeholder="What will be covered in this class..." />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-bold mb-2">Scheduled Time <span className="text-xs font-normal text-on-surface-variant">(IST – India Standard Time)</span></label>
                      <input type="datetime-local" required value={formData.scheduled_at}
                        onChange={(e) => setFormData({...formData, scheduled_at: e.target.value})}
                        className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold mb-2">Duration (minutes)</label>
                      <input type="number" required min="15" step="15" value={formData.duration || ''}
                        onChange={(e) => {
                          const val = parseInt(e.target.value);
                          setFormData({...formData, duration: isNaN(val) ? 0 : val});
                        }}
                        className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest" />
                    </div>
                  </div>
                  <div className="flex items-center gap-3 p-4 bg-amber-50 border border-amber-200 rounded-xl">
                    <input
                      type="checkbox"
                      id="is_backlog_schedule"
                      checked={formData.is_backlog}
                      onChange={(e) => setFormData({...formData, is_backlog: e.target.checked})}
                      className="w-5 h-5 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                    />
                    <label htmlFor="is_backlog_schedule" className="text-sm font-bold text-amber-900 cursor-pointer">
                      Backlog Session (No Unit Deduction)
                    </label>
                  </div>
                  <div className="flex items-center gap-3 p-4 bg-blue-50 border border-blue-200 rounded-xl">
                    <input
                      type="checkbox"
                      id="is_english_class_schedule"
                      checked={formData.is_english_class}
                      onChange={(e) => setFormData({...formData, is_english_class: e.target.checked})}
                      className="w-5 h-5 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                    />
                    <label htmlFor="is_english_class_schedule" className="text-sm font-bold text-blue-900 cursor-pointer">
                      Presentation Mode (Audio/Video & Sharing Disabled, Live Chat Only)
                    </label>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-4 pt-4 border-t border-gray-100 flex-shrink-0">
                  <Button type="submit" className="flex-1">Schedule Class</Button>
                  <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowScheduleModal(false)}>Cancel</Button>
                </div>
              </form>
            </Card>
          </div>
        )}
        
        {/* Edit Modal */}
        {showEditModal && editingClass && (
          <div className="fixed inset-0 backdrop-blur-sm bg-white/60 z-50 flex items-center justify-center p-4"
            onClick={() => setShowEditModal(false)}>
            <Card className="max-w-2xl w-full max-h-[90vh] flex flex-col p-6 sm:p-8 bg-white overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <h2 className="text-2xl font-black mb-6 flex-shrink-0">Edit Live Class</h2>
              <form onSubmit={handleUpdateClass} className="flex flex-col flex-1 overflow-hidden">
                <div className="space-y-4 overflow-y-auto flex-1 pr-2 pb-4">
                  <div>
                    <label className="block text-sm font-bold mb-2">Batch</label>
                    <select required value={formData.batch_id}
                      onChange={(e) => setFormData({...formData, batch_id: e.target.value})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest">
                      <option value="">Select a batch</option>
                      {batches.map(batch => {
                        const count = parseInt(batch.student_count) || 0;
                        return (
                          <option key={batch.id} value={batch.id}>
                            {batch.name} — {batch.language} ({batch.level}) · {count} student{count !== 1 ? 's' : ''}
                          </option>
                        );
                      })}
                    </select>
                    {formData.batch_id && (() => {
                      const sel = batches.find(b => String(b.id) === String(formData.batch_id));
                      const count = parseInt(sel?.student_count) || 0;
                      if (count === 0) return (
                        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-2">
                          ⚠️ This batch has no enrolled students — they won't see this class. Pick a batch with students.
                        </p>
                      );
                      return null;
                    })()}
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-2">Class Title</label>
                    <input type="text" required value={formData.title}
                      onChange={(e) => setFormData({...formData, title: e.target.value})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest" />
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-2">Description</label>
                    <textarea rows="3" value={formData.description}
                      onChange={(e) => setFormData({...formData, description: e.target.value})}
                      className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-bold mb-2">Scheduled Time</label>
                      <input type="datetime-local" required value={formData.scheduled_at}
                        onChange={(e) => setFormData({...formData, scheduled_at: e.target.value})}
                        className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold mb-2">Duration (minutes)</label>
                      <input type="number" required min="15" step="15" value={formData.duration || ''}
                        onChange={(e) => {
                          const val = parseInt(e.target.value);
                          setFormData({...formData, duration: isNaN(val) ? 0 : val});
                        }}
                        className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest" />
                    </div>
                  </div>
                  <div className="flex items-center gap-3 p-4 bg-amber-50 border border-amber-200 rounded-xl">
                    <input
                      type="checkbox"
                      id="is_backlog_edit"
                      checked={formData.is_backlog}
                      onChange={(e) => setFormData({...formData, is_backlog: e.target.checked})}
                      className="w-5 h-5 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                    />
                    <label htmlFor="is_backlog_edit" className="text-sm font-bold text-amber-900 cursor-pointer">
                      Backlog Session (No Unit Deduction)
                    </label>
                  </div>
                  <div className="flex items-center gap-3 p-4 bg-blue-50 border border-blue-200 rounded-xl">
                    <input
                      type="checkbox"
                      id="is_english_class_edit"
                      checked={formData.is_english_class}
                      onChange={(e) => setFormData({...formData, is_english_class: e.target.checked})}
                      className="w-5 h-5 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                    />
                    <label htmlFor="is_english_class_edit" className="text-sm font-bold text-blue-900 cursor-pointer">
                      Presentation Mode (Audio/Video & Sharing Disabled, Live Chat Only)
                    </label>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-4 pt-4 border-t border-gray-100 flex-shrink-0">
                  <Button type="submit" className="flex-1">Update Class</Button>
                  <Button type="button" variant="secondary" className="flex-1"
                    onClick={() => { setShowEditModal(false); setEditingClass(null); }}>Cancel</Button>
                </div>
              </form>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>

    {/* Meeting Link Modal */}
    {meetingLinkModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50"
        onClick={() => setMeetingLinkModal(null)}>
        <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-md w-full" onClick={e => e.stopPropagation()}>
          <h3 className="text-lg font-black mb-1">🔗 Set Meeting Link</h3>
          <p className="text-sm text-gray-500 mb-4">
            Paste your Google Meet, Zoom, or other video call link. Students will see this link when they join.
          </p>
          <input
            type="url"
            value={meetingLinkInput}
            onChange={e => setMeetingLinkInput(e.target.value)}
            placeholder="https://meet.google.com/abc-def-ghi"
            className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
            autoFocus
          />
          <div className="text-xs text-gray-400 mb-4 space-y-1">
            <p>Examples:</p>
            <p>• Google Meet: <span className="font-mono">https://meet.google.com/xxx-yyyy-zzz</span></p>
            <p>• Zoom: <span className="font-mono">https://zoom.us/j/1234567890</span></p>
          </div>
          <div className="flex gap-3">
            <button onClick={saveMeetingLink}
              className="flex-1 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-lg text-sm">
              Save Link
            </button>
            <button onClick={() => setMeetingLinkModal(null)}
              className="flex-1 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-lg text-sm">
              Cancel
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
