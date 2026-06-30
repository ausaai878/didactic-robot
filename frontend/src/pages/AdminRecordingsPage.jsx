import { useState, useRef, useEffect, useMemo } from 'react';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import api from '../services/api';
import { usePermissions } from '../hooks/usePermissions';
import { useAuthStore } from '../stores/authStore';

function fmt(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short',
    year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
  }) + ' IST';
}

function fmtDuration(seconds) {
  if (!seconds) return '—';
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}m ${s}s`;
}

function fmtSize(bytes) {
  if (!bytes) return '—';
  if (bytes > 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

// ─── Batch Accordion Row ──────────────────────────────────────────────────────
function BatchGroup({ batchKey, group, onDelete, canWrite, canDownload }) {
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(null);

  return (
    <div className="border border-outline-variant rounded-xl overflow-hidden">
      {/* Header — click to expand/collapse */}
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-3 px-5 py-4 bg-surface-container hover:bg-surface-container-high transition-colors text-left"
      >
        <div className="flex items-center gap-3 flex-wrap min-w-0">
          <span className="font-black text-sm truncate">{group.label}</span>
          {group.is_demo_batch && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 shrink-0">Demo</span>
          )}
          {group.language && (
            <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-bold shrink-0">
              {group.language}{group.level ? ` · ${group.level}` : ''}
            </span>
          )}
          <span className="text-[10px] text-on-surface-variant bg-white border border-outline-variant px-2 py-0.5 rounded-full shrink-0">
            {group.items.length} recording{group.items.length !== 1 ? 's' : ''}
          </span>
        </div>
        <span className={`text-on-surface-variant text-sm shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}>
          ▼
        </span>
      </button>

      {/* Recordings list — shown when open */}
      {open && (
        <div className="divide-y divide-outline-variant/40">
          {group.items.map(rec => (
            <div key={rec.id} className="px-5 py-4 bg-white">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                {/* Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <h3 className="font-bold text-sm truncate">{rec.class_title || 'Untitled Class'}</h3>
                    {rec.status === 'recording' && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 flex items-center gap-1 shrink-0 animate-pulse">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-600"></span>
                        Recording
                      </span>
                    )}
                    {rec.status === 'processing' && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 flex items-center gap-1 shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-spin border border-t-transparent border-amber-700"></span>
                        Processing...
                      </span>
                    )}
                    {rec.status === 'queued' && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 flex items-center gap-1 shrink-0">
                        Queued for processing
                      </span>
                    )}
                    {rec.status === 'failed' && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-500 shrink-0">
                        Failed
                      </span>
                    )}
                    {rec.status === 'completed' && !rec.file_exists && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 shrink-0">
                        File missing
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs text-on-surface-variant">
                    <span>📅 {fmt(rec.scheduled_at)}</span>
                    {rec.duration && <span>⏱ {fmtDuration(rec.duration)}</span>}
                    {rec.file_size && <span>💾 {fmtSize(rec.file_size)}</span>}
                    <span className="text-[10px] text-gray-400">Saved {fmt(rec.created_at)}</span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  {rec.stream_url && (
                    <button
                      onClick={() => setPlaying(playing === rec.id ? null : rec.id)}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                        playing === rec.id
                          ? 'bg-gray-800 text-white'
                          : 'bg-primary/10 text-primary hover:bg-primary/20'
                      }`}
                    >
                      {playing === rec.id ? '⏹ Close' : '▶ Play'}
                    </button>
                  )}
                  {rec.stream_url && canDownload && (
                    <a
                      href={`${rec.stream_url}?download=1`}
                      download
                      className="px-3 py-1.5 text-xs font-bold rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 transition-all"
                    >
                      ⬇ Download
                    </a>
                  )}
                  {canWrite && (
                    <button
                      onClick={() => onDelete(rec)}
                      className="px-3 py-1.5 text-xs font-bold rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-all"
                    >
                      🗑 Delete
                    </button>
                  )}
                  {rec.status === 'queued' && canWrite && (
                    <button
                      onClick={async () => {
                        try {
                          await api.post(`/recordings/${rec.id}/process`);
                          toast.success('Processing started');
                          // Reload after a small delay
                          setTimeout(() => window.location.reload(), 1000);
                        } catch (err) {
                          toast.error(err.response?.data?.error || 'Failed to start processing');
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-bold rounded-lg bg-green-50 text-green-700 hover:bg-green-100 transition-all"
                    >
                      ▶ Start Processing
                    </button>
                  )}
                </div>
              </div>

              {/* Inline video player */}
              {playing === rec.id && rec.stream_url && (
                <div className="mt-4 rounded-xl overflow-hidden bg-black">
                  <video
                    src={rec.stream_url}
                    controls
                    autoPlay
                    controlsList="nodownload"
                    disablePictureInPicture
                    onContextMenu={e => e.preventDefault()}
                    className="w-full max-h-[480px]"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function AdminRecordingsPage() {
  const [recordings, setRecordings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [purging, setPurging] = useState(false);
  const [totalMb, setTotalMb] = useState(0);
  const [batchTypeFilter, setBatchTypeFilter] = useState('all');
  const [filters, setFilters] = useState({ language: '', level: '', search: '' });
  const { canWrite } = usePermissions();
  const { user } = useAuthStore();

  useEffect(() => { fetchRecordings(); }, []);

  const fetchRecordings = async () => {
    setLoading(true);
    try {
      const res = await api.get('/recordings/all');
      setRecordings(res.data.recordings || []);
      setTotalMb(res.data.total_mb || 0);
    } catch {
      toast.error('Failed to load recordings');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (rec) => {
    if (!confirm(`Delete recording for "${rec.class_title}"?\n\nThis removes the file from disk and cannot be undone.`)) return;
    try {
      await api.delete(`/recordings/${rec.id}`);
      toast.success('Recording deleted');
      setRecordings(prev => prev.filter(r => r.id !== rec.id));
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to delete');
    }
  };

  const handlePurgeExpired = async () => {
    if (!confirm('This will immediately delete all recordings older than 48 hours (files + DB entries). Continue?')) return;
    setPurging(true);
    try {
      const res = await api.post('/recordings/purge-expired');
      toast.success(res.data.message || 'Cleanup complete');
      fetchRecordings();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Purge failed');
    } finally {
      setPurging(false);
    }
  };

  // Unique languages and levels for filter dropdowns
  const filterLanguages = [...new Set(recordings.map(r => r.language).filter(Boolean))].sort();
  const filterLevels = [...new Set(
    recordings
      .filter(r => !filters.language || r.language === filters.language)
      .map(r => r.level).filter(Boolean)
  )].sort();

  const filtered = recordings.filter(r => {
    if (batchTypeFilter === 'regular' && r.is_demo_batch) return false;
    if (batchTypeFilter === 'demo' && !r.is_demo_batch) return false;
    if (filters.language && r.language !== filters.language) return false;
    if (filters.level && r.level !== filters.level) return false;
    if (filters.search) {
      const q = filters.search.toLowerCase();
      if (
        !r.class_title?.toLowerCase().includes(q) &&
        !r.batch_name?.toLowerCase().includes(q) &&
        !r.language?.toLowerCase().includes(q) &&
        !r.level?.toLowerCase().includes(q)
      ) return false;
    }
    return true;
  });

  // Group by batch — preserve insertion order (most recent first from API)
  const byBatch = filtered.reduce((acc, r) => {
    const key = r.batch_id || 'no-batch';
    const label = r.batch_name || 'No Batch';
    if (!acc[key]) acc[key] = { label, language: r.language, level: r.level, is_demo_batch: r.is_demo_batch, items: [] };
    acc[key].items.push(r);
    return acc;
  }, {});

  const batchGroups = Object.entries(byBatch);

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        {/* Header */}
        <div class="mb-6 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 class="text-2xl sm:text-3xl font-black mb-1">Class Recordings</h1>
            <p class="text-sm text-on-surface-variant">
              {recordings.length} recording{recordings.length !== 1 ? 's' : ''} · {totalMb} MB on disk
              <span className="ml-2 text-orange-600 font-medium">· Only recordings within 48 hours or last 2 per batch are saved</span>
            </p>
          </div>
          {canWrite('recordings') && user?.role !== 'channel_partner' && (
            <button
              onClick={handlePurgeExpired}
              disabled={purging}
              className="px-4 py-2 text-xs font-bold rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-all disabled:opacity-50"
            >
              {purging ? '⏳ Purging…' : '🗑 Purge Expired Now'}
            </button>
          )}
        </div>

        {/* Demo / Regular Toggle */}
        <div className="flex gap-2 mb-5 flex-wrap">
          {[
            { key: 'all',     label: 'All Recordings' },
            { key: 'regular', label: '📚 Regular Batches' },
            { key: 'demo',    label: '🎓 Demo Batches' },
          ].map(t => (
            <button key={t.key} onClick={() => setBatchTypeFilter(t.key)}
              className={`px-5 py-2 rounded-full font-bold text-sm transition-all ${batchTypeFilter === t.key ? 'bg-gray-800 text-white' : 'bg-surface-container text-on-surface hover:bg-surface-container-high'}`}>
              {t.label}
            </button>
          ))}
        </div>

        {/* Filters */}
        <Card className="p-4 mb-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <select
              value={filters.language}
              onChange={e => setFilters({ ...filters, language: e.target.value, level: '' })}
              className="px-3 py-2 text-sm rounded-lg border border-outline-variant"
            >
              <option value="">All Languages</option>
              {filterLanguages.map(l => <option key={l} value={l}>{l}</option>)}
            </select>
            <select
              value={filters.level}
              onChange={e => setFilters({ ...filters, level: e.target.value })}
              className="px-3 py-2 text-sm rounded-lg border border-outline-variant"
            >
              <option value="">All Levels</option>
              {filterLevels.map(l => <option key={l} value={l}>{l}</option>)}
            </select>
            <input
              value={filters.search}
              onChange={e => setFilters({ ...filters, search: e.target.value })}
              placeholder="Search by class, batch…"
              className="px-3 py-2 text-sm rounded-lg border border-outline-variant"
            />
          </div>
        </Card>

        {/* Content */}
        {loading ? (
          <div className="text-center py-16 text-on-surface-variant">Loading recordings…</div>
        ) : recordings.length === 0 ? (
          <Card className="p-16 text-center">
            <div className="text-5xl mb-4">🎬</div>
            <h3 className="text-xl font-bold mb-2">No recordings within 48 hours</h3>
            <p className="text-on-surface-variant text-sm">
              Recordings are automatically removed after 48 hours. New recordings appear here after classes complete.
            </p>
            <p className="text-xs text-orange-600 mt-2">If the class recently ended, processing recording, come back later.</p>
          </Card>
        ) : filtered.length === 0 ? (
          <Card className="p-12 text-center">
            <p className="text-on-surface-variant">No recordings match your current filters</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {batchGroups.map(([batchKey, group]) => (
              <BatchGroup
                key={batchKey}
                batchKey={batchKey}
                group={group}
                onDelete={handleDelete}
                canWrite={canWrite('recordings') && user?.role !== 'channel_partner'}
                canDownload={canWrite('recordings') || user?.role === 'channel_partner'}
              />
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
