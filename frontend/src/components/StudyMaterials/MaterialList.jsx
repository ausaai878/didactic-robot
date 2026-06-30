import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import MaterialCard from './MaterialCard';
import LoadingSpinner from '../LoadingSpinner';
import toast from 'react-hot-toast';

const MaterialList = ({ batchId, userRole }) => {
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    loadMaterials();
  }, [batchId, filter]);

  const loadMaterials = async () => {
    try {
      const response = await api.get(`/study-materials/batch/${batchId}`, {
        params: { type: filter !== 'all' ? filter : undefined }
      });
      setMaterials(response.data.materials || []);
    } catch (error) {
      console.error('Failed to load materials:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (materialId) => {
    if (!window.confirm('Delete this material?')) return;
    try {
      await api.delete(`/study-materials/${materialId}`);
      toast.success('Material deleted');
      setMaterials(materials.filter(m => m.id !== materialId));
    } catch (error) {
      toast.error('Failed to delete material');
    }
  };

  const categories = [
    { value: 'all', label: 'All' },
    { value: 'notes', label: 'Notes' },
    { value: 'exercises', label: 'Exercises' },
    { value: 'reading', label: 'Reading' },
    { value: 'audio', label: 'Audio' },
    { value: 'video', label: 'Video' },
    { value: 'other', label: 'Other' }
  ];

  if (loading) return <LoadingSpinner />;

  return (
    <div className="material-list">
      <div className="filter-bar flex gap-2 mb-6 overflow-x-auto pb-2">
        {categories.map(cat => (
          <button
            key={cat.value}
            className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition-colors ${
              filter === cat.value
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
            onClick={() => setFilter(cat.value)}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="materials-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {materials.length === 0 ? (
          <p className="col-span-full text-gray-500 text-center py-8">
            No materials available
          </p>
        ) : (
          materials.map(material => (
            <MaterialCard
              key={material.id}
              material={material}
              onDelete={userRole === 'teacher' ? handleDelete : null}
            />
          ))
        )}
      </div>
    </div>
  );
};

export default MaterialList;
