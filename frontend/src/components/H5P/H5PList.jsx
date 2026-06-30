import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import LoadingSpinner from '../LoadingSpinner';
import Button from '../Button';
import toast from 'react-hot-toast';

const H5PList = ({ courseId, onSelect, canDelete = false }) => {
  const [contents, setContents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadContents();
  }, [courseId]);

  const loadContents = async () => {
    if (!courseId) {
      setLoading(false);
      return;
    }
    try {
      const response = await api.get(`/h5p/course/${courseId}`);
      setContents(response.data.h5pContent || []);
    } catch (error) {
      console.error('Failed to load H5P contents:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (contentId) => {
    if (!window.confirm('Are you sure you want to delete this H5P content?')) return;
    try {
      await api.delete(`/h5p/${contentId}`);
      toast.success('H5P content deleted');
      setContents(contents.filter(c => c.id !== contentId));
    } catch (error) {
      toast.error('Failed to delete H5P content');
    }
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="h5p-list space-y-4">
      {contents.length === 0 ? (
        <p className="text-gray-500 text-center py-8">No H5P content available</p>
      ) : (
        contents.map(content => (
          <div
            key={content.id}
            className="bg-white rounded-lg shadow-md p-4 hover:shadow-lg transition-shadow"
          >
            <div className="flex justify-between items-start">
              <div className="flex-1">
                <h4 className="text-lg font-semibold text-gray-900">{content.title}</h4>
                {content.description && (
                  <p className="text-gray-600 text-sm mt-1">{content.description}</p>
                )}
                <p className="text-gray-400 text-xs mt-2">
                  Uploaded: {new Date(content.created_at).toLocaleDateString()}
                </p>
              </div>
              <div className="flex gap-2 ml-4">
                <Button
                  onClick={() => onSelect(content.id)}
                  size="sm"
                >
                  View
                </Button>
                {canDelete && (
                  <Button
                    onClick={() => handleDelete(content.id)}
                    variant="danger"
                    size="sm"
                  >
                    Delete
                  </Button>
                )}
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );
};

export default H5PList;
