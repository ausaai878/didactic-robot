import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import Badge from '../components/Badge';
import api from '../services/api';
import { usePermissions } from '../hooks/usePermissions';
import { useAuthStore } from '../stores/authStore';

function AnalyticsTab({ batchId, hideRecordings }) {
  const [analytics, setAnalytics] = useState(null);
  const [recordings, setRecordings] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [playingRecording, setPlayingRecording] = useState(null);

  useEffect(() => {
    const fetchAnalytics = async () => {
      try {
        const [analyticsRes, classesRes] = await Promise.all([
          api.get(`/batches/${batchId}/analytics`),
          api.get(`/live-classes?batchId=${batchId}&status=completed`).catch(() => ({ data: { classes: [] } })),
        ]);
        setAnalytics(analyticsRes.data.analytics);
        setRecordings(analyticsRes.data.recordings || []);
        const sorted = (classesRes.data.classes || [])
          .sort((a, b) => new Date(b.scheduled_at) - new Date(a.scheduled_at))
          .slice(0, 20);
        setClasses(sorted);
      } catch (error) {
        toast.error('Failed to load analytics');
      } finally {
        setLoading(false);
      }
    };
    fetchAnalytics();
  }, [batchId]);

  if (loading) return <div className="text-center py-8 text-on-surface-variant">Loading analytics...</div>;

  const formatIST = (dateStr) => {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true
    }) + ' IST';
  };

  return (
    <div className="space-y-8">

      {/* Class Records */}
      {classes.length > 0 && (
        <div>
          <h3 className="text-lg font-bold mb-4">Class Records (Last 20)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {classes.map(cls => {
              // Use actual_duration_minutes if available, otherwise fall back to computed_minutes or duration
              const displayMinutes = cls.actual_duration_minutes || cls.computed_minutes || cls.duration || 0;
              return (
                <Card key={cls.id} className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="text-2xl">🎬</div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-bold text-sm truncate">{cls.title}</h4>
                      <p className="text-xs text-on-surface-variant mt-0.5">{formatIST(cls.scheduled_at)}</p>
                      {cls.instructor_name && (
                        <p className="text-xs text-on-surface-variant mt-0.5">👤 {cls.instructor_name}</p>
                      )}
                      <p className="text-xs font-bold text-primary mt-1">
                        ⏱ Duration: {displayMinutes} mins
                      </p>
                      {cls.actual_duration_minutes && (
                        <p className="text-[10px] text-green-600">Actual meeting duration</p>
                      )}
                      <span className="text-[10px] px-2 py-0.5 mt-2 inline-block rounded-full font-bold bg-green-100 text-green-700">
                        Completed
                      </span>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Class Recordings */}
      {!hideRecordings && (
        <div>
          <h3 className="text-lg font-bold mb-4">Class Recordings</h3>
          {recordings.length === 0 ? (
            <Card className="p-8 text-center">
              <div className="text-3xl mb-2">📭</div>
              <p className="text-on-surface-variant text-sm">No recordings available yet</p>
              <p className="text-xs text-on-surface-variant mt-1">Recordings appear here after the class ends</p>
              <p className="text-xs text-orange-600 mt-2">If the class recently ended, processing recording, come back later.</p>
            </Card>
          ) : (
            <div className="space-y-4">
              {recordings.map(rec => {
                const isPlaying = playingRecording?.id === rec.id;
                const hasVideo = !!rec.stream_url;
                return (
                  <Card key={rec.id} className="p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-sm truncate">{rec.class_title}</h4>
                        <p className="text-xs text-on-surface-variant">{formatIST(rec.scheduled_at)}</p>
                      </div>
                      <div className="flex items-center gap-2 ml-3 shrink-0">
                        {hasVideo ? (
                          <button onClick={() => setPlayingRecording(isPlaying ? null : rec)}
                            className="px-3 py-1.5 text-xs bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 transition-colors">
                            {isPlaying ? '⏹ Close' : '▶ Play'}
                          </button>
                        ) : (
                          <span className="px-3 py-1.5 text-xs bg-gray-100 text-gray-400 rounded-lg font-bold">
                            No video
                          </span>
                        )}
                      </div>
                    </div>
                    {isPlaying && hasVideo && (
                      <div className="mt-3 rounded-xl overflow-hidden bg-black">
                        <div className="aspect-video">
                          <video src={rec.stream_url} className="w-full h-full" controls autoPlay
                            controlsList="nodownload" disablePictureInPicture onContextMenu={e => e.preventDefault()} />
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function AdminBatchDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { canWrite } = usePermissions();
  const user = useAuthStore((state) => state.user);
  const isPartner = user?.role === 'channel_partner';
  const isSubAdmin = user?.role === 'sub_admin';
  const hideRecordings = isPartner || isSubAdmin;
  const canAnnouncements = canWrite('announcements');
  const [batch, setBatch] = useState(null);
  const [teachers, setTeachers] = useState([]);
  const [students, setStudents] = useState([]);
  const [allTeachers, setAllTeachers] = useState([]);
  const [allStudents, setAllStudents] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showAddTeacher, setShowAddTeacher] = useState(false);
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [selectedTeacher, setSelectedTeacher] = useState('');
  const [selectedStudent, setSelectedStudent] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [notifModal, setNotifModal] = useState(null); // { studentId, studentName, studentData }
  const [notifForm, setNotifForm] = useState({ title: '', message: '', type: 'custom' });
  const [sendingNotif, setSendingNotif] = useState(false);
  const [syncingId, setSyncingId] = useState(null);
  const [meetings, setMeetings] = useState([]);
  const [loadingMeetings, setLoadingMeetings] = useState(false);

  useEffect(() => {
    fetchData();
  }, [id]);

  // Fetch upcoming meetings when the meetings tab is active
  useEffect(() => {
    if (activeTab === 'meetings') {
      fetchMeetings();
    }
  }, [activeTab, id]);

  const fetchMeetings = async () => {
    setLoadingMeetings(true);
    try {
      const res = await api.get(`/live-classes?batchId=${id}&status=scheduled`);
      const sorted = (res.data.classes || []).sort((a, b) => 
        new Date(a.scheduled_at) - new Date(b.scheduled_at)
      );
      setMeetings(sorted);
    } catch (error) {
      console.error('Error fetching meetings:', error);
    } finally {
      setLoadingMeetings(false);
    }
  };

  const fetchData = async () => {
    try {
      const [batchRes, teachersRes, studentsRes, statsRes] = await Promise.all([
        api.get(`/batches/${id}`),
        api.get(`/batches/${id}/teachers`),
        api.get(`/batches/${id}/students`),
        api.get(`/batches/${id}/stats`)
      ]);

      setBatch(batchRes.data.batch);
      setTeachers(teachersRes.data.teachers || []);
      setStudents(studentsRes.data.students || []);
      setStats(statsRes.data.stats);

      // Fetch available teachers based on batch's language/level
      const availableTeachersRes = await api
        .get(`/admin/batches/${id}/available-teachers`)
        .catch(() => ({ data: { teachers: [] } }));
      setAllTeachers(availableTeachersRes.data.teachers || []);

      // Fetch all students for the add-student dropdown
      const allUsersRes = await api.get('/admin/users').catch(() => ({ data: { users: [] } }));
      setAllStudents((allUsersRes.data.users || []).filter(u => u.role === 'student'));
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('Failed to load batch details');
    } finally {
      setLoading(false);
    }
  };

  const handleAddTeacher = async () => {
    if (!selectedTeacher) {
      toast.error('Please select a teacher');
      return;
    }

    try {
      await api.post(`/batches/${id}/teachers`, { teacher_id: selectedTeacher });
      toast.success('Teacher assigned successfully');
      setShowAddTeacher(false);
      setSelectedTeacher('');
      fetchData();
    } catch (error) {
      console.error('Error assigning teacher:', error);
      toast.error(error.response?.data?.error || 'Failed to assign teacher');
    }
  };

  const handleRemoveTeacher = async (teacherId) => {
    if (!confirm('Remove this teacher from the batch?')) return;

    try {
      await api.delete(`/batches/${id}/teachers/${teacherId}`);
      toast.success('Teacher removed successfully');
      fetchData();
    } catch (error) {
      console.error('Error removing teacher:', error);
      toast.error('Failed to remove teacher');
    }
  };

  const handleAddStudent = async () => {
    if (!selectedStudent) {
      toast.error('Please select a student');
      return;
    }

    try {
      await api.post(`/batches/${id}/students`, { student_id: selectedStudent });
      toast.success('Student assigned successfully');
      setShowAddStudent(false);
      setSelectedStudent('');
      // Refresh data to show new student and updated stats
      fetchData();
    } catch (error) {
      console.error('Error assigning student:', error);
      toast.error(error.response?.data?.error || 'Failed to assign student');
    }
  };

  const handleRemoveStudent = async (studentId) => {
    if (!confirm('Remove this student from the batch?')) return;
    try {
      await api.delete(`/batches/${id}/students/${studentId}`);
      // Optimistic update — remove immediately from local state
      setStudents(prev => prev.filter(s => s.id !== studentId));
      toast.success('Student removed successfully');
    } catch (error) {
      console.error('Error removing student:', error);
      toast.error(error.response?.data?.error || 'Failed to remove student');
      fetchData(); // re-sync on error
    }
  };

  const handleSyncFinancials = async (studentId) => {
    setSyncingId(studentId);
    try {
      await api.post(`/admin/batch-students/${id}/${studentId}/sync-financials`);
      toast.success('Financials synced successfully');
      fetchData();
    } catch (error) {
      console.error('Error syncing financials:', error);
      toast.error('Failed to sync financials');
    } finally {
      setSyncingId(null);
    }
  };

  const handleUpdateStatus = async (studentId, status) => {
    try {
      await api.put(`/batches/${id}/students/${studentId}`, { status });
      setStudents(prev => prev.map(s => s.id === studentId ? { ...s, status } : s));
      toast.success('Status updated');
    } catch (error) {
      console.error('Error updating status:', error);
      toast.error('Failed to update status');
      fetchData();
    }
  };

  const handleDeactivateStudent = async (studentId) => {
    try {
      await api.put(`/admin/batch-students/${id}/${studentId}/deactivate`);
      setStudents(prev => prev.map(s => s.id === studentId ? { ...s, status: 'deactivated', access_status: 'locked' } : s));
      toast.success('Student temporarily deactivated from batch');
    } catch (error) {
      toast.error('Failed to deactivate student');
      fetchData();
    }
  };

  const handleActivateStudent = async (studentId) => {
    try {
      await api.put(`/admin/batch-students/${id}/${studentId}/activate`);
      setStudents(prev => prev.map(s => s.id === studentId ? { ...s, status: 'active', access_status: 'active' } : s));
      toast.success('Student reactivated in batch');
    } catch (error) {
      toast.error('Failed to activate student');
      fetchData();
    }
  };

  const handleSendNotification = async (e) => {
    e.preventDefault();
    if (!notifModal) return;
    if (!canAnnouncements) {
      toast.error('You do not have access to Announcements');
      return;
    }
    setSendingNotif(true);
    try {
      let finalTitle = notifForm.title;
      let finalMessage = notifForm.message;

      if (notifForm.type === 'payment_reminder') {
        finalTitle = '💳 Payment Reminder';
        const s = notifModal.studentData;
        const total = parseFloat(s.total_course_price || batch.price || 0);
        const paid = parseFloat(s.paid_amount || 0);
        const due = Math.max(0, total - paid);
        finalMessage = `Payment reminder for ${batch.name}: ₹${due.toLocaleString('en-IN', { minimumFractionDigits: 2 })} is due. Please complete your payment to continue classes.`;
      }

      await api.post('/announcements/admin-note', {
        title: finalTitle,
        content: finalMessage,
        batch_id: parseInt(id),
        target_user_id: notifModal.studentId,
      });
      toast.success('Reminder sent! It will appear on the student\'s dashboard.');
      setNotifModal(null);
      setNotifForm({ title: '', message: '', type: 'custom' });
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to send notification');
    } finally {
      setSendingNotif(false);
    }
  };

  if (loading) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto">
          <div className="text-center py-12">
            <div className="text-4xl mb-4">📚</div>
            <div className="text-on-surface-variant">Loading batch details...</div>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  if (!batch) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto">
          <Card className="p-12 text-center">
            <div className="text-4xl mb-4">❌</div>
            <h3 className="text-xl font-bold mb-2">Batch Not Found</h3>
            <Button onClick={() => navigate('/admin/batches')}>
              Back to Batches
            </Button>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  const availableTeachers = allTeachers.filter(
    t => !teachers.find(bt => bt.id === t.id)
  );

  const availableStudents = allStudents.filter(
    s => !students.find(bs => bs.id === s.id)
  );

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        {/* Header */}
        <div className="mb-6 sm:mb-8">
          <div className="flex flex-wrap gap-2 mb-4">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/admin/batches')}
              className="text-xs sm:text-sm"
            >
              ← Back to Batches
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate(`/dashboard/batches/${id}/chat`)}
              className="text-xs sm:text-sm"
            >
              💬 Batch Chat
            </Button>
            {user?.role !== 'student' && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigate(`/dashboard/batches/${id}/chat?type=internal`)}
                className="text-xs sm:text-sm bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
              >
                🔒 Internal Chat
              </Button>
            )}
          </div>
          
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-black mb-2">{batch.name}</h1>
              <p className="text-sm sm:text-base text-on-surface-variant">
                {batch.language} {batch.level}
              </p>
            </div>
            <Badge variant={batch.is_active ? 'primary' : 'tertiary'} className="text-xs">
              {batch.is_active ? 'Active' : 'Inactive'}
            </Badge>
          </div>
        </div>

        {/* Stats Cards */}
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 mb-6 sm:mb-8">
            <Card className="p-4 sm:p-6">
              <div className="text-2xl sm:text-3xl font-black text-primary mb-2">
                {stats.active_students}
              </div>
              <div className="text-xs sm:text-sm text-on-surface-variant">Active Students</div>
            </Card>
            <Card className="p-6">
              <div className="text-3xl font-black text-primary mb-2">
                {stats.total_teachers}
              </div>
              <div className="text-sm text-on-surface-variant">Teachers</div>
            </Card>
            <Card className="p-6">
              <div className="text-3xl font-black text-primary mb-2">
                {stats.upcoming_classes}
              </div>
              <div className="text-sm text-on-surface-variant">Upcoming Classes</div>
            </Card>
            <Card className="p-6">
              <div className="text-3xl font-black text-primary mb-2">
                {stats.pending_assignments}
              </div>
              <div className="text-sm text-on-surface-variant">Pending Assignments</div>
            </Card>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-4 mb-8 flex-wrap">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'teachers', label: `Teachers (${teachers.length})` },
            { id: 'students', label: `Students (${students.length})` },
            { id: 'meetings', label: '📅 Meetings' },
            { id: 'analytics', label: hideRecordings ? 'Class Records' : 'Analytics & Recordings' },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-6 py-2 rounded-full font-bold text-sm transition-all ${
                activeTab === tab.id
                  ? 'bg-gray-800 text-white'
                  : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Overview Tab */}
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-6">
              <h3 className="text-lg font-bold mb-4">Batch Information</h3>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Start Date:</span>
                  <span className="font-bold">
                    {new Date(batch.start_date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Duration:</span>
                  <span className="font-bold">
                    {Math.ceil((new Date(batch.end_date) - new Date(batch.start_date)) / (1000 * 60 * 60 * 24))} days
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Total Classes:</span>
                  <span className="font-bold">{batch.total_classes || 0} classes</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Min. Class Duration (Credit):</span>
                  <span className="font-bold">{batch.min_class_duration_minutes || 0} minutes</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Capacity:</span>
                  <span className="font-bold">
                    {batch.student_count} / {batch.max_students} students
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Status:</span>
                  <Badge variant={batch.is_active ? 'primary' : 'tertiary'}>
                    {batch.is_active ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
              </div>
            </Card>

            <Card className="p-6">
              <h3 className="text-lg font-bold mb-4">Course Information</h3>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Language:</span>
                  <span className="font-bold">{batch.language}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Total Classes:</span>
                  <span className="font-bold">{stats?.total_classes || 0}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Total Assignments:</span>
                  <span className="font-bold">{stats?.total_assignments || 0}</span>
                </div>
              </div>
            </Card>
          </div>
        )}

        {/* Teachers Tab */}
        {activeTab === 'teachers' && (
          <div>
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold">Assigned Teachers</h2>
              {canWrite('batches') && (
                <Button onClick={() => setShowAddTeacher(true)}>
                  + Assign Teacher
                </Button>
              )}
            </div>

            {teachers.length === 0 ? (
              <Card className="p-12 text-center">
                <div className="text-4xl mb-4">👨‍🏫</div>
                <h3 className="text-xl font-bold mb-2">No Teachers Assigned</h3>
                <p className="text-on-surface-variant mb-6">
                  Assign teachers to this batch to get started
                </p>
                {canWrite('batches') && (
                  <Button onClick={() => setShowAddTeacher(true)}>
                    Assign First Teacher
                  </Button>
                )}
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {teachers.map((teacher) => (
                  <Card key={teacher.id} className="p-6">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <h4 className="font-bold text-lg mb-1">{teacher.name}</h4>
                        <p className="text-sm text-on-surface-variant mb-2">
                          {teacher.email}
                        </p>
                        <p className="text-xs text-on-surface-variant">
                          Assigned: {new Date(teacher.assigned_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}
                          {teacher.assigned_by_name && ` by ${teacher.assigned_by_name}`}
                        </p>
                      </div>
                      {canWrite('batches') && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleRemoveTeacher(teacher.id)}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Students Tab */}
        {activeTab === 'students' && (
          <div>
            <div className="flex justify-between items-center mb-1">
              <h2 className="text-2xl font-bold">Enrolled Students</h2>
              {canWrite('batches') && (
                <Button onClick={() => setShowAddStudent(true)}>
                  + Assign Student
                </Button>
              )}
            </div>
            {!batch?.is_demo_batch && (
              <p className="text-[10px] text-on-surface-variant mb-4">
                💡 Note: 1 credit is required for a student to attend each class.
              </p>
            )}

            {students.length === 0 ? (
              <Card className="p-12 text-center">
                <div className="text-4xl mb-4">🎓</div>
                <h3 className="text-xl font-bold mb-2">No Students Enrolled</h3>
                <p className="text-on-surface-variant mb-6">Assign students to this batch to get started</p>
                {canWrite('batches') && <Button onClick={() => setShowAddStudent(true)}>Assign First Student</Button>}
              </Card>
            ) : (
              <div className="space-y-4">
                {students.map((student) => {
                  return (
                    <Card key={student.id} className="p-6">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-3 mb-1 flex-wrap">
                            <h4 className="font-bold text-lg">{student.name}</h4>
                            <Badge variant={student.status === 'active' ? 'primary' : student.status === 'completed' ? 'tertiary' : 'error'}>
                              {student.status}
                            </Badge>
                            {student.payment_status && !batch?.is_demo_batch && (
                              <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                                student.payment_status === 'completed' ? 'bg-green-100 text-green-700' :
                                student.payment_status === 'partial' ? 'bg-amber-100 text-amber-700' :
                                'bg-gray-100 text-gray-600'
                              }`}>
                                {student.payment_status === 'completed' ? '✓ Fully Paid' :
                                 student.payment_status === 'partial' ? '⚡ Partial' : '⏳ Pending'}
                              </span>
                            )}
                            {/* Access status badge */}
                            {!batch?.is_demo_batch && (
                              student.status === 'completed' ? (
                                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-green-100 text-green-700">
                                  🎓 Batch Completed
                                </span>
                              ) : student.access_status === 'locked' ? (
                                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-red-100 text-red-700">
                                  ⏸ On Hold
                                </span>
                              ) : null
                            )}
                          </div>
                          <p className="text-sm text-on-surface-variant mb-3">{student.email}</p>
                          {/* Units / credits row — hidden for demo batches */}
                          {!batch?.is_demo_batch && (
                            <div className="flex flex-wrap gap-3 mb-2">
                              <span className="text-xs text-on-surface-variant">
                                Allocated: <strong>{student.granted_units != null ? parseFloat(student.granted_units).toFixed(2) : '—'}</strong>
                              </span>
                              <span className="text-xs text-on-surface-variant">
                                Used: <strong>{student.used_units != null ? (
                                  student.access_status === 'locked' 
                                  ? Math.min(parseFloat(student.granted_units || 0), parseFloat(student.used_units)).toFixed(2)
                                  : parseFloat(student.used_units).toFixed(2)
                                ) : '—'}</strong>
                              </span>
                              <span className={`text-xs font-bold ${
                                parseFloat(student.remaining_units) <= 0 ? 'text-red-600' :
                                parseFloat(student.remaining_units) <= 5 ? 'text-amber-600' :
                                'text-green-600'
                              }`}>
                                Remaining: {student.remaining_units != null ? Math.max(0, parseFloat(student.remaining_units)).toFixed(2) : '—'}
                              </span>
                              <span className="text-xs font-bold text-blue-600">
                                Redeemable: {student.remaining_units != null ? Math.floor(Math.max(0, parseFloat(student.remaining_units))) : '—'}
                              </span>
                              {/* Financial Sync (Admin/Sub-Admin Only) */}
                              {!isPartner && (
                                <button
                                  onClick={() => handleSyncFinancials(student.id)}
                                  disabled={syncingId === student.id}
                                  className="p-1 text-on-surface-variant hover:text-primary transition-colors disabled:opacity-50"
                                  title="Sync Financials (recalculate from ledger)"
                                >
                                  <svg className={`w-3 h-3 ${syncingId === student.id ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                  </svg>
                                </button>
                              )}
                            </div>
                          )}
                          <p className="text-xs text-on-surface-variant">
                            Enrolled: {new Date(student.enrolled_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}
                            {student.enrolled_by_name && ` by ${student.enrolled_by_name}`}
                          </p>
                        </div>

                        <div className="flex flex-col gap-2 shrink-0">
                          {canAnnouncements && (
                            <Button
                              size="sm"
                              onClick={() => {
                                setNotifModal({ 
                                  studentId: student.id, 
                                  studentName: student.name,
                                  studentData: student
                                });
                                setNotifForm({ title: '', message: '', type: 'payment_reminder' });
                              }}
                              className="text-xs bg-purple-600 hover:bg-purple-700"
                            >
                              📢 Notify
                            </Button>
                          )}
                          {/* Enrollment Actions */}
                          {((canWrite('batches') && !isPartner) || isPartner) && (
                            <>
                              {student.status === 'active' ? (
                                <button
                                  onClick={() => handleDeactivateStudent(student.id)}
                                  className="px-3 py-1 text-xs text-amber-600 hover:bg-amber-50 rounded-lg font-bold border border-amber-200"
                                >
                                  Deactivate
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleActivateStudent(student.id)}
                                  className="px-3 py-1 text-xs text-green-600 hover:bg-green-50 rounded-lg font-bold border border-green-200"
                                >
                                  Activate
                                </button>
                              )}
                              {!isPartner && (
                                <Button size="sm" variant="secondary" onClick={() => handleRemoveStudent(student.id)} className="text-xs">
                                  Remove
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}

          </div>
        )}

        {/* Add Teacher Modal */}
        {showAddTeacher && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50"
            onClick={() => setShowAddTeacher(false)}
          >
            <Card
              className="max-w-md w-full p-8 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-2xl font-black mb-6">Assign Teacher</h2>

              <div className="mb-6">
                <label className="block text-sm font-bold mb-2">Select Teacher</label>
                <select
                  value={selectedTeacher}
                  onChange={(e) => setSelectedTeacher(e.target.value)}
                  className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                >
                  <option value="">Choose a teacher...</option>
                  {availableTeachers.map(teacher => (
                    <option key={teacher.id} value={teacher.id}>
                      {teacher.name} ({teacher.email})
                    </option>
                  ))}
                </select>
                {availableTeachers.length === 0 && (
                  <p className="text-xs text-on-surface-variant mt-2">
                    All teachers are already assigned to this batch
                  </p>
                )}
              </div>

              <div className="flex gap-4">
                <Button
                  className="flex-1"
                  onClick={handleAddTeacher}
                  disabled={!selectedTeacher}
                >
                  Assign Teacher
                </Button>
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => setShowAddTeacher(false)}
                >
                  Cancel
                </Button>
              </div>
            </Card>
          </div>
        )}

        {/* Add Student Modal */}
        {showAddStudent && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50"
            onClick={() => setShowAddStudent(false)}
          >
            <Card
              className="max-w-md w-full p-8 bg-white shadow-2xl max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-2xl font-black mb-6">Assign Student</h2>

              <div className="mb-6">
                <label className="block text-sm font-bold mb-2">Select Student</label>
                <select
                  value={selectedStudent}
                  onChange={(e) => setSelectedStudent(e.target.value)}
                  className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                >
                  <option value="">Choose a student...</option>
                  {availableStudents.map(student => (
                    <option key={student.id} value={student.id}>
                      {student.name} ({student.email})
                    </option>
                  ))}
                </select>
                {availableStudents.length === 0 && (
                  <p className="text-xs text-on-surface-variant mt-2">
                    All students are already assigned to this batch
                  </p>
                )}
                {batch.student_count >= batch.max_students && (
                  <p className="text-xs text-red-500 mt-2">
                    ⚠️ Batch is at maximum capacity ({batch.max_students} students)
                  </p>
                )}
              </div>

              <div className="flex gap-4">
                <Button
                  className="flex-1"
                  onClick={handleAddStudent}
                  disabled={!selectedStudent || batch.student_count >= batch.max_students}
                >
                  Assign Student
                </Button>
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => setShowAddStudent(false)}
                >
                  Cancel
                </Button>
              </div>
            </Card>
          </div>
        )}

        {/* Meetings Tab */}
        {activeTab === 'meetings' && (
          <div>
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold">Upcoming Meetings</h2>
            </div>

            {loadingMeetings ? (
              <Card className="p-12 text-center">
                <div className="text-on-surface-variant">Loading meetings...</div>
              </Card>
            ) : meetings.length === 0 ? (
              <Card className="p-12 text-center">
                <div className="text-4xl mb-4">📅</div>
                <h3 className="text-xl font-bold mb-2">No Upcoming Meetings</h3>
                <p className="text-on-surface-variant">
                  No class scheduled
                </p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {meetings.map((meeting) => {
                  const scheduledDate = new Date(meeting.scheduled_at);
                  const istDate = scheduledDate.toLocaleString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true
                  });
                  const isPast = new Date() > scheduledDate;
                  
                  return (
                    <Card key={meeting.id} className={`p-5 ${isPast ? 'opacity-60' : ''}`}>
                      <div className="flex items-start gap-3">
                        <div className="text-3xl">🎥</div>
                        <div className="flex-1 min-w-0">
                          <h4 className="font-bold text-base truncate">{meeting.title}</h4>
                          <p className="text-xs text-on-surface-variant mt-1">
                            📅 {istDate} IST
                          </p>
                          {meeting.duration && (
                            <p className="text-xs text-on-surface-variant">
                              ⏱️ {meeting.duration} minutes
                            </p>
                          )}
                          {meeting.instructor_name && (
                            <p className="text-xs text-on-surface-variant mt-1">
                              👨‍🏫 {meeting.instructor_name}
                            </p>
                          )}
                          <div className="mt-2">
                            <Badge variant={meeting.status === 'scheduled' ? 'primary' : 'default'} className="text-xs">
                              {meeting.status}
                            </Badge>
                          </div>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Analytics & Recordings Tab */}
        {activeTab === 'analytics' && (
          <AnalyticsTab batchId={id} hideRecordings={hideRecordings} />
        )}

        {/* Send Notification Modal */}
        {notifModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50"
            onClick={() => setNotifModal(null)}>
            <Card className="max-w-md w-full p-6 bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
              <h2 className="text-xl font-black mb-2">📢 Send Notification</h2>
              <p className="text-sm text-on-surface-variant mb-4">
                To: <span className="font-bold">{notifModal.studentName}</span>
              </p>
              
              <form onSubmit={handleSendNotification} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-2">Notification Type</label>
                  <select 
                    value={notifForm.type}
                    onChange={e => setNotifForm({ ...notifForm, type: e.target.value })}
                    className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest"
                  >
                    <option value="payment_reminder">💳 Payment Reminder (Automatic)</option>
                    <option value="custom">✍️ Custom Message</option>
                  </select>
                </div>

                {notifForm.type === 'payment_reminder' ? (
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-800">
                    <strong>Preview:</strong> "Payment reminder for {batch.name}: ₹{(() => {
                      const s = notifModal.studentData;
                      const total = parseFloat(s.total_course_price || batch.price || 0);
                      const paid = parseFloat(s.paid_amount || 0);
                      return (total - paid).toLocaleString('en-IN', { minimumFractionDigits: 2 });
                    })()} is due. Please complete your payment to continue classes."
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block text-sm font-bold mb-2">Title *</label>
                      <input type="text" required value={notifForm.title}
                        onChange={e => setNotifForm({ ...notifForm, title: e.target.value })}
                        placeholder="e.g., Important Update"
                        className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold mb-2">Message *</label>
                      <textarea required rows="4" value={notifForm.message}
                        onChange={e => setNotifForm({ ...notifForm, message: e.target.value })}
                        placeholder="Write your message... URLs will be clickable for the student."
                        className="w-full px-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest" />
                    </div>
                  </>
                )}

                <div className="flex gap-3">
                  <Button type="submit" className="flex-1 bg-purple-600 hover:bg-purple-700" disabled={sendingNotif}>
                    {sendingNotif ? 'Sending...' : '📢 Send'}
                  </Button>
                  <Button type="button" variant="secondary" className="flex-1" onClick={() => setNotifModal(null)}>Cancel</Button>
                </div>
              </form>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
