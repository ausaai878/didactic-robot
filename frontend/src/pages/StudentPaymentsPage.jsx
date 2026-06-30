import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import { useAuthStore } from '../stores/authStore';
import api from '../services/api';
import { toPaise, fromPaise } from '../utils/money';

// Format currency — always 2 decimal places
function fmtPrice(val) {
  const n = parseFloat(val) || 0;
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ── Status badge ──────────────────────────────────────────────────────────────
function StatusBadge({ status }) {
  const map = {
    completed: 'bg-green-100 text-green-700',
    partial:   'bg-amber-100 text-amber-700',
    pending:   'bg-red-100   text-red-700',
  };
  const label = { completed: 'Fully Paid', partial: 'Partial', pending: 'Pending' };
  return (
    <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${map[status] || 'bg-gray-100 text-gray-600'}`}>
      {label[status] || status}
    </span>
  );
}

// ── Payment method label ──────────────────────────────────────────────────────
function methodLabel(m) {
  const map = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank Transfer', card: 'Card', cashfree: 'Cashfree', other: 'Other' };
  return map[m] || m || '—';
}

// ── Single batch payment card ─────────────────────────────────────────────────
function BatchPaymentCard({ batch, transactions, onGoToClasses }) {
  const [expanded, setExpanded] = useState(false);

  const totalFee      = fromPaise(toPaise(batch.total_course_price || batch.batch_price || 0));
  // If status is completed but paid_amount is 0 (data corruption), show totalFee as paid
  const rawPaid       = fromPaise(toPaise(batch.paid_amount || 0));
  const paidAmount    = (batch.payment_status === 'completed' && rawPaid === 0 && totalFee > 0)
    ? totalFee
    : Math.min(rawPaid, totalFee); // never show paid > total
  const pendingAmount = Math.max(0, totalFee - paidAmount);
  const batchTxns     = transactions.filter(t => t.batch_id === batch.batch_id);

  // Progress bar percentage
  const paidPct = totalFee > 0 ? Math.min(100, Math.round((paidAmount / totalFee) * 100)) : 0;

  const remaining = Math.max(0, parseFloat(batch.remaining_units) || 0);
  const remainingFloored = Math.floor(remaining);
  const totalClassesFloored = Math.floor(parseFloat(batch.total_classes ?? 0));
  const grantedUnitsFloored = Math.floor(parseFloat(batch.granted_units ?? 0));

  return (
    <Card className="p-5 flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-black text-base truncate">{batch.batch_name}</p>
          <p className="text-xs text-on-surface-variant">{batch.language} {batch.level}</p>
        </div>
        <StatusBadge status={batch.payment_status} />
      </div>

      {/* Fee summary */}
      <div className="space-y-1.5 text-sm">
        {totalFee > 0 && (
          <>
            <div className="flex justify-between">
              <span className="text-on-surface-variant">Total fee</span>
              <span className="font-bold">{fmtPrice(totalFee)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-on-surface-variant">Amount paid</span>
              <span className="font-bold text-green-600">{fmtPrice(paidAmount)}</span>
            </div>
            {pendingAmount > 0 && (
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Amount due</span>
                <span className="font-bold text-red-500">{fmtPrice(pendingAmount)}</span>
              </div>
            )}
            {/* Progress bar */}
            <div className="mt-2">
              <div className="flex justify-between text-xs text-on-surface-variant mb-1">
                <span>Payment progress</span>
                <span>{paidPct}%</span>
              </div>
              <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${paidPct >= 100 ? 'bg-green-500' : 'bg-amber-400'}`}
                  style={{ width: `${paidPct}%` }}
                />
              </div>
            </div>
          </>
        )}

        {/* Class credits */}
        <div className="flex justify-between text-xs text-on-surface-variant">
          <span>Class credits</span>
          <span className={`font-bold ${
            remainingFloored <= 0 ? 'text-red-600' :
            remainingFloored <= 5 ? 'text-amber-600' : 'text-green-600'
          }`}>
            {batch.remaining_units != null ? remainingFloored : '—'} remaining
            {remainingFloored <= 5 && remainingFloored > 0 && (
              <span className="ml-1 text-[10px] text-amber-600">⚠ Low</span>
            )}
          </span>
        </div>
        <div className="flex justify-between text-xs text-on-surface-variant">
          <span>Granted / Total</span>
          <span>
            {Math.min(grantedUnitsFloored, totalClassesFloored)} / {totalClassesFloored}
          </span>
        </div>
        <div className="flex justify-between text-xs text-on-surface-variant">
          <span>Enrolled</span>
          <span>{new Date(batch.enrolled_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}</span>
        </div>
      </div>

      {/* Payment history toggle */}
      {batchTxns.length > 0 && (
        <div>
          <button
            onClick={() => setExpanded(v => !v)}
            className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
          >
            {expanded ? '▲ Hide' : '▼ Show'} payment history ({batchTxns.length} record{batchTxns.length !== 1 ? 's' : ''})
          </button>

          {expanded && (
            <div className="mt-3 space-y-2">
              {batchTxns.map((txn) => (
                <div key={txn.id} className="p-3 bg-surface-container rounded-xl text-xs space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-sm">{fmtPrice(txn.amount)}</span>
                    <StatusBadge status={txn.payment_status} />
                  </div>
                  <div className="flex justify-between text-on-surface-variant">
                    <span>Method</span>
                    <span className="font-medium">{methodLabel(txn.payment_method)}</span>
                  </div>
                  {txn.transaction_id && (
                    <div className="flex justify-between text-on-surface-variant">
                      <span>Txn ID</span>
                      <span className="font-mono font-medium truncate max-w-[140px]">{txn.transaction_id}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-on-surface-variant">
                    <span>Cumulative paid</span>
                    <span className="font-medium text-green-600">{fmtPrice(txn.cumulative_paid || 0)}</span>
                  </div>
                  {txn.due_amount > 0 && (
                    <div className="flex justify-between text-on-surface-variant">
                      <span>Balance due</span>
                      <span className="font-medium text-red-500">{fmtPrice(txn.due_amount)}</span>
                    </div>
                  )}
                  {(txn.payment_notes || txn.notes) && (
                    <p className="text-on-surface-variant italic pt-0.5">{txn.payment_notes || txn.notes}</p>
                  )}
                  <div className="text-on-surface-variant pt-0.5">
                    {new Date(txn.created_at).toLocaleString('en-IN', {
                      timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short',
                      year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {batchTxns.length === 0 && batch.payment_status !== 'completed' && (
        <p className="text-xs text-on-surface-variant italic">No payment records yet. Contact your admin.</p>
      )}

      {/* CTA */}
      {(() => {
        const isCompleted = batch.status === 'completed' || (batch.end_date && new Date(batch.end_date) < new Date()) || (parseFloat(batch.total_units) > 0 && parseFloat(batch.used_units) >= parseFloat(batch.total_units));
        return isCompleted ? (
          <div className="flex flex-col gap-2">
            <div className="px-3 py-2 text-xs text-center font-bold text-green-700 bg-green-50 rounded-lg border border-green-200">
              🎓 Batch Completed successfully.
            </div>
            <Button variant="secondary" className="w-full text-sm" onClick={onGoToClasses}>
              Go to Classes →
            </Button>
          </div>
        ) : batch.access_status === 'locked' ? (
        <div className="flex flex-col gap-2">
          <div className="px-3 py-2 text-xs text-center font-bold text-amber-700 bg-amber-50 rounded-lg border border-amber-200">
            ⏸ Batch on hold — credits exhausted.
          </div>
          <a
            href={`https://wa.me/918595623713?text=Hi%2C%20I%20need%20help%20with%20my%20class%20credits%20for%20batch%3A%20${encodeURIComponent(batch.batch_name || '')}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 px-3 py-2 text-xs font-bold bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors"
          >
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
            </svg>
            Contact Support
          </a>
        </div>
      ) : (
        <Button variant="secondary" className="w-full text-sm" onClick={onGoToClasses}>
          Go to Classes →
        </Button>
      );
    })()}
    </Card>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function StudentPaymentsPage() {
  const navigate  = useNavigate();
  const user      = useAuthStore((s) => s.user);
  const [data, setData]       = useState({ batches: [], transactions: [] });
  const [loading, setLoading] = useState(true);

  const fetchData = async () => {
    try {
      const res = await api.get(`/batches/student/${user.id}/payment-history`);
      setData(res.data);
    } catch {
      toast.error('Failed to load payment data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (user?.id) fetchData(); }, [user?.id]); // eslint-disable-line

  if (loading) return (
    <DashboardLayout>
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="text-4xl mb-2">💳</div>
          <p className="text-on-surface-variant">Loading…</p>
        </div>
      </div>
    </DashboardLayout>
  );

  const { batches, transactions } = data;

  // Summary stats
  const totalPaid    = fromPaise(batches.reduce((s, b) => s + toPaise(b.paid_amount || 0), 0));
  const totalDue     = fromPaise(batches.reduce((s, b) => s + toPaise(b.pending_amount || 0), 0));
  const fullyPaid    = batches.filter(b => b.payment_status === 'completed').length;
  const partialCount = batches.filter(b => b.payment_status === 'partial').length;

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black mb-1">My Payments</h1>
            <p className="text-sm text-on-surface-variant">Your batch enrollments and payment history</p>
          </div>
          <button
            onClick={() => { setLoading(true); fetchData(); }}
            className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
          >
            ↻ Refresh
          </button>
        </div>

        {/* Summary strip */}
        {batches.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
            {[
              { label: 'Total Paid',    value: fmtPrice(totalPaid),    color: 'text-green-600' },
              { label: 'Amount Due',    value: totalDue > 0 ? fmtPrice(totalDue) : '—', color: 'text-red-500' },
              { label: 'Fully Paid',   value: `${fullyPaid} batch${fullyPaid !== 1 ? 'es' : ''}`,   color: 'text-primary' },
              { label: 'Partial',      value: `${partialCount} batch${partialCount !== 1 ? 'es' : ''}`, color: 'text-amber-600' },
            ].map(({ label, value, color }) => (
              <Card key={label} className="p-4">
                <p className={`text-xl font-black ${color}`}>{value}</p>
                <p className="text-xs text-on-surface-variant mt-0.5">{label}</p>
              </Card>
            ))}
          </div>
        )}

        {/* Batch cards */}
        {batches.length === 0 ? (
          <Card className="p-12 text-center">
            <div className="text-4xl mb-3">📚</div>
            <h3 className="text-xl font-bold mb-2">No batch enrollments</h3>
            <p className="text-on-surface-variant mb-4">Join a batch to start learning</p>
            <Button onClick={() => navigate('/dashboard/courses')}>Browse Batches</Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {batches.map((batch) => (
              <BatchPaymentCard
                key={batch.batch_id}
                batch={batch}
                transactions={transactions}
                onGoToClasses={() => navigate('/dashboard/classes')}
              />
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
