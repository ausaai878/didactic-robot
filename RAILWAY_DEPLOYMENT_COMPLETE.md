# EduSuite OS - Complete Railway Deployment Guide

## 🎯 Overview
This guide provides complete, step-by-step instructions for deploying the EduSuite OS platform to Railway.

## ✅ Pre-Deployment Fixes Applied

### 1. MediaSoup Dependency Fix
- **Problem**: MediaSoup (C++ native module) cannot compile on Railway's Alpine Linux
- **Solution**: Moved `mediasoup` to `optionalDependencies` in `backend/package.json`
- **Impact**: Video conferencing features will be disabled on Railway deployment
- **Build Command**: Uses `--no-optional` flag to skip mediasoup installation

### 2. Problematic Files Removed
- Removed `test.ts`, `test.mp4`, `*.exp` files that caused UTF-8 errors
- Updated `.gitignore` to prevent future issues

### 3. Configuration Files Completed
- ✅ `backend/railway.json` - Full production configuration
- ✅ `frontend/railway.json` - Full production configuration
- ✅ `backend/nixpacks.toml` - Build optimization with `--no-optional`
- ✅ `frontend/nixpacks.toml` - Production build settings

## 🚀 Railway Deployment Steps

### STEP 1: Create Railway Project
1. Go to [Railway.app](https://railway.app)
2. Click "New Project"
3. Select "Deploy from GitHub repo"
4. Choose: `ausaai878/ideal-adventure`

### STEP 2: Deploy PostgreSQL Database
1. In your Railway project, click "+ New"
2. Select "Database" → "PostgreSQL"
3. Wait for provisioning (2-3 minutes)
4. Note the connection URL from the "Connect" tab

### STEP 3: Deploy Backend Service

#### 3.1 Create Backend Service
1. Click "+ New" → "GitHub Repo"
2. Select `ausaai878/ideal-adventure`
3. **CRITICAL**: In Settings → Set **Root Directory** to `backend`

#### 3.2 Configure Backend Environment Variables
Go to Variables tab and add:

```bash
# Database (use Railway's PostgreSQL connection URL)
DATABASE_URL=postgresql://postgres:password@postgres.railway.internal:5432/railway

# JWT Secret (generate a random 64-character string)
JWT_SECRET=your_super_secret_jwt_key_minimum_32_characters_long_change_this

# Server Configuration
PORT=3000
NODE_ENV=production

# CORS (will be updated after frontend deployment)
FRONTEND_URL=https://your-frontend.railway.app

# Cashfree Payment Gateway (use credentials from local CASHFREE_TEST_CREDENTIALS.txt file)
CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
CASHFREE_SECRET_KEY=YOUR_CASHFREE_TEST_SECRET_KEY
CASHFREE_ENVIRONMENT=TEST

# File Upload Limits
MAX_FILE_SIZE=104857600
UPLOAD_DIR=./uploads
```

#### 3.3 Deploy Backend
1. Railway will automatically deploy after setting root directory
2. Monitor the build logs for errors
3. Build should complete in 3-5 minutes
4. Note the backend URL: `https://your-backend.railway.app`

### STEP 4: Deploy Frontend Service

#### 4.1 Create Frontend Service
1. Click "+ New" → "GitHub Repo"
2. Select `ausaai878/ideal-adventure` again
3. **CRITICAL**: In Settings → Set **Root Directory** to `frontend`

#### 4.2 Configure Frontend Environment Variables
Go to Variables tab and add:

```bash
# Backend API URL (from Step 3.3)
VITE_API_URL=https://your-backend.railway.app

# WebSocket URL (same as backend)
VITE_WS_URL=https://your-backend.railway.app

# Cashfree (for client-side SDK)
VITE_CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
```

#### 4.3 Deploy Frontend
1. Railway will automatically deploy
2. Build should complete in 2-4 minutes
3. Note the frontend URL: `https://your-frontend.railway.app`

### STEP 5: Update Backend CORS

1. Go back to Backend service → Variables
2. Update `FRONTEND_URL` with your actual frontend URL:
   ```bash
   FRONTEND_URL=https://your-frontend.railway.app
   ```
3. Backend will automatically redeploy

### STEP 6: Initialize Database

#### 6.1 Run Migrations
1. In Backend service, go to "Settings" tab
2. Scroll to "Deploy Trigger"
3. Open the service URL: `https://your-backend.railway.app/api/health`
4. Should return: `{"status":"ok"}`

#### 6.2 Create Admin User
Use Railway's terminal feature:
1. Click on Backend service
2. Go to "Deployments" tab
3. Click "View Logs" on latest deployment
4. Click "Terminal" icon (if available)

Or use Railway CLI:
```bash
railway run node backend/create_admin.js
```

**Manual Alternative**: Create admin via SQL
```sql
INSERT INTO users (username, email, password_hash, role, is_active)
VALUES (
  'admin',
  'admin@edusuiteos.com',
  '$2a$10$encrypted_password_hash_here',
  'admin',
  true
);
```

### STEP 7: Verify Deployment

#### Backend Health Check
```bash
curl https://your-backend.railway.app/api/health
# Should return: {"status":"ok"}
```

#### Frontend Access
1. Open `https://your-frontend.railway.app`
2. Should see EduSuite OS landing page
3. Click "Login" → Should load login page
4. Try admin credentials

#### Test API Connection
```bash
curl https://your-backend.railway.app/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123"}'
```

## 📋 Post-Deployment Checklist

- [ ] Backend deployed and healthy
- [ ] Frontend deployed and accessible
- [ ] Database connected and migrations applied
- [ ] Admin user created
- [ ] CORS configured correctly
- [ ] Payment gateway test mode working
- [ ] File uploads working
- [ ] Login/authentication working
- [ ] Student dashboard accessible
- [ ] Teacher dashboard accessible
- [ ] Course enrollment working
- [ ] Payment flow working (test mode)

## ⚠️ Known Limitations

### Video Conferencing Disabled
- **Reason**: MediaSoup native module cannot compile on Railway
- **Impact**: Live class video conferencing will not work
- **Workaround Options**:
  1. Use external video conferencing (Zoom, Google Meet)
  2. Deploy on a different platform (AWS, DigitalOcean) with full C++ compiler support
  3. Use Railway's private networking to connect to a separate WebRTC server

### File Storage
- Railway uses ephemeral storage
- **Recommendation**: Integrate cloud storage (AWS S3, Cloudflare R2)
- Files uploaded will persist only within deployment lifecycle

## 🔧 Troubleshooting

### Build Fails: "could not determine how to build"
- **Fix**: Ensure Root Directory is set to `backend` or `frontend`

### Build Fails: MediaSoup compilation error
- **Fix**: Verify `--no-optional` flag in `backend/nixpacks.toml`
- **Check**: `optionalDependencies` in `backend/package.json`

### Database Connection Error
- **Check**: `DATABASE_URL` environment variable
- **Verify**: PostgreSQL service is running
- **Test**: Use Railway's internal connection string

### CORS Errors
- **Fix**: Update `FRONTEND_URL` in backend environment variables
- **Verify**: No trailing slash in URLs

### 502 Bad Gateway
- **Cause**: Backend not responding
- **Check**: Backend logs for errors
- **Verify**: Health check endpoint working

## 📞 Support

If deployment issues persist:
1. Check Railway build logs carefully
2. Verify all environment variables are set
3. Ensure root directory is correctly configured
4. Review this guide step-by-step

## 🎉 Success!

Once deployed, your EduSuite OS platform will be live at:
- **Frontend**: `https://your-frontend.railway.app`
- **Backend**: `https://your-backend.railway.app`
- **Admin Panel**: `https://your-frontend.railway.app/admin`

All features except video conferencing are fully functional!
