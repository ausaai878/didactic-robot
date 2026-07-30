import { useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Button from '../components/Button';
import Badge from '../components/Badge';
import Card from '../components/Card';
import DemoRequestModal from '../components/DemoRequestModal';
import toast from 'react-hot-toast';
import { useEffect } from 'react';

function LanguageModal({ language, onClose }) {
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [showDemoForm, setShowDemoForm] = useState(false);
  const [demoForm, setDemoForm] = useState({ fullName: '', email: '', phone: '', language: '', current_level: '', preferred_timing: '', message: '' });
  const [demoSubmitting, setDemoSubmitting] = useState(false);
  const [demoDone, setDemoDone] = useState(false);

  if (!language) return null;

  const handleWhatsAppContact = (batch) => {
    const message = `Hi! I'm interested in enrolling for ${language.name} ${batch.level} batch (${batch.duration || '3 months'} duration).`;
    const whatsappUrl = `https://wa.me/917650907755?text=${encodeURIComponent(message)}`;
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

                    {/* Inline level details — no More Info click needed */}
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
                      {/* 1. WhatsApp */}
                      <button
                        onClick={() => handleWhatsAppContact(lv)}
                        className="w-full bg-green-500 hover:bg-green-600 text-white font-bold py-1 sm:py-1.5 px-1 sm:px-2 rounded-lg transition-all flex items-center justify-center gap-1 text-xs"
                      >
                        <span>WhatsApp</span>
                      </button>
                      {/* 2. Get Demo — primary CTA */}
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
    <section className="bg-surface rounded-xl p-4 sm:p-6 md:p-12 lg:p-20 relative overflow-hidden min-h-[500px] sm:min-h-[600px] md:min-h-[700px] flex flex-col md:flex-row items-center gap-6 md:gap-8">
      <div className="absolute top-10 right-20 w-12 h-12 bg-primary-container doodle-star opacity-20 rotate-12 hidden md:block"></div>
      <div className="absolute bottom-20 left-10 w-16 h-4 bg-tertiary-container rounded-full rotate-45 opacity-30 hidden md:block"></div>
      
      <div className="w-full md:w-1/2 z-10 text-center md:text-left px-2 sm:px-4">
        <h1 className="font-headline font-black text-3xl sm:text-4xl md:text-5xl lg:text-6xl text-primary leading-tight tracking-tighter mb-4 sm:mb-6 md:mb-8">
          Upgrade Your Language Skills with Top-Rated Tutors in India, Learn, Speak, and Succeed
        </h1>
        <p className="text-on-surface-variant text-sm sm:text-base md:text-lg max-w-lg mx-auto md:mx-0 mb-6 sm:mb-8 md:mb-10 font-medium leading-relaxed">
          At QueenAxe, we help you learn languages with confidence through live, expert-led classes. Whether you want to study abroad, advance your career, or travel the world, our top tutors across India guide you step by step—from beginner to advanced.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
          <Link to="/login">
            <Button size="lg" className="w-full sm:w-auto">Get Started</Button>
          </Link>
          <Button size="lg" variant="secondary" className="w-full sm:w-auto" onClick={onBookDemo}>
            Book a Free Demo
          </Button>
        </div>
      </div>
      
      <div className="w-full md:w-1/2 relative mt-8 md:mt-0 flex justify-center items-center">
        <div className="absolute -top-8 sm:-top-12 md:-top-20 right-0 md:right-10 bg-white p-3 sm:p-4 md:p-6 cloud-shape shadow-xl shadow-black/5 z-20 max-w-[150px] sm:max-w-[180px] md:max-w-[200px]">
          <p className="text-primary font-bold text-center leading-tight text-xs sm:text-sm md:text-base">Let's learn languages together!</p>
        </div>
        
        {/* Diverse People Learning Languages Illustration */}
        <div className="relative w-full max-w-[280px] sm:max-w-[350px] md:max-w-md">
          <svg viewBox="0 0 400 400" className="w-full h-auto">
            {/* Background circle */}
            <circle cx="200" cy="200" r="180" fill="#E8F5E9" opacity="0.5"/>
            
            {/* Person 1 - Asian woman with Chinese book */}
            <g transform="translate(80, 120)">
              <circle cx="30" cy="20" r="18" fill="#FFE0B2"/>
              <path d="M 15 38 Q 30 35 45 38 L 45 70 L 15 70 Z" fill="#FF6B6B"/>
              <rect x="20" y="45" width="20" height="15" rx="2" fill="#FFF" opacity="0.9"/>
              <text x="30" y="55" fontSize="8" textAnchor="middle" fill="#000">中文</text>
            </g>
            
            {/* Person 2 - African man with Spanish book */}
            <g transform="translate(250, 100)">
              <circle cx="30" cy="20" r="18" fill="#8D6E63"/>
              <path d="M 15 38 Q 30 35 45 38 L 45 70 L 15 70 Z" fill="#4ECDC4"/>
              <rect x="20" y="45" width="20" height="15" rx="2" fill="#FFF" opacity="0.9"/>
              <text x="30" y="55" fontSize="8" textAnchor="middle" fill="#000">ES</text>
            </g>
            
            {/* Person 3 - Caucasian woman with French book */}
            <g transform="translate(150, 220)">
              <circle cx="30" cy="20" r="18" fill="#FFCCBC"/>
              <path d="M 15 38 Q 30 35 45 38 L 45 70 L 15 70 Z" fill="#95E1D3"/>
              <rect x="20" y="45" width="20" height="15" rx="2" fill="#FFF" opacity="0.9"/>
              <text x="30" y="55" fontSize="8" textAnchor="middle" fill="#000">FR</text>
            </g>
            
            {/* Person 4 - Middle Eastern man with Arabic book */}
            <g transform="translate(280, 240)">
              <circle cx="30" cy="20" r="18" fill="#D7CCC8"/>
              <path d="M 15 38 Q 30 35 45 38 L 45 70 L 15 70 Z" fill="#F38181"/>
              <rect x="20" y="45" width="20" height="15" rx="2" fill="#FFF" opacity="0.9"/>
              <text x="30" y="55" fontSize="8" textAnchor="middle" fill="#000">عر</text>
            </g>
            
            {/* Person 5 - South Asian woman with Hindi book */}
            <g transform="translate(50, 260)">
              <circle cx="30" cy="20" r="18" fill="#BCAAA4"/>
              <path d="M 15 38 Q 30 35 45 38 L 45 70 L 15 70 Z" fill="#AA96DA"/>
              <rect x="20" y="45" width="20" height="15" rx="2" fill="#FFF" opacity="0.9"/>
              <text x="30" y="55" fontSize="8" textAnchor="middle" fill="#000">हि</text>
            </g>
            
            {/* Speech bubbles with different languages */}
            <g opacity="0.8">
              <ellipse cx="120" cy="80" rx="25" ry="18" fill="#FFF" stroke="#1f4dd8" strokeWidth="2"/>
              <text x="120" y="85" fontSize="10" textAnchor="middle" fill="#1f4dd8" fontWeight="bold">Hello!</text>
              
              <ellipse cx="300" cy="180" rx="28" ry="18" fill="#FFF" stroke="#1f4dd8" strokeWidth="2"/>
              <text x="300" y="185" fontSize="10" textAnchor="middle" fill="#1f4dd8" fontWeight="bold">Bonjour!</text>
              
              <ellipse cx="180" cy="320" rx="30" ry="18" fill="#FFF" stroke="#1f4dd8" strokeWidth="2"/>
              <text x="180" y="325" fontSize="10" textAnchor="middle" fill="#1f4dd8" fontWeight="bold">こんにちは</text>
            </g>
            
            {/* Decorative elements */}
            <circle cx="350" cy="50" r="8" fill="#FFD54F" opacity="0.6"/>
            <circle cx="30" cy="350" r="10" fill="#81C784" opacity="0.6"/>
            <path d="M 370 300 L 380 310 L 360 310 Z" fill="#FF8A65" opacity="0.6"/>
          </svg>
          <div className="absolute -bottom-4 -right-4 w-24 sm:w-28 md:w-32 h-24 sm:h-28 md:h-32 bg-primary-container rounded-full -z-10 opacity-40"></div>
        </div>
      </div>
    </section>
  );
}

function CertificationsSection() {
  return (
    <section className="bg-white rounded-xl p-4 sm:p-6 md:p-12 lg:p-16 shadow-lg">
      <h2 className="font-headline font-black text-2xl sm:text-3xl md:text-4xl text-primary mb-6 sm:mb-8 text-center uppercase tracking-tighter px-2">
        Trusted & Certified Institution
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 md:gap-8 max-w-4xl mx-auto">
        <Card className="p-4 sm:p-6 md:p-8 bg-surface-container hover:shadow-xl transition-all">
          <div className="flex items-start gap-3 sm:gap-4">
            <div className="w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 bg-primary/10 rounded-lg flex items-center justify-center text-2xl sm:text-3xl shrink-0">
              🏆
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-lg sm:text-xl font-bold mb-1 sm:mb-2">ISO 9001:2015</h3>
              <p className="text-xs sm:text-sm text-on-surface-variant mb-2">Quality Management System Certified</p>
              <p className="text-xs font-mono bg-primary/5 px-2 sm:px-3 py-1 rounded inline-block break-all">
                QH-98819/0226
              </p>
            </div>
          </div>
        </Card>
        
        <Card className="p-4 sm:p-6 md:p-8 bg-surface-container hover:shadow-xl transition-all">
          <div className="flex items-start gap-3 sm:gap-4">
            <div className="w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 bg-primary/10 rounded-lg flex items-center justify-center text-2xl sm:text-3xl shrink-0">
              ✅
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-lg sm:text-xl font-bold mb-1 sm:mb-2">MSME Registered</h3>
              <p className="text-xs sm:text-sm text-on-surface-variant mb-2">Udyam Registration Certificate</p>
              <p className="text-xs font-mono bg-primary/5 px-2 sm:px-3 py-1 rounded inline-block break-all">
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
      <section id="languages" className="bg-surface rounded-xl p-4 sm:p-6 md:p-12 lg:p-20">
        <h2 className="font-headline font-black text-2xl sm:text-3xl md:text-4xl lg:text-5xl text-primary mb-3 sm:mb-4 text-center uppercase tracking-tighter px-2">
          {languages.length} Languages • {totalLevels} Levels
        </h2>
        <p className="text-center text-on-surface-variant text-sm sm:text-base mb-8 sm:mb-10 md:mb-12 max-w-2xl mx-auto px-4">
          Choose from our comprehensive range of language courses. Each language offers multiple proficiency levels following international standards (CEFR, JLPT, HSK, TOPIK).
        </p>

        {loadingLangs ? (
          <div className="text-center py-12 text-on-surface-variant">Loading languages...</div>
        ) : languages.length === 0 ? (
          <div className="text-center py-12 text-on-surface-variant">No languages available yet.</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 md:gap-6">
            {languages.map((language) => (
              <Card
                key={language.id}
                className="p-3 sm:p-4 md:p-6 bg-white hover:shadow-2xl transition-all group flex flex-col"
              >
                <div className="text-center flex-1">
                  <div className="text-3xl sm:text-4xl md:text-5xl mb-2 sm:mb-3 group-hover:scale-110 transition-transform">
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
                {/* Get Info button opens the levels modal */}
                <button
                  onClick={() => setSelectedLanguage(language)}
                  className="w-full mt-2 py-2 px-4 bg-green-500 hover:bg-green-600 active:bg-green-700 text-white font-bold rounded-full transition-all text-sm shadow-md hover:shadow-lg"
                >
                  🔍 Get Info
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
      color: 'bg-tertiary-container', 
      rotate: 'rotate-2',
      svg: (
        <svg viewBox="0 0 120 120" className="w-24 h-24 sm:w-28 sm:h-28 md:w-24 md:h-24">
          <rect x="20" y="30" width="80" height="50" rx="4" fill="#1f4dd8" opacity="0.2"/>
          <circle cx="40" cy="50" r="8" fill="#1f4dd8"/>
          <circle cx="60" cy="50" r="8" fill="#1f4dd8"/>
          <circle cx="80" cy="50" r="8" fill="#1f4dd8"/>
          <rect x="35" y="65" width="50" height="3" rx="1.5" fill="#1f4dd8" opacity="0.6"/>
          <circle cx="60" cy="95" r="6" fill="#FF4444"/>
          <path d="M 58 95 L 62 95" stroke="white" strokeWidth="2" strokeLinecap="round"/>
        </svg>
      )
    },
    { 
      icon: '📝', 
      title: 'Assignment Tracking', 
      desc: 'Never miss a deadline with our visual tracker.', 
      color: 'bg-primary-container', 
      rotate: '-rotate-3',
      svg: (
        <svg viewBox="0 0 120 120" className="w-24 h-24 sm:w-28 sm:h-28 md:w-24 md:h-24">
          <rect x="30" y="20" width="60" height="80" rx="4" fill="white" stroke="#1f4dd8" strokeWidth="2"/>
          <rect x="40" y="35" width="40" height="4" rx="2" fill="#1f4dd8" opacity="0.3"/>
          <rect x="40" y="50" width="35" height="4" rx="2" fill="#1f4dd8" opacity="0.3"/>
          <rect x="40" y="65" width="30" height="4" rx="2" fill="#1f4dd8" opacity="0.3"/>
          <circle cx="42" cy="37" r="3" fill="#4CAF50"/>
          <path d="M 40.5 37 L 41.5 38 L 43.5 36" stroke="white" strokeWidth="1" fill="none"/>
          <circle cx="42" cy="52" r="3" fill="#4CAF50"/>
          <path d="M 40.5 52 L 41.5 53 L 43.5 51" stroke="white" strokeWidth="1" fill="none"/>
        </svg>
      )
    },
    { 
      icon: '💬', 
      title: 'Class Chat', 
      desc: 'Communicate with teachers and classmates.', 
      color: 'bg-[#d4bfff]', 
      rotate: 'rotate-1',
      svg: (
        <svg viewBox="0 0 120 120" className="w-24 h-24 sm:w-28 sm:h-28 md:w-24 md:h-24">
          <rect x="25" y="35" width="50" height="35" rx="6" fill="#1f4dd8" opacity="0.8"/>
          <path d="M 35 70 L 30 80 L 40 72" fill="#1f4dd8" opacity="0.8"/>
          <rect x="45" y="50" width="50" height="35" rx="6" fill="#7C4DFF" opacity="0.9"/>
          <path d="M 85 85 L 90 95 L 80 87" fill="#7C4DFF" opacity="0.9"/>
          <rect x="50" y="58" width="30" height="3" rx="1.5" fill="white" opacity="0.9"/>
          <rect x="50" y="66" width="35" height="3" rx="1.5" fill="white" opacity="0.9"/>
          <rect x="50" y="74" width="25" height="3" rx="1.5" fill="white" opacity="0.9"/>
        </svg>
      )
    },
    { 
      icon: '📊', 
      title: 'Progress Reports', 
      desc: 'Visual analytics of your learning journey.', 
      color: 'bg-[#ffccbc]', 
      rotate: '-rotate-1',
      svg: (
        <svg viewBox="0 0 120 120" className="w-24 h-24 sm:w-28 sm:h-28 md:w-24 md:h-24">
          <rect x="30" y="70" width="15" height="30" rx="2" fill="#FF6B6B" opacity="0.8"/>
          <rect x="52" y="50" width="15" height="50" rx="2" fill="#4ECDC4" opacity="0.8"/>
          <rect x="74" y="35" width="15" height="65" rx="2" fill="#95E1D3" opacity="0.8"/>
          <path d="M 37 65 L 60 45 L 82 30" stroke="#1f4dd8" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
          <circle cx="37" cy="65" r="3" fill="#1f4dd8"/>
          <circle cx="60" cy="45" r="3" fill="#1f4dd8"/>
          <circle cx="82" cy="30" r="3" fill="#1f4dd8"/>
        </svg>
      )
    },
  ];

  return (
    <section id="features" className="bg-surface rounded-xl p-4 sm:p-6 md:p-12 lg:p-20">
      <div className="flex flex-col md:flex-row justify-between items-start mb-10 sm:mb-12 md:mb-20 gap-4 sm:gap-6 md:gap-8">
        <h2 className="font-headline font-black text-xl sm:text-2xl md:text-3xl lg:text-4xl text-primary leading-tight max-w-2xl uppercase tracking-tighter px-2">
          Choose Your Learning Path, Choose Smart. Learn Better. Grow faster
        </h2>
        <div className="flex flex-wrap gap-2 sm:gap-3 max-w-md md:justify-end px-2">
          <Badge variant="tertiary" className="text-xs sm:text-sm">Live Classes</Badge>
          <Badge variant="primary" className="text-xs sm:text-sm">Recorded Sessions</Badge>
          <Badge className="text-xs sm:text-sm">Quizzes</Badge>
          <Badge className="text-xs sm:text-sm">Assignments</Badge>
        </div>
      </div>
      
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 md:gap-10">
        {features.map((feature, idx) => (
          <div 
            key={idx}
            className={`${feature.color} p-8 sm:p-10 md:p-12 rounded-2xl flex flex-col justify-between ${feature.rotate} hover:rotate-0 transition-all duration-300 shadow-lg shadow-black/5 min-h-[280px] sm:min-h-[320px]`}
          >
            <div className="flex justify-center">
              {feature.svg}
            </div>
            <div>
              <h3 className="font-bold text-lg sm:text-xl mb-1 sm:mb-2">{feature.title}</h3>
              <p className="text-xs sm:text-sm opacity-80">{feature.desc}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function BenefitsSection() {
  return (
    <section id="benefits" className="bg-surface rounded-xl p-4 sm:p-6 md:p-12 lg:p-20 text-center">
      <h2 className="font-headline font-black text-2xl sm:text-3xl md:text-4xl lg:text-5xl text-primary mb-8 sm:mb-12 md:mb-16 uppercase tracking-tighter px-2">
        Benefits of Learning with QueenAxe
      </h2>
      
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6 sm:gap-8 md:gap-10 max-w-6xl mx-auto">
        {[
          { icon: '🎓', title: 'Learn from India\'s Best Tutors', desc: 'Get trained by highly experienced and certified language trainers who guide you step-by-step for real results.' },
          { icon: '🗣️', title: 'Focus on Speaking & Real Communication', desc: 'We don\'t just teach theory — you practice speaking from day one and build real-life communication skills.' },
          { icon: '📚', title: 'Structured Courses for All Levels', desc: 'Whether you are a beginner or advanced learner, our courses are designed to take you to the next level smoothly.' },
          { icon: '🏠', title: 'Flexible Learning from Home', desc: 'Learn anytime, anywhere with convenient schedules that fit your routine.' },
          { icon: '🤝', title: 'Personalized Guidance & Support', desc: 'Get individual attention, doubt sessions, and continuous support throughout your learning journey.' },
          { icon: '🌍', title: 'Multiple Language Options', desc: 'Choose from popular global languages and expand your opportunities worldwide.' },
          { icon: '💰', title: 'Affordable & Value for Money', desc: 'Get premium-quality education at a price that fits your budget.' },
        ].map((benefit, idx) => (
          <div key={idx} className="bg-white p-6 sm:p-8 md:p-10 rounded-2xl flex flex-col items-center shadow-xl hover:shadow-2xl transition-all">
            <div className="text-5xl sm:text-6xl mb-4 sm:mb-6">{benefit.icon}</div>
            <h3 className="font-bold text-base sm:text-lg md:text-xl mb-3 sm:mb-4 text-center">{benefit.title}</h3>
            <p className="text-on-surface-variant text-xs sm:text-sm leading-relaxed text-center">{benefit.desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function CTASection() {
  return (
    <section className="bg-green-800 rounded-xl p-4 sm:p-6 md:p-12 lg:p-20 relative overflow-hidden">
      <div className="relative z-10 flex flex-col md:flex-row items-center gap-8 sm:gap-12 md:gap-16">
        <div className="w-full md:w-1/2 text-center md:text-left">
          <h2 className="font-headline font-black text-2xl sm:text-3xl md:text-4xl lg:text-6xl text-white mb-4 sm:mb-6 md:mb-8 leading-tight tracking-tighter px-2">
            STAY CONNECTED TO CLASSES ON EVERY DEVICE
          </h2>
          <p className="text-green-100 text-base sm:text-lg md:text-xl mb-6 sm:mb-8 md:mb-12 max-w-md mx-auto md:mx-0">
            Our platform works seamlessly across all devices. Learn anywhere, anytime.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 max-w-sm mx-auto md:mx-0">
            <div className="bg-white/10 p-3 sm:p-4 rounded-lg flex items-center justify-center gap-2 sm:gap-3 cursor-pointer hover:bg-white/20 transition-all">
              
              <span className="text-white font-bold text-sm sm:text-base">Mobile</span>
            </div>
            <div className="bg-white/10 p-3 sm:p-4 rounded-lg flex items-center justify-center gap-2 sm:gap-3 cursor-pointer hover:bg-white/20 transition-all">
              
              <span className="text-white font-bold text-sm sm:text-base">Desktop</span>
            </div>
          </div>
        </div>
        
        <div className="w-full md:w-1/2 relative flex justify-center">
          <div className="text-6xl sm:text-7xl md:text-8xl lg:text-9xl">🌐</div>
        </div>
      </div>
      
      {/* Get Started Button - Hidden on mobile, visible on tablet+ */}
      <div className="hidden sm:block absolute top-4 right-4 sm:top-6 sm:right-6 md:top-10 md:right-10 w-20 h-20 sm:w-24 sm:h-24 md:w-32 md:h-32 bg-white rounded-full shadow-xl z-20">
        <Link to="/login" className="flex flex-col items-center justify-center w-full h-full text-primary font-black hover:scale-110 transition-transform">
          <span className="text-xs sm:text-sm md:text-base uppercase">Get</span>
          <span className="text-sm sm:text-base md:text-xl uppercase">Started</span>
        </Link>
      </div>
      
      {/* Mobile Get Started Button - Bottom of section */}
      <div className="sm:hidden mt-8 flex justify-center">
        <Link to="/login">
          <Button size="lg" className="shadow-xl !text-white">Get Started</Button>
        </Link>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="w-full flex flex-col items-center text-center px-4 sm:px-6 md:px-10 bg-tertiary-fixed rounded-t-[24px] sm:rounded-t-[36px] md:rounded-t-[48px] pt-10 sm:pt-14 md:pt-20 pb-6 sm:pb-8 md:pb-10 mt-12 sm:mt-16 md:mt-20">
      <div className="mb-3 sm:mb-4">
        <img 
          src="/logo.png" 
          alt="QueenAxe" 
          className="h-12 sm:h-16 md:h-20 w-auto object-contain mx-auto"
        />
      </div>
      <div className="flex flex-col sm:flex-row flex-wrap justify-center gap-3 sm:gap-4 md:gap-6 mb-8 sm:mb-10 md:mb-12 px-4">
        <a href="https://queenaxe.com/privacy-policy/" target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-primary transition-colors font-semibold text-xs sm:text-sm py-2">Privacy Policy</a>
        <a href="https://queenaxe.com/terms/" target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-primary transition-colors font-semibold text-xs sm:text-sm py-2">Terms of Service</a>
        <a href="https://queenaxe.com/contact/" target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-primary transition-colors font-semibold text-xs sm:text-sm py-2">Contact Us</a>
      </div>
      <div className="w-16 sm:w-20 md:w-24 h-1 bg-primary/20 rounded-full mb-6 sm:mb-7 md:mb-8"></div>
      <p className="font-body text-xs sm:text-sm text-slate-500">
        © 2026 QueenAxe. All rights reserved.
      </p>
    </footer>
  );
}

export default function LandingPage() {
  const [showDemoModal, setShowDemoModal] = useState(false);

  useEffect(() => {
    // Listen for demo modal open event
    const handleOpenDemo = () => setShowDemoModal(true);
    window.addEventListener('openDemoModal', handleOpenDemo);
    return () => window.removeEventListener('openDemoModal', handleOpenDemo);
  }, []);

  return (
    <div className="bg-tertiary-fixed font-body text-on-background min-h-screen overflow-x-hidden w-full">
      <Navbar />
      {/* Add padding-top to account for fixed navbar */}
      <main className="w-full max-w-7xl mx-auto px-3 sm:px-4 md:px-6 lg:px-8 space-y-6 sm:space-y-8 md:space-y-12 py-6 sm:py-8 md:py-12 overflow-x-hidden pt-20 sm:pt-24 md:pt-28">
        <HeroSection onBookDemo={() => setShowDemoModal(true)} />
        <CertificationsSection />
        <LanguagesSection />
        <FeaturesSection />
        <BenefitsSection />
        <CTASection />
      </main>
      <Footer />
      
      {showDemoModal && (
        <DemoRequestModal 
          onClose={() => setShowDemoModal(false)}
        />
      )}
    </div>
  );
}
