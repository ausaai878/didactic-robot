# 🔧 Railway Deployment Fix

## ⚠️ ISSUE: "Failed to build an image"

**Problem**: Railway tried to build from the repository root, but this is a monorepo where the actual applications are in subdirectories (`backend/` and `frontend/`).

**Solution**: Set the **Root Directory** for each service.

---

## ✅ FIXED: Configuration Files Added

I've added Railway configuration files to help with deployment:

- **`backend/railway.json`** - Backend service configuration
- **`frontend/railway.json`** - Frontend service configuration
- **`railway.toml`** - Monorepo documentation

---

## 🚀 HOW TO DEPLOY CORRECTLY

### **Step 1: Delete Failed Service (if any)**
1. In Railway dashboard, click on the failed service
2. Settings → Danger Zone → Delete Service
3. Confirm deletion

---

### **Step 2: Deploy Backend Service**

1. **Click "+ New"** in your Railway project
2. Select **"GitHub Repo"**
3. Choose: **ausaai878/ideal-adventure**
4. **IMMEDIATELY** go to **"Settings"** tab (don't wait for build)
5. Find **"Root Directory"** section
6. Set Root Directory to: **`backend`**
7. Verify these settings:
   ```
   Root Directory: backend
   Build Command: (auto-detected or leave empty)
   Start Command: npm start
   ```
8. Railway will automatically rebuild with correct directory

---

### **Step 3: Configure Backend Environment Variables**

Go to backend service → **"Variables"** tab → Add:

```env
PORT=5001
NODE_ENV=production
DATABASE_URL=${{Postgres.DATABASE_URL}}
JWT_SECRET=generate_with_openssl_rand_base64_32
CASHFREE_APP_ID=get_from_CASHFREE_TEST_CREDENTIALS_txt
CASHFREE_SECRET_KEY=get_from_CASHFREE_TEST_CREDENTIALS_txt
CASHFREE_ENVIRONMENT=TEST
BACKEND_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
FRONTEND_URL=will_update_after_frontend_deployed
```

**Generate JWT Secret**:
```bash
openssl rand -base64 32
```

**Get Cashfree credentials**: Check `CASHFREE_TEST_CREDENTIALS.txt` file locally

---

### **Step 4: Generate Backend Domain**

1. Backend service → **"Settings"** tab
2. Scroll to **"Networking"**
3. Click **"Generate Domain"**
4. **COPY THE URL** (e.g., `backend-production-abc123.up.railway.app`)
5. Save this URL for Step 6

---

### **Step 5: Deploy Frontend Service**

1. **Click "+ New"** in your Railway project
2. Select **"GitHub Repo"**
3. Choose: **ausaai878/ideal-adventure**
4. **IMMEDIATELY** go to **"Settings"** tab
5. Set **Root Directory** to: **`frontend`**
6. Set **Build Command** to: **`npm run build`**
7. Set **Start Command** to: **`npm run preview`**
8. Railway will deploy automatically

---

### **Step 6: Configure Frontend Environment Variables**

Go to frontend service → **"Variables"** tab → Add:

```env
VITE_API_URL=https://YOUR_BACKEND_DOMAIN_FROM_STEP4/api
VITE_WS_URL=wss://YOUR_BACKEND_DOMAIN_FROM_STEP4
VITE_CASHFREE_APP_ID=get_from_CASHFREE_TEST_CREDENTIALS_txt
```

**Example**:
```env
VITE_API_URL=https://backend-production-abc123.up.railway.app/api
VITE_WS_URL=wss://backend-production-abc123.up.railway.app
VITE_CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
```

---

### **Step 7: Generate Frontend Domain**

1. Frontend service → **"Settings"** tab
2. Click **"Generate Domain"**
3. **COPY THE URL** (e.g., `frontend-production-xyz789.up.railway.app`)

---

### **Step 8: Update Backend FRONTEND_URL**

1. Go to **Backend Service** → **"Variables"**
2. Update `FRONTEND_URL` with your frontend domain from Step 7
3. Railway will auto-redeploy

---

### **Step 9: Run Database Migrations**

**Option A - Using psql locally**:
```bash
# Get DATABASE_URL from Railway PostgreSQL service
psql "postgresql://postgres:PASSWORD@host:port/railway" -f /home/cinnamon/Downloads/lms_code_new/backend/src/migrations/000_complete_schema.sql
```

**Option B - Using Railway CLI**:
```bash
npm i -g @railway/cli
railway login
railway link
railway run psql $DATABASE_URL -f backend/src/migrations/000_complete_schema.sql
```

---

### **Step 10: Create Admin User**

Run this SQL in your Railway PostgreSQL:

```sql
INSERT INTO users (full_name, email, password_hash, role) 
VALUES (
  'Admin', 
  'admin@edusuiteos.com', 
  '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 
  'admin'
);
```

**Login Credentials**:
- Email: `admin@edusuiteos.com`
- Password: `password`

---

## ✅ FINAL RAILWAY SETUP

You should have **3 services**:

```
Railway Project
│
├── PostgreSQL Database
│   └── Managed by Railway
│
├── Backend Service
│   ├── Root Directory: backend
│   ├── Domain: backend-production-xxx.railway.app
│   └── 9 environment variables
│
└── Frontend Service
    ├── Root Directory: frontend
    ├── Domain: frontend-production-xxx.railway.app
    └── 3 environment variables
```

---

## 🎯 KEY POINT: ROOT DIRECTORY

**The most important step is setting the Root Directory IMMEDIATELY after adding the service.**

Without setting root directory:
- ❌ Railway scans repo root
- ❌ Finds only documentation files
- ❌ Cannot determine build system
- ❌ Build fails

With root directory set:
- ✅ Railway scans `backend/` or `frontend/`
- ✅ Finds `package.json`
- ✅ Detects Node.js/npm
- ✅ Build succeeds

---

## 🐛 TROUBLESHOOTING

### Build still fails after setting root directory?
- Check build logs for specific errors
- Verify `package.json` exists in the root directory
- Check Node.js version compatibility

### Backend starts but crashes?
- Check environment variables are all set
- Verify `DATABASE_URL` is correct
- Check Railway logs for error messages

### Frontend can't connect to backend?
- Verify `VITE_API_URL` ends with `/api`
- Check backend domain is correct
- Ensure backend is running (check Railway dashboard)

---

## 📞 NEED HELP?

**Contact**: +91 859-56-23-713  
**Repository**: https://github.com/ausaai878/ideal-adventure

---

**Status**: ✅ Configuration files added to repository  
**Next**: Pull latest code from GitHub and redeploy  
**Time**: ~15 minutes to complete deployment
