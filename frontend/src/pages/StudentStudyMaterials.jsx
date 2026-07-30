import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import DashboardLayout from '../layouts/DashboardLayout';
import MaterialCard from '../components/StudyMaterials/MaterialCard';
import LoadingSpinner from '../components/LoadingSpinner';
import Card from '../components/Card';
import api from '../services/api';
import { useAuthStore } from '../stores/authStore';

export default function StudentStudyMaterials() {
  const { batchId: paramBatchId } = useParams();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);

  const [batches, setBatches] = useState([]);
  const [selectedBatchId, setSelectedBatchId] = useState(paramBatchId || null);
  const [materials, setMaterials] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [loadingMaterials, setLoadingMaterials] = useState(false);

  // Load student's batches
  useEffect(() => {
    if (!user?.id) return;
    const fetchBatches = async () => {
      try {
        const res = await api.get(`/batches/student/${user.id}/batches`);
        const list = res.data.batches || [];
        setBatches(list);
        if (!selectedBatchId && list.length > 0) {
          setSelectedBatchId(String(list[0].id));
        }
      } catch (err) {
        console.error('Failed to load batches:', err);
      } finally {
        setLoadingBatches(false);
      }
    };
    fetchBatches();
  }, [user]); // eslint-disable-line

  // Load materials whenever selected batch changes — skip if batch is locked or deactivated
  useEffect(() => {
    if (!selectedBatchId) return;
    if (loadingBatches) return; // wait until batches are loaded before checking lock status
    const batch = batches.find(b => String(b.id) === String(selectedBatchId));
    // Don't fetch for locked/deactivated batches (allow for demo batches even if locked or completed/expired/exhausted)
    const isBatchCompleted = batch && (batch.status === 'completed' || (batch.end_date && new Date(batch.end_date) < new Date()) || (parseFloat(batch.total_units) > 0 && parseFloat(batch.used_units) >= parseFloat(batch.total_units)));
    if ((batch?.access_status === 'locked' && !batch?.is_demo_batch && !batch?.name?.toLowerCase().includes('demo') && !isBatchCompleted) || batch?.status === 'deactivated') {
      setMaterials([]);
      return;
    }
    const fetchMaterials = async () => {
      setLoadingMaterials(true);
      try {
        const res = await api.get(`/study-materials/batch/${selectedBatchId}`);
        setMaterials(res.data.materials || []);
      } catch (err) {
        console.error('Failed to load materials:', err);
        setMaterials([]);
      } finally {
        setLoadingMaterials(false);
      }
    };
    fetchMaterials();
  }, [selectedBatchId, batches, loadingBatches]); // eslint-disable-line

  const selectedBatch = batches.find(b => String(b.id) === String(selectedBatchId));
  const isCompleted = selectedBatch?.status === 'completed' || (selectedBatch?.end_date && new Date(selectedBatch.end_date) < new Date()) || (selectedBatch && parseFloat(selectedBatch.total_units) > 0 && parseFloat(selectedBatch.used_units) >= parseFloat(selectedBatch.total_units));
  const isLocked = selectedBatch?.access_status === 'locked' && !selectedBatch?.is_demo_batch && !selectedBatch?.name?.toLowerCase().includes('demo') && !isCompleted;

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        <div className="mb-6">
          <h1 className="text-3xl font-black mb-2">Study Materials</h1>
          <p className="text-on-surface-variant">Access learning resources shared by your teacher</p>
        </div>

        {loadingBatches ? (
          <LoadingSpinner />
        ) : batches.length === 0 ? (
          <Card className="p-12 text-center">
            <div className="text-4xl mb-4">📚</div>
            <h3 className="text-xl font-bold mb-2">No batches enrolled</h3>
            <p className="text-on-surface-variant">You are not enrolled in any active batches yet.</p>
          </Card>
        ) : (
          <>
            {/* Batch filter tabs */}
            <div className="flex gap-2 mb-8 overflow-x-auto pb-1">
              {batches.map(batch => (
                <button
                  key={batch.id}
                  onClick={() => setSelectedBatchId(String(batch.id))}
                  className={`px-5 py-2 rounded-full font-bold text-sm whitespace-nowrap transition-all ${
                    String(selectedBatchId) === String(batch.id)
                      ? 'bg-gray-800 text-white'
                      : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  {batch.name}
                  {batch.status === 'deactivated' && (
                    <span className="ml-1.5 text-[10px] opacity-80">🚫</span>
                  )}
                  {batch.status === 'completed' || (batch.end_date && new Date(batch.end_date) < new Date()) || (parseFloat(batch.total_units) > 0 && parseFloat(batch.used_units) >= parseFloat(batch.total_units)) ? (
                    <span className="ml-1.5 text-[10px] opacity-80">🎓</span>
                  ) : batch.access_status === 'locked' && !batch.is_demo_batch && !batch.name?.toLowerCase().includes('demo') && batch.status !== 'deactivated' && !(parseFloat(batch.total_units) > 0 && parseFloat(batch.used_units) >= parseFloat(batch.total_units)) ? (
                    <span className="ml-1.5 text-[10px] opacity-80">⏸</span>
                  ) : null}
                </button>
              ))}
            </div>

            {/* Restricted batch — show restriction message */}
            {selectedBatch?.status === 'deactivated' ? (
              <div className="p-8 bg-red-50 border border-red-200 rounded-2xl text-center max-w-md mx-auto">
                <div className="text-4xl mb-3">🚫</div>
                <h3 className="text-lg font-bold text-red-800 mb-2">Access Restricted</h3>
                <p className="text-sm text-red-700 mb-4">
                  You are restricted from <strong>{selectedBatch.name}</strong>, or Contact Us for Help.
                </p>
                <button
                  onClick={() => window.open('https://wa.me/917650907755?text=' + encodeURIComponent(`Hi, I need help with restricted access to materials in batch: ${selectedBatch.name}`), '_blank')}
                  className="px-6 py-2.5 bg-red-500 text-white font-bold rounded-lg hover:bg-red-600 transition-colors"
                >
                  Contact Us for Help
                </button>
              </div>
            ) : isLocked ? (
              <div className="p-8 bg-amber-50 border border-amber-200 rounded-2xl text-center max-w-md mx-auto">
                <div className="text-4xl mb-3">⏸</div>
                <h3 className="text-lg font-bold text-amber-800 mb-2">Batch On Hold</h3>
                <p className="text-sm text-amber-700 mb-4">
                  Study materials are unavailable while your batch is on hold. Please contact admin to replenish credits.
                </p>
                <button
                  onClick={() => window.open('https://wa.me/917650907755?text=' + encodeURIComponent(`Hi, I need help with my batch on hold: ${selectedBatch.name}. I want to unlock study materials.`), '_blank')}
                  className="px-6 py-2.5 bg-amber-500 text-white font-bold rounded-lg hover:bg-amber-600 transition-colors"
                >
                  Contact Admin to Unlock
                </button>
              </div>
            ) : loadingMaterials ? (
              <LoadingSpinner />
            ) : materials.length === 0 ? (
              <Card className="p-12 text-center">
                <div className="text-4xl mb-4">📂</div>
                <h3 className="text-xl font-bold mb-2">No materials yet</h3>
                <p className="text-on-surface-variant">
                  {selectedBatch
                    ? `No study materials have been shared for ${selectedBatch.name} yet.`
                    : 'No study materials available for this batch.'}
                </p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {materials.map(material => (
                  <MaterialCard key={material.id} material={material} onDelete={null} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
