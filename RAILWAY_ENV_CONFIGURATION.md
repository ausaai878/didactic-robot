# Railway Environment Variables Configuration Guide

## 🎯 Complete Environment Setup for EduSuite OS

This guide provides the **EXACT VALUES** you need to configure for all three Railway services to work together properly.

---

## 📦 Service 1: PostgreSQL Database

**Service Name:** `Postgres` (or similar)

### Variables (Auto-configured by Railway):
✅ Railway automatically sets these when you create a PostgreSQL service:
- `DATABASE_URL` - automatically generated
- `PGHOST` - automatically generated
- `PGPORT` - automatically generated
- `PGUSER` - automatically generated
- `PGPASSWORD` - automatically generated
- `PGDATABASE` - automatically generated

**Action Required:** None - Railway handles this automatically.

---

## 🔧 Service 2: Backend Service

**Service Name:** `refreshing-wholeness` (your backend)
**Root Directory:** `backend`
**Start Command:** Auto-detected via `nixpacks.toml`

### Required Environment Variables:

#### 1. Database Connection
```
DATABASE_URL
```
**Value:** Variable Reference → Select `${{Postgres.DATABASE_URL}}`
**How to add:** 
- Click "+ New Variable"
- Select "Variable Reference"
- Choose your Postgres service
- Select `DATABASE_URL`

#### 2. JWT Authentication
```
JWT_SECRET
```
**Value:** `edusuite_os_jwt_secret_key_2024_production_secure_random_string_min_32_chars`
**Description:** Secret key for JWT token generation (keep this secure!)

```
JWT_EXPIRE
```
**Value:** `24h`
**Description:** JWT token expiration time

#### 3. Frontend URL (for CORS)
```
FRONTEND_URL
```
**Value:** `https://lavish-surprise-production-5b81.up.railway.app`
**Description:** Your Railway frontend URL (update after frontend deploys)

#### 4. Backend URL (for API calls)
```
BACKEND_URL
```
**Value:** `https://refreshing-wholeness-production.up.railway.app`
**Description:** Your Railway backend URL

#### 5. Cashfree Payment Gateway
```
CASHFREE_APP_ID
```
**Value:** `YOUR_CASHFREE_TEST_APP_ID` (Get from local CASHFREE_TEST_CREDENTIALS.txt file)
**Description:** Cashfree test App ID

```
CASHFREE_SECRET_KEY
```
**Value:** `YOUR_CASHFREE_TEST_SECRET_KEY` (Get from local CASHFREE_TEST_CREDENTIALS.txt file)
**Description:** Cashfree test Secret Key

```
CASHFREE_ENVIRONMENT
```
**Value:** `TEST`
**Description:** Use TEST for testing, PRODUCTION for live

#### 6. Server Configuration
```
NODE_ENV
```
**Value:** `production`
**Description:** Node environment mode

```
PORT
```
**Value:** `5000`
**Description:** Backend server port (Railway will override with $PORT)

#### 7. File Upload Configuration
```
MAX_FILE_SIZE
```
**Value:** `52428800`
**Description:** Max file upload size in bytes (50MB)

```
UPLOAD_DIR
```
**Value:** `uploads`
**Description:** Directory for file uploads (relative to backend root)

#### 8. Optional - Video Conferencing (Currently Disabled)
```
MEDIASOUP_ANNOUNCED_IP
```
**Value:** Leave empty or remove (mediasoup is in optionalDependencies)
**Description:** Not needed as video features are disabled on Railway

---

## 🎨 Service 3: Frontend Service

**Service Name:** `lavish-surprise` (your frontend)
**Root Directory:** `frontend`
**Build Command:** `npm run build`
**Start Command:** `npm run preview -- --host 0.0.0.0 --port $PORT`

### Required Environment Variables:

#### 1. Backend API URLs
```
VITE_API_URL
```
**Value:** `https://refreshing-wholeness-production.up.railway.app/api`
**Description:** Backend API endpoint

```
VITE_WS_URL
```
**Value:** `wss://refreshing-wholeness-production.up.railway.app`
**Description:** WebSocket connection URL (note: wss:// for secure websocket)

#### 2. Cashfree Payment (Frontend)
```
VITE_CASHFREE_APP_ID
```
**Value:** `YOUR_CASHFREE_TEST_APP_ID` (Same as backend - get from local CASHFREE_TEST_CREDENTIALS.txt)
**Description:** Cashfree App ID (for client-side SDK)

---

## 🔄 Configuration Steps

### Step 1: Configure Backend Service

1. Go to Railway Dashboard
2. Click on your backend service (`refreshing-wholeness`)
3. Go to **Variables** tab
4. Add each variable from the "Service 2: Backend Service" section above
5. For DATABASE_URL:
   - Click "+ New Variable"
   - Click "Variable Reference"
   - Select your Postgres service
   - Choose `DATABASE_URL`
6. Save all variables

### Step 2: Configure Frontend Service

1. Go to Railway Dashboard
2. Click on your frontend service (`lavish-surprise`)
3. Go to **Variables** tab
4. Add all three variables from "Service 3: Frontend Service" section:
   - `VITE_API_URL`
   - `VITE_WS_URL`
   - `VITE_CASHFREE_APP_ID`
5. Save all variables

### Step 3: Fix Frontend Build Settings

The frontend is failing because Railway is looking for a Dockerfile. Fix this:

1. Go to frontend service **Settings** tab
2. Scroll to **Build** section
3. Find "Builder" dropdown
4. Select **Nixpacks** (not Dockerfile)
5. Verify **Root Directory** is set to `frontend`
6. Save settings

### Step 4: Trigger Redeployment

1. Backend service: Click "Redeploy" button (or push to GitHub)
2. Wait for backend to be online
3. Frontend service: Click "Redeploy" button
4. Wait for frontend to be online

---

## ✅ Verification Checklist

### Backend Health Check:
```bash
curl https://refreshing-wholeness-production.up.railway.app/api/health
```
**Expected Response:**
```json
{"status":"ok","message":"Language LMS API is running"}
```

### Frontend Access:
Open in browser:
```
https://lavish-surprise-production-5b81.up.railway.app
```
**Expected:** Landing page loads with EduSuite OS branding

### Database Connection:
Check backend logs for:
```
✅ PostgreSQL connected successfully
✅ Migrations completed successfully
```

### Cashfree Integration:
Backend logs should show:
```
✅ Cashfree configured: TEST mode
```

---

## 🐛 Troubleshooting

### Frontend Build Fails with "Dockerfile not found"
**Solution:** Change Builder from "Dockerfile" to "Nixpacks" in frontend service settings

### Backend crashes with "getaddrinfo ENOTFOUND"
**Solution:** DATABASE_URL is not set. Use Variable Reference to connect to Postgres service

### CORS errors in browser console
**Solution:** Verify FRONTEND_URL in backend matches your actual frontend URL

### Payment errors
**Solution:** Verify CASHFREE_APP_ID and CASHFREE_SECRET_KEY are identical in both services

### WebSocket connection fails
**Solution:** Verify VITE_WS_URL uses `wss://` (not `ws://`) for secure connection

---

## 📋 Quick Copy-Paste Values

**NOTE:** Replace placeholder values with actual credentials from your local `CASHFREE_TEST_CREDENTIALS.txt` file before using.

### Backend Variables (10 total):
```
DATABASE_URL=${{Postgres.DATABASE_URL}}
JWT_SECRET=edusuite_os_jwt_secret_key_2024_production_secure_random_string_min_32_chars
JWT_EXPIRE=24h
FRONTEND_URL=https://lavish-surprise-production-5b81.up.railway.app
BACKEND_URL=https://refreshing-wholeness-production.up.railway.app
CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
CASHFREE_SECRET_KEY=YOUR_CASHFREE_TEST_SECRET_KEY
CASHFREE_ENVIRONMENT=TEST
NODE_ENV=production
PORT=5000
MAX_FILE_SIZE=52428800
UPLOAD_DIR=uploads
```

### Frontend Variables (3 total):
```
VITE_API_URL=https://refreshing-wholeness-production.up.railway.app/api
VITE_WS_URL=wss://refreshing-wholeness-production.up.railway.app
VITE_CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
```

---

## 🚀 Next Steps After Configuration

1. **Run Database Migrations** (happens automatically on first backend start)
2. **Create Admin User** (manually via backend API or SQL)
3. **Test Payment Flow** (use Cashfree test card)
4. **Update to Production** (when ready):
   - Change `CASHFREE_ENVIRONMENT` to `PRODUCTION`
   - Replace Cashfree credentials with production keys
   - Update webhook URLs in Cashfree dashboard

---

## 📞 Support Information

- **Phone:** +91 859-56-23-713
- **GitHub:** https://github.com/ausaai878/ideal-adventure
- **Backend URL:** https://refreshing-wholeness-production.up.railway.app
- **Frontend URL:** https://lavish-surprise-production-5b81.up.railway.app

---

**Last Updated:** July 1, 2026
**Status:** Ready for Deployment ✅
