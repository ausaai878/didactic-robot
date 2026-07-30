const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/paymentController');
const { auth, authorize } = require('../middleware/auth');

// ============================================
// BATCH-BASED PAYMENT (NEW - Primary Flow)
// ============================================

// Create Razorpay order for batch enrollment
router.post('/create-batch-order', auth, paymentController.createBatchOrder);

// Verify batch payment and enroll student
router.post('/verify-batch', auth, paymentController.verifyBatchPayment);

// ============================================
// LEGACY ENROLLMENT PAYMENT (kept for backward compat)
// ============================================

// Create Razorpay order for enrollment (public - no auth)
router.post('/create-enrollment-order', paymentController.createEnrollmentOrder);

// Create Razorpay order (legacy)
router.post('/create-order', auth, paymentController.createOrder);

// Verify payment (legacy)
router.post('/verify', auth, paymentController.verifyPayment);

// ============================================
// COMMON ROUTES
// ============================================

// Webhook (no auth required)
router.post('/webhook', paymentController.handleWebhook);

// Get payment details
router.get('/:payment_id', auth, paymentController.getPaymentDetails);

// Refund payment (admin only)
router.post('/refund', auth, authorize('admin'), paymentController.refundPayment);

module.exports = router;
