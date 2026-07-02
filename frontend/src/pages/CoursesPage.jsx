import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import LanguageFilter from '../components/Filters/LanguageFilter';
import { SkeletonListPage } from '../components/Skeleton';
import { useAuthStore } from '../stores/authStore';
import api from '../services/api';
import { fmtINR } from '../utils/money';

// ─── Batch Payment Modal ──────────────────────────────────────────────────────
function BatchPaymentModal({ batch, onClose, onSuccess }) {
  const user = useAuthStore((s) => s.user);
  const [paymentType, setPaymentType] = useState('full');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [txId, setTxId] = useState('');

  const totalClasses = batch.total_classes || 60;
  const fullPrice = Number(batch.price || 0);
  const halfPrice = Math.round((fullPrice / 2) * 100) / 100;
  const paymentMonths = Number(batch.payment_months || 0);
  const monthlyPrice = paymentMonths > 0 ? (Math.floor((fullPrice / paymentMonths) * 100) / 100) : 0;

  const classesUnlocked = paymentType === 'full'
    ? totalClasses
    : paymentType === 'partial'
    ? Math.floor(totalClasses / 2)
    : paymentMonths > 0
    ? Math.floor(totalClasses / paymentMonths)
    : totalClasses;

  const amount = paymentType === 'full'
    ? fullPrice
    : paymentType === 'partial'
    ? halfPrice
    : monthlyPrice;

  // 3% platform fee info

  // Load Razorpay checkout SDK
  const loadRazorpay = () =>
    new Promise((resolve) => {
      if (window.Razorpay) return resolve(true);
      const existing = document.getElementById('razorpay-script');
      if (existing) {
        existing.onload = () => resolve(true);
        existing.onerror = () => resolve(false);
        return;
      }
      const s = document.createElement('script');
      s.id = 'razorpay-script';
      s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.body.appendChild(s);
    });

  const handlePay = async () => {
    if (amount <= 0) {
      toast.error('This batch has no price set. Contact admin.');
      return;
    }
    setLoading(true);
    try {
      // Step 1: Create Razorpay order on backend
      const { data: order } = await api.post('/payments/create-batch-order', {
        batch_id: batch.id,
        payment_type: paymentType,
        user_id: user.id,
      });

      if (!order.order_id || !order.key_id) {
        toast.error('Failed to create payment order. Try again.');
        setLoading(false);
        return;
      }

      // Step 2: Load Razorpay SDK
      const loaded = await loadRazorpay();
      if (!loaded) {
        toast.error('Payment gateway failed to load. Check your internet connection.');
        setLoading(false);
        return;
      }

      // Step 3: Open Razorpay checkout modal
      const options = {
        key: order.key_id,
        amount: order.amount_paise,
        currency: order.currency || 'INR',
        name: 'EduSuite OS',
        description: `${order.batch_name} — ${paymentType} payment`,
        order_id: order.order_id,
        prefill: {
          name: order.user_name || '',
          email: order.user_email || '',
          contact: order.user_phone || ''
        },
        theme: { color: '#6366f1' },
        handler: async function (response) {
          // Step 4: Verify payment on backend
          try {
            await api.post('/payments/verify-batch', {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              batch_id: batch.id,
              payment_type: paymentType,
              user_id: user.id,
            });
            setTxId(response.razorpay_payment_id);
            setDone(true);
            toast.success('Payment completed successfully!');
            onSuccess();
          } catch (err) {
            toast.error(err.response?.data?.error || 'Payment verification failed. Contact support.');
          } finally {
            setLoading(false);
          }
        },
        modal: {
          ondismiss: function () {
            toast.error('Payment cancelled.');
            setLoading(false);
          }
        }
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function (response) {
        toast.error(response.error.description || 'Payment failed. Please try again.');
        setLoading(false);
      });
      rzp.open();

    } catch (err) {
      const errorMsg = err.response?.data?.error || err.response?.data?.details || 'Failed to initiate payment. Try again.';
      console.error('Payment error:', err.response?.data || err.message);
      toast.error(errorMsg);
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50" onClick={onClose}>
      <Card className="max-w-md w-full p-6 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {!done ? (
          <>
            <div className="flex justify-between items-start mb-5">
              <div>
                <h2 className="text-xl font-black text-primary">Join Batch</h2>
                <p className="text-sm text-on-surface-variant">{batch.name}</p>
              </div>
              <button onClick={onClose} className="text-2xl w-8 h-8 flex items-center justify-center hover:bg-surface-container rounded-full">×</button>
            </div>

            {/* Batch info */}
            <div className="mb-5 p-4 bg-surface-container rounded-lg text-sm space-y-1">
              <p><span className="text-on-surface-variant">Language:</span> <strong>{batch.language} {batch.level}</strong></p>
              <p><span className="text-on-surface-variant">Total classes:</span> <strong>{totalClasses}</strong></p>
              <p><span className="text-on-surface-variant">Full price:</span> <strong>{fmtINR(fullPrice)}</strong></p>
            </div>

            {/* Payment type */}
            <p className="text-sm font-bold mb-3">Choose payment option</p>
            <div className={`grid gap-3 mb-4 ${paymentMonths > 0 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'}`}>
              <button
                onClick={() => setPaymentType('full')}
                className={`p-3 rounded-xl border-2 text-left transition-all flex flex-col justify-between ${paymentType === 'full' ? 'border-primary bg-blue-50' : 'border-outline-variant'}`}
              >
                <div>
                  <p className="font-bold text-sm leading-tight">Full Payment</p>
                  <p className="text-[10px] text-on-surface-variant mt-1">{totalClasses} classes</p>
                </div>
                <p className="text-lg font-black text-primary mt-2">{fmtINR(fullPrice)}</p>
              </button>
              <button
                onClick={() => setPaymentType('partial')}
                className={`p-3 rounded-xl border-2 text-left transition-all flex flex-col justify-between ${paymentType === 'partial' ? 'border-primary bg-blue-50' : 'border-outline-variant'}`}
              >
                <div>
                  <p className="font-bold text-sm leading-tight">50% Payment</p>
                  <p className="text-[10px] text-on-surface-variant mt-1">{Math.floor(totalClasses / 2)} classes</p>
                </div>
                <p className="text-lg font-black text-primary mt-2">{fmtINR(halfPrice)}</p>
              </button>
              {paymentMonths > 0 && (
                <button
                  onClick={() => setPaymentType('monthly')}
                  className={`p-3 rounded-xl border-2 text-left transition-all flex flex-col justify-between ${paymentType === 'monthly' ? 'border-primary bg-blue-50' : 'border-outline-variant'}`}
                >
                  <div>
                    <p className="font-bold text-sm leading-tight">Monthly</p>
                    <p className="text-[10px] text-on-surface-variant mt-1">{Math.floor(totalClasses / paymentMonths)} classes/mo</p>
                  </div>
                  <div className="mt-2">
                    <p className="text-lg font-black text-primary leading-none">{fmtINR(monthlyPrice)}</p>
                    <span className="text-[10px] font-normal text-on-surface-variant">/month</span>
                  </div>
                </button>
              )}
            </div>

            {/* Classes access bar */}
            <div className="mb-2 p-3 bg-blue-50 rounded-lg text-xs text-blue-800">
              You will get access to <strong>{classesUnlocked} classes</strong> in this batch.
              {paymentType === 'monthly' && paymentMonths > 0 && (
                <span className="ml-1">({paymentMonths} month plan)</span>
              )}
            </div>

            {/* Platform fee bar */}
            <div className="mb-5 p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-600 flex items-center gap-2">
              <span>🔒</span>
              <span>Included - 3% Payment Gateway Charges</span>
            </div>

            <Button className="w-full bg-green-600 hover:bg-green-700 !text-white" onClick={handlePay} disabled={loading}>
              {loading ? 'Processing…' : `Pay ${fmtINR(amount)}${paymentType === 'monthly' ? '/month' : ''}`}
            </Button>
          </>
        ) : (
          <div className="text-center py-6">
            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4 text-3xl">✓</div>
            <h3 className="text-xl font-bold text-green-600 mb-2">Enrolled!</h3>
            <p className="text-sm text-on-surface-variant mb-1">Transaction: <span className="font-mono">{txId}</span></p>
            <p className="text-sm text-on-surface-variant mb-5">Successfully enrolled in {classesUnlocked} classes</p>
            <Button className="w-full" onClick={onClose}>Start Learning</Button>
          </div>
        )}
      </Card>
    </div>
  );
}

// ─── Demo Request Modal ───────────────────────────────────────────────────────
function DemoRequestModal({ prefillLanguage, prefillLevel, batchId, onClose }) {
  const user = useAuthStore((s) => s.user);
  const isLocked = !!batchId; // language + level are locked when a batch is selected

  const [form, setForm] = useState({
    language: prefillLanguage || '', current_level: '',
    preferred_timing: '', message: '',
  });
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post('/demo-requests', {
        ...form,
        fullName: user?.name || 'Registered Student',
        email: user?.email || 'student@example.com',
        phone: user?.phone || 'Not Provided',
        // Always use the locked language from props, not what the user typed
        language: prefillLanguage || form.language,
        // Send batch_id so backend can derive language/level from DB
        ...(batchId ? { batch_id: batchId } : {}),
      });
      setDone(true);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to submit request');
    } finally {
      setLoading(false);
    }
  };

  const title = isLocked && prefillLanguage
    ? `Request Demo — ${prefillLanguage}${prefillLevel ? ` (${prefillLevel})` : ''}`
    : 'Request a Demo';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50" onClick={onClose}>
      <Card className="max-w-lg w-full p-6 bg-white shadow-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {!done ? (
          <>
            <div className="flex justify-between items-start mb-5">
              <div>
                <h2 className="text-xl font-black">{title}</h2>
                <p className="text-sm text-on-surface-variant">We'll schedule a free demo class for you</p>
              </div>
              <button onClick={onClose} className="text-2xl w-8 h-8 flex items-center justify-center hover:bg-surface-container rounded-full">×</button>
            </div>

            {/* Locked batch context — read-only language/level display */}
            {isLocked && (prefillLanguage || prefillLevel) && (
              <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-xl">
                <p className="text-[11px] font-bold text-blue-700 uppercase tracking-widest mb-2">Selected Course</p>
                <div className="flex flex-wrap gap-4">
                  {prefillLanguage && (
                    <div>
                      <p className="text-[11px] text-blue-600 font-medium mb-0.5">Language</p>
                      <p className="text-sm font-black text-blue-900">{prefillLanguage}</p>
                    </div>
                  )}
                  {prefillLevel && (
                    <div>
                      <p className="text-[11px] text-blue-600 font-medium mb-0.5">Level</p>
                      <p className="text-sm font-black text-blue-900">{prefillLevel}</p>
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-blue-500 mt-2">🔒 Language and level are fixed for this demo request.</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Language field — only editable in free mode (no batch context) */}
              {!isLocked && (
                <div>
                  <label className="text-xs font-bold mb-1 block">Language *</label>
                  <input required value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant text-sm" placeholder="e.g. Spanish" />
                </div>
              )}

              <div>
                <label className="text-xs font-bold mb-1 block">Current Level</label>
                <input value={form.current_level} onChange={(e) => setForm({ ...form, current_level: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant text-sm" placeholder="e.g. Beginner, A1, Intermediate..." />
              </div>
              <div>
                <label className="text-xs font-bold mb-1 block">Preferred Timing</label>
                <input value={form.preferred_timing} onChange={(e) => setForm({ ...form, preferred_timing: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant text-sm" placeholder="e.g. Weekday evenings" />
              </div>
              <div>
                <label className="text-xs font-bold mb-1 block">Purpose of Learning (Optional)</label>
                <textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })}
                  rows={3} className="w-full px-3 py-2 rounded-lg border border-outline-variant text-sm resize-none"
                  placeholder="e.g., Travel, career growth, academic requirement, personal interest..." />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? 'Submitting…' : 'Submit Demo Request'}
              </Button>
            </form>
          </>
        ) : (
          <div className="text-center py-8">
            <div className="text-5xl mb-4">🎉</div>
            <h3 className="text-xl font-bold mb-2">Request Submitted!</h3>
            <p className="text-sm text-on-surface-variant mb-5">We'll contact you soon to schedule your free demo class.</p>
            <Button className="w-full" onClick={onClose}>Close</Button>
          </div>
        )}
      </Card>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function CoursesPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const [tab, setTab] = useState('enrolled');
  const [myBatches, setMyBatches] = useState([]);
  const [availableBatches, setAvailableBatches] = useState([]);
  const [filteredBatches, setFilteredBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [demoPreFill, setDemoPreFill] = useState({ language: '', level: '', batchId: null });
  const [filters, setFilters] = useState({ languages: [], levels: [] });
  const [showFilters, setShowFilters] = useState(false);
  const [infoBatch, setInfoBatch] = useState(null);
  const [infoBatchData, setInfoBatchData] = useState(null);
  const [infoLoading, setInfoLoading] = useState(false);

  const isTeacher = user?.role === 'teacher';
  const isAdmin = user?.role === 'admin';

  useEffect(() => { fetchData(); }, []); // eslint-disable-line

  useEffect(() => { applyFilters(); }, [filters, availableBatches, myBatches, tab]); // eslint-disable-line

  const fetchData = async () => {
    try {
      if (isTeacher) {
        const res = await api.get(`/batches/teacher/${user.id}/batches`);
        setMyBatches(res.data.batches || []);
      } else if (isAdmin) {
        const res = await api.get('/batches');
        setAvailableBatches(res.data.batches || []);
      } else {
        const [enrolledRes, availRes] = await Promise.all([
          api.get(`/batches/student/${user.id}/batches`),
          api.get('/batches/available'),
        ]);
        setMyBatches(enrolledRes.data.batches || []);
        setAvailableBatches(availRes.data.batches || []);
      }
    } catch {
      toast.error('Failed to load batches');
    } finally {
      setLoading(false);
    }
  };

  const applyFilters = () => {
    const src = tab === 'enrolled' ? myBatches : availableBatches;
    let filtered = [...src];
    if (filters.languages.length) filtered = filtered.filter(b => filters.languages.includes(b.language));
    if (filters.levels.length) filtered = filtered.filter(b => filters.levels.includes(b.level));
    setFilteredBatches(filtered);
  };

  const getBatchStatus = (batch) => {
    const now = new Date();
    if (new Date(batch.end_date) < now) return { label: 'Completed', color: 'bg-gray-100 text-gray-600' };
    if (new Date(batch.start_date) > now) return { label: 'Upcoming', color: 'bg-blue-100 text-blue-700' };
    return { label: 'Active', color: 'bg-green-100 text-green-700' };
  };

  const openDemoModal = (language = '', level = '', batchId = null) => {
    setDemoPreFill({ language, level, batchId });
    setShowDemoModal(true);
  };

  const openPaymentModal = (batch) => {
    setSelectedBatch(batch);
    setShowPaymentModal(true);
  };

  const handleOpenInfo = async (batch) => {
    setInfoBatch(batch);
    setInfoBatchData(null);
    setInfoLoading(true);
    try {
      // Fetch the latest demo request notes for this batch from teacher's demo batches endpoint
      const res = await api.get('/demo-requests/teacher-demo-batches');
      const found = (res.data.demoBatches || []).find(b => String(b.id) === String(batch.id));
      if (found && found.demo_students?.length) {
        setInfoBatchData(found);
      } else {
        // Fallback: fetch demo requests directly for this batch
        const reqRes = await api.get(`/demo-requests?status=all`).catch(() => null);
        if (reqRes) {
          const batchRequests = (reqRes.data.requests || []).filter(
            r => String(r.demo_batch_id) === String(batch.id)
          );
          if (batchRequests.length > 0) {
            setInfoBatchData({
              ...batch,
              demo_students: batchRequests.map(r => ({
                id: r.id,
                full_name: r.full_name,
                email: r.email,
                language: r.language_manual || r.language,
                current_level: r.current_level,
                status: r.status,
                scheduled_at: r.scheduled_at,
                preferred_timing: r.preferred_timing,
                message: r.message,
                notes: r.notes,
              }))
            });
          } else {
            setInfoBatchData(found || null);
          }
        } else {
          setInfoBatchData(found || null);
        }
      }
    } catch (_) {
      setInfoBatchData(null);
    } finally {
      setInfoLoading(false);
    }
  };

  if (loading) return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <SkeletonListPage rows={6} />
      </div>
    </DashboardLayout>
  );

  // ── Batch Card ──
  const BatchCard = ({ batch, enrolled = false, onInfo = null }) => {
    const status = getBatchStatus(batch);
    const totalClasses = parseInt(batch.total_classes) || 0;

    return (
      <Card className="p-4 hover:shadow-xl transition-all flex flex-col">
        <div className="flex items-start justify-between mb-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="font-black text-base">{batch.language}</span>
              <span className="text-xs font-bold bg-primary/10 text-primary px-2 py-0.5 rounded-full">{batch.level}</span>
              {batch.is_demo_batch ? (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">🎓 Demo</span>
              ) : (
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${status.color}`}>{status.label}</span>
              )}
            </div>
            <p className="text-sm text-on-surface-variant truncate">{batch.name}</p>
          </div>
          {enrolled && (
            <span className="text-xs bg-green-100 text-green-700 font-bold px-2 py-1 rounded-full shrink-0 ml-2">Enrolled</span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs mb-3">
          <div><span className="text-on-surface-variant">Start</span><p className="font-bold">{new Date(batch.start_date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}</p></div>
          {/* Hide class count for demo batches — demo has no fixed class allocation */}
          {!batch.is_demo_batch && totalClasses > 0 && (
            <div><span className="text-on-surface-variant">Classes</span><p className="font-bold">{totalClasses}</p></div>
          )}
          {!enrolled && batch.spots_available !== undefined && (
            <div><span className="text-on-surface-variant">Seats left</span><p className="font-bold">{batch.spots_available}</p></div>
          )}
        </div>

        <div className="mt-auto flex gap-2 flex-wrap">
          {enrolled ? (
            <>
              <Button size="sm" className="flex-1 text-xs" onClick={() => navigate('/dashboard/classes')}>
                Go to Classes
              </Button>
              {onInfo && (
                <button onClick={() => onInfo(batch)}
                  className="px-3 py-2 text-xs bg-amber-500 text-white rounded-lg font-bold hover:bg-amber-600 flex items-center gap-1 shadow-sm">
                  ℹ️ Info
                </button>
              )}
              {(!batch.is_demo_batch && !batch.name?.toLowerCase().includes('demo') && batch.access_status === 'locked' && batch.status !== 'completed') || batch.is_active === false ? (
                <span
                  className="px-3 py-2 text-xs bg-gray-100 text-gray-400 rounded-lg font-bold cursor-not-allowed flex items-center gap-1"
                  title={batch.access_status === 'locked' ? 'Chat unavailable — batch on hold' : 'Chat unavailable — batch inactive'}
                >
                  💬 Chat
                </span>
              ) : (
                <button onClick={() => navigate(`/dashboard/batches/${batch.id}/chat`)}
                  className="px-3 py-2 text-xs bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 flex items-center gap-1 shadow-sm">
                  💬 Chat
                </button>
              )}
            </>
          ) : (
            <>
              <Button size="sm" className="flex-1 text-xs bg-green-600 hover:bg-green-700 text-white" onClick={() => openPaymentModal(batch)}>
                Join Batch
              </Button>
              <button
                onClick={() => openDemoModal(batch.language, batch.level, batch.id)}
                className="px-3 py-1 text-xs bg-green-50 text-green-700 rounded-lg font-bold hover:bg-green-100 border border-green-200">
                Request Demo
              </button>
            </>
          )}
        </div>
      </Card>
    );
  };

  const EmptyState = ({ icon, title, subtitle, action }) => (
    <Card className="p-12 text-center">
      <div className="text-4xl mb-3">{icon}</div>
      <h3 className="text-xl font-bold mb-2">{title}</h3>
      <p className="text-on-surface-variant mb-4">{subtitle}</p>
      {action}
    </Card>
  );

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <div className="mb-6 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black mb-1">
              {isTeacher ? 'My Batches' : isAdmin ? 'All Batches' : 'My Courses'}
            </h1>
            <p className="text-sm text-on-surface-variant">
              {isTeacher ? 'Your assigned batches' : isAdmin ? 'All active batches' : 'Enrolled and available batches'}
            </p>
          </div>
          {/* Top-right Request a Demo button removed — demo can be requested from individual batch cards */}
        </div>

        {/* Tabs — students only */}
        {!isTeacher && !isAdmin && (
          <div className="mb-6">
            <div className="flex gap-3 mb-4 flex-wrap">
              {[
                { key: 'enrolled', label: `My Batches (${myBatches.length})` },
                { key: 'available', label: `Upcoming Batches (${availableBatches.length})` },
              ].map(t => (
                <button key={t.key} onClick={() => setTab(t.key)}
                  className={`px-5 py-2 rounded-full font-bold text-sm transition-all ${tab === t.key ? 'bg-gray-800 text-white' : 'bg-surface-container text-on-surface hover:bg-surface-container-high'}`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Teacher view */}
        {isTeacher && (
          (() => {
            const demoBatches = myBatches.filter(b => b.is_demo_batch || b.name?.toLowerCase().includes('demo'));
            const regularBatches = myBatches.filter(b => !b.is_demo_batch && !b.name?.toLowerCase().includes('demo'));
            return (
              <>
                {myBatches.length === 0
                  ? <EmptyState icon="📚" title="No batches assigned" subtitle="Contact admin to get assigned to batches" />
                  : (
                    <>
                      {/* Regular Batches */}
                      {regularBatches.length > 0 && (
                        <div className="mb-8">
                          <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
                            📚 My Batches
                            <span className="text-sm font-normal text-on-surface-variant">({regularBatches.length})</span>
                          </h2>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {regularBatches.map(b => <BatchCard key={b.id} batch={b} enrolled />)}
                          </div>
                        </div>
                      )}

                      {/* Demo Batches */}
                      {demoBatches.length > 0 && (
                        <div>
                          <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
                            🎓 Demo Batches
                            <span className="text-sm font-normal text-on-surface-variant">({demoBatches.length})</span>
                          </h2>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {demoBatches.map(b => <BatchCard key={b.id} batch={b} enrolled onInfo={handleOpenInfo} />)}
                          </div>
                        </div>
                      )}
                    </>
                  )
                }
              </>
            );
          })()
        )}

        {/* Admin view */}
        {isAdmin && (
          availableBatches.length === 0
            ? <EmptyState icon="📚" title="No active batches" subtitle="Create batches from Batch Management"
                action={<Button onClick={() => navigate('/admin/batches')}>Manage Batches</Button>} />
            : <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{availableBatches.map(b => <BatchCard key={b.id} batch={b} />)}</div>
        )}

        {/* Student view */}
        {!isTeacher && !isAdmin && (
          <>
            {tab === 'enrolled' && (
              filteredBatches.length === 0
                ? <EmptyState icon="📚"
                    title={filters.languages.length + filters.levels.length > 0 ? 'No batches match filters' : 'Not enrolled yet'}
                    subtitle={filters.languages.length + filters.levels.length > 0 ? 'Try adjusting filters' : 'Browse available batches or request a demo'}
                    action={filters.languages.length + filters.levels.length === 0 && (
                      <div className="flex gap-3 justify-center flex-wrap">
                        <Button onClick={() => setTab('available')}>Browse Batches</Button>
                        <Button variant="secondary" onClick={() => openDemoModal()}>Request a Demo</Button>
                      </div>
                    )} />
                : (() => {
                    const demoBatches = filteredBatches.filter(b => b.is_demo_batch || b.name?.toLowerCase().includes('demo'));
                    const regularBatches = filteredBatches.filter(b => !b.is_demo_batch && !b.name?.toLowerCase().includes('demo'));
                    return (
                      <>
                        {regularBatches.length > 0 && (
                          <div className="mb-8">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                              {regularBatches.map(b => <BatchCard key={b.id} batch={b} enrolled />)}
                            </div>
                          </div>
                        )}
                        {demoBatches.length > 0 && (
                          <div>
                            <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
                              🎓 Demo Batches
                              <span className="text-sm font-normal text-on-surface-variant">({demoBatches.length})</span>
                            </h2>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                              {demoBatches.map(b => <BatchCard key={b.id} batch={b} enrolled />)}
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()
            )}
            {tab === 'available' && (
              filteredBatches.length === 0
                ? <EmptyState icon="🎉"
                    title={filters.languages.length + filters.levels.length > 0 ? 'No batches match filters' : 'No available batches right now'}
                    subtitle="Check back later or request a demo"
                    action={<Button onClick={() => openDemoModal()}>Request a Demo</Button>} />
                : <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{filteredBatches.map(b => <BatchCard key={b.id} batch={b} />)}</div>
            )}
          </>
        )}
      </div>

      {showPaymentModal && selectedBatch && (
        <BatchPaymentModal
          batch={selectedBatch}
          onClose={() => { setShowPaymentModal(false); setSelectedBatch(null); }}
          onSuccess={() => { fetchData(); setShowPaymentModal(false); setSelectedBatch(null); toast.success('Enrolled successfully!'); }}
        />
      )}

      {showDemoModal && (
        <DemoRequestModal
          prefillLanguage={demoPreFill.language}
          prefillLevel={demoPreFill.level}
          batchId={demoPreFill.batchId}
          onClose={() => setShowDemoModal(false)}
        />
      )}

      {/* Demo Batch Info Modal — shows internal notes for teacher */}
      {infoBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/60"
          onClick={() => setInfoBatch(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col"
            onClick={e => e.stopPropagation()}>
            <div className="p-5 border-b flex items-start justify-between">
              <div>
                <h2 className="text-lg font-black">ℹ️ Demo Batch Info</h2>
                <p className="text-xs text-gray-500">{infoBatch.name} — {infoBatch.language} {infoBatch.level}</p>
              </div>
              <button onClick={() => setInfoBatch(null)} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-xl">×</button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {infoLoading ? (
                <div className="text-center py-8 text-gray-400 text-sm">Loading latest notes…</div>
              ) : !infoBatchData || !(infoBatchData.demo_students?.length) ? (
                <div className="text-center py-8 text-gray-400 text-sm">No demo student info available.</div>
              ) : infoBatchData.demo_students.map((s, idx) => (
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
                    <p className="text-xs text-purple-700 font-bold">📅 {new Date(s.scheduled_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })} IST</p>
                  )}
                  {s.preferred_timing && <p className="text-xs text-gray-600">⏰ Preferred: {s.preferred_timing}</p>}
                  {s.message && <p className="text-xs text-gray-600">🎯 Goal: {s.message}</p>}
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
              <button onClick={() => setInfoBatch(null)}
                className="w-full py-2.5 bg-gray-800 text-white font-bold rounded-full hover:bg-gray-700 transition-all text-sm">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
