import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import Button from '../components/Button';
import Input from '../components/Input';
import { useAuthStore } from '../stores/authStore';
import { authService } from '../services/authService';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  
  const [ipBlocked, setIpBlocked] = useState(false);
  const [blockedEmail, setBlockedEmail] = useState('');
  
  const getDeviceDetails = () => {
    // Generate web fallback UUID first as fallback in case native bridge fails
    let fallbackId = localStorage.getItem('edusuiteos_device_id');
    if (!fallbackId) {
      fallbackId = 'web_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
      localStorage.setItem('edusuiteos_device_id', fallbackId);
    }

    if (typeof window !== 'undefined' && window.AndroidBridge) {
      let nativeId = '';
      let nativeName = '';
      
      try {
        nativeId = window.AndroidBridge.getDeviceId();
      } catch (e) {
        console.error('Failed to get native deviceId:', e);
      }
      
      try {
        nativeName = window.AndroidBridge.getDeviceName();
      } catch (e) {
        console.error('Failed to get native deviceName:', e);
      }

      // If native bridge failed to return a valid device ID, use the persistent fallback ID
      return { 
        deviceId: nativeId && nativeId !== 'unknown' ? nativeId : fallbackId, 
        deviceName: nativeName || 'Android App' 
      };
    }

    // Web fallback
    let devName = 'Web Browser';
    if (typeof navigator !== 'undefined') {
      const ua = navigator.userAgent;
      if (ua.includes('Chrome')) devName = 'Chrome Browser';
      else if (ua.includes('Safari')) devName = 'Safari Browser';
      else if (ua.includes('Firefox')) devName = 'Firefox Browser';
      else if (ua.includes('Edge')) devName = 'Edge Browser';
      
      if (ua.includes('Windows')) devName += ' (Windows)';
      else if (ua.includes('Macintosh')) devName += ' (macOS)';
      else if (ua.includes('iPhone') || ua.includes('iPad')) devName += ' (iOS)';
      else if (ua.includes('Android')) devName += ' (Android)';
    }
    return { deviceId: fallbackId, deviceName: devName };
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    
    try {
      const { deviceId, deviceName } = getDeviceDetails();
      const data = await authService.login(email.trim().toLowerCase(), password, deviceId, deviceName);
      login(data.user, data.token);
      toast.success('Login successful!');
      navigate('/dashboard');
    } catch (error) {
      console.error('Login error:', error);
      if (error.response?.data?.code === 'IP_LOCKED' || error.response?.data?.code === 'DEVICE_LOCKED') {
        setBlockedEmail(error.response.data.email || email.trim().toLowerCase());
        setIpBlocked(true);
      } else {
        toast.error(error.response?.data?.error || 'Login failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  if (ipBlocked) {
    const whatsappUrl = `https://wa.me/918595623713?text=${encodeURIComponent(
      `Hi, I have an issue in logging in to my account. Email: ${blockedEmail}`
    )}`;

    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <Link to="/" className="inline-block">
              <img 
                src="/logo_horizontal.png" 
                alt="EduSuite OS" 
                className="h-20 sm:h-24 w-auto object-contain mx-auto"
              />
            </Link>
            <p className="text-gray-700 mt-4 font-medium">Device Restriction</p>
          </div>
          
          <div className="bg-white rounded-2xl p-6 sm:p-8 shadow-2xl border border-gray-100 text-center">
            <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-6 border border-red-100">
              <svg className="w-8 h-8 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            
            <h2 className="text-2xl font-bold text-gray-900 mb-2">Login Blocked</h2>
            <p className="text-gray-600 mb-6 text-sm leading-relaxed">
              You are trying to log in from a different device. To prevent account sharing, login is restricted to your registered device. Please contact the administrator to reset your device lock.
            </p>
            
            <div className="bg-red-50 rounded-xl p-3 mb-6 border border-red-100 inline-block text-xs font-semibold text-red-700">
              Email: <span className="underline">{blockedEmail}</span>
            </div>
            
            <div className="space-y-3">
              <a 
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 w-full bg-green-600 hover:bg-green-700 text-white font-semibold py-3 px-4 rounded-xl shadow-md transition duration-200"
              >
                <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                  <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.06 5.348 5.397.01 12.008.01c3.202.001 6.212 1.246 8.477 3.514 2.266 2.268 3.507 5.28 3.505 8.484-.004 6.657-5.34 11.997-11.953 11.997-2.005-.001-3.973-.502-5.724-1.455L0 24zm6.59-4.846c1.6.95 3.197 1.451 4.793 1.452 5.482 0 9.94-4.447 9.943-9.913 0-2.651-1.026-5.14-2.887-7.006C16.637 1.82 14.148.804 11.498.804c-5.493 0-9.952 4.453-9.955 9.922 0 1.905.524 3.766 1.517 5.395l-.995 3.634 3.73-.974.262.155zM16.58 13.06c-.3-.15-1.78-.88-2.05-.98-.28-.1-.48-.15-.68.15-.2.3-.78.98-.95 1.18-.18.2-.35.23-.65.08-1.35-.68-2.22-1.21-3.03-2.62-.22-.38.22-.35.63-1.17.06-.13.03-.25-.02-.35-.05-.1-.48-1.17-.66-1.6-.18-.43-.37-.37-.5-.38l-.43-.01c-.15 0-.38.05-.58.28-.2.23-.78.76-.78 1.86s.8 2.15.9 2.3c.1.15 1.58 2.44 3.84 3.41.54.23 1 .37 1.34.48.54.17 1.03.15 1.41.09.43-.06 1.78-.73 2.03-1.43.25-.7.25-1.29.18-1.42-.08-.13-.28-.2-.58-.35z"/>
                </svg>
                Contact Admin on WhatsApp
              </a>
              
              <button 
                onClick={() => {
                  setIpBlocked(false);
                  setPassword('');
                }}
                className="w-full text-sm font-semibold text-gray-500 hover:text-gray-700 py-2 border border-dashed border-gray-200 hover:border-gray-300 rounded-xl transition duration-200"
              >
                Back to Sign In
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">

      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <Link to="/" className="inline-block">
            <img 
              src="/logo_horizontal.png" 
              alt="EduSuite OS" 
              className="h-20 sm:h-24 w-auto object-contain mx-auto"
            />
          </Link>
          <p className="text-gray-700 mt-4 font-medium">Sign in to continue learning</p>
        </div>
        
        <div className="bg-white rounded-2xl p-6 sm:p-8 shadow-2xl border border-gray-100">
          <form onSubmit={handleSubmit} className="space-y-6">
            <Input
              label="Email"
              type="email"
              placeholder="your@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            
            <Input
              label="Password"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            
            <div className="flex items-center justify-start text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" className="rounded border-gray-300" />
                <span className="text-gray-600">Remember me</span>
              </label>
            </div>
            
            <Button type="submit" className="w-full shadow-lg" disabled={loading}>
              {loading ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
        </div>

        {/* Note for new users */}
        <div className="mt-5 p-4 bg-blue-50 border border-blue-100 rounded-xl text-center text-sm text-gray-700">
          <p>
            Don't have an account at EduSuite OS?{' '}
            <a href="/" className="text-primary font-bold hover:underline">
              Fill out the Demo Form
            </a>
            {' '}or contact us on{' '}
            <a
              href="https://wa.me/918595623713?text=Hi! I'm interested in learning a language at EduSuite OS."
              target="_blank"
              rel="noopener noreferrer"
              className="text-green-600 font-bold hover:underline"
            >
              WhatsApp
            </a>
            . We will get in touch with you shortly.
          </p>
        </div>
      </div>
    </div>
  );
}
