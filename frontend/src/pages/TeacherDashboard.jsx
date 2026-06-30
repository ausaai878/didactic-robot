import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import api from '../services/api';
import { useAuthStore } from '../stores/authStore';
import { useBatchChatUnread } from '../hooks/useBatchChatUnread';

export default function TeacherDashboard() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const [batches, setBatches] = useState([]);
  const [upcomingClasses, setUpcomingClasses] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [orphanedClasses, setOrphanedClasses] = useState([]);
  const [showAnnouncementModal, setShowAnnouncementModal] = useState(false);
  const [announcementForm, setAnnouncementForm] = useState({
    batch_id: '',
    title: '',
    content: '',
    priority: false
  });

  const batchIds = batches.map(b => b.id);
  const { unreadMap, markSeen } = useBatchChatUnread(batchIds);
  
  useEffect(() => {
    fetchBatches();
    fetchUpcomingClasses();
    fetchNotifications();
  }, []);
  
  const fetchBatches = async () => {
    try {
      if (!user || !user.id) return;
      const response = await api.get(`/batches/teacher/${user.id}/batches`);
      setBatches(response.data.batches);
    } catch (error) {
      console.error('Error fetching batches:', error);
      toast.error('Failed to load batches');
    } finally {
      setLoading(false);
    }
  };
  
  const fetchUpcomingClasses = async () => {
    try {
      const response = await api.get('/live-classes/teacher-classes');
      const allClasses = response.data.classes;
      
      const upcoming = allClasses.filter(cls => {
        // Show live classes always
        if (cls.status === 'live') return true;
        // Hide cancelled/completed
        if (cls.status === 'cancelled' || cls.status === 'completed') return false;
        // Show all scheduled classes that haven't ended yet
        const start = new Date(cls.scheduled_at);
        const end = new Date(start.getTime() + (cls.duration || 60) * 60 * 1000);
        return end > new Date();
      });

      // Filter for orphaned classes (live but teacher absent)
      const orphaned = allClasses.filter(cls => cls.is_orphaned && cls.grace_remaining_seconds > 0);
      setOrphanedClasses(orphaned);

      // Sort by scheduled time ascending
      upcoming.sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
      setUpcomingClasses(upcoming);
    } catch (error) {
      console.error('Error fetching classes:', error);
    }
  };

  const fetchNotifications = async () => {
    try {
      const response = await api.get('/admin/notifications');
      setNotifications(response.data.notifications || []);
      setUnreadCount(response.data.unread_count || 0);
    } catch (error) {
      // Notifications are optional
    }
  };

  const markNotificationRead = async (id) => {
    try {
      await api.put(`/admin/notifications/${id}/read`);
      setNotifications(prev => {
        const updated = prev.map(n => n.id === id ? { ...n, is_read: true } : n);
        // Recalculate unread count from updated notifications array
        setUnreadCount(updated.filter(n => !n.is_read).length);
        return updated;
      });
    } catch (_) {}
  };
  
  const handleCreateAnnouncement = async (e) => {
    e.preventDefault();
    try {
      await api.post('/announcements', announcementForm);
      toast.success('Announcement created successfully!');
      setShowAnnouncementModal(false);
      setAnnouncementForm({ batch_id: '', title: '', content: '', priority: false });
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to create announcement');
    }
  };
  
  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <div className="mb-6 sm:mb-8 flex justify-between items-start">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black mb-2">Teacher Dashboard</h1>
            <div className="flex items-center gap-3">
              <p className="text-sm sm:text-base text-on-surface-variant">Manage your courses and students</p>
            </div>
          </div>
          {unreadCount > 0 && (
            <div className="relative">
              <button
                onClick={() => {}}
                className="relative p-2 bg-red-50 rounded-full border border-red-200"
                title="Notifications"
              >
                🔔
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              </button>
            </div>
          )}
        </div>
        
        {/* Re-join Warnings for orphaned classes */}
        {orphanedClasses.length > 0 && (
          <div className="mb-6 space-y-3">
            {orphanedClasses.map(cls => (
              <div 
                key={cls.id} 
                className="flex items-center justify-between p-4 bg-red-50 border border-red-200 rounded-xl shadow-sm animate-pulse"
              >
                <div className="flex items-center gap-3">
                  <span className="text-xl">⚠️</span>
                  <div>
                    <p className="text-sm font-bold text-red-800">
                      Unintentional Disconnect Detected: {cls.title}
                    </p>
                    <p className="text-xs text-red-600">
                      You have {Math.ceil(cls.grace_remaining_seconds / 60)} minutes to re-join before this class automatically ends.
                    </p>
                  </div>
                </div>
                <Button 
                  size="sm" 
                  variant="primary" 
                  className="bg-red-600 hover:bg-red-700 border-none shadow-md"
                  onClick={() => navigate(`/dashboard/classes?id=${cls.id}`)}
                >
                  Re-join Now
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-8">
          {/* Main Content */}
          <section className="lg:col-span-8 space-y-4 sm:space-y-6">
            {/* Notifications Panel */}
            {notifications.filter(n => !n.is_read).length > 0 && (
              <Card className="p-4 sm:p-6 border-l-4 border-amber-400">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-bold flex items-center gap-2">
                    🔔 Notifications
                    <span className="bg-red-500 text-white text-[10px] font-bold rounded-full px-2 py-0.5">
                      {notifications.filter(n => !n.is_read).length} new
                    </span>
                  </h3>
                  <button
                    onClick={async () => {
                      try {
                        await api.put('/admin/notifications/read-all');
                        setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
                        setUnreadCount(0);
                      } catch (_) {}
                    }}
                    className="text-xs text-gray-500 hover:text-gray-700 underline"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="space-y-2">
                  {notifications.filter(n => !n.is_read).slice(0, 5).map(notif => (
                    <div
                      key={notif.id}
                      className="flex items-start justify-between p-3 bg-amber-50 rounded-lg cursor-pointer hover:bg-amber-100 transition-colors"
                      onClick={() => markNotificationRead(notif.id)}
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold truncate">{notif.title}</p>
                        <p className="text-xs text-on-surface-variant">{notif.message}</p>
                        <p className="text-[10px] text-on-surface-variant mt-1">
                          {new Date(notif.created_at).toLocaleString()}
                        </p>
                      </div>
                      <button className="text-xs text-primary ml-2 shrink-0 hover:underline">
                        Mark read
                      </button>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {/* My Batches - single clean section */}
            <Card className="p-4 sm:p-6">
              <div className="flex justify-between items-center mb-4 sm:mb-6">
                <h3 className="text-base sm:text-lg font-bold font-headline">My Batches</h3>
                <span className="text-xs text-on-surface-variant">{batches.length} batch{batches.length !== 1 ? 'es' : ''}</span>
              </div>
              {loading ? (
                <div className="text-center text-on-surface-variant py-8 text-sm">Loading batches...</div>
              ) : batches.length === 0 ? (
                <div className="text-center text-on-surface-variant py-8">
                  <p className="mb-4 text-sm">No batches assigned yet</p>
                </div>
              ) : (
                <div className="space-y-4 sm:space-y-6">
                  {batches.map((batch) => (
                    <div key={batch.id} className="flex flex-col sm:flex-row gap-3 sm:gap-4 items-start sm:items-center p-3 rounded-lg bg-surface-container hover:bg-surface-container-high transition-all">
                      <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-xl overflow-hidden bg-surface-container flex items-center justify-center">
                        <img src="/batchicon.jpeg" alt="batch" className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0 w-full">
                        <h4 className="font-bold text-sm truncate">{batch.name}</h4>
                        <p className="text-[10px] text-on-surface-variant mb-1">
                          {batch.language} {batch.level}
                        </p>
                        <p className="text-[10px] text-on-surface-variant">
                          {batch.student_count || 0} students enrolled
                        </p>
                      </div>
                      <div className="flex gap-2 w-full sm:w-auto">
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
                        <button 
                          onClick={() => navigate('/dashboard/classes')}
                          className="flex-1 sm:flex-none flex items-center gap-1.5 px-3 py-2 bg-primary/10 text-primary rounded-xl text-xs font-bold hover:bg-primary/20 transition-colors"
                          title="Go to Classes"
                        >
                          <span>▶</span>
                          <span className="hidden sm:inline">Classes</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </section>
          
          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-4 sm:space-y-6 md:space-y-8">
            {/* Quick Actions */}
            <Card className="p-4 sm:p-6">
              <h3 className="text-base sm:text-lg font-bold mb-3 sm:mb-4">Quick Actions</h3>
              <div className="space-y-2 sm:space-y-3">
                <Button 
                  variant="secondary" 
                  size="sm" 
                  className="w-full text-xs sm:text-sm"
                  onClick={() => navigate('/dashboard/classes')}
                >
                  📹 Schedule Live Class
                </Button>
                <Button 
                  variant="secondary" 
                  size="sm" 
                  className="w-full text-xs sm:text-sm"
                  onClick={() => navigate('/dashboard/assignments')}
                >
                  📝 Create Assignment
                </Button>
                <Button 
                  variant="secondary" 
                  size="sm" 
                  className="w-full text-xs sm:text-sm"
                  onClick={() => setShowAnnouncementModal(true)}
                >
                  📢 Make Announcement
                </Button>
              </div>
              
              <div className="mt-4 pt-4 border-t border-outline-variant">
                <p className="text-xs font-bold text-on-surface-variant mb-2">Content Management</p>
                <div className="space-y-2">
                  <Button 
                    variant="secondary" 
                    size="sm" 
                    className="w-full text-xs sm:text-sm bg-purple-50 hover:bg-purple-100 text-purple-700"
                    onClick={() => {
                      if (batches.length > 0) {
                        navigate(`/dashboard/h5p/manage`);
                      } else {
                        toast.error('No batches assigned yet');
                      }
                    }}
                  >
                    🎮 Manage H5P Content
                  </Button>
                  <Button 
                    variant="secondary" 
                    size="sm" 
                    className="w-full text-xs sm:text-sm bg-blue-50 hover:bg-blue-100 text-blue-700"
                    onClick={() => {
                      if (batches.length > 0) {
                        navigate(`/dashboard/batches/${batches[0].id}/materials/manage`);
                      } else {
                        toast.error('No batches assigned yet');
                      }
                    }}
                  >
                    📚 Manage Study Materials
                  </Button>
                </div>
              </div>
            </Card>
            
            {/* Upcoming Classes */}
            <Card className="p-4 sm:p-6">
              <h3 className="text-base sm:text-lg font-bold mb-3 sm:mb-4">Upcoming Classes</h3>
              {upcomingClasses.length === 0 ? (
                <div className="text-center text-on-surface-variant py-4 text-sm">
                  No upcoming classes
                </div>
              ) : (
                <div className="space-y-2 sm:space-y-3">
                  {upcomingClasses.slice(0, 3).map((cls) => (
                    <div key={cls.id} className="p-3 rounded-lg bg-surface-container hover:bg-surface-container-high transition-all">
                      <h4 className="font-bold text-sm mb-1 line-clamp-1">{cls.title}</h4>
                      <p className="text-xs text-on-surface-variant mb-1 truncate">
                        {cls.batch_name}
                      </p>
                      <p className="text-xs text-on-surface-variant mb-2">
                        {new Date(cls.scheduled_at).toLocaleString()}
                      </p>
                      <button
                        onClick={() => navigate(`/dashboard/batches/${cls.batch_id}/chat`)}
                        className="text-blue-600 font-bold text-xs uppercase tracking-widest hover:underline"
                      >
                        💬 Open Chat
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </aside>
        </div>
        
        {/* Create Announcement Modal */}
        {showAnnouncementModal && (
          <div 
            className="fixed inset-0 backdrop-blur-sm bg-white/60 z-50 flex items-center justify-center p-4"
            onClick={() => setShowAnnouncementModal(false)}
          >
            <Card 
              className="max-w-2xl w-full p-6 sm:p-8 bg-white max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-xl sm:text-2xl font-black mb-4 sm:mb-6">Create Announcement</h2>
              <form onSubmit={handleCreateAnnouncement} className="space-y-3 sm:space-y-4">
                <div>
                  <label className="block text-xs sm:text-sm font-bold mb-2">Batch</label>
                  <select 
                    required
                    value={announcementForm.batch_id}
                    onChange={(e) => setAnnouncementForm({...announcementForm, batch_id: e.target.value})}
                    className="w-full px-3 sm:px-4 py-2 sm:py-3 text-sm rounded-lg border border-outline-variant bg-surface-container-lowest"
                  >
                    <option value="">Select a batch</option>
                    {batches.map(batch => (
                      <option key={batch.id} value={batch.id}>
                        {batch.name} - {batch.language} {batch.level}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs sm:text-sm font-bold mb-2">Title</label>
                  <input 
                    type="text"
                    required
                    value={announcementForm.title}
                    onChange={(e) => setAnnouncementForm({...announcementForm, title: e.target.value})}
                    className="w-full px-3 sm:px-4 py-2 sm:py-3 text-sm rounded-lg border border-outline-variant bg-surface-container-lowest"
                    placeholder="e.g., Schedule Change for Spanish Test"
                  />
                </div>
                <div>
                  <label className="block text-xs sm:text-sm font-bold mb-2">Content</label>
                  <textarea 
                    rows="5"
                    required
                    value={announcementForm.content}
                    onChange={(e) => setAnnouncementForm({...announcementForm, content: e.target.value})}
                    className="w-full px-3 sm:px-4 py-2 sm:py-3 text-sm rounded-lg border border-outline-variant bg-surface-container-lowest"
                    placeholder="Write your announcement here..."
                  />
                </div>
                <div className="flex items-center gap-3">
                  <input 
                    type="checkbox"
                    id="priority"
                    checked={announcementForm.priority}
                    onChange={(e) => setAnnouncementForm({...announcementForm, priority: e.target.checked})}
                    className="w-4 h-4 sm:w-5 sm:h-5 rounded border-outline-variant"
                  />
                  <label htmlFor="priority" className="text-xs sm:text-sm font-bold cursor-pointer">
                    Mark as Priority
                  </label>
                </div>
                <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 pt-2">
                  <Button type="submit" className="flex-1 text-sm">Create Announcement</Button>
                  <Button 
                    type="button"
                    variant="secondary" 
                    className="flex-1 text-sm"
                    onClick={() => setShowAnnouncementModal(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
