# 🚂 RAILWAY DEPLOYMENT - STEP BY STEP INSTRUCTIONS

## ⚠️ CRITICAL: You MUST set Root Directory in Railway UI

The error you're seeing is because Railway is trying to build from the repository root. **Configuration files alone won't fix this - you MUST set the Root Directory in Railway dashboard.**

---

## ✅ CORRECT DEPLOYMENT STEPS

### STEP 1: Delete Any Failed Services

1. Go to Railway dashboard
2. Click on any failed services
3. Settings → Danger → Delete Service
4. Confirm deletion

---

### STEP 2: Deploy Backend Service

#### A. Create Service
1. Click **"+ New"** in your Railway project
2. Select **"GitHub Repo"**
3. Choose: **ausaai878/ideal-adventure**
4. Railway will start building (it will fail - this is expected)

#### B. IMMEDIATELY Set Root Directory
**This is the most important step!**

1. Click on the newly created service
2. Click **"Settings"** tab (left sidebar)
3. Scroll down to **"Service"** section
4. Find **"Root Directory"** field
5. Click the field and type: **`backend`**
6. Press Enter or click away (auto-saves)

#### C. Trigger Redeploy
1. Click **"Deployments"** tab (left sidebar)
2. Click the **"⋯"** menu on the latest deployment
3. Click **"Redeploy"**

OR

1. Go to **"Settings"** tab
2. Scroll to bottom
3. Click **"Redeploy"** button

---

### STEP 3: Add Backend Environment Variables

**IMPORTANT**: Add these BEFORE the build completes for faster deployment.

1. Click on backend service
2. Click **"Variables"** tab
3. Click **"+ New Variable"** for each:

```env
PORT=5001
NODE_ENV=production
DATABASE_URL=${{Postgres.DATABASE_URL}}
JWT_SECRET=YOUR_GENERATED_SECRET_HERE
CASHFREE_APP_ID=YOUR_TEST_APP_ID
CASHFREE_SECRET_KEY=YOUR_TEST_SECRET_KEY
CASHFREE_ENVIRONMENT=TEST
BACKEND_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
FRONTEND_URL=will_update_later
```

**Generate JWT_SECRET**:
```bash
openssl rand -base64 32
```

4. Railway will auto-redeploy after adding variables

---

### STEP 4: Generate Backend Domain

1. Backend service → **"Settings"** tab
2. Scroll to **"Networking"** section
3. Under **"Public Networking"**, click **"Generate Domain"**
4. **COPY THE DOMAIN** (example: `backend-production-abc123.up.railway.app`)
5. Save this URL for Step 6

---

### STEP 5: Deploy Frontend Service

#### A. Create Service
1. Click **"+ New"** in your Railway project
2. Select **"GitHub Repo"**
3. Choose: **ausaai878/ideal-adventure**

#### B. IMMEDIATELY Set Root Directory
1. Click on the newly created service
2. Click **"Settings"** tab
3. Find **"Root Directory"** field
4. Type: **`frontend`**
5. Press Enter (auto-saves)

#### C. Set Build & Start Commands (Optional but recommended)
Still in Settings:
1. Find **"Build Command"** → Type: `npm run build`
2. Find **"Start Command"** → Type: `npm run preview -- --host 0.0.0.0 --port $PORT`

#### D. Trigger Redeploy
1. Click **"Deployments"** → Click **"⋯"** → **"Redeploy"**

---

### STEP 6: Add Frontend Environment Variables

1. Click on frontend service
2. Click **"Variables"** tab  
3. Add these (replace YOUR_BACKEND_DOMAIN with domain from Step 4):

```env
VITE_API_URL=https://YOUR_BACKEND_DOMAIN/api
VITE_WS_URL=wss://YOUR_BACKEND_DOMAIN
VITE_CASHFREE_APP_ID=YOUR_TEST_APP_ID
```

**Example**:
```env
VITE_API_URL=https://backend-production-abc123.up.railway.app/api
VITE_WS_URL=wss://backend-production-abc123.up.railway.app
VITE_CASHFREE_APP_ID=YOUR_TEST_APP_ID
```

---

### STEP 7: Update Backend FRONTEND_URL

1. Go to **Backend Service**
2. Click **"Variables"** tab
3. Find `FRONTEND_URL` variable
4. Click to edit
5. Enter your frontend domain from Railway
6. Example: `https://frontend-production-xyz789.up.railway.app`
7. Railway auto-redeploys

---

### STEP 8: Run Database Migrations

**Get DATABASE_URL from Railway**:
1. Click on **PostgreSQL** service
2. Click **"Variables"** tab
3. Copy the `DATABASE_URL` value

**Run migration locally**:
```bash
psql "YOUR_DATABASE_URL" -f /home/cinnamon/Downloads/lms_code_new/backend/src/migrations/000_complete_schema.sql
```

---

### STEP 9: Create Admin User

Connect to Railway PostgreSQL and run:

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

## 🎯 VISUAL GUIDE: Where to Set Root Directory

```
Railway Dashboard
│
├── Click on Service
│   │
│   ├── Settings Tab (left sidebar)
│   │   │
│   │   └── Service Section
│   │       │
│   │       └── Root Directory Field
│   │           │
│   │           └── Type: "backend" or "frontend"
│   │               │
│   │               └── Press Enter (auto-saves)
│   │
│   └── After setting, click Deployments → Redeploy
```

---

## ⚠️ COMMON MISTAKES

### ❌ WRONG: Not setting Root Directory
- Railway scans repo root
- Finds only docs and scripts
- Build fails: "could not determine how to build"

### ✅ CORRECT: Set Root Directory FIRST
- Railway scans backend/ or frontend/
- Finds package.json
- Detects Node.js app
- Build succeeds

---

## 🔍 HOW TO VERIFY ROOT DIRECTORY IS SET

1. Go to service → **Settings** tab
2. Look for **"Root Directory"** field
3. It should show: **`backend`** or **`frontend`**
4. If empty or shows `/`, **that's the problem!**

---

## 📊 EXPECTED BUILD LOGS (After Setting Root Directory)

**Backend**:
```
✓ Root directory set to: backend
✓ Found package.json at backend/package.json
✓ Detected Node.js application
✓ Installing dependencies...
✓ Running: npm install
✓ Starting: node src/server.js
✓ Build successful
```

**Frontend**:
```
✓ Root directory set to: frontend
✓ Found package.json at frontend/package.json
✓ Detected Vite application
✓ Installing dependencies...
✓ Running: npm run build
✓ Starting: npm run preview
✓ Build successful
```

---

## 🐛 IF BUILD STILL FAILS

### Check these in order:

1. **Root Directory is set?**
   - Settings → Root Directory → Should show `backend` or `frontend`

2. **Redeployed after setting?**
   - Deployments → Click "⋯" → Redeploy

3. **Check build logs**
   - Click on deployment → View logs
   - Look for specific error messages

4. **Common fixes**:
   - Delete service and recreate
   - Set root directory IMMEDIATELY after creation
   - Don't wait for first build to complete

---

## ✅ SUCCESS INDICATORS

You'll know it's working when:

1. **Build logs show**: "Found package.json at backend/package.json"
2. **No error**: "could not determine how to build"
3. **Build completes**: Green checkmark on deployment
4. **Service running**: Status shows "Active"

---

## 📞 FINAL CHECKLIST

- [ ] PostgreSQL database created
- [ ] Backend service created
- [ ] Backend root directory set to `backend`
- [ ] Backend redeployed
- [ ] Backend environment variables added (9 variables)
- [ ] Backend domain generated
- [ ] Frontend service created  
- [ ] Frontend root directory set to `frontend`
- [ ] Frontend redeployed
- [ ] Frontend environment variables added (3 variables)
- [ ] Frontend domain generated
- [ ] Backend FRONTEND_URL updated
- [ ] Database migrations run
- [ ] Admin user created
- [ ] Platform tested

---

**CRITICAL**: The Root Directory setting in Railway UI is MANDATORY. Configuration files help, but they cannot override the need to set this in the dashboard.

**Time needed**: 15-20 minutes following these steps carefully.

Good luck! 🚀
