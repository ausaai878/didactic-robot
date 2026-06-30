#!/bin/bash

# EduSuite OS Rebranding Script
# This script replaces all QueenAxe branding with EduSuite OS

echo "🎨 Starting EduSuite OS Rebrand..."

# Update phone number from 7650907755 to 8595623713
find ./frontend/src -type f \( -name "*.jsx" -o -name "*.js" \) -exec sed -i 's/7650907755/8595623713/g' {} +
find ./backend/src -type f \( -name "*.js" -o -name "*.ts" \) -exec sed -i 's/7650907755/8595623713/g' {} +

# Replace QueenAxe with EduSuite OS (case variations)
find ./frontend/src -type f \( -name "*.jsx" -o -name "*.js" \) -exec sed -i 's/QueenAxe/EduSuite OS/g' {} +
find ./frontend/src -type f \( -name "*.jsx" -o -name "*.js" \) -exec sed -i 's/queenaxe/edusuiteos/g' {} +
find ./frontend/src -type f \( -name "*.jsx" -o -name "*.js" \) -exec sed -i 's/QUEENAXE/EDUSUITEOS/g' {} +

# Update Android app strings
sed -i 's/QueenAxe/EduSuite OS/g' ./android_queen/app/src/main/res/values/strings.xml
sed -i 's/QueenAxe/EduSuite OS/g' ./android_queen/app/src/main/res/layout/activity_main.xml

# Update deep link scheme
sed -i 's/queenaxe:\/\/share/edusuiteos:\/\/share/g' ./android_queen/app/src/main/AndroidManifest.xml
sed -i 's/android:scheme="queenaxe"/android:scheme="edusuiteos"/g' ./android_queen/app/src/main/AndroidManifest.xml

# Update wake lock tags in Android
find ./android_queen -type f -name "*.kt" -exec sed -i 's/QueenAxe:/EduSuite:/g' {} +

echo "✅ Rebranding complete!"
echo "📝 Updated phone number to +91 859-56-23-713"
echo "🎯 Replaced all QueenAxe references with EduSuite OS"
