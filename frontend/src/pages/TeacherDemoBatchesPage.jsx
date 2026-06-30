import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import api from '../services/api';

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true
  }) + ' IST';
}

// ─── Info Modal — shows live internal notes for all demo students in a batch ──
function BatchInfoModal({ batch, onClose }) {
  const [students, setStudents] = useState(batch.demo_students || []);
  const [loading, setLoading] = useState(false);

  // Re-fetch fresh notes from the API so admin updates are always current
  useEffect(() => {
    const fetchFreshNotes = async () => {
      setLoading(true);
      try {
        const res = await api.get('/demo-requests/teacher-demo-batches');
        const fresh = (res.data.demoBatches || []).find(b => b.id === batch.id);
        if (fresh) setStudents(fresh.demo_students || []);
      } catch (_) {
        // fall back to prop data
      } finally {
        setLoading(false);
      }
    };
    fetchFreshNotes();
  }, [batch.id]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/60" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="p-5 border-b flex items-start justify-between">
          <div>
            <h2 className="text-lg font-black">ℹ️ Batch Info & Notes</h2>
            <p className="text-xs text-gray-500">{batch.name} — {batch.language} {batch.level}</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-xl">×</button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="text-center py-8 text-gray-400 text-sm">Loading latest notes…</div>
          ) : students.length === 0 ? (
            <div className="text-center py-8 text-gray-400 text-sm">No demo students in this batch yet.</div>
          ) : students.map((s, idx) => (
            <div key={s.id || idx} className="p-4 rounded-xl border border-gray-100 bg-gray-50 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-bold text-sm">{s.full_name}</p>
                {s.language && <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded-full font-bold">{s.language}</span>}
                {s.current_level && <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded-full font-bold">{s.current_level}</span>}
                {s.status && (
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                    s.status === 'demo_taken' ? 'bg-green-100 text-green-700' :
                    s.status === 'scheduled' ? 'bg-amber-100 text-amber-700' :
                    'bg-gray-100 text-gray-600'
                  }`}>{s.status === 'demo_taken' ? 'Demo Taken' : s.status === 'scheduled' ? 'Scheduled' : s.status}</span>
                )}
              </div>
              {s.scheduled_at && (
                <p className="text-xs text-purple-700 font-bold">📅 {fmtDate(s.scheduled_at)}</p>
              )}
              {s.preferred_timing && (
                <p className="text-xs text-gray-600">⏰ Preferred: {s.preferred_timing}</p>
              )}
              {s.message && (
                <p className="text-xs text-gray-600">🎯 Goal: {s.message}</p>
              )}
              {s.notes ? (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                  <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wide mb-1">📝 Internal Notes (Admin)</p>
                  <p className="text-xs text-amber-900 whitespace-pre-line">{s.notes}</p>
                </div>
              ) : (
                <p className="text-xs text-gray-400 italic">No internal notes added yet.</p>
              )}
            </div>
          ))}
        </div>
        <div className="p-4 border-t">
          <button onClick={onClose} className="w-full py-2.5 bg-gray-800 text-white font-bold rounded-full hover:bg-gray-700 transition-all text-sm">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Student Notes Card ───────────────────────────────────────────────────────
function StudentNoteCard({ student }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="p-3 rounded-xl border border-gray-100 bg-gray-50">
      <div className="flex items-center justify-between gap-2">
        <div className="flex-1 min-w-0">
          <p className="font-bold text-sm truncate">{student.full_name}</p>
          <p className="text-xs text-gray-500 truncate">{student.email}</p>
          <div className="flex flex-wrap gap-1 mt-1">
            {student.language && (
              <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded-full font-bold">{student.language}</span>
            )}
            {student.current_level && (
              <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded-full font-bold">{student.current_level}</span>
            )}
            {student.status && (
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                student.status === 'demo_taken' ? 'bg-green-100 text-green-700' :
                student.status === 'scheduled' ? 'bg-amber-100 text-amber-700' :
                'bg-gray-100 text-gray-600'
              }`}>{student.status === 'demo_taken' ? 'Demo Taken' : student.status === 'scheduled' ? 'Scheduled' : student.status}</span>
            )}
          </div>
        </div>
        {student.notes && (
          <button onClick={() => setExpanded(v => !v)}
            className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-1 rounded-lg hover:bg-amber-100 shrink-0">
            📝 Notes {expanded ? '▲' : '▼'}
          </button>
        )}
      </div>

      {student.scheduled_at && (
        <div className="mt-2 text-xs text-purple-700 font-bold">
          📅 {fmtDate(student.scheduled_at)}
        </div>
      )}

      {student.preferred_timing && (
        <div className="mt-1 text-xs text-gray-600">
          ⏰ Preferred: {student.preferred_timing}
        </div>
      )}

      {student.message && (
        <div className="mt-1 text-xs text-gray-600">
          🎯 Goal: {student.message}
        </div>
      )}

      {expanded && student.notes && (
        <div className="mt-2 p-2 bg-amber-50 border border-amber-200 rounded-lg">
          <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wide mb-1">Internal Notes (Admin)</p>
          <p className="text-xs text-amber-900 whitespace-pre-line">{student.notes}</p>
        </div>
      )}
    </div>
  );
}

export default function TeacherDemoBatchesPage() {
  const navigate = useNavigate();
  const [demoBatches, setDemoBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandedBatch, setExpandedBatch] = useState(null);
  const [infoBatch, setInfoBatch] = useState(null);

  useEffect(() => { fetchDemoBatches(); }, []);

  const fetchDemoBatches = async () => {
    try {
      const res = await api.get('/demo-requests/teacher-demo-batches');
      setDemoBatches(res.data.demoBatches || []);
    } catch {
      toast.error('Failed to load demo batches');
    } finally {
      setLoading(false);
    }
  };

  if (loading) return (
    <DashboardLayout>
      <div className="flex items-center justify-center h-64">
        <div className="text-center"><div className="text-4xl mb-2">🎓</div><p className="text-on-surface-variant">Loading…</p></div>
      </div>
    </DashboardLayout>
  );

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <div className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-black mb-1">Demo Batches</h1>
          <p className="text-sm text-on-surface-variant">Your assigned demo sessions and student details</p>
        </div>

        {demoBatches.length === 0 ? (
          <Card className="p-12 text-center">
            <div className="text-4xl mb-3">🎓</div>
            <h3 className="text-xl font-bold mb-2">No demo batches assigned</h3>
            <p className="text-on-surface-variant">Admin will assign demo batches when students request demos</p>
          </Card>
        ) : (
          <div className="space-y-4">
            {demoBatches.map((batch) => {
              const students = batch.demo_students || [];
              const isExpanded = expandedBatch === batch.id;
              return (
                <Card key={batch.id} className="p-5 border-2 border-purple-100">
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <h3 className="font-black text-lg">{batch.name}</h3>
                        <span className="text-xs font-bold bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">{batch.language}</span>
                        <span className="text-xs font-bold bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">{batch.level}</span>
                        <span className="text-xs font-bold bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">Demo</span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs mb-3">
                        <div>
                          <span className="text-on-surface-variant">Students</span>
                          <p className="font-bold">{batch.student_count || 0}</p>
                        </div>
                        <div>
                          <span className="text-on-surface-variant">Demo Requests</span>
                          <p className="font-bold">{batch.demo_request_count || 0}</p>
                        </div>
                        <div>
                          <span className="text-on-surface-variant">Start</span>
                          <p className="font-bold">{batch.start_date ? new Date(batch.start_date).toLocaleDateString() : '—'}</p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 shrink-0">
                      <Button size="sm" className="text-xs"
                        onClick={() => navigate(`/dashboard/batches/${batch.id}`)}>
                        View Batch
                      </Button>
                      <Button size="sm" variant="secondary" className="text-xs"
                        onClick={() => navigate(`/dashboard/classes?batch=${batch.id}`)}>
                        Classes
                      </Button>
                      <button onClick={() => setInfoBatch(batch)}
                        className="px-3 py-1.5 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-all">
                        ℹ️ Info
                      </button>
                      {students.length > 0 && (
                        <button onClick={() => setExpandedBatch(isExpanded ? null : batch.id)}
                          className="px-3 py-1.5 text-xs font-bold rounded-lg border border-outline-variant hover:bg-surface-container transition-all">
                          👥 Students {isExpanded ? '▲' : '▼'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Student details with notes */}
                  {isExpanded && students.length > 0 && (
                    <div className="mt-4 pt-4 border-t border-gray-100">
                      <p className="text-xs font-bold text-on-surface-variant uppercase tracking-wide mb-3">
                        Demo Students & Internal Notes
                      </p>
                      <div className="space-y-2">
                        {students.map((s, idx) => (
                          <StudentNoteCard key={s.id || idx} student={s} />
                        ))}
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}

      {infoBatch && (
        <BatchInfoModal batch={infoBatch} onClose={() => setInfoBatch(null)} />
      )}
      </div>
    </DashboardLayout>
  );
}
