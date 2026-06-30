#!/bin/bash
# install_apk.sh — Wait for device then install the debug APK
APK="android_queen/app/build/outputs/apk/debug/app-debug.apk"
ADB="/Users/sachin/Library/Android/sdk/platform-tools/adb"

echo "Waiting for device..."
$ADB wait-for-device
DEVICE=$($ADB devices | grep -v "List of" | grep "device$" | awk '{print $1}' | head -1)
echo "Installing on: $DEVICE"
$ADB -s "$DEVICE" install -r "$APK" && echo "✅ Installed OK" || echo "❌ Install failed"
$ADB -s "$DEVICE" shell am start -n com.example.android_queen/.WebViewActivity
echo "✅ App launched"
