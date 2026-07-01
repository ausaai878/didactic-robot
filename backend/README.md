# EduSuite OS - Backend API

Production-ready Node.js/Express backend for the EduSuite OS Learning Management System.

## 🚀 Railway Deployment

### Quick Deploy
1. Set **Root Directory** to `backend` in Railway settings
2. Railway will automatically use `railway.json` and `nixpacks.toml`
3. Build command: `npm ci --prefer-offline --no-audit --no-optional`
4. Start command: `node --max-old-space-size=2048 src/server.js`

### Environment Variables Required
```bash
DATABASE_URL=postgresql://postgres:password@host:5432/dbname
JWT_SECRET=your_64_character_secret_key
PORT=3000
NODE_ENV=production
FRONTEND_URL=https://your-frontend.railway.app
CASHFREE_APP_ID=your_cashfree_app_id
CASHFREE_SECRET_KEY=your_cashfree_secret_key
CASHFREE_ENVIRONMENT=TEST
MAX_FILE_SIZE=104857600
UPLOAD_DIR=./uploads
```

### Health Check
- Endpoint: `/api/health`
- Expected Response: `{"status":"ok"}`

## 📦 Dependencies

### Core
- **express**: ^5.2.1 - Web framework
- **pg**: ^8.20.0 - PostgreSQL client
- **bcryptjs**: ^3.0.3 - Password hashing
- **jsonwebtoken**: ^9.0.3 - JWT authentication
- **socket.io**: ^4.8.3 - Real-time communication

### Payment
- **cashfree-pg**: ^6.0.4 - Cashfree payment gateway integration

### Optional (Disabled on Railway)
- **mediasoup**: ^3.14.15 - Video conferencing (requires native compilation)

## 🔧 Local Development

```bash
# Install dependencies
npm install

# Setup database
npm run db:setup

# Seed test data
npm run db:seed

# Start development server
npm run dev
```

## 📁 Project Structure

```
backend/
├── src/
│   ├── config/          # Database and app configuration
│   ├── controllers/     # Route handlers
│   ├── middleware/      # Express middleware
│   ├── models/          # Database models
│   ├── routes/          # API routes
│   ├── services/        # Business logic
│   └── server.js        # Application entry point
├── uploads/             # File upload directory
├── railway.json         # Railway deployment config
├── nixpacks.toml        # Build configuration
└── package.json         # Dependencies and scripts
```

## 🎯 API Endpoints

### Authentication
- `POST /api/auth/register` - User registration
- `POST /api/auth/login` - User login
- `POST /api/auth/refresh` - Refresh JWT token

### Courses
- `GET /api/courses` - List all courses
- `GET /api/courses/:id` - Get course details
- `POST /api/courses` - Create course (admin/teacher)
- `PUT /api/courses/:id` - Update course (admin/teacher)
- `DELETE /api/courses/:id` - Delete course (admin)

### Enrollment
- `POST /api/enrollments` - Enroll in course
- `GET /api/enrollments/:userId` - Get user enrollments

### Payments
- `POST /api/payments/order` - Create payment order
- `POST /api/payments/verify` - Verify payment
- `POST /api/payments/webhook` - Cashfree webhook

### Admin
- `GET /api/admin/users` - List all users
- `POST /api/admin/users` - Create user
- `GET /api/admin/stats` - Platform statistics

## 🔐 Security Features

- JWT-based authentication
- Password hashing with bcrypt
- Role-based access control (student, teacher, admin)
- Input validation and sanitization
- CORS protection
- Rate limiting (production)

## 🐛 Known Issues

### MediaSoup on Railway
- **Issue**: Native C++ compilation fails on Railway
- **Solution**: Moved to `optionalDependencies`, skipped with `--no-optional` flag
- **Impact**: Video conferencing features disabled on Railway deployment

## 📊 Database Schema

PostgreSQL database with tables:
- `users` - User accounts
- `courses` - Course catalog
- `enrollments` - Student-course relationships
- `payments` - Payment transactions
- `lessons` - Course content
- `assignments` - Student assignments
- `grades` - Grade records

## 🚨 Troubleshooting

### Database Connection Failed
```bash
# Check DATABASE_URL format
postgresql://username:password@host:port/database
```

### Port Already in Use
```bash
# Change PORT in environment variables
PORT=3001
```

### File Upload Errors
```bash
# Ensure uploads directory exists
mkdir -p uploads
chmod 755 uploads
```

## 📝 License

Proprietary - EduSuite OS
