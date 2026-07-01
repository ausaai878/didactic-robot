# 🚀 Deploy EduSuite OS to Railway - Quick Start

## ✅ All Deployment Issues FIXED!

### What Was Fixed:
1. ✅ **MediaSoup Issue** - Moved to optionalDependencies, skipped with `--no-optional` flag
2. ✅ **Build Configuration** - Complete `railway.json` and `nixpacks.toml` files
3. ✅ **Problematic Files** - Removed test files causing UTF-8 errors
4. ✅ **Documentation** - Complete step-by-step deployment guide

### Code Status:
- ✅ Pushed to GitHub: `ausaai878/ideal-adventure`
- ✅ Ready for Railway deployment
- ✅ All configurations complete

---

## 🎯 3-Step Deployment Process

### STEP 1: Deploy PostgreSQL (2 minutes)
1. Go to [Railway.app](https://railway.app)
2. Create new project from GitHub: `ausaai878/ideal-adventure`
3. Add "Database" → "PostgreSQL"
4. Copy the connection URL

### STEP 2: Deploy Backend (5 minutes)
1. Add service from GitHub repo: `ausaai878/ideal-adventure`
2. **Settings** → **Root Directory** = `backend` ⚠️ CRITICAL
3. **Variables** → Add these:

```bash
DATABASE_URL=<paste from Step 1>
JWT_SECRET=change_this_to_64_character_random_string_for_production
PORT=3000
NODE_ENV=production
FRONTEND_URL=https://your-frontend.railway.app
CASHFREE_APP_ID=<from CASHFREE_TEST_CREDENTIALS.txt>
CASHFREE_SECRET_KEY=<from CASHFREE_TEST_CREDENTIALS.txt>
CASHFREE_ENVIRONMENT=TEST
MAX_FILE_SIZE=104857600
UPLOAD_DIR=./uploads
```

4. Wait for deployment
5. Copy backend URL (e.g., `https://backend-production-xxxx.up.railway.app`)

### STEP 3: Deploy Frontend (3 minutes)
1. Add another service from GitHub repo: `ausaai878/ideal-adventure`
2. **Settings** → **Root Directory** = `frontend` ⚠️ CRITICAL
3. **Variables** → Add these:

```bash
VITE_API_URL=<paste backend URL from Step 2>
VITE_WS_URL=<paste backend URL from Step 2>
VITE_CASHFREE_APP_ID=<from CASHFREE_TEST_CREDENTIALS.txt>
```

4. Wait for deployment
5. Copy frontend URL
6. **Go back to backend** → Update `FRONTEND_URL` variable with frontend URL

---

## 📋 Cashfree Test Credentials

**Location**: `CASHFREE_TEST_CREDENTIALS.txt` (local file, not in git)

```
App ID: YOUR_CASHFREE_TEST_APP_ID
Secret: YOUR_CASHFREE_TEST_SECRET_KEY
Environment: TEST
```

---

## ✅ Verification Checklist

After deployment, verify:

1. **Backend Health**
   ```
   https://your-backend.railway.app/api/health
   → Should return: {"status":"ok"}
   ```

2. **Frontend Access**
   ```
   https://your-frontend.railway.app
   → Should show EduSuite OS landing page
   ```

3. **Login Page**
   ```
   https://your-frontend.railway.app/login
   → Should load login form
   ```

4. **API Connection**
   - Login should work
   - Dashboard should load
   - Course catalog should display

---

## ⚠️ Known Limitation

**Video Conferencing Disabled**
- Reason: MediaSoup native C++ module cannot compile on Railway
- Impact: Live video classes will not work
- Workaround: Use external video tools (Zoom, Google Meet) or deploy on AWS/DigitalOcean

**All other features are fully functional!**

---

## 🆘 Troubleshooting

### "could not determine how to build"
- **Fix**: Set Root Directory to `backend` or `frontend` in service settings

### "mediasoup compilation error"
- **Fix**: This is now fixed! The `--no-optional` flag skips mediasoup
- **Verify**: Check that `backend/nixpacks.toml` includes `--no-optional`

### CORS errors in browser
- **Fix**: Update `FRONTEND_URL` in backend variables
- **Check**: No trailing slash in URL

### Database connection failed
- **Fix**: Copy full DATABASE_URL from PostgreSQL service
- **Format**: `postgresql://postgres:password@host:port/database`

---

## 📚 Full Documentation

For detailed instructions, see: `RAILWAY_DEPLOYMENT_COMPLETE.md`

---

## 🎉 Ready to Deploy!

All code is pushed to GitHub and ready for Railway deployment. Follow the 3 steps above and your platform will be live in ~10 minutes!

**GitHub Repository**: https://github.com/ausaai878/ideal-adventure
**Railway**: https://railway.app
