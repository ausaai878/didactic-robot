import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import DashboardLayout from '../layouts/DashboardLayout';
import Card from '../components/Card';
import Button from '../components/Button';
import Badge from '../components/Badge';
import api from '../services/api';

export default function AdminCoursesPage() {
  const [languages, setLanguages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandedLang, setExpandedLang] = useState(null);

  // Modals
  const [showLangModal, setShowLangModal] = useState(false);
  const [showLevelModal, setShowLevelModal] = useState(false);
  const [editingLang, setEditingLang] = useState(null);
  const [editingLevel, setEditingLevel] = useState(null);
  const [selectedLangId, setSelectedLangId] = useState(null);

  const [langForm, setLangForm] = useState({ name: '', icon: '🌍', description: '' });
  const [levelForm, setLevelForm] = useState({ 
    level: '', 
    description: '', 
    available_classes: 'Group', 
    duration: '40 hours', 
    applicable_for: 'Children to Adults', 
    modules: 'Speaking, Listening, Reading, Writing', 
    sort_order: 99 
  });

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchData(); }, []);

  const fetchData = async () => {
    try {
      // ?all=true returns all languages including drafts — admin needs to see them all
      const langRes = await api.get('/languages?all=true');
      setLanguages(langRes.data.languages || []);
    } catch (e) {
      toast.error('Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  // ── Language CRUD ──────────────────────────────────────────────────────────
  const handleSaveLang = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    
    try {
      if (editingLang) {
        await api.put(`/languages/${editingLang.id}`, langForm);
        toast.success('Language updated');
      } else {
        await api.post('/languages', langForm);
        toast.success('Language created');
      }
      
      // Close modal and reset form AFTER successful save
      setShowLangModal(false);
      setEditingLang(null);
      setLangForm({ name: '', icon: '🌍', description: '' });
      
      // Refresh data
      await fetchData();
    } catch (e) {
      console.error('Save language error:', e);
      toast.error(e.response?.data?.error || 'Failed to save language');
      // Don't close modal on error so user can fix and retry
    }
  };

  const handleTogglePublish = async (lang) => {
    try {
      await api.put(`/languages/${lang.id}`, { ...lang, is_published: !lang.is_published });
      toast.success(lang.is_published ? 'Language hidden' : 'Language published');
      fetchData();
    } catch (e) {
      toast.error('Failed to update');
    }
  };

  const handleDeleteLang = async (id) => {
    if (!confirm('Delete this language and all its levels?')) return;
    try {
      await api.delete(`/languages/${id}`);
      toast.success('Language deleted');
      fetchData();
    } catch (e) {
      toast.error(e.response?.data?.error || 'Failed to delete');
    }
  };

  const openEditLang = (lang) => {
    setEditingLang(lang);
    setLangForm({ name: lang.name, icon: lang.icon, description: lang.description || '' });
    setShowLangModal(true);
  };

  // ── Level CRUD ─────────────────────────────────────────────────────────────
  const handleSaveLevel = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    
    try {
      if (editingLevel) {
        await api.put(`/languages/${selectedLangId}/levels/${editingLevel.id}`, levelForm);
        toast.success('Level updated');
      } else {
        await api.post(`/languages/${selectedLangId}/levels`, levelForm);
        toast.success('Level added');
      }
      
      // Close modal and reset form AFTER successful save
      setShowLevelModal(false);
      setEditingLevel(null);
      setLevelForm({ 
        level: '', 
        description: '', 
        available_classes: 'Group', 
        duration: '40 hours', 
        applicable_for: 'Children to Adults', 
        modules: 'Speaking, Listening, Reading, Writing', 
        sort_order: 99 
      });
      
      // Refresh data
      await fetchData();
    } catch (e) {
      console.error('Save level error:', e);
      toast.error(e.response?.data?.error || 'Failed to save level');
      // Don't close modal on error so user can fix and retry
    }
  };

  const handleDeleteLevel = async (langId, levelId) => {
    if (!confirm('Delete this level?')) return;
    try {
      await api.delete(`/languages/${langId}/levels/${levelId}`);
      toast.success('Level deleted');
      fetchData();
    } catch (e) {
      toast.error(e.response?.data?.error || 'Failed to delete level');
    }
  };

  const openAddLevel = (langId) => {
    setSelectedLangId(langId);
    setEditingLevel(null);
    setLevelForm({ 
      level: '', 
      description: '', 
      available_classes: 'Group', 
      duration: '40 hours', 
      applicable_for: 'Children to Adults', 
      modules: 'Speaking, Listening, Reading, Writing', 
      sort_order: 99 
    });
    setShowLevelModal(true);
  };

  const openEditLevel = (langId, lv) => {
    setSelectedLangId(langId);
    setEditingLevel(lv);
    setLevelForm({ 
      level: lv.level, 
      description: lv.description || '', 
      available_classes: lv.available_classes || 'Group', 
      duration: lv.duration || '40 hours', 
      applicable_for: lv.applicable_for || 'Children to Adults', 
      modules: lv.modules || 'Speaking, Listening, Reading, Writing', 
      sort_order: lv.sort_order 
    });
    setShowLevelModal(true);
  };

  if (loading) return (
    <DashboardLayout>
      <div className="flex items-center justify-center h-64">
        <div className="text-center"><div className="text-4xl mb-2">📚</div><p className="text-on-surface-variant">Loading...</p></div>
      </div>
    </DashboardLayout>
  );

  const totalLevels = languages.reduce((s, l) => s + (l.levels?.length || 0), 0);
  const publishedLanguages = languages.filter(l => l.is_published).length;
  const totalBatches = languages.reduce((s, l) => s + (l.levels?.reduce((sl, lv) => sl + (lv.batch_count || 0), 0) || 0), 0);

  const stats = {
    languages: languages.length,
    totalLevels,
    published: publishedLanguages,
    totalBatches,
  };

  return (
    <DashboardLayout>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center mb-6 gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black mb-1">Course Management</h1>
            <p className="text-sm text-on-surface-variant">One language = one course. Add levels inside each language.</p>
          </div>
          <Button onClick={() => { setEditingLang(null); setLangForm({ name: '', icon: '🌍', description: '' }); setShowLangModal(true); }}>
            + Add Language
          </Button>
        </div>

        {/* Main Layout: Left = Languages, Right = System Overview + Quick Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-8">
          {/* Left Section - Languages */}
          <div className="lg:col-span-8 space-y-6">
            {/* Language Cards */}
            {languages.length === 0 ? (
              <Card className="p-12 text-center">
                <div className="text-4xl mb-3">📚</div>
                <h3 className="text-xl font-bold mb-2">No languages yet</h3>
                <p className="text-on-surface-variant mb-4">Add your first language to get started</p>
                <Button onClick={() => setShowLangModal(true)}>Add Language</Button>
              </Card>
            ) : (
              <div className="space-y-4">
                {languages.map(lang => {
                  const isExpanded = expandedLang === lang.id;
                  return (
                    <Card key={lang.id} className="overflow-hidden">
                      {/* Language Header */}
                      <div
                        className="flex items-center justify-between p-4 sm:p-5 cursor-pointer hover:bg-surface-container transition-all"
                        onClick={() => setExpandedLang(isExpanded ? null : lang.id)}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-3xl">{lang.icon}</span>
                          <div>
                          <div className="flex items-center gap-2">
                              <h3 className="font-black text-lg">{lang.name}</h3>
                              <Badge variant={lang.is_published ? 'primary' : 'default'} className="text-xs">
                                {lang.is_published ? 'Published' : 'Hidden'}
                              </Badge>
                            </div>
                            <p className="text-xs text-on-surface-variant">
                              {lang.levels?.length || 0} levels • {lang.description}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button onClick={(e) => { e.stopPropagation(); openEditLang(lang); }}
                            className="px-3 py-1 text-xs font-bold text-blue-600 hover:bg-blue-50 rounded-lg">Edit</button>
                          <button onClick={(e) => { e.stopPropagation(); handleTogglePublish(lang); }}
                            className={`px-3 py-1 text-xs font-bold rounded-lg ${lang.is_published ? 'text-amber-600 hover:bg-amber-50' : 'text-green-600 hover:bg-green-50'}`}>
                            {lang.is_published ? 'Set Draft' : 'Publish'}
                          </button>
                          <button onClick={(e) => { e.stopPropagation(); handleDeleteLang(lang.id); }}
                            className="px-3 py-1 text-xs font-bold text-red-600 hover:bg-red-50 rounded-lg">Delete</button>
                          <span className="text-on-surface-variant text-lg">{isExpanded ? '▲' : '▼'}</span>
                        </div>
                      </div>

                      {/* Expanded: Levels */}
                      {isExpanded && (
                        <div className="border-t border-outline-variant p-4 sm:p-5 bg-surface-container/30">
                          {/* Levels */}
                          <div className="mb-0">
                            <div className="flex justify-between items-center mb-3">
                              <h4 className="font-bold text-sm">Levels</h4>
                              <button onClick={() => openAddLevel(lang.id)}
                                className="text-xs font-bold text-primary hover:underline">+ Add Level</button>
                            </div>
                            {(!lang.levels || lang.levels.length === 0) ? (
                              <p className="text-xs text-on-surface-variant py-2">No levels yet. Add levels to create batches.</p>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                                {lang.levels.map(lv => (
                                  <div key={lv.id} className="bg-white border border-outline-variant rounded-xl p-4 text-center relative group min-w-0">
                                    <div className="font-black text-lg text-primary break-words leading-tight mb-1">{lv.level}</div>
                                    <div className="text-xs text-on-surface-variant break-words">{lv.duration}</div>
                                    <div className="text-[10px] text-on-surface-variant break-words">{lv.available_classes}</div>
                                    <div className="text-[10px] mt-2">

                                      <span className={`px-1.5 py-0.5 rounded-full ${lv.batch_count > 0 ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                                        {lv.batch_count || 0} batches
                                      </span>
                                    </div>
                                    <div className="absolute top-1 right-1 hidden group-hover:flex gap-1">
                                      <button onClick={() => openEditLevel(lang.id, lv)}
                                        className="w-5 h-5 bg-blue-100 text-blue-600 rounded text-[10px] flex items-center justify-center">✏️</button>
                                      <button onClick={() => handleDeleteLevel(lang.id, lv.id)}
                                        className="w-5 h-5 bg-red-100 text-red-600 rounded text-[10px] flex items-center justify-center">✕</button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Section - System Overview + Quick Actions */}
          <div className="lg:col-span-4 space-y-6">
            {/* System Overview - Tabular */}
            <Card className="p-6">
              <h3 className="text-lg font-bold mb-4">Course Overview</h3>
              <div className="space-y-0">
                {[
                  { label: 'Languages', value: stats.languages },
                  { label: 'Total Levels', value: stats.totalLevels },
                  { label: 'Published', value: stats.published },
                  { label: 'Total Batches', value: stats.totalBatches },
                ].map((row, idx) => (
                  <div key={idx} className={`flex justify-between items-center py-3 ${idx > 0 ? 'border-t border-gray-100' : ''}`}>
                    <span className="text-sm text-on-surface-variant">{row.label}</span>
                    <span className="text-sm font-bold">{row.value}</span>
                  </div>
                ))}
              </div>
            </Card>

            {/* Quick Actions */}
            <Card className="p-6">
              <h3 className="text-lg font-bold mb-4">Quick Actions</h3>
              <div className="space-y-2">
                <Button className="w-full" size="sm" onClick={() => { setEditingLang(null); setLangForm({ name: '', icon: '🌍', description: '' }); setShowLangModal(true); }}>
                  Add Language
                </Button>
                <Button className="w-full" size="sm" variant="secondary" onClick={() => window.location.href = '/admin/batches'}>
                  Manage Batches
                </Button>
              </div>
            </Card>
          </div>
        </div>

        {/* Language Modal */}
        {showLangModal && (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                setShowLangModal(false);
              }
            }}
          >
            <Card className="max-w-md w-full p-6 bg-white" onClick={e => e.stopPropagation()}>
              <h2 className="text-xl font-black mb-4">{editingLang ? 'Edit Language' : 'Add Language'}</h2>
              <form onSubmit={handleSaveLang} className="space-y-3">
                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">Icon</label>
                    <input value={langForm.icon} onChange={e => setLangForm({ ...langForm, icon: e.target.value })}
                      className="w-full px-3 py-2 text-center text-2xl rounded-lg border border-outline-variant" maxLength={4} />
                  </div>
                  <div className="col-span-3">
                    <label className="block text-xs font-bold mb-1">Language Name *</label>
                    <input required value={langForm.name} onChange={e => setLangForm({ ...langForm, name: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-outline-variant" placeholder="e.g. Spanish" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Description</label>
                  <input value={langForm.description} onChange={e => setLangForm({ ...langForm, description: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant" placeholder="Short description" />
                </div>
                <div className="flex gap-3 pt-2">
                  <Button type="submit" className="flex-1">{editingLang ? 'Update' : 'Create'}</Button>
                  <Button type="button" variant="secondary" className="flex-1" onClick={(e) => { e.preventDefault(); setShowLangModal(false); }}>Cancel</Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Level Modal */}
        {showLevelModal && (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                setShowLevelModal(false);
              }
            }}
          >
            <Card className="max-w-md w-full p-6 bg-white max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <h2 className="text-xl font-black mb-4">{editingLevel ? 'Edit Level' : 'Add Level'}</h2>
              <form onSubmit={handleSaveLevel} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Level Code *</label>
                  <input required value={levelForm.level} onChange={e => setLevelForm({ ...levelForm, level: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant" placeholder="e.g. A1, B2, N5, HSK3" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Description (Learning Outcome Summary)</label>
                  <textarea value={levelForm.description} onChange={e => setLevelForm({ ...levelForm, description: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant" placeholder="Brief description of what students will learn" rows="2" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Available Classes</label>
                  <select value={levelForm.available_classes} onChange={e => setLevelForm({ ...levelForm, available_classes: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant">
                    <option value="Group">Group</option>
                    <option value="One-on-One">One-on-One</option>
                    <option value="Special">Special</option>
                    <option value="Group, One-on-One">Group, One-on-One</option>
                    <option value="Group, Special">Group, Special</option>
                    <option value="One-on-One, Special">One-on-One, Special</option>
                    <option value="Group, One-on-One, Special">Group, One-on-One, Special</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Duration</label>
                  <input value={levelForm.duration} onChange={e => setLevelForm({ ...levelForm, duration: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant" placeholder="e.g. 40 hours" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Applicable For</label>
                  <input value={levelForm.applicable_for} onChange={e => setLevelForm({ ...levelForm, applicable_for: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant" placeholder="e.g. Children to Adults" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Modules</label>
                  <input value={levelForm.modules} onChange={e => setLevelForm({ ...levelForm, modules: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant" placeholder="e.g. Speaking, Listening, Reading, Writing" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Sort Order (lower = first)</label>
                  <input type="number" value={levelForm.sort_order} onChange={e => setLevelForm({ ...levelForm, sort_order: parseInt(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant" />
                </div>
                <div className="flex gap-3 pt-2">
                  <Button type="submit" className="flex-1">{editingLevel ? 'Update' : 'Add Level'}</Button>
                  <Button type="button" variant="secondary" className="flex-1" onClick={(e) => { e.preventDefault(); setShowLevelModal(false); }}>Cancel</Button>
                </div>
              </form>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
