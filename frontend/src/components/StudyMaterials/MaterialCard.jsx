import React from 'react';
import Button from '../Button';

const MaterialCard = ({ material, onDelete }) => {
  const getCategoryIcon = (type) => {
    const icons = {
      pdf: '📄', ppt: '📊', pptx: '📊', doc: '📝', docx: '📝',
      video: '🎥', audio: '🎵', image: '🖼️', link: '🔗',
      spreadsheet: '📈', zip: '📦',
      notes: '📝', exercises: '✏️', reading: '📖', other: '📎'
    };
    return icons[type] || '📄';
  };

  const handleDownload = () => {
    if (material.external_url) {
      window.open(material.external_url, '_blank');
    } else if (material.file_url) {
      const base = (import.meta.env.VITE_API_URL || 'https://web.queenaxe.com/api').replace(/\/api\/?$/, '');
      const fullUrl = `${base}${material.file_url}`;
      if (typeof window !== 'undefined' && window.AndroidBridge?.downloadFile) {
        window.AndroidBridge.downloadFile(fullUrl, material.file_name || null);
      } else {
        window.open(fullUrl, '_blank');
      }
    }
  };

  const typeLabel = material.type || material.category || 'file';

  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow p-4 flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-start gap-3 min-w-0">
        <span className="text-3xl shrink-0">{getCategoryIcon(typeLabel)}</span>
        <div className="flex-1 min-w-0">
          <h4 className="font-bold text-base text-gray-900 truncate">{material.title}</h4>
          {material.description && (
            <p className="text-sm text-gray-500 mt-0.5 line-clamp-2">{material.description}</p>
          )}
        </div>
      </div>

      {/* Meta */}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-400">
        <span className="capitalize font-medium text-gray-600">{typeLabel}</span>
        <span>•</span>
        <span>{new Date(material.created_at).toLocaleDateString()}</span>
        {(material.author_name || material.uploaded_by_name) && (
          <>
            <span>•</span>
            <span className="truncate max-w-[120px]">
              By {material.author_name || material.uploaded_by_name}
            </span>
          </>
        )}
        {material.batch_name && (
          <span className="w-full font-semibold text-blue-600 truncate">
            {material.batch_name}
          </span>
        )}
      </div>

      {/* Actions */}
      <div className="flex gap-2 mt-auto">
        <Button onClick={handleDownload} size="sm" className="flex-1">
          {material.external_url ? 'Open Link' : 'View / Download'}
        </Button>
        {onDelete && (
          <Button onClick={() => onDelete(material.id)} variant="danger" size="sm">
            Delete
          </Button>
        )}
      </div>
    </div>
  );
};

export default MaterialCard;
