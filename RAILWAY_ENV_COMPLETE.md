# Railway Environment Variables - Complete Reference

## 🗄️ PostgreSQL Service

**Service Type**: Database → PostgreSQL  
**Auto-Generated**: Railway automatically creates `DATABASE_URL`

```bash
# Automatically provided by Railway
DATABASE_URL=postgresql://postgres:password@postgres.railway.internal:5432/railway
```

**No manual configuration needed!** Just copy this URL to backend service.

---

## 🔧 Backend Service

**Root Directory**: `backend` ⚠️ MUST BE SET IN SETTINGS

### Required Variables (9 total)

```bash
# ============================================
# DATABASE CONNECTION
# ============================================
# Copy from PostgreSQL service "Connect" tab
DATABASE_URL=postgresql://postgres:password@postgres.railway.internal:5432/railway

# ============================================
# AUTHENTICATION & SECURITY
# ============================================
# Generate a random 64-character string for production
# Example: openssl rand -base64 64
JWT_SECRET=change_this_to_a_very_long_random_string_minimum_32_characters_required

# ============================================
# SERVER CONFIGURATION
# ============================================
# Railway automatically provides PORT, but we set it explicitly
PORT=3000

# Set to production for optimizations
NODE_ENV=production

# ============================================
# CORS & FRONTEND
# ============================================
# IMPORTANT: Update this AFTER deploying frontend
# Copy the frontend URL from Railway (e.g., https://frontend-production-xxxx.up.railway.app)
FRONTEND_URL=https://your-frontend.railway.app

# ============================================
# PAYMENT GATEWAY (CASHFREE)
# ============================================
# Use test credentials from CASHFREE_TEST_CREDENTIALS.txt
# For production, use live credentials from Cashfree dashboard
CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
CASHFREE_SECRET_KEY=YOUR_CASHFREE_TEST_SECRET_KEY
CASHFREE_ENVIRONMENT=TEST

# For production:
# CASHFREE_APP_ID=your_live_app_id
# CASHFREE_SECRET_KEY=your_live_secret_key
# CASHFREE_ENVIRONMENT=PROD

# ============================================
# FILE UPLOADS
# ============================================
# Maximum file size (100MB = 104857600 bytes)
MAX_FILE_SIZE=104857600

# Upload directory (relative to backend root)
UPLOAD_DIR=./uploads
```

### Optional Variables

```bash
# Email configuration (if implementing email features)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-app-password

# Redis (if implementing caching)
REDIS_URL=redis://default:password@host:port
```

---

## 🎨 Frontend Service

**Root Directory**: `frontend` ⚠️ MUST BE SET IN SETTINGS

### Required Variables (3 total)

```bash
# ============================================
# BACKEND API CONNECTION
# ============================================
# Copy backend URL from Railway (e.g., https://backend-production-xxxx.up.railway.app)
VITE_API_URL=https://your-backend.railway.app

# ============================================
# WEBSOCKET CONNECTION
# ============================================
# Same as VITE_API_URL (backend handles both HTTP and WebSocket)
VITE_WS_URL=https://your-backend.railway.app

# ============================================
# PAYMENT GATEWAY (CASHFREE)
# ============================================
# Client-side SDK needs App ID (NOT secret key)
# Use same App ID as backend
VITE_CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID

# For production:
# VITE_CASHFREE_APP_ID=your_live_app_id
```

**⚠️ IMPORTANT**: 
- All frontend env vars MUST start with `VITE_`
- They are exposed to the browser (public)
- Never put secrets in frontend environment variables

---

## 🔄 Deployment Sequence

### 1️⃣ Deploy in This Order:
1. PostgreSQL (get DATABASE_URL)
2. Backend (use DATABASE_URL, placeholder for FRONTEND_URL)
3. Frontend (use backend URL)
4. Update backend's FRONTEND_URL with actual frontend URL

### 2️⃣ Why This Order?
- Backend needs database URL before it can start
- Frontend needs backend URL to make API calls
- Backend needs frontend URL for CORS configuration

---

## 📝 Quick Copy-Paste Templates

### Backend Variables (Copy to Railway Variables Tab)

```
DATABASE_URL=<from_postgresql_service>
JWT_SECRET=<generate_random_64_char_string>
PORT=3000
NODE_ENV=production
FRONTEND_URL=<will_update_after_frontend_deploy>
CASHFREE_APP_ID=<from_CASHFREE_TEST_CREDENTIALS.txt>
CASHFREE_SECRET_KEY=<from_CASHFREE_TEST_CREDENTIALS.txt>
CASHFREE_ENVIRONMENT=TEST
MAX_FILE_SIZE=104857600
UPLOAD_DIR=./uploads
```

### Frontend Variables (Copy to Railway Variables Tab)

```
VITE_API_URL=<backend_url_from_railway>
VITE_WS_URL=<backend_url_from_railway>
VITE_CASHFREE_APP_ID=<from_CASHFREE_TEST_CREDENTIALS.txt>
```

---

## 🔐 Security Best Practices

### JWT Secret Generation
```bash
# Generate secure random string (64 characters)
openssl rand -base64 64

# Or use Node.js
node -e "console.log(require('crypto').randomBytes(64).toString('base64'))"

# Or online: https://randomkeygen.com/
```

### Production Checklist
- ✅ Change JWT_SECRET to a unique random string
- ✅ Use Cashfree LIVE credentials (not TEST)
- ✅ Set CASHFREE_ENVIRONMENT to PROD
- ✅ Enable HTTPS (Railway provides this automatically)
- ✅ Configure proper CORS with actual frontend URL
- ✅ Set up monitoring and logging
- ✅ Configure backup strategy for PostgreSQL

---

## 🐛 Common Issues

### Backend won't start
```
ERROR: Check these variables are set:
- DATABASE_URL (must be valid PostgreSQL connection string)
- JWT_SECRET (minimum 32 characters)
- All Cashfree variables (APP_ID, SECRET_KEY, ENVIRONMENT)
```

### Frontend can't connect to backend
```
ERROR: CORS or network error
FIX: 
1. Check VITE_API_URL is correct (no trailing slash)
2. Verify FRONTEND_URL in backend matches actual frontend URL
3. Ensure backend is running (check /api/health endpoint)
```

### Payment gateway not loading
```
ERROR: Cashfree SDK initialization failed
FIX:
1. Check VITE_CASHFREE_APP_ID is set in frontend
2. Verify CASHFREE_APP_ID in backend matches frontend
3. Ensure Cashfree credentials are valid (test in Cashfree dashboard)
```

---

## 📞 Support

If environment variable issues persist:
1. Double-check variable names (case-sensitive!)
2. Ensure no extra spaces or quotes around values
3. Verify all required variables are set
4. Check Railway logs for specific error messages
5. Test each service health endpoint individually

---

## ✅ Variables Summary

| Service | Required Variables | Optional Variables |
|---------|-------------------|-------------------|
| PostgreSQL | 0 (auto-configured) | 0 |
| Backend | 9 | 2+ (email, redis) |
| Frontend | 3 | 0 |
| **TOTAL** | **12** | **2+** |

**Deployment Time**: ~10 minutes with all variables ready
