import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import H5PViewer from '../components/H5P/H5PViewer';
import LoadingSpinner from '../components/LoadingSpinner';
import { useAuthStore } from '../stores/authStore';
import api from '../services/api';
import toast from 'react-hot-toast';

export default function StudentH5PContent() {
  const { batchId } = useParams();
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const [batches, setBatches] = useState([]);
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [contents, setContents] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [loadingContents, setLoadingContents] = useState(false);
  const [selectedContent, setSelectedContent] = useState(null);

  const checkIsCompleted = (b) => {
    if (!b) return false;
    return b.status === 'completed' || 
      (b.end_date && new Date(b.end_date) < new Date()) || 
      (parseFloat(b.total_units) > 0 && parseFloat(b.used_units) >= parseFloat(b.total_units));
  };

  useEffect(() => {
    fetchBatches();
  }, []); // eslint-disable-line

  useEffect(() => {
    if (selectedBatch) fetchContents();
  }, [selectedBatch]); // eslint-disable-line

  // Auto-select batch from URL param
  useEffect(() => {
    if (batchId && batches.length > 0) {
      const found = batches.find(b => b.id === parseInt(batchId));
      if (found) setSelectedBatch(found);
    } else if (batches.length > 0 && !selectedBatch) {
      setSelectedBatch(batches[0]);
    }
  }, [batchId, batches]); // eslint-disable-line

  const fetchBatches = async () => {
    try {
      const res = await api.get(`/batches/student/${user.id}/batches`);
      setBatches(res.data.batches || []);
    } catch { toast.error('Failed to load batches'); }
    finally { setLoadingBatches(false); }
  };

  const fetchContents = async () => {
    if (!selectedBatch) return;
    const isCompleted = checkIsCompleted(selectedBatch);
    // Block content fetch for locked batches (but allow for demo batches and completed batches)
    if (selectedBatch.access_status === 'locked' && !selectedBatch.is_demo_batch && !selectedBatch.name?.toLowerCase().includes('demo') && !isCompleted) {
      setContents([]);
      setLoadingContents(false);
      return;
    }
    setLoadingContents(true);
    try {
      const res = await api.get(`/h5p/batch/${selectedBatch.id}`);
      setContents(res.data.h5pContent || []);
    } catch { toast.error('Failed to load content'); }
    finally { setLoadingContents(false); }
  };

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-4">
        <div className="mb-6">
          <h1 className="text-2xl font-black mb-1">Interactive Learning</h1>
          <p className="text-sm text-gray-500">Complete interactive activities to enhance your learning</p>
        </div>

        {/* Batch Selector */}
        {!batchId && (
          <Card className="p-4 mb-5">
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Select Batch</p>
            {loadingBatches ? <LoadingSpinner /> : batches.length === 0 ? (
              <p className="text-sm text-gray-400">No batches enrolled</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {batches.map(b => (
                  <button key={b.id} onClick={() => setSelectedBatch(b)}
                    className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${selectedBatch?.id === b.id ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                    {b.name}
                    {b.status === 'deactivated' && <span className="ml-1 text-[10px] opacity-70">🚫</span>}
                    {checkIsCompleted(b) && <span className="ml-1 text-[10px] opacity-70">🎓</span>}
                    {b.access_status === 'locked' && !b.is_demo_batch && !b.name?.toLowerCase().includes('demo') && b.status !== 'deactivated' && !checkIsCompleted(b) && <span className="ml-1 text-[10px] opacity-70">⏸</span>}
                    <span className="opacity-70 text-xs ml-1">{b.language} {b.level}</span>
                  </button>
                ))}
              </div>
            )}
          </Card>
        )}

        {selectedContent ? (
          <div>
            <button onClick={() => setSelectedContent(null)}
              className="mb-4 flex items-center gap-2 text-sm font-bold text-gray-600 hover:text-gray-900">
              ← Back to Activities
            </button>
            <H5PViewer
              content={selectedContent}
              onComplete={({ score }) => {
                toast.success(`Activity completed! Score: ${Math.round(score * 100)}%`);
                // Do NOT auto-close — let student review their scorecard
                // They can click "← Back to Activities" when ready
                // Don't fetchContents() here as it might reset the component
              }}
            />
            <div className="mt-4">
              <button onClick={() => setSelectedContent(null)}
                className="w-full py-3 bg-gray-100 text-gray-700 rounded-xl font-bold text-sm hover:bg-gray-200 transition-all">
                ← Back to Activities
              </button>
            </div>
          </div>
        ) : !selectedBatch ? (
          <Card className="p-12 text-center">
            <div className="text-4xl mb-3">🎯</div>
            <h3 className="text-lg font-bold mb-1">Select a batch to view activities</h3>
            <p className="text-sm text-gray-400">Choose a batch from above</p>
          </Card>
        ) : selectedBatch.status === 'deactivated' ? (
          <div className="p-8 bg-red-50 border border-red-200 rounded-2xl text-center max-w-md mx-auto">
            <div className="text-4xl mb-3">🚫</div>
            <h3 className="text-lg font-bold text-red-800 mb-2">Access Restricted</h3>
            <p className="text-sm text-red-700 mb-4">
              You are restricted from <strong>{selectedBatch.name}</strong>, or Contact Us for Help.
            </p>
            <button
              onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with restricted interactive content in batch: ${selectedBatch.name}`), '_blank')}
              className="px-6 py-2.5 bg-red-500 text-white font-bold rounded-lg hover:bg-red-600 transition-colors"
            >
              Contact Us
            </button>
          </div>
        ) : (selectedBatch.access_status === 'locked' && !selectedBatch.is_demo_batch && !selectedBatch.name?.toLowerCase().includes('demo') && !checkIsCompleted(selectedBatch)) ? (
          <div className="p-8 bg-amber-50 border border-amber-200 rounded-2xl text-center max-w-md mx-auto">
            <div className="text-4xl mb-3">⏸</div>
            <h3 className="text-lg font-bold text-amber-800 mb-2">Batch On Hold</h3>
            <p className="text-sm text-amber-700 mb-4">
              Interactive content is unavailable while your batch is on hold. Please contact admin to replenish credits.
            </p>
            <button
              onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with my batch on hold: ${selectedBatch.name}. I want to unlock interactive content.`), '_blank')}
              className="px-6 py-2.5 bg-amber-500 text-white font-bold rounded-lg hover:bg-amber-600 transition-colors"
            >
              Contact Admin to Unlock
            </button>
          </div>
        ) : (
          <Card className="p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">Activities: {selectedBatch.name}</h3>
              <span className="text-xs text-gray-400">{contents.length} activities</span>
            </div>
            {loadingContents ? <LoadingSpinner /> : contents.length === 0 ? (
              <div className="text-center py-10">
                <div className="text-3xl mb-2">📭</div>
                <p className="text-sm text-gray-400">No interactive content available yet for this batch</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {contents.map(c => (
                  <button key={c.id} onClick={() => setSelectedContent(c)}
                    className="p-4 rounded-xl border border-gray-100 hover:border-gray-300 hover:shadow-md transition-all text-left">
                    <div className="flex items-start gap-3">
                      <span className="text-2xl">{c.is_quiz ? '❓' : '📖'}</span>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-sm truncate">{c.title}</h4>
                        {c.description && <p className="text-xs text-gray-400 mt-0.5 line-clamp-2">{c.description}</p>}
                        <div className="flex gap-2 mt-2">
                          {c.is_quiz && <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-bold">Quiz</span>}
                          {c.is_lesson && <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-bold">Lesson</span>}
                          {c.user_score > 0 && <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full font-bold">Score: {c.user_score}</span>}
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
}
