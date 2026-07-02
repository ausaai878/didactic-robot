const express = require('express');
const router = express.Router();
const razorpayController = require('../controllers/razorpayController');
const { auth, authorize } = require('../middleware/auth');

// ============================================
// RAZORPAY PAYMENT ROUTES
// ============================================

// Create Razorpay order for batch enrollment
router.post('/create-batch-order', auth, razorpayController.createBatchOrder);

// Verify batch payment and enroll student
router.post('/verify-batch', auth, razorpayController.verifyBatchPayment);

// ============================================
// WEBHOOK
// ============================================

// Webhook (no auth required)
router.post('/webhook', razorpayController.razorpayWebhook);

module.exports = router;
