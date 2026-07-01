# EduSuite OS - Frontend

Modern React-based frontend for the EduSuite OS Learning Management System.

## 🚀 Railway Deployment

### Quick Deploy
1. Set **Root Directory** to `frontend` in Railway settings
2. Railway will automatically use `railway.json` and `nixpacks.toml`
3. Build command: `npm ci --prefer-offline --no-audit && npm run build`
4. Start command: `npm run preview -- --host 0.0.0.0 --port $PORT`

### Environment Variables Required
```bash
VITE_API_URL=https://your-backend.railway.app
VITE_WS_URL=https://your-backend.railway.app
VITE_CASHFREE_APP_ID=your_cashfree_app_id
```

### Build Output
- Vite builds to `dist/` directory
- Optimized production bundle with code splitting
- Asset compression and minification

## 🎨 Features

### Landing Page
- Modern premium design with gradient backgrounds
- Smooth scroll animations
- Feature showcase
- Responsive mobile layout
- Call-to-action sections

### Dashboard
- Student dashboard with enrolled courses
- Teacher dashboard with course management
- Admin panel for platform management
- Real-time notifications

### Course Management
- Course catalog with search and filters
- Course details with lesson listing
- Enrollment and payment flow
- Progress tracking

### User Features
- Secure authentication
- Profile management
- File uploads (assignments, materials)
- Real-time chat (Socket.IO)

## 📦 Tech Stack

- **React**: ^19.2.4 - UI framework
- **Vite**: ^6.0.0 - Build tool and dev server
- **React Router**: ^7.13.2 - Client-side routing
- **TailwindCSS**: ^4.2.2 - Utility-first CSS
- **Axios**: ^1.14.0 - HTTP client
- **Socket.IO Client**: ^4.8.3 - Real-time communication
- **Zustand**: ^5.0.12 - State management
- **React Query**: ^5.95.2 - Server state management
- **React Hot Toast**: ^2.6.0 - Notifications

## 🔧 Local Development

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

## 📁 Project Structure

```
frontend/
├── public/
│   ├── logo_horizontal.png    # Horizontal logo (748KB)
│   └── logo_square.png         # Square logo (1.2MB)
├── src/
│   ├── components/             # Reusable UI components
│   │   ├── Navbar.jsx
│   │   ├── Footer.jsx
│   │   └── ...
│   ├── pages/                  # Route pages
│   │   ├── LandingPage.jsx    # Home page (638 lines)
│   │   ├── LoginPage.jsx
│   │   ├── DashboardPage.jsx
│   │   └── ...
│   ├── layouts/                # Layout components
│   │   └── DashboardLayout.jsx
│   ├── services/               # API and service layers
│   │   ├── api.js
│   │   ├── paymentService.js
│   │   └── ...
│   ├── hooks/                  # Custom React hooks
│   ├── utils/                  # Helper functions
│   ├── App.jsx                 # Root component
│   ├── main.jsx                # Entry point
│   └── index.css               # Global styles + animations
├── railway.json                # Railway deployment config
├── nixpacks.toml               # Build configuration
├── vite.config.js              # Vite configuration
├── tailwind.config.js          # TailwindCSS configuration
└── package.json                # Dependencies and scripts
```

## 🎨 Design System

### Colors
- Primary: Blue gradient (#3b82f6 to #2563eb)
- Accent: Purple (#8b5cf6)
- Success: Green (#10b981)
- Warning: Yellow (#f59e0b)
- Error: Red (#ef4444)

### Animations (in index.css)
- `float` - Floating effect for elements
- `fadeIn` - Fade in animation
- `slideUp` - Slide up animation
- `pulse-slow` - Slow pulse animation
- Glass morphism effects with backdrop blur

### Typography
- Font: System font stack (Inter, SF Pro, -apple-system)
- Headings: Bold, gradient text effects
- Body: Clean, readable sizing

## 🚨 Troubleshooting

### API Connection Failed
```bash
# Check VITE_API_URL in environment variables
# Must match backend URL exactly
VITE_API_URL=https://your-backend.railway.app
```

### Build Fails
```bash
# Clear node_modules and reinstall
rm -rf node_modules package-lock.json
npm install
npm run build
```

### WebSocket Connection Failed
```bash
# Ensure VITE_WS_URL is set correctly
VITE_WS_URL=https://your-backend.railway.app
```

### Payment Gateway Not Loading
```bash
# Verify Cashfree SDK is loaded from CDN
# Check browser console for errors
# Ensure VITE_CASHFREE_APP_ID is set
```

## 🔐 Security

- Environment variables prefixed with `VITE_` are exposed to client
- Never store secrets in frontend code
- API authentication via JWT tokens
- HTTPS enforced in production

## 📱 Responsive Design

- Mobile-first approach
- Breakpoints: sm (640px), md (768px), lg (1024px), xl (1280px)
- Touch-friendly UI elements
- Optimized for all screen sizes

## 🎯 Performance

- Code splitting with React.lazy
- Image optimization
- Lazy loading for routes
- Optimized bundle size
- CDN for static assets

## 📝 License

Proprietary - EduSuite OS
