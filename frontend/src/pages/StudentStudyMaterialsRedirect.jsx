/**
 * StudentStudyMaterialsRedirect
 *
 * Sidebar links to /dashboard/study-materials.
 * This page fetches the student's first enrolled batch and redirects
 * to /dashboard/batches/:batchId/materials.
 * If no batch is found, shows a friendly empty state.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import api from '../services/api';
import { useAuthStore } from '../stores/authStore';

export default function StudentStudyMaterialsRedirect() {
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    api.get(`/batches/student/${user.id}/batches`)
      .then(res => {
        const batches = res.data.batches || [];
        if (batches.length > 0) {
          // Navigate to the first batch's materials page
          navigate(`/dashboard/batches/${batches[0].id}/materials`, { replace: true });
        } else {
          setNotFound(true);
        }
      })
      .catch(() => setNotFound(true));
  }, [user?.id]); // eslint-disable-line

  if (notFound) {
    return (
      <DashboardLayout>
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
          <Card className="p-12 text-center mt-8">
            <div className="text-4xl mb-3">📚</div>
            <h3 className="text-xl font-bold mb-2">No Batches Yet</h3>
            <p className="text-on-surface-variant mb-5">
              Study materials are available once you're enrolled in a batch.
            </p>
            <Button onClick={() => navigate('/dashboard/courses')}>Browse Courses</Button>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  // Show a brief loading state while redirecting
  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 flex items-center justify-center min-h-[40vh]">
        <p className="text-on-surface-variant text-sm">Loading study materials…</p>
      </div>
    </DashboardLayout>
  );
}
