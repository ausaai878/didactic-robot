import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import Badge from '../components/Badge';
import api from '../services/api';
import { useBatchChatUnread } from '../hooks/useBatchChatUnread';

export default function DemoDashboardPage() {
  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showClassConfirm, setShowClassConfirm] = useState(false);
  const [feedback, setFeedback] = useState({ rating: '', ready_to_join: '', need_different_teacher: '', notes: '' });
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
  const navigate = useNavigate();

  // Track unread messages for the demo batch
  const demoBatchId = dashboardData?.batch?.id;
  const { unreadMap, markSeen } = useBatchChatUnread(demoBatchId ? [demoBatchId] : []);
  const unreadCount = demoBatchId ? unreadMap[demoBatchId] || 0 : 0;

  const [readAnnouncements, setReadAnnouncements] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('read_announcements') || '[]'));
    } catch { return new Set(); }
  });

  const markAnnouncementRead = (id) => {
    setReadAnnouncements(prev => {
      const next = new Set(prev);
      next.add(id);
      try { localStorage.setItem('read_announcements', JSON.stringify([...next])); } catch {}
      return next;
    });
  };

  useEffect(() => {
    fetchDashboard();
    
    const interval = setInterval(() => {
      if (dashboardData) {
        const now = new Date();
        const expiresAt = new Date(dashboardData.user.expiresAt);
        if (now >= expiresAt) {
          toast.error('Your demo account has expired');
          navigate('/logout');
        }

        // Auto-show feedback modal after any scheduled class has finished
        const alreadySubmitted = localStorage.getItem('demo_feedback_submitted');
        if (!alreadySubmitted && !showFeedback && !feedbackSubmitted) {
          const finishedClass = dashboardData.liveClasses.find(cls => {
            const classEndTime = new Date(new Date(cls.scheduled_at).getTime() + (cls.duration_minutes || 60) * 60 * 1000);
            return now > classEndTime;
          });
          if (finishedClass) {
            setShowFeedback(true);
          }
        }
      }
    }, 30000); // Check every 30s
    
    return () => {
      clearInterval(interval);
    };
  }, [dashboardData, showFeedback, feedbackSubmitted]);
  
  const fetchDashboard = async () => {
    try {
      const response = await api.get('/demo-requests/demo-dashboard');
      setDashboardData(response.data);
    } catch (error) {
      console.error('Error fetching demo dashboard:', error);
      toast.error('Failed to load demo dashboard');
      if (error.response?.status === 403 || error.response?.status === 404) {
        navigate('/dashboard');
      }
    } finally {
      setLoading(false);
    }
  };
  
  const handleJoinClass = (classId) => {
    navigate(`/dashboard/classes/${classId}/chat`);
  };

  const handleSubmitFeedback = async () => {
    if (!feedback.rating) { toast.error('Please rate your demo class'); return; }
    try {
      await api.post('/demo-requests/feedback', feedback).catch(() => {});
      localStorage.setItem('demo_feedback_submitted', '1');
      setFeedbackSubmitted(true);
      toast.success('Thank you for your feedback!');
      setTimeout(() => setShowFeedback(false), 2000);
    } catch { setShowFeedback(false); }
  };
  
  if (loading) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
          <div className="text-center py-12">
            <div className="text-4xl mb-4">🎓</div>
            <div className="text-on-surface-variant">Loading demo dashboard...</div>
          </div>
        </div>
      </DashboardLayout>
    );
  }
  
  if (!dashboardData) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
          <Card className="p-12 text-center">
            <div className="text-4xl mb-4">❌</div>
            <h3 className="text-xl font-bold mb-2">Demo Access Not Available</h3>
            <p className="text-on-surface-variant">
              Unable to load demo dashboard
            </p>
          </Card>
        </div>
      </DashboardLayout>
    );
  }
  
  const { user, course, liveClasses, announcements, message, batch } = dashboardData;
  
  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 pb-12">
        {/* Demo Account Warning Banner */}
        <div className="mb-8 p-6 bg-amber-100 text-amber-900 rounded-2xl shadow-lg border border-amber-200">
          <div className="flex flex-col md:flex-row items-start md:items-center gap-4">
            <div className="text-4xl">⏰</div>
            <div className="flex-1">
              <h2 className="text-xl sm:text-2xl font-black mb-1">Demo Account - Limited Access</h2>
              <p className="text-sm text-amber-800 mb-3">{message}</p>
              <div className="flex flex-wrap items-center gap-4 sm:gap-8">
                <div>
                  <span className="text-amber-700 text-[10px] uppercase font-bold">Time Remaining:</span>
                  <p className="text-2xl sm:text-3xl font-black">
                    {user.hoursRemaining}h {user.minutesRemaining}m
                  </p>
                </div>
                <div>
                  <span className="text-amber-700 text-[10px] uppercase font-bold">Expires At:</span>
                  <p className="text-base sm:text-lg font-bold">
                    {new Date(user.expiresAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true })} IST
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
        
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column - Main Content */}
          <div className="lg:col-span-8 space-y-8">
            {/* Welcome Section */}
            <div>
              <h1 className="text-3xl font-black mb-2">Welcome, {user.name}! 👋</h1>
              <p className="text-on-surface-variant">
                Explore your demo course and join live classes
              </p>
            </div>
            
            {/* Course Information */}
            {course && (
              <Card className="p-6">
                <div className="flex items-start gap-4">
                  <div className="text-4xl">📚</div>
                  <div className="flex-1">
                    <h3 className="text-2xl font-bold mb-2">{course.title}</h3>
                    <p className="text-on-surface-variant mb-4">{course.description}</p>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                      <div>
                        <span className="text-on-surface-variant text-xs">Language:</span>
                        <p className="font-bold">{course.language}</p>
                      </div>
                      <div>
                        <span className="text-on-surface-variant text-xs">Level:</span>
                        <p className="font-bold">{course.level}</p>
                      </div>
                      <div>
                        <span className="text-on-surface-variant text-xs">Duration:</span>
                        <p className="font-bold">{course.duration_weeks} weeks</p>
                      </div>
                      {course.instructor_name && (
                        <div>
                          <span className="text-on-surface-variant text-xs">Instructor:</span>
                          <p className="font-bold">{course.instructor_name}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            )}

            {/* Live Classes Section */}
            <div>
              <h2 className="text-2xl font-black mb-4">Upcoming Live Classes</h2>
              
              {liveClasses.length === 0 ? (
                <Card className="p-12 text-center bg-surface-container/30 border-dashed">
                  <div className="text-4xl mb-4">📅</div>
                  <h3 className="text-xl font-bold mb-2">No Upcoming Classes</h3>
                  <p className="text-on-surface-variant">
                    There are no scheduled live classes at the moment. Check back later!
                  </p>
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {liveClasses.map((liveClass) => (
                    <Card key={liveClass.id} className="p-6 hover:shadow-xl transition-shadow border-l-4 border-primary">
                      <div className="flex items-start justify-between mb-4">
                        <div className="flex-1">
                          <h3 className="text-xl font-bold mb-1">{liveClass.title}</h3>
                          <p className="text-xs text-on-surface-variant mb-3">
                            {liveClass.description}
                          </p>
                        </div>
                        <Badge 
                          variant={
                            liveClass.status === 'live' ? 'error' : 
                            liveClass.status === 'scheduled' ? 'primary' : 
                            'tertiary'
                          }
                        >
                          {liveClass.status === 'live' ? '🔴 LIVE' : 
                           liveClass.status === 'scheduled' ? '📅 Scheduled' : 
                           liveClass.status}
                        </Badge>
                      </div>
                      
                      <div className="space-y-2 text-sm mb-6">
                        <div className="flex items-center gap-2">
                          <span className="text-on-surface-variant">📅 Date:</span>
                          <span className="font-bold">
                            {new Date(liveClass.scheduled_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-on-surface-variant">🕐 Time:</span>
                          <span className="font-bold">
                            {new Date(liveClass.scheduled_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })} IST
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-on-surface-variant">⏱️ Duration:</span>
                          <span className="font-bold">{liveClass.duration_minutes} minutes</span>
                        </div>
                      </div>
                      
                      {liveClass.status === 'live' && (
                        <Button 
                          className="w-full"
                          onClick={() => handleJoinClass(liveClass.id)}
                        >
                          🎥 Join Live Class
                        </Button>
                      )}
                      
                      {liveClass.status === 'scheduled' && (
                        <Button 
                          variant="secondary"
                          className="w-full"
                          disabled
                        >
                          Starts {new Date(liveClass.scheduled_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true })} IST
                        </Button>
                      )}
                    </Card>
                  ))}
                </div>
              )}
            </div>

            {/* Post-Demo Feedback Section */}
            {!feedbackSubmitted && (
              <div className="mt-12">
                <Card className="p-6 bg-gradient-to-r from-green-50 to-green-100 border border-green-300">
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    <div className="text-4xl">📝</div>
                    <div className="flex-1 text-center sm:text-left">
                      <h3 className="text-lg font-black text-green-800 mb-1">How was your Demo Class?</h3>
                      <p className="text-sm text-green-700">Share your experience and help us improve. It only takes a minute!</p>
                    </div>
                    <button
                      onClick={() => setShowClassConfirm(true)}
                      className="px-6 py-3 bg-green-600 text-white font-bold rounded-full hover:bg-green-700 active:scale-95 transition-all shadow-lg whitespace-nowrap"
                    >
                      📝 Share Feedback
                    </button>
                  </div>
                </Card>
              </div>
            )}
            {feedbackSubmitted && (
              <div className="mt-12">
                <Card className="p-5 bg-green-50 border border-green-200">
                  <div className="flex items-center gap-3">
                    <div className="text-3xl">✅</div>
                    <div>
                      <h3 className="font-bold text-green-800">Feedback Submitted</h3>
                      <p className="text-sm text-green-700">Thank you! We'll be in touch soon.</p>
                    </div>
                  </div>
                </Card>
              </div>
            )}
          </div>

          {/* Right Column - Sidebar (Communication) */}
          <div className="lg:col-span-4 space-y-6">
            {/* Batch Chat Quick Access */}
            {batch && (
              <Card className="p-6 border-l-4 border-blue-500 bg-blue-50/30">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold">💬 Batch Chat</h3>
                  {unreadCount > 0 && (
                    <span className="bg-red-500 text-white text-[10px] font-bold rounded-full px-2 py-0.5 min-w-[20px] text-center">
                      {unreadCount}
                    </span>
                  )}
                </div>
                <p className="text-sm text-on-surface-variant mb-4">
                  Connect with your teacher and classmates in the <strong>{batch.name}</strong> chat.
                </p>
                <Button 
                  className="w-full flex items-center justify-center gap-2"
                  onClick={() => {
                    markSeen(batch.id);
                    navigate(`/dashboard/batches/${batch.id}/chat`);
                  }}
                >
                  Open Chat {unreadCount > 0 && `(${unreadCount})`}
                </Button>
              </Card>
            )}

            {/* Teacher Announcements */}
            <Card className="p-6">
              <h3 className="text-lg font-bold mb-4">📢 Announcements</h3>
              <div className="space-y-4">
                {announcements && announcements.length > 0 ? (
                  announcements.map((ann) => {
                    const isUnread = !readAnnouncements.has(ann.id);
                    return (
                      <div 
                        key={ann.id} 
                        className={`p-3 rounded-xl border transition-all cursor-pointer ${
                          isUnread ? 'bg-primary/5 border-primary/20 shadow-sm' : 'bg-surface-container/50 border-transparent opacity-70'
                        }`}
                        onClick={() => isUnread && markAnnouncementRead(ann.id)}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          {ann.priority && <span className="text-[10px] font-black text-amber-600 uppercase">Priority</span>}
                          {isUnread && <span className="w-2 h-2 bg-red-500 rounded-full" />}
                          <span className="text-[10px] text-on-surface-variant ml-auto">
                            {new Date(ann.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                          </span>
                        </div>
                        <h4 className="text-sm font-bold mb-1">{ann.title}</h4>
                        <p className="text-xs text-on-surface-variant line-clamp-2">{ann.content}</p>
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center py-8">
                    <div className="text-3xl mb-2">📭</div>
                    <p className="text-sm text-on-surface-variant">No announcements yet</p>
                  </div>
                )}
              </div>
            </Card>

            {/* Support Quick Link */}
            <Card className="p-6 bg-surface-container/20">
              <h3 className="text-lg font-bold mb-2 text-on-surface">Need Help?</h3>
              <p className="text-sm text-on-surface-variant mb-4">
                Have questions about your demo or enrollment?
              </p>
              <button 
                onClick={() => window.open('https://wa.me/917650907755?text=' + encodeURIComponent(`Hi, I'm a demo student (${user.name}) and I need help with my course.`), '_blank')}
                className="w-full py-2 px-4 bg-green-600 text-white rounded-xl text-sm font-bold hover:bg-green-700 transition-colors flex items-center justify-center gap-2 shadow-sm"
              >
                <span>📞</span> Contact Support
              </button>
            </Card>

            {/* Demo Limitations Info */}
            <Card className="p-6 bg-blue-50 border border-blue-100">
              <h3 className="text-sm font-bold mb-3 text-blue-900 uppercase tracking-wider">Demo Limitations</h3>
              <ul className="text-xs text-blue-800 space-y-2 list-disc list-inside">
                <li>Access to live classes & chat</li>
                <li>View teacher announcements</li>
                <li>No assignments or recordings</li>
                <li>Account expires in 48 hours</li>
              </ul>
            </Card>
          </div>
        </div>
      </div>

      {/* Class Taken Confirmation Modal */}
      {showClassConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center">
            <div className="text-5xl mb-4">🎓</div>
            <h2 className="text-xl font-black mb-2">Have you taken your demo class?</h2>
            <p className="text-sm text-gray-500 mb-6">Please complete your demo class before submitting feedback.</p>
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={() => { setShowClassConfirm(false); setShowFeedback(true); }}
                className="flex-1 py-3 bg-green-600 text-white font-bold rounded-full hover:bg-green-700 transition-all"
              >
                ✅ Yes, I have
              </button>
              <button
                onClick={() => { setShowClassConfirm(false); toast('Please complete your demo class first! 📅', { icon: '📅' }); }}
                className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-full hover:bg-gray-200 transition-all"
              >
                ❌ Not yet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Post-Demo Feedback Modal */}
      {showFeedback && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 max-h-[90vh] overflow-y-auto">
            {!feedbackSubmitted ? (
              <>
                <div className="text-center mb-5">
                  <div className="text-4xl mb-2">🎓</div>
                  <h2 className="text-xl font-black">How was your Demo Class?</h2>
                  <p className="text-sm text-gray-500 mt-1">Your feedback helps us improve</p>
                </div>

                <div className="space-y-6">
                  {/* Q1: Rating */}
                  <div>
                    <p className="text-sm font-bold mb-3">1. How was your demo class experience?</p>
                    <div className="flex gap-2 justify-center flex-wrap">
                      {[
                        { val: 'excellent', emoji: '🤩', label: 'Excellent' },
                        { val: 'good', emoji: '😊', label: 'Good' },
                        { val: 'average', emoji: '😐', label: 'Average' },
                        { val: 'poor', emoji: '😞', label: 'Poor' },
                      ].map(opt => (
                        <button key={opt.val} onClick={() => setFeedback(p => ({ ...p, rating: opt.val }))}
                          className={`flex flex-col items-center px-4 py-2 rounded-xl border-2 transition-all ${feedback.rating === opt.val ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                          <span className="text-2xl">{opt.emoji}</span>
                          <span className="text-xs font-bold mt-1">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Q2: Ready to join */}
                  <div>
                    <p className="text-sm font-bold mb-3">2. Are you ready to join regular classes?</p>
                    <div className="flex gap-2">
                      {[
                        { val: 'yes', label: '✅ Yes, I\'m ready!' },
                        { val: 'maybe', label: '🤔 Maybe, need more info' },
                        { val: 'no', label: '❌ Not yet' },
                      ].map(opt => (
                        <button key={opt.val} onClick={() => setFeedback(p => ({ ...p, ready_to_join: opt.val }))}
                          className={`flex-1 py-2 px-2 rounded-lg border-2 text-xs font-bold transition-all ${feedback.ready_to_join === opt.val ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Q3: Different teacher */}
                  <div>
                    <p className="text-sm font-bold mb-3">3. Would you like another demo with a different teacher?</p>
                    <div className="flex gap-2">
                      {[
                        { val: 'yes', label: '👍 Yes please' },
                        { val: 'no', label: '👎 No, I\'m happy' },
                      ].map(opt => (
                        <button key={opt.val} onClick={() => setFeedback(p => ({ ...p, need_different_teacher: opt.val }))}
                          className={`flex-1 py-2 rounded-lg border-2 text-xs font-bold transition-all ${feedback.need_different_teacher === opt.val ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Q4: Notes */}
                  <div>
                    <p className="text-sm font-bold mb-3">4. Any other comments?</p>
                    <textarea
                      value={feedback.notes}
                      onChange={e => setFeedback(p => ({ ...p, notes: e.target.value }))}
                      className="w-full p-3 rounded-xl border-2 border-gray-200 focus:border-primary focus:outline-none text-sm"
                      rows="3"
                      placeholder="Tell us more about your experience..."
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 pt-2">
                    <Button className="flex-1" onClick={handleSubmitFeedback}>Submit Feedback</Button>
                    <Button variant="secondary" className="flex-1" onClick={() => setShowFeedback(false)}>Cancel</Button>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-center py-8">
                <div className="text-5xl mb-4">🎉</div>
                <h2 className="text-2xl font-black mb-2">Thank You!</h2>
                <p className="text-gray-500 mb-6">Your feedback has been submitted successfully. We hope to see you in our regular classes soon!</p>
                <Button className="w-full" onClick={() => setShowFeedback(false)}>Close</Button>
              </div>
            )}
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
