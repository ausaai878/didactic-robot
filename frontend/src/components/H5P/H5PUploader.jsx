import React, { useState } from 'react';
import api from '../../services/api';
import Button from '../Button';
import toast from 'react-hot-toast';

const H5PUploader = ({ courseId, onUploadComplete }) => {
  const [form, setForm] = useState({
    title: '',
    description: '',
    content_json: '',
    is_quiz: false,
    is_lesson: true,
  });
  const [uploading, setUploading] = useState(false);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setForm(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error('Title is required');
      return;
    }
    setUploading(true);
    try {
      const response = await api.post('/h5p/', {
        course_id: courseId,
        title: form.title,
        description: form.description,
        content_json: form.content_json || '{}',
        is_quiz: form.is_quiz,
        is_lesson: form.is_lesson,
      });
      toast.success('H5P content created successfully!');
      setForm({ title: '', description: '', content_json: '', is_quiz: false, is_lesson: true });
      onUploadComplete && onUploadComplete(response.data);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to create content');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="h5p-uploader bg-white rounded-lg shadow-md p-6">
      <h3 className="text-xl font-bold mb-4">Add H5P Interactive Content</h3>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Title *</label>
          <input
            type="text" name="title" value={form.title} onChange={handleChange} required
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="e.g. Vocabulary Quiz - Unit 1"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
          <textarea
            name="description" value={form.description} onChange={handleChange} rows={3}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="Brief description of this activity"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Content JSON (optional)</label>
          <textarea
            name="content_json" value={form.content_json} onChange={handleChange} rows={4}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder='{"params": {}, "library": "H5P.MultiChoice 1.16"}'
          />
        </div>
        <div className="flex gap-6">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="is_quiz" checked={form.is_quiz} onChange={handleChange} />
            Is Quiz
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="is_lesson" checked={form.is_lesson} onChange={handleChange} />
            Is Lesson
          </label>
        </div>
        <Button type="submit" disabled={uploading} className="w-full">
          {uploading ? 'Creating...' : 'Create H5P Content'}
        </Button>
      </form>
    </div>
  );
};

export default H5PUploader;
