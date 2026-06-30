import React, { useState, useEffect } from 'react';
import axios from 'axios';

const LanguageFilter = ({ onFilterChange }) => {
  const [languages, setLanguages] = useState([]);
  const [selectedLanguages, setSelectedLanguages] = useState([]);
  const [selectedLevels, setSelectedLevels] = useState([]);
  
  const cefrLevels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

  useEffect(() => {
    loadLanguages();
  }, []);

  useEffect(() => {
    onFilterChange({
      languages: selectedLanguages,
      levels: selectedLevels
    });
  }, [selectedLanguages, selectedLevels]);

  const loadLanguages = async () => {
    try {
      const response = await axios.get('/api/languages');
      setLanguages(response.data);
    } catch (error) {
      console.error('Failed to load languages:', error);
    }
  };

  const toggleLanguage = (languageName) => {
    setSelectedLanguages(prev =>
      prev.includes(languageName)
        ? prev.filter(name => name !== languageName)
        : [...prev, languageName]
    );
  };

  const toggleLevel = (level) => {
    setSelectedLevels(prev =>
      prev.includes(level)
        ? prev.filter(l => l !== level)
        : [...prev, level]
    );
  };

  const clearFilters = () => {
    setSelectedLanguages([]);
    setSelectedLevels([]);
  };

  return (
    <div className="language-filter bg-white rounded-lg shadow-md p-6">
      <div className="filter-section mb-6">
        <h4 className="text-lg font-semibold mb-3">Languages</h4>
        <div className="filter-options space-y-2">
          {languages.map(lang => (
            <label key={lang.id} className="flex items-center cursor-pointer hover:bg-gray-50 p-2 rounded">
              <input
                type="checkbox"
                checked={selectedLanguages.includes(lang.name)}
                onChange={() => toggleLanguage(lang.name)}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              <span className="ml-2 text-gray-700">{lang.name}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="filter-section mb-6">
        <h4 className="text-lg font-semibold mb-3">CEFR Levels</h4>
        <div className="filter-options grid grid-cols-3 gap-2">
          {cefrLevels.map(level => (
            <label
              key={level}
              className={`flex items-center justify-center cursor-pointer p-3 rounded-lg border-2 transition-all ${
                selectedLevels.includes(level)
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-gray-200 hover:border-gray-300'
              }`}
            >
              <input
                type="checkbox"
                checked={selectedLevels.includes(level)}
                onChange={() => toggleLevel(level)}
                className="sr-only"
              />
              <span className="font-semibold">{level}</span>
            </label>
          ))}
        </div>
      </div>

      {(selectedLanguages.length > 0 || selectedLevels.length > 0) && (
        <button
          onClick={clearFilters}
          className="w-full py-2 px-4 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors font-medium"
        >
          Clear All Filters
        </button>
      )}
    </div>
  );
};

export default LanguageFilter;
