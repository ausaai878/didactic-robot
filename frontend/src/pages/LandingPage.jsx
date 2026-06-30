import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Button from '../components/Button';
import Badge from '../components/Badge';
import Card from '../components/Card';
import DemoRequestModal from '../components/DemoRequestModal';
import toast from 'react-hot-toast';

function LanguageModal({ language, onClose }) {
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [showDemoForm, setShowDemoForm] = useState(false);
  const [demoForm, setDemoForm] = useState({ 
    fullName: '', email: '', phone: '', language: '', 
    current_level: '', preferred_timing: '', message: '' 
  });
  const [demoSubmitting, setDemoSubmitting] = useState(false);
  const [demoDone, setDemoDone] = useState(false);

  if (!language) return null;

  const handleWhatsAppContact = (batch) => {
    const message = `Hi! I'm interested in enrolling for ${language.name} ${batch.level} batch (${batch.duration || '3 months'} duration).`;
    const whatsappUrl = `https://wa.me/918595623713?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank');
  };

  const handleScheduleDemo = (batch) => {
    setSelectedBatch(batch);
    setDemoForm(prev => ({ ...prev, language: language.name, current_level: batch.level }));
    setShowDemoForm(true);
  };

  const handleDemoSubmit = async (e) => {
    e.preventDefault();
    setDemoSubmitting(true);
    try {
      await fetch(`${import.meta.env.VITE_API_URL}/demo-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(demoForm),
      });
      setDemoDone(true);
    } catch {
      alert('Failed to submit. Please try again.');
    } finally {
      setDemoSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 backdrop-blur-sm bg-white/60"
      onClick={onClose}
    >
      <Card
        className="max-w-5xl w-full p-4 sm:p-6 md:p-8 max-h-[90vh] overflow-y-auto bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-start mb-4 sm:mb-6">
          <div className="flex items-center gap-2 sm:gap-3 md:gap-4">
            <span className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl">{language.icon}</span>
            <div>
              <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-primary">{language.name}</h2>
              <p className="text-on-surface-variant text-xs sm:text-sm md:text-base">{language.description}</p>
              <Badge variant="tertiary" className="mt-1 sm:mt-2 text-xs">
                {language.system} Standard
              </Badge>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-xl sm:text-2xl hover:bg-surface-container rounded-full w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center shrink-0"
          >
            ×
          </button>
        </div>

        {!showDemoForm ? (
          <>
            <div className="mb-4 sm:mb-6">
              <h3 className="text-lg sm:text-xl font-bold mb-2">All Levels</h3>
              <p className="text-xs sm:text-sm text-on-surface-variant">
                Choose your proficiency level. Build proficiency step-by-step, from basic understanding to confident, near-native expression.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2 sm:gap-3 md:gap-4">
              {(language.levels || []).map((lv, idx) => (
                <Card key={idx} className="p-2 sm:p-3 md:p-4 bg-surface-container hover:shadow-xl transition-all">
                  <div className="text-center">
                    <div className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl mb-1 sm:mb-2 md:mb-3">
                      {language.icon}
                    </div>
                    <h4 className="text-sm sm:text-base md:text-lg font-bold mb-1">{lv.level}</h4>
                    {lv.description && (
                      <p className="text-[10px] text-on-surface-variant mb-2 line-clamp-2">{lv.description}</p>
                    )}

                    <div className="mt-1 mb-2 space-y-1">
                      {lv.duration && (
                        <div className="flex items-center justify-center gap-1 text-[10px] text-on-surface-variant">
                          <span>⏱</span>
                          <span className="font-semibold">{lv.duration}</span>
                        </div>
                      )}
                      {lv.format && (
                        <div className="flex items-center justify-center gap-1 text-[10px] text-on-surface-variant">
                          <span>👥</span>
                          <span className="font-semibold">{lv.format}</span>
                        </div>
                      )}
                      {lv.applicable_for && (
                        <div className="flex items-center justify-center gap-1 text-[10px] text-on-surface-variant">
                          <span>🎯</span>
                          <span className="font-semibold line-clamp-1">{lv.applicable_for}</span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1 sm:space-y-2 mt-2 sm:mt-3">
                      <button
                        onClick={() => handleWhatsAppContact(lv)}
                        className="w-full bg-green-500 hover:bg-green-600 text-white font-bold py-1 sm:py-1.5 px-1 sm:px-2 rounded-lg transition-all flex items-center justify-center gap-1 text-xs"
                      >
                        <span>WhatsApp</span>
                      </button>
                      <button
                        onClick={() => handleScheduleDemo(lv)}
                        className="w-full bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold py-1 sm:py-1.5 px-1 sm:px-2 rounded-lg transition-all flex items-center justify-center gap-1 text-xs shadow-sm"
                      >
                        🎓 Get Demo
                      </button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </>
        ) : (
          <div className="max-w-lg mx-auto">
            {!demoDone ? (
              <>
                <h3 className="text-xl font-bold mb-2">Schedule a Free Demo</h3>
                <p className="text-sm text-gray-500 mb-4">{language.name} — {selectedBatch?.level}</p>
                <form onSubmit={handleDemoSubmit} className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">Full Name *</label>
                      <input required value={demoForm.fullName}
                        onChange={e => setDemoForm({ ...demoForm, fullName: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm" placeholder="Your name" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Phone *</label>
                      <input required value={demoForm.phone}
                        onChange={e => setDemoForm({ ...demoForm, phone: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm" placeholder="+91..." />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Email *</label>
                    <input required type="email" value={demoForm.email}
                      onChange={e => setDemoForm({ ...demoForm, email: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm" placeholder="you@email.com" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">Language</label>
                      <input value={demoForm.language} readOnly
                        className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-gray-50" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Level</label>
                      <input value={demoForm.current_level} readOnly
                        className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-gray-50" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Preferred Timing</label>
                    <input value={demoForm.preferred_timing}
                      onChange={e => setDemoForm({ ...demoForm, preferred_timing: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm" placeholder="e.g. Weekday evenings" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Purpose of Learning (Optional)</label>
                    <textarea rows={2} value={demoForm.message}
                      onChange={e => setDemoForm({ ...demoForm, message: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm resize-none" placeholder="e.g., Travel, career growth, personal interest..." />
                  </div>
                  <Button type="submit" className="w-full" disabled={demoSubmitting}>
                    {demoSubmitting ? 'Submitting...' : 'Request Free Demo'}
                  </Button>
                  <button type="button" onClick={() => setShowDemoForm(false)}
                    className="w-full py-2 text-sm text-gray-400 hover:text-gray-600">
                    ← Back to Batches
                  </button>
                </form>
              </>
            ) : (
              <div className="text-center py-8">
                <div className="text-5xl mb-4">🎉</div>
                <h3 className="text-2xl font-bold mb-2 text-green-600">Request Submitted!</h3>
                <p className="text-gray-500 mb-6">We'll contact you soon to schedule your free demo class for {language.name} {selectedBatch?.level}.</p>
                <Button className="w-full" onClick={onClose}>Close</Button>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

function HeroSection({ onBookDemo }) {
  return (
    <section className="bg-gradient-to-br from-blue-50 via-white to-purple-50 rounded-3xl p-4 sm:p-6 md:p-12 lg:p-20 relative overflow-hidden min-h-[500px] sm:min-h-[600px] md:min-h-[700px] flex flex-col md:flex-row items-center gap-6 md:gap-8 shadow-xl">
      {/* Decorative elements */}
      <div className="absolute top-10 right-20 w-12 h-12 bg-primary/10 rounded-full blur-xl opacity-60 hidden md:block animate-pulse"></div>
      <div className="absolute bottom-20 left-10 w-16 h-16 bg-purple-300/20 rounded-full blur-2xl opacity-40 hidden md:block animate-pulse" style={{ animationDelay: '1s' }}></div>
      <div className="absolute top-1/2 left-1/4 w-20 h-20 bg-blue-200/10 rounded-full blur-3xl opacity-30 hidden lg:block"></div>
      
      <div className="w-full md:w-1/2 z-10 text-center md:text-left px-2 sm:px-4">
        <div className="inline-block mb-4 sm:mb-6">
          <Badge className="text-xs sm:text-sm animate-bounce">🚀 India's Premier Language Platform</Badge>
        </div>
        <h1 className="font-headline font-black text-3xl sm:text-4xl md:text-5xl lg:text-6xl text-transparent bg-clip-text bg-gradient-to-r from-primary via-blue-600 to-purple-600 leading-tight tracking-tighter mb-4 sm:mb-6 md:mb-8">
          Upgrade Your Language Skills with Top-Rated Tutors
        </h1>
        <p className="text-on-surface-variant text-sm sm:text-base md:text-lg max-w-lg mx-auto md:mx-0 mb-6 sm:mb-8 md:mb-10 font-medium leading-relaxed">
          At <span className="font-bold text-primary">EduSuite OS</span>, we help you learn languages with confidence through live, expert-led classes. Whether you want to study abroad, advance your career, or travel the world, our top tutors across India guide you step by step—from beginner to advanced.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
          <Link to="/login">
            <Button size="lg" className="w-full sm:w-auto shadow-lg hover:shadow-xl transition-all hover:scale-105">
              Get Started Free
            </Button>
          </Link>
          <Button size="lg" variant="secondary" className="w-full sm:w-auto shadow-md hover:shadow-lg transition-all hover:scale-105" onClick={onBookDemo}>
            📅 Book a Free Demo
          </Button>
        </div>
        
        {/* Trust indicators */}
        <div className="mt-8 sm:mt-10 flex flex-wrap items-center justify-center md:justify-start gap-4 sm:gap-6 text-xs sm:text-sm text-gray-600">
          <div className="flex items-center gap-2">
            <span className="text-green-500 text-lg">✓</span>
            <span>ISO Certified</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-green-500 text-lg">✓</span>
            <span>1000+ Students</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-green-500 text-lg">✓</span>
            <span>Expert Tutors</span>
          </div>
        </div>
      </div>
      
      <div className="w-full md:w-1/2 relative mt-8 md:mt-0 flex justify-center items-center">
        <div className="absolute -top-8 sm:-top-12 md:-top-20 right-0 md:right-10 bg-white p-3 sm:p-4 md:p-6 rounded-2xl shadow-2xl z-20 max-w-[150px] sm:max-w-[180px] md:max-w-[200px] animate-float">
          <p className="text-primary font-bold text-center leading-tight text-xs sm:text-sm md:text-base">Let's learn languages together! 🌍</p>
        </div>
        
        {/* Illustration */}
        <div className="relative w-full max-w-[280px] sm:max-w-[350px] md:max-w-md">
          <svg viewBox="0 0 400 400" className="w-full h-auto drop-shadow-2xl">
            <defs>
              <linearGradient id="grad1" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" style={{ stopColor: '#667eea', stopOpacity: 0.8 }} />
                <stop offset="100%" style={{ stopColor: '#764ba2', stopOpacity: 0.8 }} />
              </linearGradient>
            </defs>
            
            <circle cx="200" cy="200" r="180" fill="url(#grad1)" opacity="0.1"/>
            
            {/* Person 1 */}
            <g transform="translate(80, 120)">
              <circle cx="30" cy="20" r="18" fill="#FFE0B2"/>
              <path d="M 15 38 Q 30 35 45 38 L 45 70 L 15 70 Z" fill="#FF6B6B"/>
              <rect x="20" y="45" width="20" height="15" rx="2" fill="#FFF" opacity="0.9"/>
              <text x="30" y="55" fontSize="8" textAnchor="middle" fill="#000">中文</text>
            </g>
            
            {/* Person 2 */}
            <g transform="translate(250, 100)">
              <circle cx="30" cy="20" r="18" fill="#8D6E63"/>
              <path d="M 15 38 Q 30 35 45 38 L 45 70 L 15 70 Z" fill="#4ECDC4"/>
              <rect x="20" y="45" width="20" height="15" rx="2" fill="#FFF" opacity="0.9"/>
              <text x="30" y="55" fontSize="8" textAnchor="middle" fill="#000">ES</text>
            </g>
            
            {/* Person 3 */}
            <g transform="translate(150, 220)">
              <circle cx="30" cy="20" r="18" fill="#FFCCBC"/>
              <path d="M 15 38 Q 30 35 45 38 L 45 70 L 15 70 Z" fill="#95E1D3"/>
              <rect x="20" y="45" width="20" height="15" rx="2" fill="#FFF" opacity="0.9"/>
              <text x="30" y="55" fontSize="8" textAnchor="middle" fill="#000">FR</text>
            </g>
            
            {/* Speech bubbles */}
            <g opacity="0.8">
              <ellipse cx="120" cy="80" rx="25" ry="18" fill="#FFF" stroke="#1f4dd8" strokeWidth="2"/>
              <text x="120" y="85" fontSize="10" textAnchor="middle" fill="#1f4dd8" fontWeight="bold">Hello!</text>
              
              <ellipse cx="300" cy="180" rx="28" ry="18" fill="#FFF" stroke="#1f4dd8" strokeWidth="2"/>
              <text x="300" y="185" fontSize="10" textAnchor="middle" fill="#1f4dd8" fontWeight="bold">Bonjour!</text>
            </g>
          </svg>
          <div className="absolute -bottom-4 -right-4 w-24 sm:w-28 md:w-32 h-24 sm:h-28 md:h-32 bg-gradient-to-br from-primary/20 to-purple-400/20 rounded-full -z-10 blur-xl"></div>
        </div>
      </div>
    </section>
  );
}

function CertificationsSection() {
  return (
    <section className="bg-white rounded-3xl p-4 sm:p-6 md:p-12 lg:p-16 shadow-xl">
      <div className="text-center mb-8 sm:mb-10">
        <Badge variant="primary" className="mb-4">🏆 Official Certifications</Badge>
        <h2 className="font-headline font-black text-2xl sm:text-3xl md:text-4xl text-primary uppercase tracking-tighter">
          Trusted & Certified Institution
        </h2>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 md:gap-8 max-w-4xl mx-auto">
        <Card className="p-4 sm:p-6 md:p-8 bg-gradient-to-br from-blue-50 to-white hover:shadow-2xl transition-all duration-300 hover:scale-105 border-2 border-blue-100">
          <div className="flex items-start gap-3 sm:gap-4">
            <div className="w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 bg-primary/10 rounded-2xl flex items-center justify-center text-2xl sm:text-3xl shrink-0 shadow-inner">
              🏆
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-lg sm:text-xl font-bold mb-1 sm:mb-2 text-primary">ISO 9001:2015</h3>
              <p className="text-xs sm:text-sm text-on-surface-variant mb-2">Quality Management System Certified</p>
              <p className="text-xs font-mono bg-primary/5 px-2 sm:px-3 py-1 rounded inline-block break-all border border-primary/10">
                QH-98819/0226
              </p>
            </div>
          </div>
        </Card>
        
        <Card className="p-4 sm:p-6 md:p-8 bg-gradient-to-br from-green-50 to-white hover:shadow-2xl transition-all duration-300 hover:scale-105 border-2 border-green-100">
          <div className="flex items-start gap-3 sm:gap-4">
            <div className="w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 bg-green-500/10 rounded-2xl flex items-center justify-center text-2xl sm:text-3xl shrink-0 shadow-inner">
              ✅
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-lg sm:text-xl font-bold mb-1 sm:mb-2 text-green-700">MSME Registered</h3>
              <p className="text-xs sm:text-sm text-on-surface-variant mb-2">Udyam Registration Certificate</p>
              <p className="text-xs font-mono bg-green-500/5 px-2 sm:px-3 py-1 rounded inline-block break-all border border-green-500/10">
                UDYAM-HP-11-0040939
              </p>
            </div>
          </div>
        </Card>
      </div>
    </section>
  );
}

function LanguagesSection() {
  const [selectedLanguage, setSelectedLanguage] = useState(null);
  const [languages, setLanguages] = useState([]);
  const [loadingLangs, setLoadingLangs] = useState(true);

  useEffect(() => {
    fetch(`${import.meta.env.VITE_API_URL}/languages`)
      .then(r => r.json())
      .then(d => setLanguages(d.languages || []))
      .catch(() => setLanguages([]))
      .finally(() => setLoadingLangs(false));
  }, []);

  const totalLevels = languages.reduce((s, l) => s + (l.levels?.length || 0), 0);

  return (
    <>
      <section id="languages" className="bg-gradient-to-br from-purple-50 via-white to-blue-50 rounded-3xl p-4 sm:p-6 md:p-12 lg:p-20 shadow-xl">
        <div className="text-center mb-8 sm:mb-10 md:mb-12">
          <Badge className="mb-4">🌍 Global Languages</Badge>
          <h2 className="font-headline font-black text-2xl sm:text-3xl md:text-4xl lg:text-5xl text-transparent bg-clip-text bg-gradient-to-r from-primary to-purple-600 mb-3 sm:mb-4 uppercase tracking-tighter">
            {languages.length} Languages • {totalLevels} Levels
          </h2>
          <p className="text-center text-on-surface-variant text-sm sm:text-base max-w-2xl mx-auto px-4">
            Choose from our comprehensive range of language courses. Each language offers multiple proficiency levels following international standards (CEFR, JLPT, HSK, TOPIK).
          </p>
        </div>

        {loadingLangs ? (
          <div className="text-center py-12 text-on-surface-variant">
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-4 border-primary border-t-transparent"></div>
            <p className="mt-4">Loading languages...</p>
          </div>
        ) : languages.length === 0 ? (
          <div className="text-center py-12 text-on-surface-variant">No languages available yet.</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 md:gap-6">
            {languages.map((language) => (
              <Card
                key={language.id}
                className="p-3 sm:p-4 md:p-6 bg-white hover:shadow-2xl transition-all duration-300 group flex flex-col hover:scale-105 border-2 border-transparent hover:border-primary/20"
              >
                <div className="text-center flex-1">
                  <div className="text-3xl sm:text-4xl md:text-5xl mb-2 sm:mb-3 group-hover:scale-110 transition-transform duration-300">
                    {language.icon}
                  </div>
                  <h3 className="text-sm sm:text-base md:text-xl font-bold mb-1 sm:mb-2 group-hover:text-primary transition-colors">
                    {language.name}
                  </h3>
                  <p className="text-xs text-on-surface-variant mb-2 sm:mb-3 line-clamp-2">
                    {language.description}
                  </p>
                  <Badge variant="primary" className="text-xs mb-3">
                    {language.levels?.length || 0} Levels
                  </Badge>
                </div>
                <button
                  onClick={() => setSelectedLanguage(language)}
                  className="w-full mt-2 py-2 px-4 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white font-bold rounded-full transition-all text-sm shadow-lg hover:shadow-xl transform hover:scale-105"
                >
                  🔍 View Details
                </button>
              </Card>
            ))}
          </div>
        )}
      </section>

      {selectedLanguage && (
        <LanguageModal
          language={selectedLanguage}
          onClose={() => setSelectedLanguage(null)}
        />
      )}
    </>
  );
}

function FeaturesSection() {
  const features = [
    { 
      icon: '🎥', 
      title: 'Live Classes', 
      desc: 'Interact in real-time with expert language instructors.', 
      color: 'from-blue-400 to-blue-600',
    },
    { 
      icon: '📝', 
      title: 'Assignment Tracking', 
      desc: 'Never miss a deadline with our visual tracker.', 
      color: 'from-purple-400 to-purple-600',
    },
    { 
      icon: '💬', 
      title: 'Class Chat', 
      desc: 'Communicate with teachers and classmates.', 
      color: 'from-pink-400 to-pink-600',
    },
    { 
      icon: '📊', 
      title: 'Progress Reports', 
      desc: 'Visual analytics of your learning journey.', 
      color: 'from-green-400 to-green-600',
    },
  ];

  return (
    <section id="features" className="bg-white rounded-3xl p-4 sm:p-6 md:p-12 lg:p-20 shadow-xl">
      <div className="text-center mb-10 sm:mb-12 md:mb-16">
        <Badge variant="tertiary" className="mb-4">✨ Platform Features</Badge>
        <h2 className="font-headline font-black text-2xl sm:text-3xl md:text-4xl text-primary leading-tight uppercase tracking-tighter mb-4">
          Learn Smarter, Not Harder
        </h2>
        <p className="text-on-surface-variant text-sm sm:text-base max-w-2xl mx-auto">
          Everything you need to master a new language, all in one place
        </p>
      </div>
      
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
        {features.map((feature, idx) => (
          <div 
            key={idx}
            className="group bg-white p-6 sm:p-8 rounded-2xl border-2 border-gray-100 hover:border-transparent hover:shadow-2xl transition-all duration-300 flex flex-col justify-between hover:scale-105"
          >
            <div className={`w-16 h-16 rounded-2xl bg-gradient-to-br ${feature.color} flex items-center justify-center text-3xl mb-4 shadow-lg group-hover:scale-110 transition-transform`}>
              {feature.icon}
            </div>
            <div>
              <h3 className="font-bold text-lg sm:text-xl mb-2 text-gray-800">{feature.title}</h3>
              <p className="text-sm text-gray-600">{feature.desc}</p>
            </div>
          </div>
        ))}
      </div>
      
      <div className="mt-10 sm:mt-12 flex flex-wrap justify-center gap-2 sm:gap-3">
        <Badge variant="tertiary" className="text-xs sm:text-sm">Live Classes</Badge>
        <Badge variant="primary" className="text-xs sm:text-sm">Recorded Sessions</Badge>
        <Badge className="text-xs sm:text-sm">Quizzes</Badge>
        <Badge className="text-xs sm:text-sm">Assignments</Badge>
        <Badge variant="tertiary" className="text-xs sm:text-sm">H5P Interactive</Badge>
      </div>
    </section>
  );
}

function BenefitsSection() {
  const benefits = [
    { 
      icon: '🎓', 
      title: 'Learn from India\'s Best Tutors', 
      desc: 'Get trained by highly experienced and certified language trainers who guide you step-by-step for real results.',
      gradient: 'from-blue-500 to-blue-600'
    },
    { 
      icon: '🗣️', 
      title: 'Focus on Speaking & Real Communication', 
      desc: 'We don\'t just teach theory — you practice speaking from day one and build real-life communication skills.',
      gradient: 'from-purple-500 to-purple-600'
    },
    { 
      icon: '📚', 
      title: 'Structured Courses for All Levels', 
      desc: 'Whether you are a beginner or advanced learner, our courses are designed to take you to the next level smoothly.',
      gradient: 'from-pink-500 to-pink-600'
    },
    { 
      icon: '🏠', 
      title: 'Flexible Learning from Home', 
      desc: 'Learn anytime, anywhere with convenient schedules that fit your routine.',
      gradient: 'from-green-500 to-green-600'
    },
    { 
      icon: '🤝', 
      title: 'Personalized Guidance & Support', 
      desc: 'Get individual attention, doubt sessions, and continuous support throughout your learning journey.',
      gradient: 'from-yellow-500 to-yellow-600'
    },
    { 
      icon: '🌍', 
      title: 'Multiple Language Options', 
      desc: 'Choose from popular global languages and expand your opportunities worldwide.',
      gradient: 'from-indigo-500 to-indigo-600'
    },
    { 
      icon: '💰', 
      title: 'Affordable & Value for Money', 
      desc: 'Get premium-quality education at a price that fits your budget.',
      gradient: 'from-red-500 to-red-600'
    },
  ];

  return (
    <section id="benefits" className="bg-gradient-to-br from-blue-50 via-purple-50 to-pink-50 rounded-3xl p-4 sm:p-6 md:p-12 lg:p-20 text-center shadow-xl">
      <Badge variant="primary" className="mb-4">🎯 Why Choose Us</Badge>
      <h2 className="font-headline font-black text-2xl sm:text-3xl md:text-4xl lg:text-5xl text-transparent bg-clip-text bg-gradient-to-r from-primary via-purple-600 to-pink-600 mb-8 sm:mb-12 md:mb-16 uppercase tracking-tighter">
        Benefits of Learning with EduSuite OS
      </h2>
      
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6 sm:gap-8 max-w-6xl mx-auto">
        {benefits.map((benefit, idx) => (
          <div 
            key={idx} 
            className="bg-white p-6 sm:p-8 rounded-2xl flex flex-col items-center shadow-xl hover:shadow-2xl transition-all duration-300 hover:scale-105 border-2 border-transparent hover:border-primary/20"
          >
            <div className={`w-20 h-20 rounded-full bg-gradient-to-br ${benefit.gradient} flex items-center justify-center text-4xl sm:text-5xl mb-4 sm:mb-6 shadow-lg`}>
              {benefit.icon}
            </div>
            <h3 className="font-bold text-base sm:text-lg md:text-xl mb-3 sm:mb-4 text-center text-gray-800">{benefit.title}</h3>
            <p className="text-on-surface-variant text-xs sm:text-sm leading-relaxed text-center">{benefit.desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="w-full flex flex-col items-center text-center px-4 sm:px-6 md:px-10 bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 rounded-t-[24px] sm:rounded-t-[36px] md:rounded-t-[48px] pt-10 sm:pt-14 md:pt-20 pb-6 sm:pb-8 md:pb-10 mt-12 sm:mt-16 md:mt-20 shadow-2xl">
      <div className="mb-6 sm:mb-8">
        <img 
          src="/logo_horizontal.png" 
          alt="EduSuite OS" 
          className="h-12 sm:h-16 md:h-20 w-auto object-contain mx-auto brightness-0 invert"
        />
      </div>
      
      <div className="flex flex-col sm:flex-row flex-wrap justify-center gap-3 sm:gap-4 md:gap-6 mb-8 sm:mb-10 md:mb-12 px-4">
        <span className="text-gray-400 text-xs sm:text-sm py-2 cursor-default">Privacy Policy</span>
        <span className="text-gray-400 text-xs sm:text-sm py-2 cursor-default">Terms of Service</span>
        <a 
          href="https://wa.me/918595623713" 
          target="_blank" 
          rel="noopener noreferrer" 
          className="text-gray-300 hover:text-white transition-colors font-semibold text-xs sm:text-sm py-2"
        >
          📞 Contact Us
        </a>
      </div>
      
      <div className="w-16 sm:w-20 md:w-24 h-1 bg-gradient-to-r from-primary via-purple-500 to-pink-500 rounded-full mb-6 sm:mb-7 md:mb-8"></div>
      
      <p className="font-body text-xs sm:text-sm text-gray-400 mb-2">
        © 2026 EduSuite OS. All rights reserved.
      </p>
      <p className="font-body text-xs text-gray-500">
        Advanced Language Learning Platform
      </p>
    </footer>
  );
}

export default function LandingPage() {
  const [showDemoModal, setShowDemoModal] = useState(false);

  useEffect(() => {
    const handleOpenDemo = () => setShowDemoModal(true);
    window.addEventListener('openDemoModal', handleOpenDemo);
    return () => window.removeEventListener('openDemoModal', handleOpenDemo);
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-white">
      <Navbar />
      <main className="pt-24 pb-12 px-4 sm:px-6 md:px-8 lg:px-12 max-w-7xl mx-auto space-y-12 md:space-y-16 lg:space-y-20">
        <HeroSection onBookDemo={() => setShowDemoModal(true)} />
        <CertificationsSection />
        <LanguagesSection />
        <FeaturesSection />
        <BenefitsSection />
        <Footer />
      </main>
      {showDemoModal && <DemoRequestModal onClose={() => setShowDemoModal(false)} />}
    </div>
  );
}
