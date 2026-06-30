import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import BatchChat from '../components/BatchChat';
import Button from '../components/Button';
import api from '../services/api';

export default function BatchChatPage() {
  const { batchId } = useParams();
  const navigate = useNavigate();
  const [batch, setBatch] = useState(null);
  const [loading, setLoading] = useState(true);
  
  useEffect(() => {
    fetchBatch();
    // Mark this batch chat as seen when page opens
    localStorage.setItem(`batch_chat_seen_${batchId}`, Date.now().toString());
  }, [batchId]);
  
  const fetchBatch = async () => {
    try {
      const response = await api.get(`/batches/${batchId}`);
      setBatch(response.data.batch);
    } catch (error) {
      console.error('Error fetching batch:', error);
      toast.error('Failed to load batch');
      navigate('/dashboard');
    } finally {
      setLoading(false);
    }
  };
  
  if (loading) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto">
          <div className="text-center py-12">
            <div className="text-4xl mb-4">💬</div>
            <div className="text-on-surface-variant">Loading batch chat...</div>
          </div>
        </div>
      </DashboardLayout>
    );
  }
  
  if (!batch) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto">
          <div className="text-center py-12">
            <div className="text-4xl mb-4">❌</div>
            <h3 className="text-xl font-bold mb-2">Batch not found</h3>
            <Button onClick={() => navigate('/dashboard')}>
              Go to Dashboard
            </Button>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const isDeactivated = batch.my_status === 'deactivated';
  const queryParams = new URLSearchParams(window.location.search);
  const type = queryParams.get('type');
  
  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto flex flex-col px-4 sm:px-6" style={{ height: 'calc(100vh - 80px)' }}>
        <div className="mb-4 flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-0 sm:justify-between shrink-0">
          <div className="order-2 sm:order-1">
            <h1 className="text-xl sm:text-2xl font-black mb-1">
              {type === 'internal' ? '🔒 Internal Chat (Staff & Partner Only)' : '💬 Batch Chat'}
            </h1>
            <p className="text-xs sm:text-sm text-on-surface-variant">
              {batch.language} {batch.level} • {batch.name}
            </p>
          </div>
          <Button variant="secondary" onClick={() => navigate(-1)} className="order-1 sm:order-2 text-sm" size="sm">
            ← Back
          </Button>
        </div>
        
        <div className="bg-white rounded-2xl shadow-lg flex-1 overflow-hidden min-h-0">
          {isDeactivated ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-red-50/30">
              <div className="text-6xl mb-4">🚫</div>
              <h2 className="text-2xl font-black text-red-800 mb-2">Access Restricted</h2>
              <p className="text-on-surface-variant max-w-md mb-6">
                You are restricted from this batch chat, or Contact Us for Help.
              </p>
              <Button 
                onClick={() => window.open('https://wa.me/918595623713?text=' + encodeURIComponent(`Hi, I need help with my restricted batch chat for: ${batch.name}`), '_blank')}
                className="bg-red-600 hover:bg-red-700"
              >
                Contact Us for Help
              </Button>
            </div>
          ) : (
            <BatchChat 
              batchId={batchId} 
              batchName={`${batch.language} ${batch.level} - ${batch.name}`}
              type={type}
            />
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
