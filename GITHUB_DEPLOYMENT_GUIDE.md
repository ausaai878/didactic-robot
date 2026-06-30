# 🚀 GitHub Deployment Guide

## ✅ Status: Repository Initialized & Ready to Push

Your code is committed and ready to be pushed to GitHub.

**Repository**: https://github.com/ausaai878/ideal-adventure

---

## 📦 What's Been Done

✅ Git repository initialized  
✅ Main branch created  
✅ All files committed (321 files, 72,458 lines)  
✅ Remote origin configured  
✅ Git credentials configured  

**Commit Message**:
```
Initial commit: EduSuite OS - Complete Language LMS Platform

- Full platform rebranding from QueenAxe to EduSuite OS
- Cashfree payment gateway integration (test mode configured)
- Modern landing page with premium design and animations
- Backend API with Node.js, Express, PostgreSQL
- Frontend with React 18, Vite, TailwindCSS
- Android mobile app with deep linking
- Live video conferencing with WebRTC
- Assignment tracking and H5P integration
- Real-time chat and messaging
- Complete documentation and testing guides
- Production-ready codebase

Version: 1.0.0
Status: Ready for Railway deployment
```

---

## 🔐 OPTION 1: Push with Personal Access Token (RECOMMENDED)

GitHub no longer accepts password authentication. Use a Personal Access Token instead:

### Step 1: Create GitHub Personal Access Token
1. Go to: https://github.com/settings/tokens
2. Click "Generate new token" → "Generate new token (classic)"
3. Set name: "EduSuite OS Deployment"
4. Select scopes: 
   - ✅ `repo` (Full control of private repositories)
   - ✅ `workflow` (if using GitHub Actions)
5. Click "Generate token"
6. **COPY THE TOKEN** (you won't see it again!)

### Step 2: Push to GitHub
```bash
cd /home/cinnamon/Downloads/lms_code_new

# Remove existing remote (with password)
git remote remove origin

# Add remote with token (replace YOUR_TOKEN_HERE)
git remote add origin https://YOUR_TOKEN_HERE@github.com/ausaai878/ideal-adventure.git

# Push to GitHub
git push -u origin main
```

**Example with token**:
```bash
git remote add origin https://ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx@github.com/ausaai878/ideal-adventure.git
git push -u origin main
```

---

## 🔐 OPTION 2: Push with GitHub CLI (EASIEST)

### Step 1: Install GitHub CLI
```bash
# macOS
brew install gh

# Linux
sudo apt install gh
```

### Step 2: Authenticate and Push
```bash
cd /home/cinnamon/Downloads/lms_code_new

# Login to GitHub
gh auth login
# Choose: GitHub.com → HTTPS → Yes (authenticate) → Login with browser

# Push to GitHub
git remote set-url origin https://github.com/ausaai878/ideal-adventure.git
git push -u origin main
```

---

## 🔐 OPTION 3: Push Manually via GitHub Web UI

If git push doesn't work, you can upload via GitHub web interface:

### Step 1: Create Archive
```bash
cd /home/cinnamon/Downloads/lms_code_new
tar -czf edusuiteos.tar.gz --exclude='.git' --exclude='node_modules' .
```

### Step 2: Upload to GitHub
1. Go to: https://github.com/ausaai878/ideal-adventure
2. Click "Add file" → "Upload files"
3. Drag `edusuiteos.tar.gz` or extract and upload folders
4. Commit directly to main branch

---

## ✅ Verify Deployment

After pushing, verify at:
```
https://github.com/ausaai878/ideal-adventure
```

You should see:
- ✅ 321 files
- ✅ README.md displayed on homepage
- ✅ All folders: frontend/, backend/, android_queen/
- ✅ Documentation files

---

## 📝 What's Committed

```
Total: 321 files, 72,458 lines of code

Key Directories:
- frontend/          React + Vite frontend
- backend/           Node.js + Express backend  
- android_queen/     Android mobile app
- docs/             Additional documentation
- nginx/            Nginx configuration
- server-scripts/   Deployment scripts

Documentation:
- README.md                      Main project README
- .env.example                   Environment variables template
- FINAL_PROJECT_STATUS.md        Complete project report
- START_TESTING_NOW.md           Quick testing guide
- CASHFREE_READY_TO_TEST.md     Payment testing guide
- REBRANDING_100_COMPLETE.md    Rebranding details
+ 20 more documentation files
```

---

## 🚂 Next: Deploy to Railway

Once code is pushed to GitHub, follow the Railway deployment guide below.

---

# 🚂 RAILWAY DEPLOYMENT GUIDE

## Prerequisites
- GitHub repository pushed (see above)
- Railway account: https://railway.app/

---

## 📦 STEP 1: Create Railway Project

1. Go to: https://railway.app/
2. Click "New Project"
3. Choose "Deploy from GitHub repo"
4. Select repository: **ausaai878/ideal-adventure**
5. Railway will detect the monorepo structure

---

## 🗄️ STEP 2: Add PostgreSQL Database

1. In your Railway project, click "+ New"
2. Select "Database" → "PostgreSQL"
3. Railway will create and provision the database
4. Copy the `DATABASE_URL` (you'll need this for backend)

Example:
```
postgresql://postgres:PASSWORD@containers-us-west-xxx.railway.app:7777/railway
```

---

## 🔧 STEP 3: Deploy Backend Service

### 3.1: Create Backend Service
1. Click "+ New" → "GitHub Repo" → Select your repository
2. Railway will ask for root directory
3. Set **Root Directory**: `/backend`
4. Railway will detect `package.json` automatically

### 3.2: Configure Backend Environment Variables

Go to backend service → "Variables" tab → Add these:

```env
# Server
PORT=5001
NODE_ENV=production

# Database (use Railway's DATABASE_URL)
DATABASE_URL=${{Postgres.DATABASE_URL}}

# JWT (generate a strong random string)
JWT_SECRET=your_random_32_char_jwt_secret_here

# Cashfree Payment Gateway (TEST MODE)
CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
CASHFREE_SECRET_KEY=YOUR_CASHFREE_TEST_SECRET_KEY
CASHFREE_ENVIRONMENT=TEST

# URLs (update after deployment)
BACKEND_URL=${{RAILWAY_PUBLIC_DOMAIN}}
FRONTEND_URL=https://your-frontend-url.railway.app
```

**Important**: 
- Railway provides `${{Postgres.DATABASE_URL}}` automatically
- Replace `FRONTEND_URL` after deploying frontend
- Generate secure `JWT_SECRET`: `openssl rand -base64 32`

### 3.3: Generate Domain
1. Go to backend service → "Settings" tab
2. Click "Generate Domain"
3. Copy the URL (e.g., `https://backend-production-xxxx.up.railway.app`)
4. Update `BACKEND_URL` variable with this URL

### 3.4: Deploy Backend
Railway will automatically deploy. Wait for:
```
✅ Build successful
✅ Deployment live
```

---

## 🎨 STEP 4: Deploy Frontend Service

### 4.1: Create Frontend Service
1. Click "+ New" → "GitHub Repo" → Select your repository
2. Set **Root Directory**: `/frontend`
3. Railway will detect `package.json`

### 4.2: Configure Frontend Environment Variables

Go to frontend service → "Variables" tab → Add these:

```env
# API URLs (use backend domain from Step 3.3)
VITE_API_URL=https://backend-production-xxxx.up.railway.app/api
VITE_WS_URL=wss://backend-production-xxxx.up.railway.app

# Cashfree (TEST MODE)
VITE_CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
```

**Replace** `backend-production-xxxx.up.railway.app` with your actual backend URL from Step 3.3.

### 4.3: Configure Build Settings
1. Go to frontend service → "Settings" tab
2. Set **Build Command**: `npm run build`
3. Set **Start Command**: `npm run preview` or leave empty
4. Or use Railway's static site hosting

### 4.4: Generate Domain
1. Go to frontend service → "Settings" tab
2. Click "Generate Domain"
3. Copy the URL (e.g., `https://frontend-production-xxxx.up.railway.app`)

### 4.5: Update Backend FRONTEND_URL
1. Go back to backend service → "Variables"
2. Update `FRONTEND_URL` with the frontend domain
3. Redeploy backend

### 4.6: Deploy Frontend
Railway will automatically deploy. Wait for:
```
✅ Build successful
✅ Deployment live
```

---

## 🗄️ STEP 5: Run Database Migrations

### Option A: Using Railway CLI
```bash
# Install Railway CLI
npm i -g @railway/cli

# Login
railway login

# Link to project
railway link

# Run migrations
railway run psql $DATABASE_URL -f backend/src/migrations/000_complete_schema.sql
```

### Option B: Using Web Console
1. Go to PostgreSQL service → "Data" tab
2. Click "Connect"
3. Copy the `DATABASE_URL`
4. Run locally:
```bash
psql "postgresql://postgres:PASSWORD@containers-us-west-xxx.railway.app:7777/railway" -f /home/cinnamon/Downloads/lms_code_new/backend/src/migrations/000_complete_schema.sql
```

### Option C: Using pgAdmin or DBeaver
1. Connect to Railway PostgreSQL using credentials
2. Open SQL editor
3. Run the migration file: `backend/src/migrations/000_complete_schema.sql`

---

## ✅ STEP 6: Verify Deployment

### Test Backend
```bash
curl https://backend-production-xxxx.up.railway.app/api/health
```

Expected response:
```json
{"status": "ok", "timestamp": "2026-06-30T..."}
```

### Test Frontend
1. Open: `https://frontend-production-xxxx.up.railway.app`
2. You should see the EduSuite OS landing page
3. Click "Get Started" → Login page should load
4. Test login (create admin user first)

### Create Admin User
```bash
# Using Railway CLI
railway run node backend/create_admin.js

# Or connect to database and run:
INSERT INTO users (full_name, email, password_hash, role) 
VALUES ('Admin', 'admin@edusuiteos.com', 
        '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 
        'admin');
-- Password: password
```

---

## 💳 STEP 7: Test Payment Flow

1. Login to platform
2. Navigate to "Courses"
3. Select a batch and try enrolling
4. Cashfree modal should open
5. Use test card:
   ```
   Card: 4111 1111 1111 1111
   CVV: 123
   Expiry: 12/25
   ```
6. Payment should succeed
7. Enrollment should be created

---

## 🔒 STEP 8: Production Configuration

### When Ready for Production

#### 1. Cashfree Production Credentials
1. Sign up at: https://www.cashfree.com
2. Complete KYC verification
3. Get production credentials from dashboard
4. Update environment variables:
```env
CASHFREE_APP_ID=your_production_app_id
CASHFREE_SECRET_KEY=your_production_secret_key
CASHFREE_ENVIRONMENT=PRODUCTION
```

#### 2. Configure Cashfree Webhook
1. Go to Cashfree Dashboard → Developers → Webhooks
2. Add webhook URL:
   ```
   https://your-backend.railway.app/api/payments/webhook
   ```
3. Select events: Payment Success, Payment Failed, Refund
4. Save webhook

#### 3. Security Checklist
- [ ] Change `JWT_SECRET` to strong random string
- [ ] Update Cashfree to production credentials
- [ ] Set `NODE_ENV=production`
- [ ] Enable HTTPS only (Railway provides this)
- [ ] Configure CORS for your frontend domain
- [ ] Set up database backups in Railway
- [ ] Monitor logs and error tracking
- [ ] Set up custom domain (optional)

---

## 📊 RAILWAY SERVICES SUMMARY

After deployment, you should have:

```
Railway Project: EduSuite OS
│
├── 🗄️ PostgreSQL Database
│   └── Port: 7777 (internal)
│   └── DATABASE_URL: postgresql://...
│
├── 🔧 Backend Service
│   ├── Root: /backend
│   ├── Port: 5001
│   ├── Domain: backend-production-xxxx.up.railway.app
│   └── Environment: 10+ variables set
│
└── 🎨 Frontend Service
    ├── Root: /frontend
    ├── Domain: frontend-production-xxxx.up.railway.app
    └── Environment: 3 variables set
```

---

## 🎯 ENVIRONMENT VARIABLES CHECKLIST

### Backend Variables (Required)
- [x] PORT=5001
- [x] NODE_ENV=production
- [x] DATABASE_URL=${{Postgres.DATABASE_URL}}
- [x] JWT_SECRET=<random_32_char_string>
- [x] CASHFREE_APP_ID=<app_id>
- [x] CASHFREE_SECRET_KEY=<secret_key>
- [x] CASHFREE_ENVIRONMENT=TEST (or PRODUCTION)
- [x] BACKEND_URL=<railway_backend_domain>
- [x] FRONTEND_URL=<railway_frontend_domain>

### Frontend Variables (Required)
- [x] VITE_API_URL=<backend_url>/api
- [x] VITE_WS_URL=wss://<backend_url>
- [x] VITE_CASHFREE_APP_ID=<app_id>

---

## 🐛 Troubleshooting

### Backend Won't Start
- Check logs in Railway dashboard
- Verify DATABASE_URL is set
- Ensure database migrations ran
- Check JWT_SECRET is set

### Frontend Can't Connect to Backend
- Verify VITE_API_URL is correct
- Check CORS settings in backend
- Ensure backend is running
- Check backend logs for errors

### Database Connection Failed
- Verify PostgreSQL service is running
- Check DATABASE_URL format
- Ensure migrations ran successfully
- Try connecting with psql manually

### Payment Integration Not Working
- Check Cashfree credentials
- Verify CASHFREE_ENVIRONMENT matches credentials (TEST/PRODUCTION)
- Check browser console for errors
- Ensure webhook URL is configured

---

## 📞 Support

**Platform**: EduSuite OS  
**Repository**: https://github.com/ausaai878/ideal-adventure  
**Contact**: +91 859-56-23-713  
**Email**: ausaai2190@fastmail.com  

---

## 🎉 Deployment Complete!

Once all services are running:

✅ Frontend: https://your-frontend.railway.app  
✅ Backend: https://your-backend.railway.app  
✅ Database: Connected and migrated  
✅ Payments: Cashfree integrated (test mode)  
✅ Status: **PRODUCTION READY** 🚀

---

**Last Updated**: June 30, 2026  
**Version**: 1.0.0  
**Status**: Ready for Railway Deployment
