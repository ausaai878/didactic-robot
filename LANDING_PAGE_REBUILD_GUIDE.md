# Landing Page Rebuild Guide for EduSuite OS

## Issue
The LandingPage.jsx file was damaged during the rebranding process and needs to be rebuilt from scratch or restored from backup.

## Required Structure

The landing page should contain these main sections:

### 1. Imports
```javascript
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Button from '../components/Button';
import Badge from '../components/Badge';
import Card from '../components/Card';
import DemoRequestModal from '../components/DemoRequestModal';
import toast from 'react-hot-toast';
```

### 2. LanguageModal Component
- Shows language details and available batches
- WhatsApp button using: `https://wa.me/918595623713`
- Demo booking form
- All levels display with enrollment options

### 3. HeroSection Component
**Updated Text**:
- Title: "Upgrade Your Language Skills with Top-Rated Tutors in India, Learn, Speak, and Succeed"
- Description: "At **EduSuite OS**, we help you learn languages with confidence through live, expert-led classes..."
- CTA Buttons: "Get Started" and "Book a Free Demo"
- Use logo: `/logo_horizontal.png`

### 4. CertificationsSection
- ISO 9001:2015 Certificate
- MSME Registration
- Modern card-based design

### 5. LanguagesSection
- Fetches from API: `${import.meta.env.VITE_API_URL}/languages`
- Displays all available languages
- Grid layout with language cards
- "Get Info" button opens LanguageModal

### 6. FeaturesSection
**Features to highlight**:
- 🎥 Live Classes
- 📝 Assignment Tracking
- 💬 Class Chat
- 📊 Progress Reports

**Modern enhancements needed**:
- Add subtle animations on scroll
- Hover effects with smooth transitions
- Premium color gradients
- Interactive SVG illustrations

### 7. BenefitsSection
**Title**: "Benefits of Learning with EduSuite OS"

**Benefits**:
1. 🎓 Learn from India's Best Tutors
2. 🗣️ Focus on Speaking & Real Communication
3. 📚 Structured Courses for All Levels
4. 🏠 Flexible Learning from Home
5. 🤝 Personalized Guidance & Support
6. 🌍 Multiple Language Options
7. 💰 Affordable & Value for Money

### 8. Footer Component
**Updated Content**:
- Logo: `/logo_horizontal.png` (not `/logo.png`)
- **Remove these external links**: 
  - ~~Privacy Policy: `https://queenaxe.com/privacy-policy/`~~
  - ~~Terms of Service: `https://queenaxe.com/terms/`~~
  - ~~Contact Us: `https://queenaxe.com/contact/`~~
- **Replace with**: Placeholder links or non-functional display elements
- Copyright: "© 2026 **EduSuite OS**. All rights reserved."

### 9. Main LandingPage Component
```javascript
export default function LandingPage() {
  const [showDemoModal, setShowDemoModal] = useState(false);

  useEffect(() => {
    const handleOpenDemo = () => setShowDemoModal(true);
    window.addEventListener('openDemoModal', handleOpenDemo);
    return () => window.removeEventListener('openDemoModal', handleOpenDemo);
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-b from-white to-gray-50">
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
```

## Modern Design Enhancements

### Animations & Transitions
1. **Scroll Animations**: Use Intersection Observer for fade-in effects
2. **Hover States**: Smooth scale transitions on cards
3. **Button Effects**: Ripple or glow effects on primary CTAs
4. **Loading States**: Skeleton screens for language data
5. **Parallax**: Subtle background movement on hero section

### Premium Visual Elements
1. **Gradients**: Soft, modern color transitions
2. **Shadows**: Layered shadows for depth
3. **Border Radius**: Generous rounding for modern feel
4. **Typography**: Bold headlines with proper hierarchy
5. **Spacing**: Generous whitespace for breathability
6. **Icons**: Animated SVG illustrations
7. **Glass morphism**: Backdrop blur effects on modals

### Responsive Design
- Mobile-first approach
- Breakpoints: sm (640px), md (768px), lg (1024px), xl (1280px)
- Touch-friendly button sizes on mobile
- Optimized images for different screen sizes

## Critical Updates Checklist

- [ ] All "QueenAxe" → "EduSuite OS"
- [ ] All "At QueenAxe" → "At EduSuite OS"
- [ ] WhatsApp number: `918595623713`
- [ ] Logo: `/logo_horizontal.png`
- [ ] Footer logo: `/logo_horizontal.png`
- [ ] Copyright: "© 2026 EduSuite OS"
- [ ] Remove external legal links
- [ ] Add modern animations
- [ ] Implement smooth transitions
- [ ] Premium color palette
- [ ] Interactive elements
- [ ] Scroll effects
- [ ] Mobile responsive
- [ ] Performance optimized

## Recommended CSS Additions

```css
/* Smooth scroll behavior */
html {
  scroll-behavior: smooth;
}

/* Fade in animation */
@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.fade-in {
  animation: fadeIn 0.6s ease-out forwards;
}

/* Hover lift effect */
.hover-lift {
  transition: transform 0.3s ease, box-shadow 0.3s ease;
}

.hover-lift:hover {
  transform: translateY(-8px);
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
}

/* Gradient text */
.gradient-text {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
```

## Testing Checklist

- [ ] All sections render correctly
- [ ] Language modal opens and closes
- [ ] Demo form submits successfully
- [ ] WhatsApp links work with new number
- [ ] Responsive on mobile, tablet, desktop
- [ ] Animations perform smoothly
- [ ] Images load correctly
- [ ] No console errors
- [ ] SEO meta tags present
- [ ] Accessibility compliant

## Next Developer Action

**Option 1**: Restore from git/backup if available
**Option 2**: Rebuild file following this structure
**Option 3**: Use a code generation tool to reconstruct based on this specification

The file should be approximately 670 lines when complete.
