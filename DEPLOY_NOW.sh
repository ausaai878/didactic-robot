#!/bin/bash
# ============================================================================
# RUN THIS ON YOUR LOCAL MACHINE TO DEPLOY TO AZURE VPS
# ============================================================================

set -e

echo "🚀 EduSuite LMS - Azure VPS Deployment"
echo "========================================"

# Transfer deployment package
echo "📤 Transferring deployment package to Azure VPS..."
scp -i edusuite-host.pem edusuite-deployment.tar.gz azureuser@20.235.244.58:~/

# Transfer deployment script
echo "📤 Transferring deployment script..."
scp -i edusuite-host.pem quick-deploy.sh azureuser@20.235.244.58:~/

# Execute deployment on server
echo "🔄 Executing deployment on server..."
ssh -i edusuite-host.pem azureuser@20.235.244.58 << 'ENDSSH'
cd ~
echo "📦 Extracting deployment package..."
if [ -d "lms_code_new" ]; then
    cd lms_code_new
    tar -xzf ~/edusuite-deployment.tar.gz
else
    mkdir -p lms_code_new
    cd lms_code_new
    tar -xzf ~/edusuite-deployment.tar.gz
fi

echo "🚀 Running deployment script..."
chmod +x quick-deploy.sh
./quick-deploy.sh

echo ""
echo "✅ DEPLOYMENT COMPLETE!"
echo "========================================"
pm2 list
echo ""
echo "Check logs: pm2 logs edusuite-backend --lines 50"
ENDSSH

echo ""
echo "✅ Deployment finished successfully!"
echo "Access your application at: https://edusuiteos.vita-m.com"
