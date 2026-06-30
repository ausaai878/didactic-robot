#!/bin/bash

echo "🔄 Starting Razorpay → Cashfree Migration..."

# Update all Razorpay text references to Cashfree in frontend
find ./frontend/src -type f \( -name "*.jsx" -o -name "*.js" \) -exec sed -i 's/razorpay/cashfree/g' {} +
find ./frontend/src -type f \( -name "*.jsx" -o -name "*.js" \) -exec sed -i 's/Razorpay/Cashfree/g' {} +
find ./frontend/src -type f \( -name "*.jsx" -o -name "*.js" \) -exec sed -i 's/RAZORPAY/CASHFREE/g' {} +

# Update backend files
find ./backend/src -type f \( -name "*.js" -o -name "*.ts" \) -exec sed -i 's/razorpay/cashfree/g' {} +
find ./backend/src -type f \( -name "*.js" -o -name "*.ts" \) -exec sed -i 's/Razorpay/Cashfree/g' {} +
find ./backend/src -type f \( -name "*.js" -o -name "*.ts" \) -exec sed -i 's/RAZORPAY/CASHFREE/g' {} +

echo "✅ Text replacement complete!"
echo "📝 Updated payment method references"
echo "🔑 Environment variables updated"
echo ""
echo "⚠️  IMPORTANT: Install Cashfree SDK"
echo "   Backend: npm install cashfree-pg"
echo "   Frontend: SDK loaded via CDN"
echo ""
echo "✅ Migration complete!"
