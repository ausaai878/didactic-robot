import React, { useState } from 'react';
import api from '../../services/api';
import Button from '../Button';
import Input from '../Input';
import toast from 'react-hot-toast';

const MaterialUploader = ({ batchId, onUploadComplete }) => {
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    category: 'notes',
    file: null,
    driveLink: ''
  });
  const [uploading, setUploading] = useState(false);
  const [uploadType, setUploadType] = useState('file');

  const categories = [
    { value: 'notes', label: 'Class Notes' },
    { value: 'exercises', label: 'Exercises' },
    { value: 'reading', label: 'Reading Material' },
    { value: 'audio', label: 'Audio Files' },
    { value: 'video', label: 'Video Links' },
    { value: 'other', label: 'Other' }
  ];

  const handleInputChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const handleFileChange = (e) => {
    setFormData({
      ...formData,
      file: e.target.files[0]
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setUploading(true);

    try {
      const data = new FormData();
      data.append('title', formData.title);
      data.append('description', formData.description);
      data.append('type', formData.category);
      data.append('batch_id', batchId);

      if (uploadType === 'file' && formData.file) {
        data.append('file', formData.file);
      } else if (uploadType === 'drive' && formData.driveLink) {
        data.append('external_url', formData.driveLink);
      }

      const response = await api.post('/study-materials', data, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      toast.success('Material uploaded successfully!');
      setUploading(false);
      setFormData({
        title: '',
        description: '',
        category: 'notes',
        file: null,
        driveLink: ''
      });
      onUploadComplete && onUploadComplete(response.data);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Upload failed');
      setUploading(false);
    }
  };

  return (
    <div className="material-uploader bg-white rounded-lg shadow-md p-6">
      <h3 className="text-xl font-bold mb-4">Upload Study Material</h3>
      
      <div className="upload-type-selector flex gap-2 mb-4">
        <button
          className={`flex-1 py-2 px-4 rounded-lg font-medium transition-colors ${
            uploadType === 'file'
              ? 'bg-blue-600 text-white'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
          onClick={() => setUploadType('file')}
        >
          Upload File
        </button>
        <button
          className={`flex-1 py-2 px-4 rounded-lg font-medium transition-colors ${
            uploadType === 'drive'
              ? 'bg-blue-600 text-white'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
          onClick={() => setUploadType('drive')}
        >
          Google Drive Link
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          type="text"
          name="title"
          placeholder="Material Title"
          value={formData.title}
          onChange={handleInputChange}
          required
        />

        <textarea
          name="description"
          placeholder="Description (optional)"
          value={formData.description}
          onChange={handleInputChange}
          rows="3"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        />

        <select
          name="category"
          value={formData.category}
          onChange={handleInputChange}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          {categories.map(cat => (
            <option key={cat.value} value={cat.value}>
              {cat.label}
            </option>
          ))}
        </select>

        {uploadType === 'file' ? (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Select File
            </label>
            <input
              type="file"
              onChange={handleFileChange}
              accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.zip,.mp3,.mp4"
              required
              className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
            />
            {formData.file && (
              <p className="text-sm font-bold text-primary mt-1">Selected: {formData.file.name}</p>
            )}
          </div>
        ) : (
          <Input
            type="url"
            name="driveLink"
            placeholder="Google Drive Link"
            value={formData.driveLink}
            onChange={handleInputChange}
            required
          />
        )}

        <Button type="submit" disabled={uploading} className="w-full">
          {uploading ? 'Uploading...' : 'Upload Material'}
        </Button>
      </form>
    </div>
  );
};

export default MaterialUploader;
