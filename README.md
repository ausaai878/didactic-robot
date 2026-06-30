# 🎓 EduSuite OS - Advanced Language Learning Platform

## 📋 Overview

EduSuite OS is a comprehensive Language Learning Management System (LMS) with live classes, interactive assignments, payment processing, and mobile app support. The platform supports multiple languages with structured courses following international standards (CEFR, JLPT, HSK, TOPIK).

## ✨ Features

- 🎥 **Live Virtual Classes** - Real-time video conferencing with WebRTC
- 📚 **Course Management** - Multiple languages with level-based progression
- 💳 **Payment Integration** - Cashfree payment gateway with flexible payment options
- 📱 **Mobile App** - Native Android application with deep linking
- 📝 **Assignment Tracking** - Interactive H5P content and submission tracking
- 💬 **Real-time Chat** - Class-based and direct messaging
- 📊 **Progress Analytics** - Student performance tracking and reporting
- 🎓 **Certification** - ISO 9001:2015 Certified | MSME Registered

## 🛠 Tech Stack

### Frontend
- React 18 with Vite
- TailwindCSS for styling
- React Router for navigation
- WebRTC for video conferencing
- Cashfree SDK for payments

### Backend
- Node.js with Express
- PostgreSQL database
- JWT authentication
- Mediasoup for video streaming
- Cashfree PG for payment processing
- WebSocket for real-time features

### Mobile
- Android (Kotlin)
- Deep linking support
- WebView integration

## 📦 Project Structure

```
lms_code_new/
├── frontend/           # React frontend application
├── backend/            # Node.js backend API
├── android_queen/      # Android mobile app
├── frontend/public/    # Static assets (logos, images)
└── docs/              # Documentation files
```

## 🚀 Quick Start

### Prerequisites
- Node.js 18+ and npm
- PostgreSQL 14+
- Android Studio (for mobile app)

### Backend Setup
```bash
cd backend
npm install
cp .env.example .env
# Configure environment variables
npm start
```

### Frontend Setup
```bash
cd frontend
npm install
cp .env.example .env
# Configure environment variables
npm run dev
```

### Database Setup
```bash
cd backend
npm run db:setup
```

## 🔧 Environment Variables

### Backend (.env)
```env
# Server
PORT=5001
NODE_ENV=production

# Database
DATABASE_URL=postgresql://user:password@host:5432/dbname
DB_HOST=localhost
DB_PORT=5432
DB_NAME=language_lms
DB_USER=your_user
DB_PASSWORD=your_password

# JWT
JWT_SECRET=your_jwt_secret_key_min_32_chars

# Cashfree Payment Gateway
CASHFREE_APP_ID=your_app_id
CASHFREE_SECRET_KEY=your_secret_key
CASHFREE_ENVIRONMENT=PRODUCTION

# URLs
BACKEND_URL=https://your-backend.railway.app
FRONTEND_URL=https://your-frontend.railway.app
```

### Frontend (.env)
```env
VITE_API_URL=https://your-backend.railway.app/api
VITE_WS_URL=wss://your-backend.railway.app
VITE_CASHFREE_APP_ID=your_app_id
```

## 🌐 Railway Deployment

### Backend Deployment
1. Create new Railway project
2. Add PostgreSQL service
3. Set environment variables from Backend .env section
4. Deploy from GitHub repository
5. Set start command: `npm start`
6. Set root directory: `/backend`

### Frontend Deployment
1. Create new Railway service
2. Set environment variables from Frontend .env section
3. Deploy from GitHub repository
4. Set build command: `npm run build`
5. Set start command: `npm run preview` or use static hosting
6. Set root directory: `/frontend`

### Database Migration
```bash
# Connect to Railway PostgreSQL and run migrations
psql $DATABASE_URL -f backend/src/migrations/000_complete_schema.sql
```

## 💳 Payment Integration

The platform uses **Cashfree Payment Gateway** for processing payments.

### Test Credentials (Sandbox)
```
App ID: YOUR_CASHFREE_TEST_APP_ID
Secret: YOUR_CASHFREE_TEST_SECRET_KEY
Environment: TEST
```

### Test Cards
**Success:**
- Card: 4111 1111 1111 1111
- CVV: 123
- Expiry: 12/25

**Failure:**
- Card: 4000 0000 0000 0002

### Production Setup
1. Create Cashfree production account at https://www.cashfree.com
2. Get production App ID and Secret Key
3. Update environment variables
4. Set `CASHFREE_ENVIRONMENT=PRODUCTION`
5. Configure webhook URL in Cashfree dashboard

## 📱 Android App

### Build APK
```bash
cd android_queen
./gradlew assembleRelease
```

Output: `app/build/outputs/apk/release/app-release.apk`

### Deep Linking
The app supports deep linking with scheme: `edusuiteos://share`

## 🎨 Branding

**Platform**: EduSuite OS  
**Contact**: +91 859-56-23-713  
**WhatsApp**: https://wa.me/918595623713  

**Certifications**:
- ISO 9001:2015 (QH-98819/0226)
- MSME (UDYAM-HP-11-0040939)

## 📚 Documentation

- [Final Project Status](FINAL_PROJECT_STATUS.md) - Complete project overview
- [Start Testing Now](START_TESTING_NOW.md) - Quick testing guide
- [Cashfree Integration](CASHFREE_READY_TO_TEST.md) - Payment testing guide
- [Rebranding Complete](REBRANDING_100_COMPLETE.md) - Rebranding details

## 🔒 Security

- JWT-based authentication
- Password hashing with bcrypt
- SQL injection prevention with parameterized queries
- CORS configuration
- Environment-based secrets
- Payment signature verification
- HTTPS enforcement in production

## 📊 Database Schema

The platform includes:
- Users and roles management
- Courses and batches
- Enrollments and payments
- Live classes and recordings
- Assignments and submissions
- Chat and messaging
- Financial tracking

## 🧪 Testing

### Backend Tests
```bash
cd backend
npm test
```

### Frontend Tests
```bash
cd frontend
npm test
```

### Payment Testing
See [CASHFREE_READY_TO_TEST.md](CASHFREE_READY_TO_TEST.md) for detailed payment testing instructions.

## 🐛 Troubleshooting

### Common Issues

**Port Already in Use**
```bash
# Kill process on port 5001
lsof -ti:5001 | xargs kill -9
```

**Database Connection Failed**
- Check PostgreSQL is running
- Verify DATABASE_URL is correct
- Ensure database exists

**Cashfree Payment Fails**
- Check environment variables
- Verify test/production mode matches
- Clear browser cache

## 📞 Support

**Technical Contact**: Development Team  
**Phone**: +91 859-56-23-713  
**WhatsApp**: https://wa.me/918595623713  
**Email**: ausaai2190@fastmail.com

## 📄 License

Copyright © 2026 EduSuite OS. All rights reserved.

## 🎯 Project Status

✅ **Complete & Production Ready**  
✅ Rebranding: 100%  
✅ Payment Integration: 100%  
✅ Documentation: 100%  
✅ Testing: Ready  

---

**Version**: 1.0.0  
**Last Updated**: June 30, 2026  
**Status**: Production Ready 🚀
