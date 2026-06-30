import { useState } from 'react';
import Button from './Button';
import Card from './Card';

/**
 * DemoRequestModal
 *
 * Props:
 *  onClose          — close handler
 *  prefillLanguage  — language name to pre-fill (e.g. "Korean")
 *  prefillLevel     — level name to pre-fill (e.g. "TOPIK 1")
 *  batchId          — when provided, language/level are locked to this batch
 *
 * Behaviour:
 *  - If batchId is provided → language and level are LOCKED (read-only display).
 *    The user cannot change them. batch_id is sent in the API payload.
 *  - If batchId is NOT provided → free-text language field (fallback / landing page mode).
 */
export default function DemoRequestModal({
  onClose,
  prefillLanguage = '',
  prefillLevel = '',
  batchId = null,
}) {
  const isLocked = !!batchId; // language + level are locked when a batch is selected

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    language: prefillLanguage,
    current_level: '',
    preferred_timing: '',
    message: '',
  });
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setLoading(true);

    try {
      const payload = {
        ...formData,
        // Always send the locked language (from prop), not whatever the user typed
        language: prefillLanguage || formData.language,
        // Include batch_id when available so backend can derive language/level from DB
        ...(batchId ? { batch_id: batchId } : {}),
      };

      const response = await fetch(`${import.meta.env.VITE_API_URL}/demo-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to submit demo request');
      setSuccess(true);
    } catch (error) {
      alert(error.message || 'Failed to submit demo request. Please try again.');
    } finally {
      setLoading(false);
      setSubmitting(false);
    }
  };

  // Title changes when a specific batch is selected
  const modalTitle = isLocked && prefillLanguage
    ? `Request Demo — ${prefillLanguage}${prefillLevel ? ` (${prefillLevel})` : ''}`
    : 'Book a Free Demo';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/50"
      onClick={onClose}
    >
      <Card
        className="max-w-2xl w-full p-6 sm:p-8 max-h-[90vh] overflow-y-auto bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {!success ? (
          <>
            <div className="flex justify-between items-start mb-6">
              <div>
                <h2 className="text-2xl sm:text-3xl font-black text-primary mb-2">{modalTitle}</h2>
                <p className="text-sm text-gray-600">Experience our live classes with a 48-hour demo account</p>
              </div>
              <button
                onClick={onClose}
                className="text-2xl hover:bg-gray-100 rounded-full w-10 h-10 flex items-center justify-center"
              >×</button>
            </div>

            {/* Locked batch context — show language/level as read-only */}
            {isLocked && (prefillLanguage || prefillLevel) && (
              <div className="mb-5 p-4 bg-blue-50 border border-blue-200 rounded-xl">
                <p className="text-xs font-bold text-blue-700 uppercase tracking-widest mb-2">
                  Selected Course
                </p>
                <div className="flex flex-wrap gap-4">
                  {prefillLanguage && (
                    <div>
                      <p className="text-[11px] text-blue-600 font-medium mb-0.5">Language</p>
                      <p className="text-sm font-black text-blue-900">{prefillLanguage}</p>
                    </div>
                  )}
                  {prefillLevel && (
                    <div>
                      <p className="text-[11px] text-blue-600 font-medium mb-0.5">Level</p>
                      <p className="text-sm font-black text-blue-900">{prefillLevel}</p>
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-blue-500 mt-2">
                  🔒 Language and level are fixed for this demo request.
                </p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-bold mb-2">
                    Full Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    name="fullName"
                    value={formData.fullName}
                    onChange={handleInputChange}
                    placeholder="John Doe"
                    required
                    className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">
                    Email <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    name="email"
                    value={formData.email}
                    onChange={handleInputChange}
                    placeholder="your@email.com"
                    required
                    className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold mb-2">
                  Phone Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  onChange={handleInputChange}
                  placeholder="+91 9876543210"
                  required
                  className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              {/* Language field — editable only in free mode (no batch context) */}
              {!isLocked && (
                <div>
                  <label className="block text-sm font-bold mb-2">
                    Which Language Do You Want to Learn? <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    name="language"
                    value={formData.language}
                    onChange={handleInputChange}
                    required
                    placeholder="e.g., Spanish, French, Japanese, German..."
                    className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-bold mb-2">Current Language Level</label>
                <input
                  type="text"
                  name="current_level"
                  value={formData.current_level}
                  onChange={handleInputChange}
                  placeholder="e.g., Complete beginner, A1, Intermediate, B2..."
                  className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <p className="text-xs text-gray-500 mt-1">Your current proficiency level in this language</p>
              </div>

              <div>
                <label className="block text-sm font-bold mb-2">Preferred Class Timing</label>
                <textarea
                  name="preferred_timing"
                  value={formData.preferred_timing}
                  onChange={handleInputChange}
                  rows="2"
                  placeholder="e.g., Weekday evenings 7-9 PM IST, or Saturday mornings 10 AM-12 PM..."
                  className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <p className="text-xs text-gray-500 mt-1">Describe your preferred schedule in your own words</p>
              </div>

              <div>
                <label className="block text-sm font-bold mb-2">Purpose of Learning (Optional)</label>
                <textarea
                  name="message"
                  value={formData.message}
                  onChange={handleInputChange}
                  rows="3"
                  placeholder="e.g., Travel, career growth, academic requirement, personal interest..."
                  className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className="bg-blue-50 p-4 rounded-lg border border-blue-200">
                <p className="text-sm text-blue-900 font-bold mb-2">📝 What happens next?</p>
                <ul className="text-xs text-blue-800 space-y-1 list-disc list-inside">
                  <li>Our team will review your request within 24 hours</li>
                  <li>We'll assign you to the right course and level</li>
                  <li>You'll receive demo account credentials via email</li>
                  <li>Demo access is valid for 48 hours from activation</li>
                </ul>
              </div>

              <div className="flex gap-3">
                <Button type="submit" className="flex-1" disabled={loading || submitting}>
                  {loading ? 'Submitting...' : 'Submit Demo Request'}
                </Button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-6 py-3 text-gray-600 hover:text-gray-800 font-medium"
                >
                  Cancel
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="text-center py-8">
            <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <span className="text-4xl">✓</span>
            </div>
            <h3 className="text-2xl font-bold mb-2 text-green-600">Request Submitted!</h3>
            <p className="text-gray-600 mb-6">
              Thank you for your interest! We'll review your demo request and send you the login credentials within 24 hours.
            </p>
            <p className="text-sm text-gray-500 mb-6">Please check your email (including spam folder) for updates.</p>
            <Button onClick={onClose} className="w-full sm:w-auto">Close</Button>
          </div>
        )}
      </Card>
    </div>
  );
}
