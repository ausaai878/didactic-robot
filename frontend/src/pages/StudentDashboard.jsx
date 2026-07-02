import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { io } from 'socket.io-client';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import { SkeletonLine, SkeletonCard } from '../components/Skeleton';
import api from '../services/api';
import { useAuthStore } from '../stores/authStore';
import { useBatchChatUnread } from '../hooks/useBatchChatUnread';
import { isUpcoming, getHoursDiffIST } from '../utils/timezone';

function CourseCard({ batch, unreadMap, markSeen }) {
  const navigate = useNavigate();
  // Updated: Lock if access_status is locked OR remaining_units < 1.0 (handles decimal credits)
  const remaining = Math.max(0, parseFloat(batch.remaining_units) || 0);
  const remainingFloored = Math.floor(remaining);
  const isDeactivated = batch.status === 'deactivated';
  const isCompleted = batch.status === 'completed' || (batch.end_date && new Date(batch.end_date) < new Date()) || (parseFloat(batch.total_units) > 0 && parseFloat(batch.used_units) >= parseFloat(batch.total_units));
  // Demo batches are never locked due to credits
  const isLocked = !batch.is_demo_batch && !batch.name?.toLowerCase().includes('demo') && !isCompleted && (batch.access_status === 'locked' || remaining < 1.0);
  const total = parseFloat(batch.total_units) || parseFloat(batch.total_classes) || 0;
  const totalFloored = Math.floor(total);
  // Only show credit counter for paid batches that have a unit allocation
  const showCredits = !batch.is_demo_batch && total > 0 && !isDeactivated;

  return (
    <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 items-start sm:items-center">
      <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-xl overflow-hidden bg-surface-container flex items-center justify-center">
        <img src="/batchicon.jpeg" alt="batch" className="w-full h-full object-cover" />
      </div>
      <div className="flex-1 min-w-0 w-full">
        <div className="flex items-center gap-2 flex-wrap">
          <h4 className="font-bold text-sm truncate">{batch.name}</h4>
          {batch.is_demo_batch && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 shrink-0">
              🎓 Demo
            </span>
          )}
          {isDeactivated && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 shrink-0">
              🚫 Restricted
            </span>
          )}
          {isCompleted && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700 shrink-0">
              🎓 Batch Completed
            </span>
          )}
          {isLocked && !isDeactivated && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 shrink-0">
              ⏸ On Hold
            </span>
          )}
        </div>
        <p className="text-[10px] text-on-surface-variant mb-1">
          {(() => {
            const suffix = [batch.language, batch.level].filter(Boolean).join(' ');
            return suffix;
          })()}
        </p>
        {showCredits && !isLocked && (
          <p className={`text-[10px] font-bold ${remainingFloored <= 5 ? 'text-amber-600' : 'text-green-600'}`}>
            📚 {remainingFloored} / {totalFloored} classes left
            {remainingFloored <= 5 && remainingFloored > 0 && ' — running low'}
          </p>
        )}
        {isDeactivated ? (
          <p className="text-[10px] text-red-700 font-medium">
            You are restricted from this batch, or Contact Us for Help.
          </p>
        ) : isLocked ? (
          <p className="text-[10px] text-amber-700 font-medium">
            Batch on hold due to payment — credits exhausted
          </p>
        ) : isCompleted ? (
          <p className="text-[10px] text-green-700 font-medium">
            Batch completed successfully
          </p>
        ) : null}
      </div>
      <div className="flex gap-2 w-full sm:w-auto">
        {!isLocked && !isDeactivated && batch.is_active !== false ? (
          <button
            onClick={() => { markSeen(batch.id); navigate(`/dashboard/batches/${batch.id}/chat`); }}
            className="relative flex-1 sm:flex-none flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition-colors shadow-sm"
            title="Batch Chat"
          >
            <span>💬</span>
            <span className="hidden sm:inline">Chat</span>
            {unreadMap[batch.id] > 0 && (
              <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white text-[9px] font-black rounded-full border-2 border-white flex items-center justify-center">
                {unreadMap[batch.id] > 9 ? '9+' : unreadMap[batch.id]}
              </span>
            )}
          </button>
        ) : (
          <span
            className="flex-1 sm:flex-none flex items-center gap-1.5 px-3 py-2 bg-gray-100 text-gray-400 rounded-xl text-xs font-bold cursor-not-allowed"
            title={isDeactivated ? 'Chat unavailable — restricted' : isLocked ? 'Chat unavailable — batch on hold' : 'Chat unavailable — batch inactive'}
          >
            <span>💬</span>
            <span className="hidden sm:inline">Chat</span>
          </span>
        )}
        {isDeactivated ? (
          <button
            onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with my restricted batch: ${batch.name}`), '_blank')}
            className="flex-1 sm:flex-none flex items-center gap-1.5 px-3 py-2 bg-gray-600 text-white rounded-xl text-xs font-bold hover:bg-gray-700 transition-colors"
            title="Contact Us on WhatsApp"
          >
            <span>📞</span>
            <span className="hidden sm:inline">Contact Us</span>
          </button>
        ) : isLocked ? (
          <button
            onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with my batch on hold: ${batch.name}. My credits are exhausted.`), '_blank')}
            className="flex-1 sm:flex-none flex items-center gap-1.5 px-3 py-2 bg-green-600 text-white rounded-xl text-xs font-bold hover:bg-green-700 transition-colors"
            title="Contact Admin on WhatsApp to replenish credits and unlock batch"
          >
            <span>💳</span>
            <span className="hidden sm:inline">Contact Admin To Unlock</span>
          </button>
        ) : (
          <button
            onClick={() => navigate('/dashboard/classes')}
            className="flex-1 sm:flex-none flex items-center gap-1.5 px-3 py-2 bg-primary/10 text-primary rounded-xl text-xs font-bold hover:bg-primary/20 transition-colors"
            title="Go to Classes"
          >
            <span>▶</span>
            <span className="hidden sm:inline">Classes</span>
          </button>
        )}
      </div>
    </div>
  );
}

function NotificationPanel() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchNotifications();
    // Poll every 60s as backup
    const interval = setInterval(fetchNotifications, 60000);

    // Socket for real-time notifications
    const backendUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');
    const socket = io(backendUrl, {
      auth: { token: localStorage.getItem('token') }
    });

    socket.on('connect', () => {
      if (user?.id) socket.emit('register', user.id);
    });

    socket.on('notification', (newNotif) => {
      console.log('Real-time notification received:', newNotif);
      setNotifications(prev => {
        if (prev.some(n => n.id === newNotif.id)) return prev;
        const combined = [{ ...newNotif, is_global: true }, ...prev].sort((a, b) => 
          new Date(b.created_at) - new Date(a.created_at)
        );
        setUnreadCount(combined.filter(n => !n.is_read).length);
        return combined;
      });
      toast.success(`New Notification: ${newNotif.title}`);
    });

    return () => {
      clearInterval(interval);
      socket.disconnect();
    };
  }, [user?.id]);

  const fetchNotifications = async () => {
    try {
      // 1. Fetch legacy admin notifications
      const adminRes = await api.get('/admin/notifications');
      const adminNotifs = (adminRes.data.notifications || []).filter(
        n => n.type === 'assignment_feedback'
          || n.type === 'admin_note'
          || n.type === 'study_material'
          || n.type === 'h5p_content'
      );

      // 2. Fetch new global live class notifications
      const liveRes = await api.get('/live-classes/notifications');
      const liveNotifs = (liveRes.data.notifications || []).map(n => ({
        ...n,
        // Map to common structure
        is_global: true 
      }));

      // Combine and deduplicate by ID
      const seen = new Set();
      const unique = [];
      for (const n of [...adminNotifs, ...liveNotifs]) {
        if (!seen.has(n.id)) {
          seen.add(n.id);
          unique.push(n);
        }
      }
      const combined = unique.sort((a, b) => 
        new Date(b.created_at) - new Date(a.created_at)
      );

      setNotifications(combined);
      setUnreadCount(combined.filter(n => !n.is_read).length);
    } catch (_) {
    } finally {
      setLoading(false);
    }
  };

  const markRead = async (notif) => {
    try {
      if (notif.is_global) {
        await api.post(`/live-classes/notifications/${notif.id}/read`);
      } else {
        await api.put(`/admin/notifications/${notif.id}/read`);
      }
      
      setNotifications(prev => {
        const updated = prev.map(n => n.id === notif.id ? { ...n, is_read: true } : n);
        setUnreadCount(updated.filter(n => !n.is_read).length);
        return updated;
      });
    } catch (_) {
      setNotifications(prev => {
        const updated = prev.map(n => n.id === notif.id ? { ...n, is_read: true } : n);
        setUnreadCount(updated.filter(n => !n.is_read).length);
        return updated;
      });
    }
  };

  const handleClick = (notif) => {
    if (!notif.is_read) markRead(notif);
    // Navigate to the relevant content based on notification type
    if (notif.is_global) {
      navigate('/dashboard/classes');
      return;
    }
    if (notif.type === 'study_material') {
      // reference_id is batch_id for study materials
      if (notif.reference_id) navigate(`/dashboard/batches/${notif.reference_id}/materials`);
      else navigate('/dashboard/classes');
    } else if (notif.type === 'h5p_content') {
      navigate('/dashboard/h5p');
    } else if (notif.type === 'assignment_feedback') {
      navigate('/dashboard/assignments');
    } else if (notif.type === 'admin_note') {
      // admin notes are announcements — scroll to announcements section
      navigate('/dashboard');
    }
  };

  const typeIcon = (type) => {
    if (type === 'study_material') return '📚';
    if (type === 'h5p_content') return '🎮';
    if (type === 'assignment_feedback') return '📝';
    if (type === 'warning') return '⚠️';
    return '🔔';
  };

  if (loading || notifications.length === 0) return null;

  return (
    <Card className="p-4 sm:p-6 border-l-4 border-blue-400">
      <div className="flex items-center gap-2 mb-3">
        <h3 className="text-base font-bold">🔔 Notifications</h3>
        {unreadCount > 0 && (
          <span className="bg-red-500 text-white text-[10px] font-bold rounded-full px-2 py-0.5 min-w-[20px] text-center">
            {unreadCount}
          </span>
        )}
      </div>
      <div className="space-y-2">
        {notifications.slice(0, 5).map(notif => (
          <div
            key={notif.id}
            className={`flex items-start gap-2 p-3 rounded-lg cursor-pointer transition-colors ${
              notif.is_read ? 'bg-surface-container' : 'bg-blue-50 border border-blue-100'
            }`}
            onClick={() => handleClick(notif)}
          >
            <span className="text-base shrink-0 mt-0.5">{typeIcon(notif.type)}</span>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold truncate">{notif.title}</p>
              <p className="text-[11px] text-on-surface-variant line-clamp-2">
                {/* Render URLs as clickable links */}
                {notif.message?.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
                  /^https?:\/\//.test(part)
                    ? <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline break-all" onClick={e => e.stopPropagation()}>{part}</a>
                    : part
                )}
              </p>
              <p className="text-[10px] text-on-surface-variant mt-1">
                {new Date(notif.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true })}
              </p>
            </div>
            {!notif.is_read && (
              <span className="w-2 h-2 bg-red-500 rounded-full shrink-0 mt-1" />
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

function AnnouncementPanel() {
  const user = useAuthStore((state) => state.user);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [readIds, setReadIds] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('read_announcements') || '[]'));
    } catch { return new Set(); }
  });

  useEffect(() => { fetchAnnouncements(); }, []);

  const fetchAnnouncements = async () => {
    try {
      const response = await api.get('/announcements/my-announcements');
      setAnnouncements(response.data.announcements || []);
    } catch (error) {
      console.error('Error fetching announcements:', error);
    } finally {
      setLoading(false);
    }
  };

  const markRead = (id) => {
    setReadIds(prev => {
      const next = new Set(prev);
      next.add(id);
      try { localStorage.setItem('read_announcements', JSON.stringify([...next])); } catch {}
      return next;
    });
  };

  const markAllRead = () => {
    const allIds = announcements.map(a => a.id);
    setReadIds(prev => {
      const next = new Set([...prev, ...allIds]);
      try { localStorage.setItem('read_announcements', JSON.stringify([...next])); } catch {}
      return next;
    });
  };

  const unreadCount = announcements.filter(a => !readIds.has(a.id)).length;

  if (loading) {
    return (
      <Card className="p-6">
        <h3 className="text-lg font-bold mb-6">Announcements</h3>
        <div className="space-y-3">
          {[1,2,3].map(i => <SkeletonLine key={i} height="h-4" width={i === 2 ? 'w-4/5' : 'w-full'} />)}
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-4 sm:p-6">
      <div className="flex items-center justify-between mb-4 sm:mb-6">
        <div className="flex items-center gap-2">
          <h3 className="text-base sm:text-lg font-bold">Announcements</h3>
          {unreadCount > 0 && (
            <span className="bg-red-500 text-white text-[10px] font-bold rounded-full px-2 py-0.5 min-w-[20px] text-center">
              {unreadCount}
            </span>
          )}
        </div>
        {unreadCount > 0 && (
          <button onClick={markAllRead}
            className="text-xs text-primary font-bold hover:underline">
            Mark all read
          </button>
        )}
      </div>
      <div className="space-y-3 sm:space-y-4">
        {announcements.length === 0 ? (
          <div className="text-center text-on-surface-variant py-4 text-sm">No announcements yet</div>
        ) : (
          announcements.slice(0, 15).map((announcement) => {
            const isUnread = !readIds.has(announcement.id);
            return (
              <div
                key={announcement.id}
                onClick={() => isUnread && markRead(announcement.id)}
                className={`rounded-2xl p-3 sm:p-4 border cursor-pointer transition-all ${
                  isUnread
                    ? announcement.priority
                      ? 'bg-amber-50 border-amber-200'
                      : announcement.type === 'admin_note'
                      ? 'bg-purple-50 border-purple-200'
                      : 'bg-blue-50 border-blue-100'
                    : 'bg-surface-container border-transparent opacity-75'
                }`}
              >
                <div className="flex gap-2 sm:gap-3 mb-2">
                  <div className="text-xl sm:text-2xl">
                    {announcement.type === 'admin_note' ? '📌' : announcement.thumbnail || '📢'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      {announcement.priority && (
                        <p className="text-[10px] font-black uppercase text-amber-700">Priority</p>
                      )}
                      {announcement.type === 'admin_note' && (
                        <p className="text-[10px] font-black uppercase text-purple-700">Admin Note</p>
                      )}
                      {isUnread && (
                        <span className="bg-red-500 text-white text-[9px] font-bold rounded-full px-1.5 py-0.5">NEW</span>
                      )}
                    </div>
                    <h4 className="text-xs font-bold mb-1 truncate">{announcement.title}</h4>
                    <p className="text-[11px] text-on-surface-variant line-clamp-2">
                      {/* Render URLs as clickable links */}
                      {announcement.content?.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
                        /^https?:\/\//.test(part)
                          ? <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline break-all" onClick={e => e.stopPropagation()}>{part}</a>
                          : part
                      )}
                    </p>
                    <p className="text-[10px] text-on-surface-variant mt-1 truncate">
                      {announcement.batch_name} • {new Date(announcement.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' })}
                    </p>
                  </div>
                  {isUnread && (
                    <span className="w-2 h-2 bg-red-500 rounded-full shrink-0 mt-1 ml-1" />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </Card>
  );
}

function LiveClassAlerts() {
  const user = useAuthStore((state) => state.user);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  
  useEffect(() => {
    fetchClasses();
    // Poll every 30s so instant classes appear without a manual refresh
    const interval = setInterval(fetchClasses, 30000);
    return () => clearInterval(interval);
  }, []);
  
  const fetchClasses = async () => {
    try {
      const response = await api.get('/live-classes/my-classes');
      const upcoming = response.data.classes.filter(cls => {
        // Show: live now, OR scheduled within next 24h, OR started within last 30 min
        if (cls.status === 'live') return true;
        if (cls.status !== 'scheduled') return false; // never show completed/cancelled
        const hoursDiff = getHoursDiffIST(cls.scheduled_at);
        return hoursDiff > -0.5 && hoursDiff < 24; // -0.5h = 30 min ago
      });
      setClasses(upcoming);
    } catch (error) {
      console.error('Error fetching classes:', error);
    } finally {
      setLoading(false);
    }
  };
  
  if (loading) {
    return (
      <Card className="p-6">
        <h3 className="text-lg font-bold mb-6">Live Class Alerts</h3>
        <div className="space-y-3">
          {[1,2].map(i => <SkeletonCard key={i} className="!shadow-none !border-gray-50 !p-3" />)}
        </div>
      </Card>
    );
  }
  
  return (
    <Card className="p-4 sm:p-6">
      <div className="flex items-center gap-2 mb-4 sm:mb-6">
        <h3 className="text-base sm:text-lg font-bold">Live Class Alerts</h3>
        {classes.length > 0 && (
          <span className="bg-red-500 text-white text-[10px] font-bold rounded-full px-2 py-0.5 min-w-[20px] text-center">
            {classes.length}
          </span>
        )}
      </div>
      <div className="space-y-3 sm:space-y-4">
        {classes.length === 0 ? (
          <div className="text-center text-on-surface-variant py-4 text-sm">
            No upcoming classes in the next 24 hours
          </div>
        ) : (
          classes.slice(0, 2).map((cls) => {
            const scheduledTime = new Date(cls.scheduled_at);
            const now = new Date();
            const minutesDiff = Math.floor((scheduledTime - now) / (1000 * 60));
            const isLive = cls.status === 'live';
            const isRestricted = cls.batch_status === 'deactivated';
            
            return (
              <div key={cls.id} className={`flex gap-3 sm:gap-4 p-3 rounded-2xl ${isRestricted ? 'bg-gray-50' : 'bg-red-50/50'}`}>
                <div className={`w-10 h-10 rounded-xl ${isRestricted ? 'bg-gray-200' : 'primary-gradient'} flex items-center justify-center shrink-0 text-xl sm:text-2xl`}>
                  🎙️
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[10px] font-bold text-primary uppercase tracking-wide truncate">{cls.batch_name}</p>
                    {isRestricted && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-100 text-red-700">RESTRICTED</span>}
                  </div>
                  <h4 className="text-sm font-bold truncate">{cls.title}</h4>
                  <p className="text-[11px] text-on-surface-variant">
                    {isRestricted ? 'Access restricted' : isLive ? '🔴 Live Now!' : `Starts in ${minutesDiff} minutes`}
                  </p>
                  <div className="flex gap-2 mt-2">
                    {isRestricted ? (
                      <button 
                        onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with restricted class: ${cls.title} in batch ${cls.batch_name}`), '_blank')}
                        className="text-red-600 font-bold text-[10px] uppercase tracking-widest hover:underline"
                      >
                        Contact Us
                      </button>
                    ) : (
                      <>
                        <button 
                          onClick={() => navigate('/dashboard/classes')}
                          className="text-primary font-bold text-[10px] uppercase tracking-widest hover:underline"
                        >
                          {isLive ? 'Join Now' : 'View Details'}
                        </button>
                        <button
                          onClick={() => navigate(`/dashboard/batches/${cls.batch_id}/chat`)}
                          className="text-blue-600 font-bold text-[10px] uppercase tracking-widest hover:underline"
                        >
                          💬 Chat
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </Card>
  );
}

function AssignmentPanel() {
  const user = useAuthStore((state) => state.user);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  
  useEffect(() => {
    fetchAssignments();
  }, []);
  
  const fetchAssignments = async () => {
    try {
      const response = await api.get('/assignments/my-assignments?status=pending');
      setAssignments(response.data.assignments || []);
    } catch (error) {
      console.error('Error fetching assignments:', error);
    } finally {
      setLoading(false);
    }
  };
  
  if (loading) {
    return (
      <Card className="p-6">
        <div className="flex justify-between items-center mb-6">
          <h3 className="text-lg font-bold">Upcoming Assignments</h3>
        </div>
        <div className="space-y-3">
          {[1,2,3].map(i => <SkeletonLine key={i} height="h-12" className="rounded-xl" />)}
        </div>
      </Card>
    );
  }
  
  const pendingCount = assignments.filter(a => !a.submission_id).length;
  
  return (
    <Card className="p-4 sm:p-6">
      <div className="flex justify-between items-center mb-4 sm:mb-6">
        <h3 className="text-base sm:text-lg font-bold">Upcoming Assignments</h3>
        {pendingCount > 0 && (
          <span className="bg-red-500 text-white text-[10px] font-black px-2 py-1 rounded-full">
            {pendingCount} DUE
          </span>
        )}
      </div>
      
      <div className="space-y-3 sm:space-y-4">
        {assignments.length === 0 ? (
          <div className="text-center text-on-surface-variant py-4 text-sm">No pending assignments</div>
        ) : (
          assignments.slice(0, 2).map((assignment) => {
            const dueDate = new Date(assignment.due_date);
            const now = new Date();
            const daysUntilDue = Math.ceil((dueDate - now) / (1000 * 60 * 60 * 24));
            const isUrgent = daysUntilDue <= 2;
            const isRestricted = assignment.batch_status === 'deactivated';
            
            return (
              <div
                key={assignment.id}
                className={`p-3 sm:p-4 rounded-2xl ${isRestricted ? 'bg-gray-50' : 'bg-surface-container-low hover:bg-white hover:shadow-xl'} transition-all border border-transparent hover:border-primary/10 group cursor-pointer`}
                onClick={() => navigate('/dashboard/assignments')}
              >
                <div className="flex justify-between items-start mb-2 sm:mb-3">
                  <span className={`px-2 py-1 ${isRestricted ? 'bg-red-100 text-red-700' : isUrgent ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'} text-[9px] font-bold rounded-full uppercase tracking-wider`}>
                    {isRestricted ? 'Restricted' : isUrgent ? 'Urgent' : 'Pending'}
                  </span>
                  <span className={`text-[10px] font-medium ${isRestricted ? 'text-red-600' : isUrgent ? 'text-error' : 'text-on-surface-variant'}`}>
                    Due: {dueDate.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}
                  </span>
                </div>
                <p className="text-[10px] font-bold text-primary uppercase tracking-wide mb-0.5">{assignment.batch_name}</p>
                <h4 className={`font-bold text-sm mb-1 ${isRestricted ? 'text-gray-400' : 'group-hover:text-primary'} transition-colors line-clamp-2`}>
                  {assignment.title}
                </h4>
                <div className="text-[10px] text-on-surface-variant">
                  {assignment.points} marks {isRestricted && '• Access Restricted'}
                </div>
              </div>
            );
          })
        )}
      </div>
      
      {assignments.length > 0 && (
        <Button 
          variant="secondary" size="sm" className="w-full mt-3 sm:mt-4 text-xs"
          onClick={() => navigate('/dashboard/assignments')}
        >
          View All Assignments
        </Button>
      )}
    </Card>
  );
}

export default function StudentDashboard() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const socketRef = useRef(null);

  const batchIds = batches.map(b => b.id);
  const { unreadMap, markSeen } = useBatchChatUnread(batchIds);
  
  useEffect(() => {
    fetchBatches();

    // ── Real-time unit updates via Socket.IO ──────────────────────────────────
    // The backend emits 'units-updated' to user-{id} room immediately after
    // consumeUnitsForClass() commits. We listen here and re-fetch so the
    // remaining_units counter updates instantly without waiting for a poll.
    const socketUrl = import.meta.env.VITE_API_URL?.replace('/api', '') || 'http://localhost:5001';
    socketRef.current = io(socketUrl, { transports: ['websocket', 'polling'] });

    socketRef.current.on('connect', () => {
      if (user?.id) {
        // Join the user-specific room so we receive units-updated events
        socketRef.current.emit('join-user-room', user.id);
        socketRef.current.emit('register-user', user.id);
      }
    });

    socketRef.current.on('units-updated', ({ batch_id, class_id }) => {
      console.log(`📡 units-updated received — batch ${batch_id}, class ${class_id}. Refreshing batches...`);
      fetchBatches();
    });

    // Listen for batch removal — admin removed this student from a batch
    socketRef.current.on('batch-removed', ({ batch_id }) => {
      console.log(`📡 batch-removed received — batch ${batch_id}. Refreshing batches...`);
      fetchBatches();
    });

    // Fallback poll every 5 minutes in case the socket event is missed
    // (e.g. student was offline when the class completed).
    const fallbackPoll = setInterval(fetchBatches, 5 * 60 * 1000);

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      clearInterval(fallbackPoll);
    };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  
  const fetchBatches = async () => {
    try {
      if (!user?.id) return;
      const response = await api.get(`/batches/student/${user.id}/batches`);
      setBatches(response.data.batches || []);
    } catch (error) {
      toast.error('Failed to load batches');
    } finally {
      setLoading(false);
    }
  };
  
  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <div className="mb-4 sm:mb-6">
          <h1 className="text-2xl sm:text-3xl font-black mb-1">
            Welcome, {user?.name ? user.name.split(' ')[0] : 'Student'}!
          </h1>
          <p className="text-sm text-on-surface-variant">Here's what's happening today</p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-8">
          {/* Main Content */}
          <section className="lg:col-span-8 space-y-4 sm:space-y-6">
            {/* My Batches */}
            <Card className="p-4 sm:p-6">
              <div className="flex justify-between items-center mb-1">
                <h3 className="text-base sm:text-lg font-bold font-headline">My Batches</h3>
              
              </div>
              <p className="text-[10px] text-on-surface-variant mb-4 sm:mb-6">
                💡 Note: 1 credit is required to attend each class.
              </p>
              {loading ? (
                <div className="space-y-4">
                  {[1,2,3].map(i => <SkeletonCard key={i} className="!shadow-none !border-gray-50" />)}
                </div>
              ) : batches.length === 0 ? (
                <div className="text-center text-on-surface-variant py-8">
                  <p className="mb-4 text-sm">You haven't been assigned to any batches yet</p>
                </div>
              ) : (
                <div className="space-y-4 sm:space-y-6">
                  {batches.map((batch) => (
                    <CourseCard key={batch.id} batch={batch} unreadMap={unreadMap} markSeen={markSeen} />
                  ))}
                </div>
              )}
            </Card>
            
            {/* Browse More Courses */}
            <Card className="p-4 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold mb-1">Explore More Languages</h3>
                  <p className="text-xs text-on-surface-variant">Discover new language courses to enroll in</p>
                </div>
                <button
                  onClick={() => navigate('/dashboard/courses')}
                  className="flex items-center gap-2 px-4 py-2 bg-primary/10 text-primary rounded-xl text-sm font-bold hover:bg-primary/20 transition-colors shrink-0"
                >
                  Browse →
                </button>
              </div>
            </Card>

            {/* Learning Resources */}
            {batches.length > 0 && (
              <Card className="p-4 sm:p-6">
                <h3 className="text-base font-bold mb-3">Learning Resources</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    onClick={() => navigate(`/dashboard/h5p`)}
                    className="flex items-center gap-3 p-3 rounded-xl bg-purple-50 hover:bg-purple-100 transition-colors text-left"
                  >
                    <div className="text-2xl">🎮</div>
                    <div>
                      <p className="text-sm font-bold text-purple-700">Interactive Content</p>
                      <p className="text-xs text-purple-600">H5P exercises & games</p>
                    </div>
                  </button>
                  <button
                    onClick={() => navigate(`/dashboard/batches/${batches[0].id}/materials`)}
                    className="flex items-center gap-3 p-3 rounded-xl bg-blue-50 hover:bg-blue-100 active:bg-blue-100 transition-colors text-left shadow-sm hover:shadow-sm"
                  >
                    <div className="text-2xl">📚</div>
                    <div>
                      <p className="text-sm font-bold text-blue-700">Study Materials</p>
                      <p className="text-xs text-blue-600">PDFs, videos & more</p>
                    </div>
                  </button>
                </div>
              </Card>
            )}

            {/* Notifications (assignment feedback, admin notes) */}
            <NotificationPanel />

            {/* Announcements */}
            <AnnouncementPanel />

            {/* Floating Contact Support Button */}
            <div className="fixed bottom-6 right-6 z-50">
              <button
                onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with my account/classes.`), '_blank')}
                className="flex items-center gap-2 px-6 py-3 bg-green-500 text-white rounded-full font-bold shadow-2xl hover:bg-green-600 transition-all hover:scale-105 active:scale-95 group"
              >
                <span className="text-xl">💬</span>
                <span>Contact Support</span>
                <span className="absolute -top-1 -right-1 flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-green-500"></span>
                </span>
              </button>
            </div>
          </section>
          
          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-4 sm:space-y-6 md:space-y-8">
            <AssignmentPanel />
            <LiveClassAlerts />
          </aside>
        </div>
      </div>
    </DashboardLayout>
  );
}
