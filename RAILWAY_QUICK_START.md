# 🚂 Railway Deployment - Quick Start Guide

## ✅ GITHUB DEPLOYMENT: COMPLETE!

Your code is live at: https://github.com/ausaai878/ideal-adventure

---

## 🚂 DEPLOY TO RAILWAY NOW (15 Minutes)

### Step 1: Create Railway Project (2 min)

1. Go to: **https://railway.app/**
2. Click **"Login"** → Sign in with GitHub
3. Click **"New Project"**
4. Select **"Deploy from GitHub repo"**
5. Choose: **ausaai878/ideal-adventure**

---

### Step 2: Add PostgreSQL Database (1 min)

1. In your Railway project, click **"+ New"**
2. Select **"Database"** → **"PostgreSQL"**
3. Railway creates database automatically
4. Note: `DATABASE_URL` will be available as `${{Postgres.DATABASE_URL}}`

---

### Step 3: Deploy Backend (5 min)

#### Create Backend Service:
1. Click **"+ New"** → **"GitHub Repo"**
2. Select your repository
3. **Set Root Directory**: `/backend`
4. Click **"Add Service"**

#### Add Backend Environment Variables:
Click on backend service → **"Variables"** tab → Add these:

```
PORT=5001
NODE_ENV=production
DATABASE_URL=${{Postgres.DATABASE_URL}}
JWT_SECRET=<RUN: openssl rand -base64 32>
CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
CASHFREE_SECRET_KEY=YOUR_CASHFREE_TEST_SECRET_KEY
CASHFREE_ENVIRONMENT=TEST
BACKEND_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
FRONTEND_URL=<UPDATE_AFTER_FRONTEND_DEPLOYED>
```

**Get Cashfree credentials from**: `CASHFREE_TEST_CREDENTIALS.txt`

#### Generate Backend Domain:
1. Click on backend service → **"Settings"** tab
2. Click **"Generate Domain"**
3. **Copy the URL** (e.g., `backend-production-abc123.up.railway.app`)

---

### Step 4: Deploy Frontend (5 min)

#### Create Frontend Service:
1. Click **"+ New"** → **"GitHub Repo"**
2. Select your repository
3. **Set Root Directory**: `/frontend`
4. Set **Build Command**: `npm run build`
5. Set **Start Command**: `npm run preview`
6. Click **"Add Service"**

#### Add Frontend Environment Variables:
Click on frontend service → **"Variables"** tab → Add these:

```
VITE_API_URL=https://YOUR_BACKEND_DOMAIN/api
VITE_WS_URL=wss://YOUR_BACKEND_DOMAIN
VITE_CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
```

**Replace** `YOUR_BACKEND_DOMAIN` with the domain from Step 3.

**Example**:
```
VITE_API_URL=https://backend-production-abc123.up.railway.app/api
VITE_WS_URL=wss://backend-production-abc123.up.railway.app
```

#### Generate Frontend Domain:
1. Click on frontend service → **"Settings"** tab
2. Click **"Generate Domain"**
3. **Copy the URL** (e.g., `frontend-production-xyz789.up.railway.app`)

---

### Step 5: Update Backend FRONTEND_URL (1 min)

1. Go to **Backend Service** → **"Variables"** tab
2. Update `FRONTEND_URL` with your frontend domain
3. Railway will automatically redeploy

---

### Step 6: Run Database Migrations (2 min)

**Option A - Using Local psql:**
```bash
# Get DATABASE_URL from Railway PostgreSQL service
psql "YOUR_DATABASE_URL_FROM_RAILWAY" -f /home/cinnamon/Downloads/lms_code_new/backend/src/migrations/000_complete_schema.sql
```

**Option B - Using Railway CLI:**
```bash
npm i -g @railway/cli
railway login
railway link
railway run psql $DATABASE_URL -f backend/src/migrations/000_complete_schema.sql
```

**Option C - Using pgAdmin/DBeaver:**
1. Connect to Railway PostgreSQL using credentials
2. Run SQL file: `backend/src/migrations/000_complete_schema.sql`

---

### Step 7: Create Admin User (1 min)

Connect to database and run:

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

### Step 8: Test Platform (2 min)

1. **Open Frontend URL**: https://your-frontend.railway.app
2. **You should see**: EduSuite OS landing page
3. **Click "Get Started"**: Login page loads
4. **Login**: Use admin credentials
5. **Test Payment**: 
   - Go to "Courses"
   - Select a batch
   - Use test card: `4111 1111 1111 1111`

---

## ✅ DEPLOYMENT COMPLETE!

Your platform is now LIVE:

```
Frontend: https://your-frontend.railway.app
Backend: https://your-backend.railway.app
Database: Railway PostgreSQL (managed)
```

---

## 🎯 SERVICES OVERVIEW

```
Railway Project: EduSuite OS
│
├── PostgreSQL Database
│   └── DATABASE_URL provided automatically
│
├── Backend Service
│   ├── Root: /backend
│   ├── Port: 5001
│   ├── Domain: backend-production-xxx.railway.app
│   └── Environment Variables: 9 configured
│
└── Frontend Service
    ├── Root: /frontend
    ├── Domain: frontend-production-xxx.railway.app
    └── Environment Variables: 3 configured
```

---

## 🐛 TROUBLESHOOTING

### Backend Won't Start
- Check Railway logs
- Verify all environment variables are set
- Ensure `DATABASE_URL` is correct

### Frontend Can't Connect
- Check `VITE_API_URL` ends with `/api`
- Verify backend URL is correct
- Check CORS in backend

### Database Connection Failed
- Verify PostgreSQL service is running
- Check migrations ran successfully
- Try connecting with psql manually

### Payment Not Working
- Check Cashfree credentials
- Use test environment (TEST)
- Test card: `4111 1111 1111 1111`

---

## 📚 DETAILED DOCUMENTATION

- **RAILWAY_ENV_VARS.md** - All environment variables reference
- **🚀_START_HERE_DEPLOYMENT.md** - Complete deployment guide
- **GITHUB_DEPLOYMENT_GUIDE.md** - Detailed instructions

---

## 🔐 SECURITY NOTES

### Before Production:
1. Generate new `JWT_SECRET`: `openssl rand -base64 32`
2. Get Cashfree production credentials
3. Set `CASHFREE_ENVIRONMENT=PRODUCTION`
4. Configure webhook in Cashfree dashboard
5. Change admin password after first login

---

## 📞 NEED HELP?

**Contact**: +91 859-56-23-713  
**Email**: ausaai2190@fastmail.com  
**Repository**: https://github.com/ausaai878/ideal-adventure  

---

## 🎉 READY TO DEPLOY!

Follow the 8 steps above and your platform will be live in ~15 minutes!

**Start here**: https://railway.app/

---

**Last Updated**: June 30, 2026  
**Status**: Ready for Railway Deployment 🚀
