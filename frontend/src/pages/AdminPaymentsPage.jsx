import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import LoadingSpinner from '../components/LoadingSpinner';
import api from '../services/api';
import { usePermissions } from '../hooks/usePermissions';
import { useAuthStore } from '../stores/authStore';

// Format currency — always 2 decimal places, e.g. ₹666.67 not ₹666.6666...
function fmtPrice(val) {
  const n = parseFloat(val) || 0;
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ── Batch Students Modal ──────────────────────────────────────────────────────
function BatchStudentsModal({ batch, onClose, onRefresh, canWrite = true, canAnnouncements = true }) {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [showPartialForm, setShowPartialForm] = useState(false);
  const [showNotifForm, setShowNotifForm] = useState(false);
  const [partialForm, setPartialForm] = useState({
    total_fee: '', paid_amount: '', payment_method: 'cash',
    transaction_id: '', payment_date: new Date().toISOString().slice(0, 10),
    notes: ''
  });
  const [notifForm, setNotifForm] = useState({ type: 'payment_reminder', message: '' });
  const [submitting, setSubmitting] = useState(false);

  const user = useAuthStore(s => s.user);
  const isPartner = user?.role === 'channel_partner';

  useEffect(() => { fetchStudents(); }, []); // eslint-disable-line

  const fetchStudents = async () => {
    try {
      const res = await api.get('/admin/all-students-payments');
      // Use loose equality (==) to handle potential number/string type mismatch
      const batchStudents = (res.data.students || []).filter(s => s.batch_id == batch.batch_id);
      setStudents(batchStudents);
    } catch { toast.error('Failed to load students'); }
    finally { setLoading(false); }
  };

  const handleRecordPartialPayment = async (e) => {
    e.preventDefault();
    if (isPartner) return;
    if (!selectedStudent) return;
    const total = parseFloat(partialForm.total_fee);
    const paid = parseFloat(partialForm.paid_amount);
    const alreadyPaid = parseFloat(partialForm._already_paid || 0);
    if (isNaN(total) || isNaN(paid) || paid <= 0) {
      toast.error('Please enter a valid payment amount'); return;
    }
    if (alreadyPaid + paid > total + 0.01) {
      toast.error(`This payment of ₹${paid} would exceed the total fee of ₹${total}. Already paid: ₹${alreadyPaid}`); return;
    }
    const due = Math.max(0, total - alreadyPaid - paid);
    setSubmitting(true);
    try {
      await api.post('/admin/payments', {
        user_id: selectedStudent.id,
        batch_id: selectedStudent.batch_id,
        course_id: selectedStudent.course_id,
        amount: paid,
        total_fee: total,
        paid_amount: paid,
        due_amount: due,
        payment_method: partialForm.payment_method,
        payment_status: 'partial',
        transaction_id: partialForm.transaction_id,
        payment_date: partialForm.payment_date,
        notes: partialForm.notes,
        payment_notes: `Partial payment: ₹${paid} paid, ₹${due} remaining`,
      });
      toast.success(`Partial payment recorded! ₹${due} remaining`);
      setShowPartialForm(false);
      setPartialForm({ total_fee: '', paid_amount: '', payment_method: 'cash', transaction_id: '', payment_date: new Date().toISOString().slice(0, 10), notes: '' });
      fetchStudents();
      onRefresh();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to record partial payment');
    } finally { setSubmitting(false); }
  };

  const handleSendNotification = async (e) => {
    e.preventDefault();
    if (!selectedStudent) return;
    if (!canAnnouncements) {
      toast.error('You do not have access to Announcements');
      return;
    }
    setSubmitting(true);
    try {
      let title = 'Payment Reminder';
      let message = notifForm.message;

      if (notifForm.type === 'payment_reminder') {
        title = '💳 Payment Reminder';
        const total = parseFloat(selectedStudent.total_course_price || selectedStudent.batch_price || batch.batch_price || batch.course_price || 0);
        const paid = parseFloat(selectedStudent.payment_amount || selectedStudent.paid_amount || 0);
        const due = Math.max(0, total - paid);
        message = `Payment reminder for ${batch.batch_name}: ${fmtPrice(due)} is due. Please complete your payment to continue classes.`;
      } else if (notifForm.type === 'custom') {
        title = '📢 Message from Admin';
        message = notifForm.message;
      }

      // Send as a private notification — shows on student dashboard
      await api.post('/announcements/admin-note', {
        title,
        content: message,
        batch_id: selectedStudent.batch_id || batch.batch_id,
        target_user_id: selectedStudent.id,
      });
      toast.success('Payment reminder sent! It will appear on the student\'s dashboard.');
      setShowNotifForm(false);
      setNotifForm({ type: 'payment_reminder', message: '' });
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to send reminder');
    } finally { setSubmitting(false); }
  };

  const handleMarkPaid = async (student) => {
    // Resolve the full course fee — prefer the stored total_course_price on batch_students,
    // then fall back to batch price, then course price.
    const totalFee = parseFloat(student.total_course_price || student.batch_price || student.course_price || 0);

    const confirmed = window.confirm(
      `Mark ${student.name} as fully paid?\n\nAmount: ₹${totalFee.toLocaleString()}\nBatch: ${student.batch_name}\n\nThis cannot be undone easily.`
    );
    if (!confirmed) return;

    try {
      await api.post('/admin/payments', {
        user_id: student.id,
        batch_id: student.batch_id,
        course_id: student.course_id,
        amount: totalFee,
        total_fee: totalFee,
        paid_amount: totalFee,
        due_amount: 0,
        payment_method: 'cash',
        payment_status: 'completed',
        notes: 'Marked as fully paid by admin',
        payment_notes: `Full payment: ₹${totalFee} marked as paid by admin`,
      });
      toast.success(`Marked as fully paid — ₹${totalFee.toLocaleString()}`);
      fetchStudents();
      onRefresh();
    } catch (err) { toast.error(err.response?.data?.error || 'Failed'); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/60" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="p-5 border-b flex items-start justify-between">
          <div>
            <h2 className="text-lg font-black">{batch.batch_name}</h2>
            <p className="text-xs text-gray-500">{batch.total_students} students</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-xl">×</button>
        </div>

        {/* Students List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {loading ? (
            <div className="text-center py-8 text-gray-400">Loading students...</div>
          ) : students.length === 0 ? (
            <div className="text-center py-8 text-gray-400">No students in this batch</div>
          ) : students.map((s, idx) => (
            <div key={idx} className="p-3 rounded-xl border border-gray-100 hover:border-gray-200 transition-all">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-gray-800 flex items-center justify-center text-white font-bold text-sm shrink-0">
                    {s.name?.charAt(0) || '?'}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm truncate">{s.name}</p>
                    <p className="text-xs text-gray-400 truncate">{s.email}</p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${
                    s.payment_status === 'completed' ? 'bg-green-100 text-green-700' :
                    s.payment_status === 'partial' ? 'bg-amber-100 text-amber-700' :
                    'bg-red-100 text-red-700'
                  }`}>{s.payment_status === 'completed' ? 'Paid' : s.payment_status === 'partial' ? 'Partial' : 'Pending'}</span>
                  {/* Show the amount paid — prefer payment_amount (sum of payments table),
                      fall back to paid_amount (batch_students), show ₹0 for pending */}
                  {(() => {
                    const shown = parseFloat(s.payment_amount) || parseFloat(s.paid_amount) || 0;
                    const total = parseFloat(s.total_course_price || s.batch_price || s.course_price || 0);
                    const displayAmount = s.payment_status === 'completed' ? total : shown;
                    if (displayAmount > 0) {
                      return (
                        <span className="text-[10px] text-green-700 font-bold bg-green-50 px-1.5 py-0.5 rounded border border-green-100 whitespace-nowrap">
                          {fmtPrice(displayAmount)}
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>
              </div>
              <div className="flex gap-2 mt-2 ml-12">
                {s.payment_status === 'completed' ? (
                  <span className="px-3 py-1 text-xs bg-green-50 text-green-700 rounded-lg font-bold border border-green-200">
                    ✓ Fully Paid
                  </span>
                ) : canWrite && !isPartner ? (
                  <>
                    <button onClick={() => handleMarkPaid(s)}
                      className="px-3 py-1 text-xs bg-green-50 text-green-700 rounded-lg font-bold hover:bg-green-100">
                      ✓ Mark Fully Paid
                    </button>
                    <button onClick={() => {
                      setSelectedStudent(s);
                      const totalFee = s.batch_price || s.total_course_price || batch.course_price || 0;
                      const alreadyPaid = parseFloat(s.payment_amount || s.paid_amount || 0);
                      const remaining = Math.max(0, parseFloat(totalFee) - alreadyPaid);
                      setPartialForm({
                        total_fee: totalFee,
                        paid_amount: '',
                        payment_method: 'cash',
                        transaction_id: '',
                        payment_date: new Date().toISOString().slice(0, 10),
                        notes: '',
                        _already_paid: alreadyPaid,
                        _remaining: remaining,
                      });
                      setShowPartialForm(true);
                      setShowNotifForm(false);
                    }}
                      className="px-3 py-1 text-xs bg-amber-50 text-amber-700 rounded-lg font-bold hover:bg-amber-100">
                      {s.payment_status === 'partial' ? '+ Record Installment' : 'Mark Partially Paid'}
                    </button>
                  </>
                ) : (
                  <span className="px-3 py-1 text-xs bg-gray-100 text-gray-500 rounded-lg font-bold">
                    ⏳ {s.payment_status === 'partial' ? 'Partial' : 'Pending'}
                  </span>
                )}
                {canAnnouncements && (
                  <button onClick={() => { setSelectedStudent(s); setShowNotifForm(true); setShowPartialForm(false); }}
                    className="px-3 py-1 text-xs bg-purple-50 text-purple-700 rounded-lg font-bold hover:bg-purple-100">
                    Notify
                  </button>
                )}
              </div>

              {/* Partial Payment Form */}
              {showPartialForm && selectedStudent?.id === s.id && (
                <form onSubmit={handleRecordPartialPayment} className="mt-3 ml-12 p-3 bg-amber-50 rounded-xl space-y-2">
                  <p className="text-xs font-bold text-amber-800 mb-1">
                    {s.payment_status === 'partial' ? `Record Installment for ${s.name}` : `Partial Payment for ${s.name}`}
                  </p>
                  {/* Payment progress context */}
                  {partialForm._already_paid > 0 && (
                    <div className="p-2 bg-white border border-amber-200 rounded-lg text-xs text-amber-900 space-y-0.5">
                      <div className="flex justify-between">
                        <span>Total fee:</span>
                        <span className="font-bold">{fmtPrice(partialForm.total_fee)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Already paid:</span>
                        <span className="font-bold text-green-700">{fmtPrice(partialForm._already_paid)}</span>
                      </div>
                      <div className="flex justify-between border-t border-amber-200 pt-0.5 mt-0.5">
                        <span>Remaining:</span>
                        <span className="font-bold text-red-600">{fmtPrice(partialForm._remaining)}</span>
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-amber-700 block mb-0.5">Total Fee ₹</label>
                      <input type="number" required value={partialForm.total_fee}
                        readOnly
                        className="w-full px-3 py-2 text-sm rounded-lg border border-amber-200 bg-amber-50 cursor-not-allowed font-bold" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-amber-700 block mb-0.5">
                        This Installment ₹
                        {partialForm._remaining > 0 && (
                          <span className="text-red-600 ml-1">(max {fmtPrice(partialForm._remaining)})</span>
                        )}
                      </label>
                      <input type="number" required min="0.01" step="any"
                        placeholder="Amount for this installment"
                        value={partialForm.paid_amount}
                        onChange={e => setPartialForm({ ...partialForm, paid_amount: e.target.value })}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-amber-200 bg-white" />
                    </div>
                  </div>
                  {/* Overpayment warning */}
                  {partialForm.paid_amount && partialForm._remaining > 0 &&
                    parseFloat(partialForm.paid_amount) > partialForm._remaining && (
                    <div className="p-2 bg-red-50 border border-red-200 rounded-lg text-xs font-bold text-red-700">
                      ⚠ This amount exceeds the remaining balance of {fmtPrice(partialForm._remaining)}
                    </div>
                  )}
                  {/* After-payment remaining */}
                  {partialForm.total_fee && partialForm.paid_amount &&
                    parseFloat(partialForm.paid_amount) <= (partialForm._remaining || parseFloat(partialForm.total_fee)) && (
                    <div className="p-2 bg-amber-100 rounded-lg text-xs font-bold text-amber-900">
                      After this payment — Remaining: ₹{Math.max(0,
                        parseFloat(partialForm.total_fee) -
                        (partialForm._already_paid || 0) -
                        parseFloat(partialForm.paid_amount || 0)
                      ).toLocaleString()}
                    </div>
                  )}
                  {/* Auto-calculated class units preview */}
                  {partialForm.total_fee && partialForm.paid_amount && parseFloat(partialForm.paid_amount) > 0 && parseFloat(partialForm.total_fee) > 0 && (() => {
                    const batchTotalClasses = parseFloat(selectedStudent?.total_classes || selectedStudent?.total_units || 0);
                    if (batchTotalClasses <= 0) return null;
                    const unitsForThis = Math.round(((parseFloat(partialForm.paid_amount) / parseFloat(partialForm.total_fee)) * batchTotalClasses) * 100) / 100;
                    return (
                      <div className="p-2 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
                        🎓 <strong>{unitsForThis} class credit{unitsForThis !== 1 ? 's' : ''}</strong> will be added for this installment
                        <span className="text-blue-600 ml-1">(auto-calculated: ₹{partialForm.paid_amount} / ₹{partialForm.total_fee} × {batchTotalClasses} classes)</span>
                      </div>
                    );
                  })()}
                  <div className="grid grid-cols-2 gap-2">
                    <select value={partialForm.payment_method}
                      onChange={e => setPartialForm({ ...partialForm, payment_method: e.target.value })}
                      className="px-3 py-2 text-sm rounded-lg border border-amber-200 bg-white">
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="card">Card</option>
                      <option value="other">Other</option>
                    </select>
                    <input type="date" value={partialForm.payment_date}
                      onChange={e => setPartialForm({ ...partialForm, payment_date: e.target.value })}
                      className="px-3 py-2 text-sm rounded-lg border border-amber-200 bg-white" />
                  </div>
                  <input type="text" placeholder="Transaction ID (optional)" value={partialForm.transaction_id}
                    onChange={e => setPartialForm({ ...partialForm, transaction_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-amber-200 bg-white" />
                  <textarea placeholder="Internal notes (e.g. Month 2 installment, discount applied…)" rows={2} value={partialForm.notes}
                    onChange={e => setPartialForm({ ...partialForm, notes: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-amber-200 bg-white resize-none" />
                  <div className="flex gap-2">
                    {!isPartner && (
                      <button type="submit" disabled={submitting}
                        className="px-4 py-1.5 text-xs bg-amber-700 text-white rounded-lg font-bold hover:bg-amber-800 disabled:opacity-50">
                        {submitting ? 'Saving...' : 'Save Payment'}
                      </button>
                    )}
                    <button type="button" onClick={() => setShowPartialForm(false)}
                      className="px-4 py-1.5 text-xs bg-white text-gray-600 rounded-lg font-bold hover:bg-gray-100 border">
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* Notification Form */}
              {showNotifForm && selectedStudent?.id === s.id && (
                <form onSubmit={handleSendNotification} className="mt-3 ml-12 p-3 bg-purple-50 rounded-xl space-y-2">
                  <p className="text-xs font-bold text-purple-800 mb-2">Send Payment Reminder to {s.name}</p>
                  <select value={notifForm.type}
                    onChange={e => setNotifForm({ ...notifForm, type: e.target.value, message: '' })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-purple-200 bg-white">
                    <option value="payment_reminder">Payment Reminder (auto message)</option>
                    <option value="custom">Custom Message</option>
                  </select>
                  {notifForm.type === 'payment_reminder' && (
                    <div className="p-2 bg-white rounded-lg border border-purple-200 text-xs text-gray-600">
                      Auto message: "Payment reminder for {batch.batch_name}: {(() => {
                        const total = parseFloat(s.total_course_price || s.batch_price || batch.batch_price || batch.course_price || 0);
                        const paid = parseFloat(s.payment_amount || s.paid_amount || 0);
                        const due = Math.max(0, total - paid);
                        return fmtPrice(due);
                      })()} is due. Please complete your payment to continue classes."
                    </div>
                  )}
                  {notifForm.type === 'custom' && (
                    <>
                      <textarea required placeholder="Enter your message... (paste a payment link here and it will be clickable for the student)" rows={3} value={notifForm.message}
                        onChange={e => setNotifForm({ ...notifForm, message: e.target.value })}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-purple-200 bg-white resize-none" />
                      <p className="text-[10px] text-purple-600">💡 Any URL in the message will be clickable for the student.</p>
                    </>
                  )}
                  <div className="flex gap-2">
                    <button type="submit" disabled={submitting}
                      className="px-4 py-1.5 text-xs bg-purple-700 text-white rounded-lg font-bold hover:bg-purple-800 disabled:opacity-50">
                      {submitting ? 'Sending...' : '📢 Send Reminder'}
                    </button>
                    <button type="button" onClick={() => setShowNotifForm(false)}
                      className="px-4 py-1.5 text-xs bg-white text-gray-600 rounded-lg font-bold hover:bg-gray-100 border">
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function AdminPaymentsPage() {
  const [batchPayments, setBatchPayments] = useState([]);
  const [allStudents, setAllStudents] = useState([]);
  const [allTeachers, setAllTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [filters, setFilters] = useState({ language: '', search: '' });
  const { canWrite } = usePermissions();
  const canAnnouncements = canWrite('announcements');
  const user = useAuthStore((state) => state.user);
  const isPartner = user?.role === 'channel_partner';

  useEffect(() => { fetchAll(); }, []);

  const fetchAll = async () => {
    try {
      const [batchRes, studentsRes, usersRes] = await Promise.all([
        api.get('/admin/batch-payments').catch(() => ({ data: { batches: [] } })),
        api.get('/admin/all-students-payments').catch(() => ({ data: { students: [] } })),
        api.get('/admin/users').catch(() => ({ data: { users: [] } })),
      ]);
      // Sort batches alphabetically by name
      const batches = (batchRes.data.batches || []).filter(b => !b.is_demo_batch);
      batches.sort((a, b) => (a.batch_name || '').localeCompare(b.batch_name || ''));
      setBatchPayments(batches);
      setAllStudents(studentsRes.data.students || []);
      setAllTeachers((usersRes.data.users || []).filter(u => u.role === 'teacher'));
    } catch { toast.error('Failed to load payment data'); }
    finally { setLoading(false); }
  };

  // Extract unique languages from all batches for the language filter dropdown
  const filterLanguages = [...new Set(batchPayments.map(b => b.language).filter(Boolean))].sort();

  // Client-side filtering for displayed batches
  // Filter by language (not by individual batch), then by search
  const filteredBatchPayments = batchPayments.filter(b => {
    if (filters.language && b.language !== filters.language) return false;
    if (filters.search) {
      const q = filters.search.toLowerCase();
      if (!b.batch_name?.toLowerCase().includes(q) && 
          !b.language?.toLowerCase().includes(q) &&
          !b.level?.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const stats = {
    totalStudents: allStudents.length,
    paid: allStudents.filter(s => s.payment_status === 'completed').length,
    partial: allStudents.filter(s => s.payment_status === 'partial').length,
    pending: allStudents.filter(s => s.payment_status !== 'completed' && s.payment_status !== 'partial').length,
    activeBatches: batchPayments.filter(b => b.batch_status === 'live').length,
  };

  if (loading) return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto"><LoadingSpinner message="Loading payment data..." /></div>
    </DashboardLayout>
  );

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <div className="mb-6 sm:mb-8">
          <h1 className="text-2xl sm:text-3xl font-black mb-2">
            {isPartner ? 'Assigned Batch Payments' : 'Payment Management'}
          </h1>
          <p className="text-sm sm:text-base text-on-surface-variant">
            {isPartner ? 'Track payments for students in your assigned batches' : 'Monitor student payments and pending dues across all batches'}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left - Main Content */}
          <div className="lg:col-span-8 space-y-5">
            {/* Filters */}
            <Card className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <select 
                  value={filters.language} 
                  onChange={e => setFilters({ ...filters, language: e.target.value })}
                  className="px-3 py-2 text-sm rounded-lg border border-outline-variant"
                >
                  <option value="">All Languages</option>
                  {filterLanguages.map(lang => (
                    <option key={lang} value={lang}>{lang}</option>
                  ))}
                </select>
                <input 
                  value={filters.search} 
                  onChange={e => setFilters({ ...filters, search: e.target.value })}
                  placeholder="Search batches..."
                  className="px-3 py-2 text-sm rounded-lg border border-outline-variant"
                />
              </div>
              {(filters.language || filters.search) && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-on-surface-variant">
                    Showing {filteredBatchPayments.length} of {batchPayments.length} batches
                  </span>
                  <button
                    onClick={() => setFilters({ language: '', search: '' })}
                    className="text-xs text-red-500 hover:text-red-700 font-bold underline"
                  >
                    Clear filters
                  </button>
                </div>
              )}
            </Card>

            {/* Tabs */}
            <div className="flex gap-3 overflow-x-auto pb-1">
              <button
                className="px-5 py-2 rounded-full font-bold text-sm bg-gray-800 text-white whitespace-nowrap">
                Batches ({filteredBatchPayments.length})
              </button>
            </div>

            {/* ── BATCH-WISE VIEW ── */}
            <div className="space-y-3">
                {filteredBatchPayments.length === 0 ? (
                  <Card className="p-12 text-center">
                    <div className="text-4xl mb-3">📚</div>
                    <h3 className="text-xl font-bold mb-2">
                      {batchPayments.length === 0 ? 'No batches yet' : 'No batches match your filters'}
                    </h3>
                    <p className="text-on-surface-variant">
                      {batchPayments.length === 0 ? 'Create batches to manage payments' : 'Try adjusting your filters'}
                    </p>
                  </Card>
                ) : filteredBatchPayments.map(batch => (
                  <Card key={batch.batch_id} className="p-4 hover:shadow-lg transition-shadow cursor-pointer"
                    onClick={() => setSelectedBatch(batch)}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <h3 className="font-black text-base">{batch.batch_name}</h3>
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                            batch.batch_status === 'live' ? 'bg-green-100 text-green-700' :
                            batch.batch_status === 'upcoming' ? 'bg-blue-100 text-blue-700' :
                            'bg-gray-100 text-gray-600'
                          }`}>{batch.batch_status}</span>
                        </div>
                        <div className="flex gap-4 text-xs text-on-surface-variant">
                          <span>{batch.total_students} students</span>
                          <span className="text-green-600 font-bold">{batch.paid_students} paid</span>
                          <span className="text-amber-600 font-bold">{batch.pending_students} pending</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {batch.pending_students > 0 && (
                          <span className="w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center font-bold">
                            {batch.pending_students}
                          </span>
                        )}
                        <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>

          </div>

          {/* Right - Overview */}
          <div className="lg:col-span-4 space-y-5">
            <Card className="p-5">
              <h3 className="text-base font-bold mb-4">Payment Overview</h3>
              <div className="space-y-0">
                {[
                  { label: 'Total Students', value: stats.totalStudents },
                  { label: 'Paid', value: stats.paid },
                  { label: 'Partial', value: stats.partial },
                  { label: 'Pending', value: stats.pending },
                  { label: 'Active Batches', value: stats.activeBatches },
                ].map((row, idx) => (
                  <div key={idx} className={`flex justify-between items-center py-3 ${idx > 0 ? 'border-t border-gray-100' : ''}`}>
                    <span className="text-sm text-on-surface-variant">{row.label}</span>
                    <span className="text-sm font-bold">{row.value}</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="p-5">
              <h3 className="text-base font-bold mb-4">Quick Actions</h3>
              <div className="space-y-2">
                <Button className="w-full" size="sm" variant="secondary" onClick={() => window.location.href = '/admin/batches'}>
                  {isPartner ? 'My Batches' : 'Manage Batches'}
                </Button>
              </div>
            </Card>
          </div>
        </div>
      </div>

      {/* Batch Students Modal */}
      {selectedBatch && (
        <BatchStudentsModal
          batch={selectedBatch}
          onClose={() => setSelectedBatch(null)}
          onRefresh={fetchAll}
          canWrite={canWrite('payments')}
          canAnnouncements={canAnnouncements}
        />
      )}
    </DashboardLayout>
  );
}
