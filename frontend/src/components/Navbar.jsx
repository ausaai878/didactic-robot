import { Link } from 'react-router-dom';
import { useState } from 'react';
import Button from './Button';

export default function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <>
      <nav className="fixed top-3 sm:top-4 md:top-6 left-0 right-0 z-50 flex justify-between items-center w-[95%] sm:w-[92%] md:w-[95%] mx-auto bg-white/98 backdrop-blur-md rounded-full px-4 sm:px-6 md:px-8 py-2 sm:py-2.5 md:py-3 shadow-xl shadow-black/10 border border-gray-200/50">
        <Link to="/" className="flex items-center">
          <img 
            src="/logo_horizontal.png" 
            alt="EduSuite OS" 
            className="h-8 sm:h-10 md:h-12 w-auto object-contain"
          />
        </Link>
        
        <div className="hidden md:flex gap-4 lg:gap-8 items-center">
          <Link to="/" className="text-primary font-bold border-b-2 border-primary pb-1 hover:scale-105 transition-all text-sm lg:text-base">
            Enroll
          </Link>
          <a href="#features" className="text-slate-600 hover:text-primary transition-all hover:scale-105 text-sm lg:text-base">
            Features
          </a>
          <a href="#languages" className="text-slate-600 hover:text-primary transition-all hover:scale-105 text-sm lg:text-base">
            Languages
          </a>
          <a href="#benefits" className="text-slate-600 hover:text-primary transition-all hover:scale-105 text-sm lg:text-base">
            How It Works
          </a>
        </div>
        
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('openDemoModal'))}
            className="hidden lg:block text-sm font-semibold text-primary hover:text-primary/80 transition-all"
          >
            Book a Demo
          </button>
          <Link to="/login" className="hidden sm:block">
            <Button size="sm" className="text-xs sm:text-sm">Get Started</Button>
          </Link>
          
          {/* Mobile menu button */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden text-primary p-2 hover:bg-gray-100 rounded-full transition-all"
            aria-label="Toggle menu"
          >
            <svg className="w-5 h-5 sm:w-6 sm:h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {mobileMenuOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </nav>

      {/* Mobile menu modal */}
      {mobileMenuOpen && (
        <>
          {/* Backdrop */}
          <div 
            className="md:hidden fixed inset-0 bg-black/50 backdrop-blur-sm z-40 animate-in fade-in duration-200"
            onClick={() => setMobileMenuOpen(false)}
          />
          
          {/* Menu modal */}
          <div className="md:hidden fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[90%] max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 sm:p-8">
              {/* Logo */}
              <div className="flex justify-center mb-8">
                <img 
                  src="/logo_horizontal.png" 
                  alt="EduSuite OS" 
                  className="h-16 w-auto object-contain"
                />
              </div>
              
              {/* Menu items */}
              <div className="flex flex-col space-y-4 mb-8">
                <Link 
                  to="/" 
                  className="text-primary font-bold text-lg py-3 px-4 rounded-xl bg-primary/5 hover:bg-primary/10 transition-all text-center"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Enroll
                </Link>
                <a 
                  href="#features" 
                  className="text-slate-700 font-semibold text-lg py-3 px-4 rounded-xl hover:bg-gray-50 transition-all text-center"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Features
                </a>
                <a 
                  href="#languages" 
                  className="text-slate-700 font-semibold text-lg py-3 px-4 rounded-xl hover:bg-gray-50 transition-all text-center"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Languages
                </a>
                <a 
                  href="#benefits" 
                  className="text-slate-700 font-semibold text-lg py-3 px-4 rounded-xl hover:bg-gray-50 transition-all text-center"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  How It Works
                </a>
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    window.dispatchEvent(new CustomEvent('openDemoModal'));
                  }}
                  className="text-slate-700 font-semibold text-lg py-3 px-4 rounded-xl hover:bg-gray-50 transition-all text-center"
                >
                  Book a Demo
                </button>
              </div>
              
              {/* Get Started button */}
              <Link 
                to="/login" 
                onClick={() => setMobileMenuOpen(false)}
                className="block"
              >
                <Button size="lg" className="w-full text-base">Get Started</Button>
              </Link>
              
              {/* Close button */}
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="mt-6 w-full py-3 text-slate-500 hover:text-slate-700 font-medium transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
