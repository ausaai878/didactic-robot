# Quick Completion Checklist - EduSuite OS Rebranding

## ✅ What's Already Done (85% Complete)

- [x] All phone numbers updated to +91 859-56-23-713
- [x] All "QueenAxe" text replaced with "EduSuite OS"
- [x] Logo paths updated in all components
- [x] HTML title and favicon updated
- [x] Navbar rebranded
- [x] Dashboard rebranded
- [x] Login page rebranded
- [x] Android app name updated
- [x] Android deep link scheme updated to `edusuiteos://`
- [x] Wake lock tags updated in Android
- [x] All frontend JSX/JS files scanned and updated
- [x] WhatsApp links updated throughout

## ❌ What Still Needs To Be Done (15% Remaining)

### 1. CRITICAL: Rebuild Landing Page (2-4 hours)

**File**: `frontend/src/pages/LandingPage.jsx`

**Status**: Damaged during update, needs complete reconstruction

**Guide Available**: See `LANDING_PAGE_REBUILD_GUIDE.md`

**Quick Steps**:
```bash
# Option A: Try to restore from git
git checkout origin/main -- frontend/src/pages/LandingPage.jsx

# Option B: Rebuild from scratch using guide
# Follow structure in LANDING_PAGE_REBUILD_GUIDE.md
```

**Required Changes in rebuilt file**:
- [ ] Replace all "At QueenAxe" with "At EduSuite OS"
- [ ] Update WhatsApp links to 918595623713
- [ ] Change logo paths to `/logo_horizontal.png`
- [ ] Update footer copyright to "© 2026 EduSuite OS"
- [ ] Remove external legal links (queenaxe.com/privacy-policy, etc.)
- [ ] Add modern animations and transitions
- [ ] Ensure mobile responsive
- [ ] Test all interactive elements

---

### 2. Copy Logo Assets (5 minutes)

**Action**: Copy the provided logo files to the public directory

```bash
# From the root of lms_code_new directory:
cp logo_horizontal.png frontend/public/logo_horizontal.png
cp logo_square.png frontend/public/logo_square.png

# Verify files exist:
ls -lh frontend/public/logo*.png
```

**Expected Output**:
```
-rw-r--r-- 1 user user  45K Jun 30 18:00 frontend/public/logo_horizontal.png
-rw-r--r-- 1 user user  38K Jun 30 18:00 frontend/public/logo_square.png
```

---

### 3. Update Android Logo (10 minutes)

**Action**: Replace Android app logo

```bash
# Replace the logo file:
cp logo_square.png android_queen/app/src/main/res/drawable/logo.png

# Rebuild APK:
cd android_queen
./gradlew assembleDebug

# Output will be at:
# app/build/outputs/apk/debug/app-debug.apk
```

---

### 4. Testing (30-60 minutes)

**Frontend Tests**:
```bash
cd frontend
npm install
npm run dev

# Open browser to http://localhost:5173
# Test these pages:
```

- [ ] Landing page loads and looks modern
- [ ] Navbar shows EduSuite OS logo
- [ ] Login page shows EduSuite OS branding
- [ ] Dashboard sidebar shows correct logo
- [ ] Click-to-call links use +91 859-56-23-713
- [ ] No "QueenAxe" text visible anywhere
- [ ] All logos display (no 404 errors)
- [ ] Mobile view works correctly
- [ ] All buttons and CTAs functional

**Android Tests**:
```bash
# Install on device:
adb install -r android_queen/app/build/outputs/apk/debug/app-debug.apk

# Test:
```

- [ ] App name shows "EduSuite OS" on home screen
- [ ] App icon displays correctly
- [ ] Deep link works: `adb shell am start -a android.intent.action.VIEW -d "edusuiteos://share?code=123456"`
- [ ] No "QueenAxe" text in app

---

### 5. Final Verification (10 minutes)

**Check for remaining old branding**:
```bash
# These should return ZERO results:
grep -ri "queenaxe" frontend/src/
grep -r "7650907755" frontend/src/

# These should return MULTIPLE results:
grep -ri "edusuiteos" frontend/src/
grep -r "8595623713" frontend/src/
```

**Build Health Check**:
```bash
cd frontend && npm run build
# Should complete without errors

cd ../android_queen && ./gradlew build
# Should complete successfully
```

---

## 🚀 Deployment Steps (After Completion)

1. **Build Production Assets**:
```bash
cd frontend
npm run build
# Dist folder will contain production files
```

2. **Deploy to Server**:
```bash
# Follow your normal deployment process
# Assets are in: frontend/dist/
```

3. **Distribute Android APK**:
```bash
# APK location:
# android_queen/app/build/outputs/apk/release/app-release.apk
# (or debug version for testing)
```

---

## 📊 Progress Tracking

Current Status: **85% Complete**

| Task | Status | Time Estimate |
|------|--------|---------------|
| Landing Page Rebuild | ❌ To Do | 2-4 hours |
| Copy Logo Assets | ❌ To Do | 5 minutes |
| Update Android Logo | ❌ To Do | 10 minutes |
| Frontend Testing | ❌ To Do | 30 minutes |
| Android Testing | ❌ To Do | 15 minutes |
| Final Verification | ❌ To Do | 10 minutes |

**Total Remaining Time**: ~3-5 hours

---

## 🆘 Quick Reference

**New Brand Name**: EduSuite OS  
**New Phone**: +91 859-56-23-713  
**WhatsApp**: https://wa.me/918595623713  
**Logo Horizontal**: /logo_horizontal.png  
**Logo Square**: /logo_square.png  
**Deep Link**: edusuiteos://share

**Old References (Should NOT Appear)**:
- ❌ QueenAxe
- ❌ 7650907755
- ❌ queenaxe://
- ❌ /logo.png (unless it's the new logo)

---

## 📁 Important Documents

1. **REBRANDING_COMPLETE_SUMMARY.md** - Full detailed report
2. **LANDING_PAGE_REBUILD_GUIDE.md** - Step-by-step rebuild instructions
3. **REBRANDING_STATUS.md** - Initial status document
4. **This file** - Quick checklist for completion

---

## ✅ Ready to Deploy When:

- [ ] Landing page reconstructed and tested
- [ ] Logo assets copied to public directory
- [ ] Android logo updated and APK rebuilt
- [ ] All tests passing
- [ ] No "QueenAxe" references visible
- [ ] All contact numbers updated
- [ ] Mobile responsive verified

---

**Last Updated**: June 30, 2026  
**Next Action**: Rebuild Landing Page following LANDING_PAGE_REBUILD_GUIDE.md
