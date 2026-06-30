# 🔧 Railway Environment Variables - Copy & Paste Ready

## 📦 Complete Environment Configuration for Railway Deployment

---

## 🗄️ STEP 1: PostgreSQL Database

Railway will create this automatically. Just click "+ New" → "Database" → "PostgreSQL"

Railway provides: `${{Postgres.DATABASE_URL}}`

---

## 🔧 STEP 2: Backend Service Environment Variables

### Service Settings:
- **Root Directory**: `/backend`
- **Start Command**: `npm start`
- **Port**: 5001 (auto-detected)

### Environment Variables to Add:

```env
PORT=5001

NODE_ENV=production

DATABASE_URL=${{Postgres.DATABASE_URL}}

JWT_SECRET=CHANGE_THIS_TO_A_RANDOM_32_CHARACTER_STRING_12345678901234567890

CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID

CASHFREE_SECRET_KEY=YOUR_CASHFREE_TEST_SECRET_KEY

CASHFREE_ENVIRONMENT=TEST

BACKEND_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}

FRONTEND_URL=https://REPLACE_WITH_FRONTEND_DOMAIN_AFTER_STEP3
```

### ⚠️ Important Notes:

1. **JWT_SECRET**: Generate a secure random string:
   ```bash
   # Run this locally to generate:
   openssl rand -base64 32
   # Example output: xK9mP2nQ8rT5wY6zA3bC7dE0fG1hJ4iL
   ```
   Copy the output and use it as `JWT_SECRET`

2. **BACKEND_URL**: Railway will replace `${{RAILWAY_PUBLIC_DOMAIN}}` automatically

3. **FRONTEND_URL**: After deploying frontend (Step 3), come back and update this with your frontend URL

---

## 🎨 STEP 3: Frontend Service Environment Variables

### Service Settings:
- **Root Directory**: `/frontend`
- **Build Command**: `npm run build`
- **Start Command**: `npm run preview` (or leave empty for static hosting)

### Environment Variables to Add:

```env
VITE_API_URL=https://REPLACE_WITH_BACKEND_DOMAIN_FROM_STEP2/api

VITE_WS_URL=wss://REPLACE_WITH_BACKEND_DOMAIN_FROM_STEP2

VITE_CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
```

### ⚠️ Important Notes:

1. **VITE_API_URL**: Use your backend domain from Step 2
   - Example: `https://backend-production-a1b2.up.railway.app/api`
   - Don't forget the `/api` at the end!

2. **VITE_WS_URL**: Same backend domain but with `wss://` (not `https://`)
   - Example: `wss://backend-production-a1b2.up.railway.app`

---

## 🔄 STEP 4: Update Backend FRONTEND_URL

After frontend is deployed and you have its domain:

1. Go to **Backend Service** → **Variables**
2. Find `FRONTEND_URL`
3. Update with your frontend domain
4. Example: `https://frontend-production-c3d4.up.railway.app`
5. Redeploy backend (Railway will auto-redeploy)

---

## 🎯 Quick Copy Templates

### Backend Variables (Copy All)

```
PORT=5001
NODE_ENV=production
DATABASE_URL=${{Postgres.DATABASE_URL}}
JWT_SECRET=GENERATE_WITH_openssl_rand_base64_32
CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
CASHFREE_SECRET_KEY=YOUR_CASHFREE_TEST_SECRET_KEY
CASHFREE_ENVIRONMENT=TEST
BACKEND_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
FRONTEND_URL=UPDATE_AFTER_FRONTEND_DEPLOYED
```

### Frontend Variables (Copy All - Update URLs)

```
VITE_API_URL=https://YOUR_BACKEND_DOMAIN/api
VITE_WS_URL=wss://YOUR_BACKEND_DOMAIN
VITE_CASHFREE_APP_ID=YOUR_CASHFREE_TEST_APP_ID
```

---

## 🔒 Production Configuration (When Ready)

### Replace Test Credentials with Production

1. **Sign up at Cashfree**: https://www.cashfree.com
2. Complete KYC verification
3. Get production credentials from dashboard
4. Update these variables:

```env
# Backend
CASHFREE_APP_ID=YOUR_PRODUCTION_APP_ID
CASHFREE_SECRET_KEY=YOUR_PRODUCTION_SECRET_KEY
CASHFREE_ENVIRONMENT=PRODUCTION

# Frontend
VITE_CASHFREE_APP_ID=YOUR_PRODUCTION_APP_ID
```

5. **Configure Webhook** in Cashfree Dashboard:
   - URL: `https://your-backend.railway.app/api/payments/webhook`
   - Events: Payment Success, Payment Failed, Refund

---

## 🧪 Test Mode Credentials (Currently Configured)

**Cashfree Test/Sandbox**:
```
App ID: YOUR_CASHFREE_TEST_APP_ID
Secret: YOUR_CASHFREE_TEST_SECRET_KEY
Environment: TEST
```

**Test Cards**:
```
Success:
  Card: 4111 1111 1111 1111
  CVV: 123
  Expiry: 12/25

Failure:
  Card: 4000 0000 0000 0002
  CVV: 123
  Expiry: 12/25
```

---

## 📋 Environment Variables Checklist

### Backend (9 variables)
- [ ] PORT
- [ ] NODE_ENV
- [ ] DATABASE_URL
- [ ] JWT_SECRET (generate new!)
- [ ] CASHFREE_APP_ID
- [ ] CASHFREE_SECRET_KEY
- [ ] CASHFREE_ENVIRONMENT
- [ ] BACKEND_URL
- [ ] FRONTEND_URL (update after frontend deployed)

### Frontend (3 variables)
- [ ] VITE_API_URL (use backend domain)
- [ ] VITE_WS_URL (use backend domain)
- [ ] VITE_CASHFREE_APP_ID

### Database (Automatic)
- [ ] PostgreSQL service created
- [ ] DATABASE_URL available as `${{Postgres.DATABASE_URL}}`

---

## 🚀 Deployment Order

```
1. Create Railway Project
   └─> New Project → Deploy from GitHub

2. Add PostgreSQL Database
   └─> + New → Database → PostgreSQL
   └─> Copy DATABASE_URL

3. Deploy Backend
   └─> + New → GitHub Repo → Set root: /backend
   └─> Add all backend environment variables
   └─> Generate domain
   └─> Copy backend URL

4. Deploy Frontend
   └─> + New → GitHub Repo → Set root: /frontend
   └─> Add frontend environment variables (use backend URL from step 3)
   └─> Generate domain
   └─> Copy frontend URL

5. Update Backend FRONTEND_URL
   └─> Go to backend variables
   └─> Update FRONTEND_URL with frontend domain from step 4
   └─> Redeploy

6. Run Database Migrations
   └─> Connect to PostgreSQL
   └─> Run: backend/src/migrations/000_complete_schema.sql

7. Create Admin User
   └─> Run: INSERT INTO users... (see guide)

8. Test Platform
   └─> Open frontend URL
   └─> Login and test features
```

---

## 🔐 Security Notes

### Must Change Before Production:
1. ✅ Generate new `JWT_SECRET` with: `openssl rand -base64 32`
2. ✅ Use Cashfree production credentials
3. ✅ Set `CASHFREE_ENVIRONMENT=PRODUCTION`
4. ✅ Configure Cashfree webhook URL
5. ✅ Enable database backups in Railway
6. ✅ Set up monitoring and error tracking

### Keep Secret (Never Commit):
- ❌ JWT_SECRET
- ❌ CASHFREE_SECRET_KEY
- ❌ DATABASE_URL
- ❌ Any passwords or API keys

---

## 🐛 Common Issues

### Backend can't connect to database
**Check**: `DATABASE_URL` is set to `${{Postgres.DATABASE_URL}}`

### Frontend can't reach backend
**Check**: `VITE_API_URL` ends with `/api` and uses correct backend domain

### Payment integration not working
**Check**: 
- `CASHFREE_APP_ID` matches between backend and frontend
- `CASHFREE_ENVIRONMENT` is correct (TEST or PRODUCTION)
- Credentials are valid in Cashfree dashboard

### JWT authentication failing
**Check**: `JWT_SECRET` is set and is at least 32 characters long

---

## 📞 Support

**Platform**: EduSuite OS  
**Repository**: https://github.com/ausaai878/ideal-adventure  
**Contact**: +91 859-56-23-713  
**Email**: ausaai2190@fastmail.com  

---

## ✅ Quick Reference

| Variable | Service | Value Type | Example |
|----------|---------|------------|---------|
| DATABASE_URL | Backend | Railway Provided | ${{Postgres.DATABASE_URL}} |
| JWT_SECRET | Backend | Random String | xK9mP2nQ8rT5wY6zA3bC7dE0 |
| BACKEND_URL | Backend | Railway Domain | https://backend-xxx.railway.app |
| FRONTEND_URL | Backend | Railway Domain | https://frontend-xxx.railway.app |
| VITE_API_URL | Frontend | Backend + /api | https://backend-xxx.railway.app/api |
| VITE_WS_URL | Frontend | Backend wss:// | wss://backend-xxx.railway.app |
| CASHFREE_APP_ID | Both | Test or Prod | TEST1098804... |
| CASHFREE_SECRET_KEY | Backend Only | Test or Prod | cfsk_ma_test_... |

---

**Last Updated**: June 30, 2026  
**Version**: 1.0.0  
**Status**: Ready for Deployment 🚀
