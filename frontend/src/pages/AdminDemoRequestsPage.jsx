import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import Badge from '../components/Badge';
import api from '../services/api';
import { usePermissions } from '../hooks/usePermissions';

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true
  }) + ' IST';
}

// ─── CSV Export Helper ────────────────────────────────────────────────────────
function exportToCSV(requests, label) {
  const headers = ['Name','Email','Phone','Language','Status','Batch','Demo Date','Notes','Assigned Teacher','Created Date'];
  const rows = requests.map(r => [
    r.full_name || '',
    r.email || '',
    r.phone || '',
    r.language_manual || r.language || '',
    r.status || '',
    r.demo_batch_name || '',
    r.scheduled_at ? new Date(r.scheduled_at).toLocaleString() : '',
    (r.notes || '').replace(/,/g, ';').replace(/\n/g, ' '),
    r.teacher_name || '',
    r.created_at ? new Date(r.created_at).toLocaleString() : '',
  ]);
  const csv = [headers, ...rows].map(row => row.map(v => `"${v}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const istDate = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
  const safeName = label ? `-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : '';
  a.download = `demo-requests${safeName}-${istDate}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Manual Demo Entry Modal ──────────────────────────────────────────────────
function ManualDemoModal({ teachers, batches, onClose, onDone, onLanguageChange }) {
  const getToday = () => {
    return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 10);
  };
  const getDayAfterTomorrow = () => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 10);
  };
  const getTomorrow = () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0); 
    tomorrow.setUTCHours(4, 30, 0, 0);
    return tomorrow.toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 16).replace(' ', 'T');
  };

  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [createdReq, setCreatedReq] = useState(null);
  const [approvedData, setApprovedData] = useState(null);

  const [form, setForm] = useState({
    fullName: '', email: '', phone: '',
    language: '', current_level: '', preferred_timing: '', message: '',
  });
  const [approveForm, setApproveForm] = useState({
    password: 'demo123', teacherId: '',
    batchMode: 'new', batchId: '',
    batchName: '', startDate: getToday(), maxStudents: 5,
  });
  const [schedForm, setSchedForm] = useState({
    scheduled_at: getTomorrow(), notes: '',
  });

  const f  = (k, v) => setForm(p => ({ ...p, [k]: v }));
  const af = (k, v) => setApproveForm(p => ({ ...p, [k]: v }));
  const sf = (k, v) => setSchedForm(p => ({ ...p, [k]: v }));
  const inp = 'w-full px-3 py-2 rounded-lg border border-outline-variant text-sm';

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.fullName || !form.email || !form.phone || !form.language) {
      toast.error('Name, email, phone and language are required'); return;
    }
    setLoading(true);
    try {
      const res = await api.post('/demo-requests', form);
      const req = res.data.request || res.data;
      setCreatedReq(req);
      setApproveForm(p => ({ ...p, batchName: `Demo - ${form.fullName}` }));
      setStep(2);
      toast.success('Demo request created!');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to create request');
    } finally { setLoading(false); }
  };

  const handleApprove = async (e) => {
    e.preventDefault();
    if (!approveForm.teacherId) { toast.error('Please assign a teacher'); return; }
    if (approveForm.batchMode === 'existing' && !approveForm.batchId) { toast.error('Please select a batch'); return; }
    setLoading(true);
    try {
      const payload = approveForm.batchMode === 'new'
        ? {
            password: approveForm.password,
            teacherId: approveForm.teacherId,
            createNewBatch: true,
            batchName: approveForm.batchName,
            startDate: approveForm.startDate,
            endDate: approveForm.endDate,
            maxStudents: approveForm.maxStudents,
          }
        : {
            password: approveForm.password,
            teacherId: approveForm.teacherId,
            batchId: approveForm.batchId,
          };
      const res = await api.post(`/demo-requests/${createdReq.id}/approve`, payload);
      setApprovedData(res.data.demoUser);
      setStep(3);
      toast.success('Demo account created! Now set the date & time.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to approve');
    } finally { setLoading(false); }
  };

  const handleSchedule = async (e) => {
    e.preventDefault();
    if (!schedForm.scheduled_at) { toast.error('Select date/time'); return; }
    setLoading(true);
    try {
      await api.post(`/demo-requests/${createdReq.id}/schedule-with-batch`, {
        scheduled_at: schedForm.scheduled_at,
        notes: schedForm.notes,
      });
      toast.success('Demo scheduled and live class created!');
      onDone();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to schedule');
    } finally { setLoading(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50" onClick={onClose}>
      <Card className="max-w-2xl w-full p-6 bg-white shadow-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-start mb-5">
          <div>
            <h2 className="text-xl font-black">➕ Manual Demo Entry</h2>
            <p className="text-sm text-on-surface-variant">Step {step} of 3</p>
          </div>
          <button onClick={onClose} className="text-2xl w-8 h-8 flex items-center justify-center hover:bg-surface-container rounded-full">×</button>
        </div>
        <div className="flex gap-2 mb-6">
          {[1, 2, 3].map(s => (
            <div key={s} className={`flex-1 h-1.5 rounded-full ${s <= step ? 'bg-primary' : 'bg-surface-container'}`} />
          ))}
        </div>

        {step === 1 && (
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold mb-1 block">Full Name *</label>
                <input required value={form.fullName} onChange={e => f('fullName', e.target.value)} className={inp} placeholder="John Doe" />
              </div>
              <div>
                <label className="text-xs font-bold mb-1 block">Phone *</label>
                <input required value={form.phone} onChange={e => f('phone', e.target.value)} className={inp} placeholder="+91..." />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold mb-1 block">Email *</label>
              <input required type="email" value={form.email} onChange={e => f('email', e.target.value)} className={inp} placeholder="user@email.com" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold mb-1 block">Language *</label>
                <input required value={form.language} onChange={e => { f('language', e.target.value); if (onLanguageChange) onLanguageChange(e.target.value); }} className={inp} placeholder="e.g. Spanish" />
              </div>
              <div>
                <label className="text-xs font-bold mb-1 block">Current Level</label>
                <input value={form.current_level} onChange={e => f('current_level', e.target.value)} className={inp} placeholder="e.g. Beginner" />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold mb-1 block">Preferred Timing</label>
              <input value={form.preferred_timing} onChange={e => f('preferred_timing', e.target.value)} className={inp} placeholder="e.g. Weekdays 7-9 PM" />
            </div>
            <div>
              <label className="text-xs font-bold mb-1 block">Purpose of Learning</label>
              <textarea value={form.message} onChange={e => f('message', e.target.value)} className={`${inp} resize-none`} rows={2} placeholder="e.g. Career growth" />
            </div>
            <div className="flex gap-3">
              <Button type="submit" className="flex-1" disabled={loading}>{loading ? 'Creating…' : 'Next →'}</Button>
              <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            </div>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleApprove} className="space-y-4">
            <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-sm">✅ Request created for <strong>{form.fullName}</strong></div>
            <div>
              <label className="text-xs font-bold mb-1 block">Assign Teacher *</label>
              <select required value={approveForm.teacherId} onChange={e => af('teacherId', e.target.value)} className={`${inp} bg-white`}>
                <option value="">Select teacher…</option>
                {teachers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-bold mb-1 block">Demo Batch *</label>
              <div className="flex flex-col sm:flex-row gap-3 mb-2">
                {[{ key: 'new', label: 'Create New Batch' }, { key: 'existing', label: 'Use Existing Batch' }].map(m => (
                  <button key={m.key} type="button" onClick={() => af('batchMode', m.key)} className={`flex-1 py-1.5 rounded-lg text-xs font-bold border-2 ${approveForm.batchMode === m.key ? 'border-primary bg-primary/5' : 'border-outline-variant'}`}>{m.label}</button>
                ))}
              </div>
              {approveForm.batchMode === 'existing' ? (
                <select required value={approveForm.batchId} onChange={e => af('batchId', e.target.value)} className={`${inp} bg-white`}>
                  <option value="">Choose a batch…</option>
                  {batches.filter(b => b.is_demo_batch && b.is_active && b.language?.trim().toLowerCase() === form.language?.trim().toLowerCase()).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              ) : (
                <div className="space-y-3">
                  <input value={approveForm.batchName} onChange={e => af('batchName', e.target.value)} className={inp} placeholder="Batch name" />
                  <div className="grid grid-cols-1 gap-3">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Batch Start Date</label>
                      <input type="date" required value={approveForm.startDate} onChange={e => af('startDate', e.target.value)} className={inp} />
                    </div>
                  </div>
                  <p className="text-[10px] text-amber-600 bg-amber-50 p-2 rounded border border-amber-100 italic">
                    Note: Demo batches automatically expire exactly 48 hours after the start date.
                  </p>
                </div>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <Button type="submit" className="flex-1" disabled={loading}>{loading ? 'Creating Account…' : 'Create Demo Account →'}</Button>
              <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={handleSchedule} className="space-y-4">
            {approvedData && (
              <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-sm space-y-0.5">
                <p className="font-bold text-green-800 mb-1">✅ Demo account created</p>
                <p><strong>Email:</strong> {approvedData.email}</p>
                <p><strong>Password:</strong> {approvedData.password}</p>
              </div>
            )}
            <div>
              <label className="text-xs font-bold mb-1 block">Demo Date & Time (IST) *</label>
              <input type="datetime-local" required value={schedForm.scheduled_at} onChange={e => sf('scheduled_at', e.target.value)} className={inp} />
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <Button type="submit" className="flex-1" disabled={loading}>{loading ? 'Scheduling…' : '✅ Schedule Demo'}</Button>
              <Button type="button" variant="secondary" className="flex-1" onClick={onDone}>Close</Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}

// ─── Approve Modal ────────────────────────────────────────────────────────────
function ApproveModal({ request, batches, teachers, systemLanguages, fetchTeachersForLanguage, onClose, onDone }) {
  const getToday = () => {
    return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 10);
  };
  const getDayAfterTomorrow = () => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 10);
  };

  const [mode, setMode] = useState('existing');
  const [form, setForm] = useState({
    password: 'demo123', 
    batchId: '', 
    teacherId: '',
    batchName: `Demo - ${request.full_name}`,
    startDate: getToday(), 
    maxStudents: 5,
    languageId: request.language_id || '',
    levelId: request.level_id || '',
    isNewUser: true,
  });
  const [approved, setApproved] = useState(null);
  const [loading, setLoading] = useState(false);
  const [modalTeachers, setModalTeachers] = useState(teachers);

  useEffect(() => {
    const loadFilteredTeachers = async () => {
      const filtered = await fetchTeachersForLanguage(request.language, form.languageId, form.levelId);
      setModalTeachers(filtered);
    };
    loadFilteredTeachers();
  }, [form.languageId, form.levelId]);

  const handleApprove = async () => {
    if (!form.teacherId) { toast.error('Please assign a teacher'); return; }
    if (mode === 'existing' && !form.batchId) { toast.error('Please select a batch'); return; }
    setLoading(true);
    try {
      const payload = {
        password: form.password,
        teacherId: form.teacherId,
        languageId: form.languageId,
        levelId: form.levelId,
        ...(mode === 'new' 
          ? { createNewBatch: true, batchName: form.batchName, startDate: form.startDate, endDate: form.endDate, maxStudents: form.maxStudents }
          : { batchId: form.batchId }
        )
      };
      const res = await api.post(`/demo-requests/${request.id}/approve`, payload);
      setApproved(res.data.demoUser);
      toast.success('Demo account created!');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to approve');
    } finally { setLoading(false); }
  };

  const handleCloseAfterApprove = () => {
    onDone();
    onClose();
  };

  const selectedLanguage = systemLanguages.find(l => String(l.id) === String(form.languageId));
  const selectedLangName = selectedLanguage?.name;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50" onClick={onClose}>
      <Card className="max-w-2xl w-full p-6 bg-white shadow-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        {!approved ? (
          <>
            <div className="flex justify-between items-start mb-5">
              <h2 className="text-xl font-black">Approve Demo Request</h2>
              <button onClick={onClose} className="text-2xl w-8 h-8 flex items-center justify-center hover:bg-surface-container rounded-full">×</button>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
              <div className="p-4 bg-surface-container rounded-lg text-sm space-y-1">
                <p className="text-[10px] font-bold text-on-surface-variant uppercase tracking-wider mb-1">Student Requested (Reference)</p>
                <p><strong>Student:</strong> {request.full_name}</p>
                <p><strong>Language:</strong> <span className="text-primary font-bold">{request.language}</span></p>
              </div>
              <div className="p-4 bg-primary/5 border border-primary/10 rounded-lg text-sm space-y-3">
                <p className="text-[10px] font-bold text-primary uppercase tracking-wider mb-1">Operational Selection</p>
                <div className="w-full">
                  <select value={form.languageId} onChange={e => setForm({ ...form, languageId: e.target.value, levelId: '', teacherId: '', batchId: '' })} className="w-full px-2 py-1.5 rounded border border-primary/20 text-xs bg-white">
                    <option value="">Select language…</option>
                    {systemLanguages.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
              </div>
            </div>

            <div className="mb-5">
              <label className="text-xs font-bold mb-1 block">Assign Teacher *</label>
              <select value={form.teacherId} onChange={e => setForm({ ...form, teacherId: e.target.value, batchId: '' })} className="w-full px-3 py-2 rounded-lg border border-outline-variant text-sm bg-white">
                <option value="">Select teacher…</option>
                {modalTeachers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>

            <div className="mb-5">
              <label className="text-xs font-bold mb-1 block">Demo Password (Prefilled) *</label>
              <input value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-outline-variant text-sm bg-white" placeholder="demo123" />
              <p className="text-[10px] text-on-surface-variant mt-1">Admin can edit this password before sharing with student.</p>
            </div>

            <div className="flex flex-col sm:gap-3 sm:flex-row mb-4">
              {[{ key: 'existing', label: 'Use Existing Batch' }, { key: 'new', label: 'Create Demo Batch' }].map(m => (
                <button key={m.key} onClick={() => setMode(m.key)} className={`flex-1 py-2 rounded-lg font-bold text-sm border-2 transition-all ${mode === m.key ? 'border-primary bg-primary/5' : 'border-outline-variant'} mb-2 sm:mb-0`}>{m.label}</button>
              ))}
            </div>

            {mode === 'existing' ? (
              <div className="mb-5">
                <label className="text-xs font-bold mb-1 block">Select Batch *</label>
                <select value={form.batchId} onChange={e => setForm({ ...form, batchId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-outline-variant text-sm bg-white">
                  <option value="">{form.teacherId ? 'Choose a batch…' : '← Select a teacher first'}</option>
                  {batches.filter(b => {
                    // Live Demo Batch Criteria
                    const isDemo = b.is_demo_batch === true;
                    const isActive = b.is_active === true;
                    // Relaxed date check: if it's "Upcoming", it might not have started yet, but it's still a valid target.
                    // Let's check if end_date is either null or in the future.
                    const notExpired = !b.end_date || new Date(b.end_date) >= new Date(new Date().setHours(0,0,0,0));
                    const notFull = (parseInt(b.student_count || 0) < parseInt(b.max_students || 30));
                    
                    // Robust Language match: check ID OR Name
                    const langMatch = form.languageId 
                      ? (String(b.language_id) === String(form.languageId) || b.language?.toLowerCase() === selectedLangName?.toLowerCase())
                      : b.language?.trim().toLowerCase() === request.language?.trim().toLowerCase();

                    // Teacher match: MUST match the selected teacher
                    // We check both direct teachers array and instructor_id
                    const teacherMatch = form.teacherId && (
                      b.teachers?.some(t => String(t.id) === String(form.teacherId)) || 
                      String(b.instructor_id) === String(form.teacherId)
                    );

                    return isDemo && isActive && notExpired && notFull && langMatch && teacherMatch;
                  }).map(b => <option key={b.id} value={b.id}>{b.name} ({b.student_count || 0}/{b.max_students || 30})</option>)}
                </select>
                {form.teacherId && batches.filter(b => {
                    const langMatch = form.languageId 
                      ? (String(b.language_id) === String(form.languageId) || b.language?.toLowerCase() === selectedLangName?.toLowerCase())
                      : b.language?.trim().toLowerCase() === request.language?.trim().toLowerCase();
                    const teacherMatch = form.teacherId && (
                      b.teachers?.some(t => String(t.id) === String(form.teacherId)) || 
                      String(b.instructor_id) === String(form.teacherId)
                    );
                    return b.is_demo_batch && b.is_active && langMatch && teacherMatch;
                  }).length === 0 && (
                  <p className="text-[10px] text-amber-600 mt-1">⚠️ No active demo batches found for this teacher/language.</p>
                )}
              </div>
            ) : (
              <div className="space-y-3 mb-5 p-4 bg-blue-50 rounded-lg border border-blue-200 text-sm">
                <div>
                  <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Batch Name</label>
                  <input value={form.batchName} onChange={e => setForm({ ...form, batchName: e.target.value })} className="w-full px-3 py-2 rounded-lg border" placeholder="Batch name" />
                </div>
                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Batch Start Date</label>
                    <input type="date" required value={form.startDate} onChange={e => setForm({ ...form, startDate: e.target.value })} className="w-full px-3 py-2 rounded-lg border" />
                  </div>
                </div>
                <p className="text-[10px] text-amber-600 italic">
                  Note: Demo batches automatically expire exactly 48 hours after the start date.
                </p>
              </div>
            )}
            
            <div className="flex flex-col sm:flex-row gap-3">
              <Button className="flex-1" onClick={handleApprove} disabled={loading}>{loading ? 'Creating…' : 'Create Demo Account'}</Button>
              <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
            </div>
          </>
        ) : (
          <div className="text-center p-6">
            <h3 className="text-xl font-bold text-green-600 mb-4">Demo Account Created!</h3>
            <div className="bg-green-50 p-4 rounded-lg mb-6 text-sm text-left">
              <p><strong>Email:</strong> {approved.email}</p>
              {approved.password ? (
                <p><strong>Password:</strong> <span className="text-primary font-black">{approved.password}</span></p>
              ) : (
                <p className="text-xs text-gray-500 italic mt-1">Note: Student already has an account. Use their existing credentials.</p>
              )}
            </div>
            <Button className="w-full" onClick={handleCloseAfterApprove}>Close & Refresh</Button>
          </div>
        )}
      </Card>
    </div>
  );
}

// ─── Reschedule Modal ───────────────────────────────────────────────────────────
function RescheduleModal({ request, teachers, batches, systemLanguages, fetchTeachersForLanguage, onClose, onDone }) {
  const getToday = () => {
    return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 10);
  };
  const getDayAfterTomorrow = () => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 10);
  };

  const [mode, setMode] = useState('existing');
  const [form, setForm] = useState({
    scheduled_at: request.scheduled_at ? new Date(request.scheduled_at).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 16).replace(' ', 'T') : '',
    teacher_id: request.teacher_id || '',
    batch_id: request.demo_batch_id || '',
    notes: request.notes || '',
    languageId: request.language_id || '',
    levelId: request.level_id || '',
    batchName: `Demo - ${request.full_name}`,
    startDate: getToday(),
    password: request.demo_password || 'demo123',
  });
  const [loading, setLoading] = useState(false);
  const [modalTeachers, setModalTeachers] = useState(teachers);

  useEffect(() => {
    const loadFilteredTeachers = async () => {
      const filtered = await fetchTeachersForLanguage(request.language, form.languageId, form.levelId);
      setModalTeachers(filtered);
    };
    loadFilteredTeachers();
  }, [form.languageId, form.levelId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const payload = {
        scheduled_at: form.scheduled_at,
        teacher_id: form.teacher_id,
        notes: form.notes,
        languageId: form.languageId,
        levelId: form.levelId,
        password: form.password,
        ...(mode === 'new' 
          ? { create_new_batch: true, batch_name: form.batchName, start_date: form.startDate } 
          : { batch_id: form.batch_id })
      };
      await api.post(`/demo-requests/${request.id}/schedule-with-batch`, payload);
      toast.success('Demo rescheduled!');
      onDone();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to reschedule');
    } finally { setLoading(false); }
  };

  const selectedLanguage = systemLanguages.find(l => String(l.id) === String(form.languageId));
  const selectedLangName = selectedLanguage?.name;
  const inp = 'w-full px-3 py-2 rounded-lg border border-outline-variant text-sm';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50" onClick={onClose}>
      <Card className="max-w-2xl w-full p-6 bg-white shadow-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <h2 className="text-xl font-black mb-5">🔄 Reschedule Demo</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-surface-container rounded-lg text-sm">
              <p className="text-[10px] font-bold uppercase mb-1">Student Requested</p>
              <p><strong>Language:</strong> {request.language}</p>
            </div>
            <div className="p-4 bg-primary/5 border border-primary/10 rounded-lg text-sm">
              <p className="text-[10px] font-bold uppercase mb-1">Operational Selection</p>
              <div className="w-full">
                <select value={form.languageId} onChange={e => setForm({ ...form, languageId: e.target.value, levelId: '', teacher_id: '', batch_id: '' })} className="w-full p-1 bg-white border text-xs">
                  <option value="">Language…</option>
                  {systemLanguages.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
            </div>
          </div>
          <div>
            <label className="text-xs font-bold block mb-1">Teacher</label>
            <select required value={form.teacher_id} onChange={e => setForm({ ...form, teacher_id: e.target.value, batch_id: '' })} className={inp}>
              <option value="">Select teacher…</option>
              {modalTeachers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold mb-1 block">Demo Password (Prefilled) *</label>
            <input value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-outline-variant text-sm bg-white" placeholder="demo123" />
            <p className="text-[10px] text-on-surface-variant mt-1">Admin can edit this password before sharing with student.</p>
          </div>
          <div>
            <label className="text-xs font-bold block mb-1">Batch</label>
            <div className="flex flex-col sm:flex-row gap-2 mb-2">
              <button type="button" onClick={() => setMode('existing')} className={`flex-1 py-1.5 rounded-lg text-xs font-bold border-2 ${mode === 'existing' ? 'border-primary bg-primary/5' : 'border-outline-variant'} mb-2 sm:mb-0`}>Existing</button>
              <button type="button" onClick={() => setMode('new')} className={`flex-1 py-1.5 rounded-lg text-xs font-bold border-2 ${mode === 'new' ? 'border-primary bg-primary/5' : 'border-outline-variant'}`}>New</button>
            </div>
            {mode === 'existing' ? (
              <>
                <select required value={form.batch_id} onChange={e => setForm({ ...form, batch_id: e.target.value })} className={inp}>
                  <option value="">{form.teacher_id ? 'Select batch…' : '← Select a teacher first'}</option>
                  {batches.filter(b => {
                    // Live Demo Batch Criteria
                    const isDemo = b.is_demo_batch === true;
                    const isActive = b.is_active === true;
                    const notExpired = !b.end_date || new Date(b.end_date) >= new Date(new Date().setHours(0,0,0,0));
                    const notFull = (parseInt(b.student_count || 0) < parseInt(b.max_students || 30));
                    
                    // Robust Language match: check ID OR Name
                    const langMatch = form.languageId 
                      ? (String(b.language_id) === String(form.languageId) || b.language?.toLowerCase() === selectedLangName?.toLowerCase())
                      : b.language?.trim().toLowerCase() === request.language?.trim().toLowerCase();

                    // Teacher match: MUST match the selected teacher
                    const teacherMatch = form.teacher_id && (
                      b.teachers?.some(t => String(t.id) === String(form.teacher_id)) || 
                      String(b.instructor_id) === String(form.teacher_id)
                    );

                    return isDemo && isActive && notExpired && notFull && langMatch && teacherMatch;
                  }).map(b => <option key={b.id} value={b.id}>{b.name} ({b.student_count || 0}/{b.max_students || 30})</option>)}
                </select>
                {form.teacher_id && batches.filter(b => {
                    const langMatch = form.languageId 
                      ? (String(b.language_id) === String(form.languageId) || b.language?.toLowerCase() === selectedLangName?.toLowerCase())
                      : b.language?.trim().toLowerCase() === request.language?.trim().toLowerCase();
                    const teacherMatch = form.teacher_id && (
                      b.teachers?.some(t => String(t.id) === String(form.teacher_id)) || 
                      String(b.instructor_id) === String(form.teacher_id)
                    );
                    return b.is_demo_batch && b.is_active && langMatch && teacherMatch;
                  }).length === 0 && (
                  <p className="text-[10px] text-amber-600 mt-1">⚠️ No active demo batches found for this teacher/language.</p>
                )}
              </>
            ) : (
              <div className="space-y-3 p-4 bg-blue-50 rounded-lg border border-blue-200 text-sm">
                <div>
                  <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Batch Name</label>
                  <input value={form.batchName} onChange={e => setForm({ ...form, batchName: e.target.value })} className={inp} placeholder="New batch name" />
                </div>
                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Batch Start Date</label>
                    <input type="date" required value={form.startDate} onChange={e => setForm({ ...form, startDate: e.target.value })} className={inp} />
                  </div>
                </div>
                <p className="text-[10px] text-amber-600 italic">
                  Note: Demo batches automatically expire exactly 48 hours after the start date.
                </p>
              </div>
            )}
          </div>
          <div>
            <label className="text-xs font-bold block mb-1">Date & Time</label>
            <input type="datetime-local" required value={form.scheduled_at} onChange={e => setForm({ ...form, scheduled_at: e.target.value })} className={inp} />
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <Button type="submit" className="flex-1" disabled={loading}>Save Changes</Button>
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
          </div>
          <div className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm">
            <p className="font-bold text-amber-800 mb-1">🔐 Access Details</p>
            <p className="text-amber-700">Student Email: <strong>{request.email}</strong></p>
            {request.demo_password ? (
              <p className="text-amber-700 mt-1">Password: <strong className="text-primary">{request.demo_password}</strong></p>
            ) : (
              <p className="text-amber-600 text-[10px] mt-1 italic">Note: Password was shown at approval. If forgotten, student must use their existing credentials.</p>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}

// ─── Schedule Modal ───────────────────────────────────────────────────────────
function ScheduleModal({ request, teachers, batches, systemLanguages, fetchTeachersForLanguage, onClose, onDone }) {
  const [form, setForm] = useState({
    scheduled_at: request.scheduled_at ? new Date(request.scheduled_at).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 16).replace(' ', 'T') : '',
    notes: request.notes || '',
  });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post(`/demo-requests/${request.id}/schedule-with-batch`, {
        scheduled_at: form.scheduled_at,
        notes: form.notes,
      });
      toast.success('Demo scheduled!');
      onDone();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to schedule');
    } finally { setLoading(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50" onClick={onClose}>
      <Card className="max-w-lg w-full p-6 bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
        <h2 className="text-xl font-black mb-5">📅 Schedule Demo</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-bold block mb-1">Date & Time</label>
            <input type="datetime-local" required value={form.scheduled_at} onChange={e => setForm({ ...form, scheduled_at: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-outline-variant text-sm" />
          </div>
          <div>
            <label className="text-xs font-bold block mb-1">Notes</label>
            <textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={3} className="w-full px-3 py-2 rounded-lg border border-outline-variant text-sm resize-none" placeholder="Internal notes..." />
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <Button type="submit" className="flex-1" disabled={loading}>Schedule</Button>
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

// ─── Notes Modal ──────────────────────────────────────────────────────────────
function NotesModal({ request, onClose, onDone }) {
  const [notes, setNotes] = useState(request.notes || '');
  const [loading, setLoading] = useState(false);
  const handleSave = async () => {
    setLoading(true);
    try {
      await api.put(`/demo-requests/${request.id}/notes`, { notes });
      toast.success('Notes saved!');
      onDone();
    } catch { toast.error('Failed to save notes'); }
    finally { setLoading(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50" onClick={onClose}>
      <Card className="max-w-lg w-full p-6 bg-white" onClick={e => e.stopPropagation()}>
        <h2 className="text-lg font-black mb-4">📝 Internal Notes</h2>
        <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={6} className="w-full px-3 py-2 rounded-lg border mb-4 resize-none" />
        <div className="flex flex-col sm:flex-row gap-3">
          <Button className="flex-1" onClick={handleSave} disabled={loading}>Save</Button>
          <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
        </div>
      </Card>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
const FILTERS = [
  { key: 'pending', label: 'Requests' },
  { key: 'approved', label: 'Approved' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'demo_taken', label: 'Demo Taken' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'all', label: 'All' },
];

export default function AdminDemoRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [allRequests, setAllRequests] = useState([]);
  const [batches, setBatches] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [systemLanguages, setSystemLanguages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [showRescheduleModal, setShowRescheduleModal] = useState(false);
  const [showManualModal, setShowManualModal] = useState(false);
  const [showNotesModal, setShowNotesModal] = useState(false);
  const { canWrite } = usePermissions();

  const fetchTeachersForLanguage = async (language, languageId = null, levelId = null) => {
    try {
      let url = '/demo-requests/available-teachers';
      const params = new URLSearchParams();
      if (languageId) params.append('language_id', languageId);
      if (levelId) params.append('level_id', levelId);
      if (!languageId && language) params.append('language', language);
      const res = await api.get(`${url}?${params.toString()}`);
      return res.data.teachers || [];
    } catch { return teachers; }
  };

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [reqRes, batchRes, teacherRes, langRes] = await Promise.all([
        api.get('/demo-requests'),
        api.get('/batches'),
        api.get('/demo-requests/available-teachers').catch(() => ({ data: { teachers: [] } })),
        api.get('/languages?all=true').catch(() => ({ data: { languages: [] } })),
      ]);
      const all = reqRes.data.requests || [];
      setAllRequests(all);
      setRequests(filter === 'all' ? all : all.filter(r => r.status === filter));
      setBatches(batchRes.data.batches || []);
      setTeachers(teacherRes.data.teachers || []);
      setSystemLanguages(langRes.data.languages || []);
    } catch { toast.error('Failed to load data'); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchAll(); }, [filter]);

  const handleAction = async (id, action) => {
    if (action === 'reject') {
      if (!window.confirm('Are you sure you want to reject this demo request? This will move the student to the rejected stage and deactivate their demo access.')) return;
    }
    try {
      await api.post(`/demo-requests/${id}/${action}`);
      toast.success('Action completed');
      fetchAll();
    } catch { toast.error('Action failed'); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to permanently delete this demo request? This action cannot be undone.')) return;
    try {
      await api.delete(`/demo-requests/${id}`);
      toast.success('Demo request deleted permanently');
      fetchAll();
    } catch { toast.error('Failed to delete request'); }
  };

  const convertToUser = async (req) => {
    try {
      const userId = req.demo_user_id || 'by-email';
      await api.post(`/admin/users/${userId}/convert-to-student`, { email: req.email });
      await api.post(`/demo-requests/${req.id}/mark-converted`);
      toast.success('User converted successfully');
      fetchAll();
    } catch { toast.error('Conversion failed'); }
  };

  const displayList = searchQuery.trim()
    ? allRequests.filter(r => JSON.stringify(r).toLowerCase().includes(searchQuery.toLowerCase()))
    : requests;

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-6 py-8">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-black">Demo Requests</h1>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setShowManualModal(true)}>➕ Add Demo</Button>
            <Button variant="secondary" size="sm" onClick={() => exportToCSV(requests)}>📥 Export</Button>
          </div>
        </div>

        <div className="mb-6">
          <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search..." className="w-full max-w-md px-4 py-2 rounded-lg border" />
        </div>

        <div className="flex gap-2 mb-8 overflow-x-auto pb-2">
          {FILTERS.map(f => (
            <button key={f.key} onClick={() => setFilter(f.key)} className={`px-4 py-2 rounded-full font-bold text-sm whitespace-nowrap ${filter === f.key ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-600'}`}>
              {f.label} ({f.key === 'all' ? allRequests.length : allRequests.filter(r => r.status === f.key).length})
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4">
          {displayList.map(req => (
            <Card key={req.id} className="p-6 border-l-4 border-primary">
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-4">
                    <h3 className="text-xl font-black">{req.full_name}</h3>
                    <Badge variant={req.status === 'rejected' ? 'error' : 'primary'}>{req.status.replace('_', ' ').toUpperCase()}</Badge>
                    {req.converted_to_user && <Badge variant="success">REAL USER</Badge>}
                    {req.demo_user_id && req.is_demo_user === false && !req.converted_to_user && <Badge variant="warning">EXISTING USER</Badge>}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-12 gap-y-2 text-sm text-gray-600">
                    <p><strong>Email:</strong> {req.email}</p>
                    <p><strong>Phone:</strong> {req.phone}</p>
                    <p><strong>Language:</strong> {req.language}</p>
                    {req.current_level && <p><strong>Level:</strong> {req.current_level}</p>}
                    {req.preferred_timing && <p><strong>Preferred Timing:</strong> {req.preferred_timing}</p>}
                    {req.message && <p className="col-span-full"><strong>Purpose:</strong> {req.message}</p>}
                    {req.feedback_rating && (
                      <div className="col-span-full mt-2 p-3 bg-green-50 border border-green-200 rounded-lg">
                        <p className="text-xs font-bold text-green-800 uppercase mb-1">Student Feedback</p>
                        <div className="flex items-center gap-2 mb-1">
                          <Badge variant="success">{req.feedback_rating.toUpperCase()}</Badge>
                          <span className="text-[10px] text-green-600 italic">{fmtDate(req.feedback_submitted_at)}</span>
                        </div>
                        {req.feedback_notes && <p className="text-sm text-green-900 italic">"{req.feedback_notes}"</p>}
                        <div className="flex gap-4 mt-1 text-[10px] font-bold text-green-700">
                          {req.feedback_ready_to_join && <span>READY: {req.feedback_ready_to_join.toUpperCase()}</span>}
                          {req.feedback_need_different_teacher && <span>DIFF TEACHER: {req.feedback_need_different_teacher.toUpperCase()}</span>}
                        </div>
                      </div>
                    )}
                    {req.operational_language_name && <p><strong>Operational:</strong> {req.operational_language_name}</p>}
                    {req.demo_batch_name && <p><strong>Batch:</strong> {req.demo_batch_name}</p>}
                    {req.teacher_name && <p><strong>Teacher:</strong> {req.teacher_name}</p>}
                    {req.scheduled_at && <p className="col-span-full text-purple-600 font-black mt-1">📅 {fmtDate(req.scheduled_at)}</p>}
                  </div>
                </div>
                <div className="flex flex-col gap-2 min-w-[120px]">
                  {!req.converted_to_user && (
                    <>
                      {req.status === 'pending' && <Button size="sm" onClick={() => { setSelectedRequest(req); setShowApproveModal(true); }}>Approve</Button>}
                      {req.status === 'approved' && <Button size="sm" onClick={() => { setSelectedRequest(req); setShowScheduleModal(true); }}>Schedule</Button>}
                      {req.status === 'scheduled' && <Button size="sm" variant="primary" onClick={() => handleAction(req.id, 'mark-taken')}>Demo Taken</Button>}
                       {req.status === 'demo_taken' && (
                          <>
                            <Button size="sm" variant="success" onClick={() => convertToUser(req)}>Add to User</Button>
                            <Button size="sm" variant="secondary" onClick={() => { setSelectedRequest(req); setShowRescheduleModal(true); }}>Reschedule</Button>
                          </>
                        )}
                       <Button size="sm" variant="secondary" onClick={() => { setSelectedRequest(req); setShowNotesModal(true); }}>Notes</Button>
                       {req.status !== 'rejected' && req.status !== 'approved' && (
                         <Button size="sm" variant="secondary" onClick={() => handleAction(req.id, 'reject')}>
                           Reject Request
                         </Button>
                       )}
                       <Button size="sm" variant="secondary" onClick={() => handleDelete(req.id)}>
                         Delete Permanently
                       </Button>
                     </>
                   )}
                   {req.converted_to_user && (
                     <Button size="sm" variant="secondary" onClick={() => handleDelete(req.id)}>
                       Delete Permanently
                     </Button>
                   )}
                </div>
              </div>
              {req.notes && (
                <div className="mt-4 p-3 bg-gray-50 rounded-lg border text-xs text-gray-500 italic">
                  <strong>Notes:</strong> {req.notes}
                </div>
              )}
            </Card>
          ))}
          {displayList.length === 0 && (
            <div className="text-center py-20 text-gray-400">
              <p className="text-5xl mb-4">📭</p>
              <p className="font-bold">No demo requests found in this stage.</p>
            </div>
          )}
        </div>
      </div>

      {showApproveModal && <ApproveModal request={selectedRequest} batches={batches} teachers={teachers} systemLanguages={systemLanguages} fetchTeachersForLanguage={fetchTeachersForLanguage} onClose={() => setShowApproveModal(false)} onDone={() => { fetchAll(); setShowApproveModal(false); }} />}
      {showScheduleModal && <ScheduleModal request={selectedRequest} teachers={teachers} batches={batches} systemLanguages={systemLanguages} fetchTeachersForLanguage={fetchTeachersForLanguage} onClose={() => setShowScheduleModal(false)} onDone={() => { fetchAll(); setShowScheduleModal(false); }} />}
      {showRescheduleModal && <RescheduleModal request={selectedRequest} batches={batches} teachers={teachers} systemLanguages={systemLanguages} fetchTeachersForLanguage={fetchTeachersForLanguage} onClose={() => setShowRescheduleModal(false)} onDone={() => { fetchAll(); setShowRescheduleModal(false); }} />}
      {showNotesModal && <NotesModal request={selectedRequest} onClose={() => setShowNotesModal(false)} onDone={() => { fetchAll(); setShowNotesModal(false); }} />}
      {showManualModal && <ManualDemoModal teachers={teachers} batches={batches} onClose={() => setShowManualModal(false)} onDone={() => { fetchAll(); setShowManualModal(false); }} />}
    </DashboardLayout>
  );
}
