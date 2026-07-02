import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Button from '../components/Button';
import Card from '../components/Card';
import { SkeletonCard, SkeletonLine } from '../components/Skeleton';
import api from '../services/api';
import { useAuthStore } from '../stores/authStore';
import MeetingRoom from '../features/meeting/MeetingRoom';
// Parse a naive IST timestamp string from the DB into a proper JS Date (UTC)
function parseIST(dateStr) {
  // DB now stores proper UTC — just parse directly
  return new Date(dateStr);
}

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
// If DB says 'live' or 'scheduled' but the class end time has passed → treat as 'completed'.
// If DB says 'scheduled' but start time is within 5 min or past → treat as 'live' for join purposes.
function effectiveStatus(cls) {
  if (cls.status === 'completed' || cls.status === 'cancelled') return cls.status;
  if (cls.status === 'live') return 'live';
  const now = new Date();
  const start = new Date(cls.scheduled_at);
  const end = new Date(start.getTime() + ((cls.duration || 60) + 15) * 60 * 1000); // 15 mins grace period
  if (end < now) return 'completed'; // class window has passed
  return 'scheduled';
}

// Can student join? ONLY when class is already live (teacher has joined and started it).
// Students cannot join early — they must wait for the teacher to start the class.
function canJoinClass(scheduledAt, status) {
  if (status === 'live') return true;
  return false; // Students wait until teacher starts (status becomes 'live')
}

export default function LiveClassPage() {
  const [searchParams] = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const [isInClass, setIsInClass] = useState(false);
  const [classInfo, setClassInfo] = useState(null);
  const [liveClasses, setLiveClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(new Date());
  const [recordingModal, setRecordingModal] = useState(null);
  const [recordings, setRecordings] = useState([]);
  const [loadingRecordings, setLoadingRecordings] = useState(false);
  const [recordingsEnabled] = useState(true);
  const [pastClassesModal, setPastClassesModal] = useState(null);
  const navigate = useNavigate();
  const classId = searchParams.get('id');

  // Refresh "now" every 30 seconds to update join button visibility
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(interval);
  }, []);
  
  useEffect(() => {
    fetchClasses();

    // Poll every 20s to pick up status changes (teacher ending class)
    const pollInterval = setInterval(() => {
      fetchClasses();
    }, 20000);
    // Always clear the interval on unmount — prevents stale polls after leaving class
    return () => clearInterval(pollInterval);
  }, []); // eslint-disable-line
  
  const fetchClasses = async () => {
    try {
      const response = await api.get('/live-classes/my-classes');
      const classes = response.data.classes || [];
      setLiveClasses(classes);
      if (classId) {
        const found = classes.find(c => c.id === parseInt(classId));
        if (found) setClassInfo(found);
      }
      // If currently in a class and it's been marked completed, auto-leave
      if (classInfo && isInClass) {
        const current = classes.find(c => c.id === classInfo.id);
        if (current && current.status === 'completed') {
          toast('Class has ended', { icon: '🏁' });
          leaveClass();
        }
      }
    } catch (error) {
      toast.error('Failed to load classes');
    } finally {
      setLoading(false);
    }
  };

  const openRecordings = async (batchId, batchName) => {
    setRecordingModal({ batchId, batchName });
    setLoadingRecordings(true);
    setRecordings([]);
    try {
      const response = await api.get(`/recordings/batch/${batchId}`);
      setRecordings(response.data.recordings || []);
    } catch (error) {
      toast.error('Failed to load recordings');
    } finally {
      setLoadingRecordings(false);
    }
  };
  
  const initiateJoinClass = (classData) => {
    if (classData.batch_status === 'deactivated') {
      toast.error('You are restricted from joining this class. Please Contact Us for Help.');
      return;
    }
    if (!canJoinClass(classData.scheduled_at, classData.status)) {
      toast.error('Waiting for teacher to start the class. You can join once the teacher has started the session.');
      return;
    }
    // Join directly with user's real name - no dialog needed
    joinClass(classData);
  };
  
  const joinClass = async (classData) => {
    try {
      const response = await api.post(`/live-classes/${classData.id}/join`, {});
      const { 
        mediasoup_room_id, 
        external_meeting_link, 
        use_external_meeting, 
        meeting_platform,
        is_moderator, 
        class: cls,
        message
      } = response.data;
      
      if (use_external_meeting && external_meeting_link) {
        // Show external meeting modal
        toast.success(message || 'Redirecting to external meeting...', { duration: 4000 });
        
        // Open external meeting in new tab
        window.open(external_meeting_link, '_blank', 'noopener,noreferrer');
        
        // Set class info for UI display but don't enter full meeting mode
        setClassInfo({ 
          ...classData, 
          external_meeting_link, 
          use_external_meeting: true, 
          meeting_platform: meeting_platform || 'External Meeting',
          is_moderator 
        });
        setIsInClass(true);
        
        return;
      }
      
      // Regular MediaSoup meeting
      setClassInfo({ ...classData, mediasoup_room_id, is_moderator });
      setIsInClass(true);
    } catch (error) {
      const errData = error.response?.data;
      if (errData?.code === 'INSUFFICIENT_CREDITS' || errData?.code === 'ACCESS_LOCKED') {
        toast.error('Your class credits are exhausted. Please make a payment to continue.', { duration: 5000 });
        navigate('/dashboard/my-payments');
        return;
      }
      if (errData?.code === 'DEMO_EXPIRED') {
        toast.error('Your demo session has expired.');
        return;
      }
      toast.error('Failed to join class: ' + (errData?.error || error.message));
    }
  };

  // Auto-join meeting if classId is in search query params
  useEffect(() => {
    if (!loading && classId && liveClasses.length > 0 && !isInClass) {
      const targetClass = liveClasses.find(c => String(c.id) === String(classId));
      if (targetClass) {
        if (targetClass.status === 'live') {
          console.log('[AUTO-JOIN] Student joining class:', targetClass.id);
          // Clear query param so leaving doesn't trigger rejoin
          navigate('/dashboard/classes', { replace: true });
          initiateJoinClass(targetClass);
        } else {
          toast.error('Waiting for teacher to start the class.');
          // Clear query param
          navigate('/dashboard/classes', { replace: true });
        }
      } else {
        // Clear query param if not found
        navigate('/dashboard/classes', { replace: true });
      }
    }
  }, [loading, classId, liveClasses, isInClass, navigate]);

  useEffect(() => {
    if (!isInClass || !classInfo) return;
    // MeetingRoom handles the full meeting lifecycle — nothing to do here
  }, [isInClass]);
  
  const leaveClass = () => {
    setIsInClass(false);
    setClassInfo(null);
    setTimeout(() => { navigate('/dashboard'); }, 300);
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
              <p className="text-on-surface-variant mb-6">Your class is hosted on an external video platform</p>

              <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6">
                <p className="text-sm font-bold text-blue-800 mb-1">📹 {classInfo.meeting_platform || 'External Meeting'}</p>
                {classInfo.external_meeting_link ? (
                  <a
                    href={classInfo.external_meeting_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 underline break-all text-sm"
                  >
                    {classInfo.external_meeting_link}
                  </a>
                ) : (
                  <p className="text-sm text-blue-600">Waiting for teacher to start the meeting...</p>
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
                    🚀 Open Meeting Room
                  </a>
                )}
                <button
                  onClick={leaveClass}
                  className="w-full py-3 px-6 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl transition-colors"
                >
                  ← Back to Classes
                </button>
              </div>

              <p className="text-xs text-gray-400 mt-4">
                The meeting link will open in a new tab. Return here after the class ends.
              </p>
            </div>
          </div>
        </DashboardLayout>
      );
    }

    return (
      <MeetingRoom
        classId={classInfo.id}
        batchId={classInfo.batch_id}
        isModerator={!!classInfo.is_moderator}
        classInfo={classInfo}
        onEnded={leaveClass}
      />
    );
  }
  
  if (loading) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto">
          <div className="space-y-4">
            <SkeletonLine width="w-48" height="h-8" />
            <SkeletonLine width="w-72" height="h-4" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
              {[1,2,3,4].map(i => <SkeletonCard key={i} />)}
            </div>
          </div>
        </div>
      </DashboardLayout>
    );
  }
  
  const liveNow = liveClasses.filter(c => effectiveStatus(c) === 'live');
  const scheduled = liveClasses.filter(c => effectiveStatus(c) === 'scheduled');
  const past = liveClasses
    .filter(c => effectiveStatus(c) === 'completed')
    .sort((a, b) => new Date(b.scheduled_at) - new Date(a.scheduled_at));
  
  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-black mb-2">Live Classes</h1>
          <p className="text-on-surface-variant">Join live interactive sessions with your instructors</p>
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
                  <div className="mb-4">
                    <div className="flex justify-between items-start mb-1">
                      <p className="text-xs font-bold text-primary uppercase tracking-wide">{classItem.batch_name}</p>
                      {classItem.is_backlog && (
                        <span className="text-[10px] font-black bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full border border-amber-200">
                          BACKLOG CLASS
                        </span>
                      )}
                    </div>
                    <h3 className="text-xl font-bold mb-1">{classItem.title}</h3>
                    {classItem.description && <p className="text-sm text-on-surface-variant">{classItem.description}</p>}
                  </div>
                  <div className="flex gap-2">
                    {classItem.batch_status === 'deactivated' ? (
                      <div className="flex-1 flex flex-col gap-2">
                        <div className="px-3 py-2 text-xs text-center font-bold text-red-700 bg-red-50 rounded-lg border border-red-200">
                          🚫 Restricted Access
                        </div>
                        <button onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with restricted access to live classes in batch: ${classItem.batch_name}`), '_blank')}
                          className="w-full px-3 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors">
                          📞 Contact Us for Help
                        </button>
                      </div>
                    ) : (classItem.batch_access_status === 'locked' && !classItem.batch_is_demo && !classItem.batch_name?.toLowerCase().includes('demo')) ? (
                      <div className="flex-1 flex flex-col gap-2">
                        <div className="px-3 py-2 text-xs text-center font-bold text-amber-700 bg-amber-50 rounded-lg border border-amber-200">
                          ⏸ Batch on hold — credits exhausted
                        </div>
                        <button onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with my batch on hold: ${classItem.batch_name}. I want to unlock live classes.`), '_blank')}
                          className="w-full px-3 py-2 text-xs font-bold text-white bg-green-600 hover:bg-green-700 rounded-lg transition-colors">
                          💳 Contact Admin to Unlock
                        </button>
                      </div>
                    ) : (
                      <Button onClick={() => initiateJoinClass(classItem)} className="flex-1 bg-red-600 hover:bg-red-700">
                        Join Now
                      </Button>
                    )}
                    {classItem.batch_status !== 'deactivated' && (
                      <button onClick={() => navigate(`/dashboard/batches/${classItem.batch_id}/chat`)}
                        className="px-3 py-2 text-xs bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 flex items-center gap-1 shadow-sm">
                        💬 Chat
                      </button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}
        
        {/* Scheduled Classes */}
        {scheduled.length > 0 && (
          <div className="mb-8">
            <h2 className="text-xl font-bold mb-4">Scheduled Classes</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {scheduled.map((classItem) => {
                const canJoin = canJoinClass(classItem.scheduled_at, classItem.status);
                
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
                    
                    <div className="flex gap-2">
                      {classItem.batch_status === 'deactivated' ? (
                        <div className="flex-1 flex flex-col gap-2">
                          <div className="px-3 py-2 text-xs text-center font-bold text-red-700 bg-red-50 rounded-lg border border-red-200">
                            🚫 Restricted Access
                          </div>
                          <button onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with restricted access to live classes in batch: ${classItem.batch_name}`), '_blank')}
                            className="w-full px-3 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors">
                            📞 Contact Us for Help
                          </button>
                        </div>
                      ) : (classItem.batch_access_status === 'locked' && !classItem.batch_is_demo && !classItem.batch_name?.toLowerCase().includes('demo')) ? (
                        <div className="flex-1 flex flex-col gap-2">
                          <div className="px-3 py-2 text-xs text-center font-bold text-amber-700 bg-amber-50 rounded-lg border border-amber-200">
                            ⏸ Batch on hold — credits exhausted
                          </div>
                          <button onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with my batch on hold: ${classItem.batch_name}. I want to unlock live classes.`), '_blank')}
                            className="w-full px-3 py-2 text-xs font-bold text-white bg-green-600 hover:bg-green-700 rounded-lg transition-colors">
                            💳 Contact Admin to Unlock
                          </button>
                        </div>
                      ) : canJoin ? (
                        <Button size="sm" className="flex-1" onClick={() => initiateJoinClass(classItem)}>
                          Join Class
                        </Button>
                      ) : (
                        <div className="flex-1 px-3 py-2 text-xs text-center font-bold text-amber-700 bg-amber-50 rounded-lg border border-amber-200">
                          ⏳ Waiting for teacher to start
                        </div>
                      )}
                      {classItem.batch_status !== 'deactivated' && (
                        <button onClick={() => navigate(`/dashboard/batches/${classItem.batch_id}/chat`)}
                          className="px-3 py-2 text-xs bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 flex items-center gap-1 shadow-sm">
                          💬 Chat
                        </button>
                      )}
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
            <h3 className="text-xl font-bold mb-2">No classes available</h3>
            <p className="text-on-surface-variant">Check back later for scheduled classes</p>
          </Card>
        )}

        {/* Past Classes — compact batch cards with modal drill-down */}
        {past.length > 0 && (
          <div className="mb-8">
            <h2 className="text-xl font-bold mb-4 text-gray-500">Your Batches</h2>
            {(() => {
              const byBatch = {};
              past.forEach(cls => {
                const key = cls.batch_id || 'no-batch';
                const label = cls.batch_name || 'No Batch';
                const isBatchCompleted = cls.batch_status === 'completed' || (cls.batch_end_date && new Date(cls.batch_end_date) < new Date()) || (parseFloat(cls.batch_total_units) > 0 && parseFloat(cls.batch_used_units) >= parseFloat(cls.batch_total_units));
                if (!byBatch[key]) {
                  byBatch[key] = { 
                    label, 
                    batchId: cls.batch_id, 
                    isLocked: cls.batch_access_status === 'locked' && !cls.batch_is_demo && !label?.toLowerCase().includes('demo') && !isBatchCompleted, 
                    isCompleted: isBatchCompleted,
                    classes: [] 
                  };
                }
                if (byBatch[key].classes.length < 20) byBatch[key].classes.push(cls);
              });
              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {Object.entries(byBatch).map(([batchId, { label, isLocked, isCompleted, classes }]) => {
                    return (
                      <Card key={batchId} className={`p-5 ${isLocked ? 'border border-amber-200 bg-amber-50/30' : ''}`}>
                        <div className="flex items-center gap-3 mb-4">
                          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-xl shrink-0">🎓</div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h3 className="font-bold text-sm truncate">{label}</h3>
                              {isCompleted ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-green-100 text-green-700 shrink-0">Batch Completed</span>
                              ) : isLocked ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 shrink-0">On Hold</span>
                              ) : null}
                            </div>
                            <p className="text-xs text-on-surface-variant">{classes.length} completed class{classes.length !== 1 ? 'es' : ''}</p>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => setPastClassesModal({ batchId, label, classes })}
                            className="flex-1 px-3 py-2 text-xs font-bold rounded-lg bg-gray-900 text-white hover:bg-gray-700 active:bg-black transition-colors"
                          >
                            Past Classes
                          </button>
                          {recordingsEnabled && !isLocked && (
                            <button
                              onClick={() => openRecordings(batchId, label)}
                              className="flex-1 px-3 py-2 text-xs font-bold rounded-lg bg-gray-900 text-white hover:bg-gray-700 active:bg-black transition-colors"
                            >
                              Recordings
                            </button>
                          )}
                          {isLocked && (
                            <button
                              onClick={() => navigate('/dashboard/my-payments')}
                              className="flex-1 px-3 py-2 text-xs font-bold rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition-colors"
                            >
                              Contact Admin to Unlock
                            </button>
                          )}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}

        {/* Past Classes Modal */}
        {pastClassesModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/70"
            onClick={() => setPastClassesModal(null)}>
            <div className="max-w-2xl w-full bg-white rounded-2xl shadow-2xl max-h-[85vh] flex flex-col"
              onClick={e => e.stopPropagation()}>
              <div className="flex justify-between items-center p-5 border-b shrink-0">
                <div>
                  <h2 className="text-lg font-black">Past Classes</h2>
                  <p className="text-sm text-on-surface-variant">{pastClassesModal.label}</p>
                </div>
                <button onClick={() => setPastClassesModal(null)}
                  className="text-2xl hover:bg-gray-100 rounded-full w-9 h-9 flex items-center justify-center">×</button>
              </div>
              <div className="overflow-y-auto p-5 space-y-2">
                {pastClassesModal.classes.map((cls, i) => (
                  <div key={cls.id} className="flex items-center gap-3 p-3 rounded-xl bg-surface-container">
                    <span className="text-xs font-bold text-on-surface-variant w-5 shrink-0">{i + 1}</span>
                    <div className="text-lg shrink-0">🎬</div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm truncate">{cls.title}</p>
                      <p className="text-xs text-on-surface-variant">{formatIST(cls.scheduled_at)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Recording Modal - Google Drive embed, no download */}
        {recordingModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/70"
            onClick={() => setRecordingModal(null)}>
            <div className="max-w-4xl w-full bg-white rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between items-center p-6 border-b">
                <div>
                  <h2 className="text-xl font-black">Class Recordings</h2>
                  <p className="text-sm text-on-surface-variant">{recordingModal.batchName} – Recordings are saved for 48h or last 2 classes</p>
                </div>
                <button onClick={() => setRecordingModal(null)}
                  className="text-2xl hover:bg-gray-100 rounded-full w-10 h-10 flex items-center justify-center">×</button>
              </div>
              <div className="p-6">
                {loadingRecordings ? (
                  <div className="text-center py-8 text-on-surface-variant">Loading recordings...</div>
                ) : recordings.length === 0 ? (
                  <div className="text-center py-8">
                    <div className="text-4xl mb-3">📭</div>
                    <p className="text-on-surface-variant">No recordings available yet</p>
                    <p className="text-xs text-orange-600 mt-2">If the class recently ended, please wait a moment. Processing recording, come back later.</p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {recordings.map((rec) => (
                      <div key={rec.id} className="border rounded-xl overflow-hidden">
                        <div className="p-4 bg-surface-container">
                          <h3 className="font-bold">{rec.class_title}</h3>
                          <p className="text-xs text-on-surface-variant">
                            {formatIST(rec.scheduled_at)}
                            {rec.duration ? ` • ${Math.round(rec.duration / 60)} min` : ''}
                          </p>
                        </div>
                        {rec.stream_url ? (
                          <div className="aspect-video bg-black">
                            <video
                              src={rec.stream_url}
                              className="w-full h-full"
                              controls
                              controlsList="nodownload"
                              disablePictureInPicture
                              onContextMenu={(e) => e.preventDefault()}
                            />
                          </div>
                        ) : (
                          <div className="p-6 text-center text-on-surface-variant text-sm bg-surface-container/30 flex items-center justify-center gap-2">
                            {rec.status === 'recording' ? (
                              <span className="flex items-center gap-2 font-bold text-red-600">
                                <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse shrink-0" />
                                🔴 Recording in progress...
                              </span>
                            ) : rec.status === 'failed' ? (
                              <span className="flex items-center gap-1 font-bold text-red-700">
                                ❌ Recording failed or unavailable
                              </span>
                            ) : rec.status === 'queued' ? (
                              <span className="flex items-center gap-2 font-bold text-blue-600">
                                ⏳ Recording is queued for processing.
                              </span>
                            ) : (
                              <span className="flex items-center gap-2 font-bold text-amber-700">
                                <span className="w-4 h-4 border-2 border-amber-600 border-t-transparent rounded-full animate-spin shrink-0" />
                                ⏳ Recording is being processed, please wait...
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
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
