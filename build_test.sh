#!/bin/bash
cd "/home/cinnamon/Downloads/lms_final_delivery (copy) 2/android_queen"
./gradlew assembleDebug > build_output.log 2>&1
echo "Exit code: $?" >> build_output.log
