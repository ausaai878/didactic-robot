const crypto = require('crypto');
const Razorpay = require('razorpay');
const pool = require('../config/database');
const { splitInstallments } = require('../utils/money');
const { 
  recordPayment, 
  syncStudentFinancials 
} = require('../services/financialSyncService');

// Initialize Razorpay
let razorpayAvailable = false;
let razorpayInstance = null;

try {
  if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
    razorpayInstance = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET
    });
    razorpayAvailable = true;
    console.log(`✅ Razorpay payment gateway initialized (${process.env.RAZORPAY_ENVIRONMENT || 'TEST'} mode)`);
  } else {
    console.warn('⚠️  Razorpay credentials not configured');
  }
} catch (error) {
  console.warn('⚠️  Razorpay payment gateway not available:', error.message);
}

// Create Razorpay order for batch enrollment
exports.createBatchOrder = async (req, res) => {
  if (!razorpayAvailable) {
    return res.status(503).json({ 
      error: 'Payment gateway not available', 
      message: 'Razorpay payment gateway is not configured' 
    });
  }
  
  try {
    const { batch_id, payment_type = 'full', user_id } = req.body;
    
    if (!batch_id) {
      return res.status(400).json({ error: 'batch_id is required' });
    }
    
    // Get batch details
    const batchResult = await pool.query(
      `SELECT b.*, c.title as course_title, c.language, c.level
       FROM batches b
       JOIN courses c ON b.course_id = c.id
       WHERE b.id = $1`,
      [batch_id]
    );
    
    if (batchResult.rows.length === 0) {
      return res.status(404).json({ error: 'Batch not found' });
    }
    
    const batch = batchResult.rows[0];
    
    // Reject zero-price batches
    if (!batch.price || parseFloat(batch.price) <= 0) {
      return res.status(400).json({ error: 'This batch has no price set. Contact admin to enroll you directly.' });
    }

    // Calculate amount based on payment type
    const totalAmount = parseFloat(batch.price);
    let orderAmount = totalAmount;
    const totalClasses = parseInt(batch.total_classes) || 0;
    let units_to_grant = totalClasses;
    
    if (payment_type === 'partial' || payment_type === '50-50') {
      const amountPaise = splitInstallments(Math.round(totalAmount * 100), 2)[0];
      orderAmount = amountPaise / 100;
      units_to_grant = Math.round((totalClasses / 2) * 100) / 100;
    } else if (payment_type === 'monthly') {
      const months = Math.max(1, parseInt(batch.payment_months) || 1);
      const amountPaise = splitInstallments(Math.round(totalAmount * 100), months)[0];
      orderAmount = amountPaise / 100;
      units_to_grant = Math.round((totalClasses / months) * 100) / 100;
    }
    
    // Get user details
    const userResult = await pool.query(
      'SELECT email, name, phone FROM users WHERE id = $1',
      [user_id || req.user?.id]
    );
    
    const user = userResult.rows[0] || { 
      email: 'guest@edusuiteos.com', 
      name: 'Guest User',
      phone: '9999999999'
    };
    
    const receiptId = `rcpt_${batch_id}_${Date.now()}`;
    
    // Create Razorpay order
    const razorpayOrder = await razorpayInstance.orders.create({
      amount: Math.round(orderAmount * 100), // Amount in paise
      currency: 'INR',
      receipt: receiptId,
      notes: {
        batch_id: batch_id.toString(),
        user_id: (user_id || 'guest').toString(),
        payment_type: payment_type,
        units_to_grant: units_to_grant.toString(),
        course_title: batch.course_title,
        batch_name: batch.name,
        language: batch.language
      }
    });
    
    console.log(`📦 Razorpay order created: ${razorpayOrder.id} for ₹${orderAmount}`);
    
    res.json({
      order_id: razorpayOrder.id,
      amount: orderAmount,
      amount_paise: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      key_id: process.env.RAZORPAY_KEY_ID,
      batch_id: batch_id,
      payment_type: payment_type,
      units_to_grant: units_to_grant,
      batch_name: batch.name,
      course_title: batch.course_title,
      user_name: user.name,
      user_email: user.email,
      user_phone: user.phone
    });
  } catch (error) {
    console.error('Create batch order error:', error);
    console.error('Error details:', error.error || error.message);
    res.status(500).json({ 
      error: 'Failed to create payment order',
      details: error.error?.description || error.message
    });
  }
};

// Verify Razorpay payment
exports.verifyBatchPayment = async (req, res) => {
  const client = await pool.connect();
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      batch_id,
      payment_type = 'full',
      user_id
    } = req.body;
    
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: 'Missing payment verification parameters' });
    }
    
    if (!batch_id || !user_id) {
      return res.status(400).json({ error: 'batch_id and user_id are required' });
    }
    
    // Verify signature
    const generatedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');
    
    if (generatedSignature !== razorpay_signature) {
      console.error('❌ Invalid Razorpay signature');
      return res.status(400).json({ error: 'Payment verification failed. Invalid signature.' });
    }
    
    console.log(`✅ Razorpay signature verified for payment ${razorpay_payment_id}`);
    
    // Idempotency check - prevent duplicate processing
    const existingPayment = await client.query(
      'SELECT id FROM payments WHERE transaction_id = $1',
      [razorpay_payment_id]
    );
    if (existingPayment.rows.length > 0) {
      console.log(`⚠️ Payment ${razorpay_payment_id} already processed (idempotent)`);
      client.release();
      return res.json({
        success: true,
        message: 'Payment already processed',
        payment_id: razorpay_payment_id
      });
    }
    
    // Fetch payment details from Razorpay to get actual captured amount
    const payment = await razorpayInstance.payments.fetch(razorpay_payment_id);
    
    if (payment.status !== 'captured' && payment.status !== 'authorized') {
      client.release();
      return res.status(400).json({ 
        error: 'Payment not successful',
        status: payment.status
      });
    }
    
    const paidAmount = payment.amount / 100; // Convert paise to rupees
    
    await client.query('BEGIN');
    
    // Get batch details
    const batchResult = await client.query(
      `SELECT b.*, c.id as course_id, c.title as course_title
       FROM batches b
       JOIN courses c ON b.course_id = c.id
       WHERE b.id = $1`,
      [batch_id]
    );
    
    if (batchResult.rows.length === 0) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(404).json({ error: 'Batch not found' });
    }
    
    const batch = batchResult.rows[0];
    const totalCoursePrice = parseFloat(batch.price) || 0;
    const totalClasses = parseInt(batch.total_classes) || 0;
    
    // Ensure batch_students row exists before recording payment
    const existingEnrollment = await client.query(
      'SELECT id FROM batch_students WHERE student_id = $1 AND batch_id = $2',
      [user_id, batch_id]
    );
    
    if (existingEnrollment.rows.length === 0) {
      // Create enrollment row so syncStudentFinancials can update it
      await client.query(
        `INSERT INTO batch_students 
         (batch_id, student_id, total_units, granted_units, remaining_units, used_units,
          total_course_price, paid_amount, pending_amount, due_amount, payment_status, 
          payment_type, access_status, status, enrolled_at)
         VALUES ($1, $2, $3, 0, 0, 0, $4, 0, $4, $4, 'pending', $5, 'locked', 'active', NOW())`,
        [batch_id, user_id, totalClasses, totalCoursePrice, payment_type]
      );
      console.log(`📝 Created batch_students enrollment for user ${user_id} batch ${batch_id}`);
    }
    
    // Also ensure course enrollment exists
    await client.query(
      `INSERT INTO enrollments (user_id, course_id, payment_status, payment_amount, payment_date, payment_method, is_active)
       VALUES ($1, $2, 'partial', $3, NOW(), 'razorpay', true)
       ON CONFLICT (user_id, course_id) 
       DO UPDATE SET is_active = true`,
      [user_id, batch.course_id, paidAmount]
    );
    
    // Use recordPayment to insert the payment and sync financials atomically
    const result = await recordPayment(
      {
        user_id,
        batch_id,
        amount: paidAmount,
        payment_method: 'razorpay',
        payment_status: 'completed',
        transaction_id: razorpay_payment_id,
        payment_type,
        notes: `Razorpay Order: ${razorpay_order_id}`,
        course_id: batch.course_id,
      },
      client  // pass transaction client so everything is in one transaction
    );
    
    await client.query('COMMIT');
    
    console.log(`✅ Payment recorded successfully for user ${user_id} batch ${batch_id}, amount ₹${paidAmount}`);
    
    // Send payment success notification to student
    try {
      const { createNotification } = require('../utils/notifications');
      await createNotification({
        userId: user_id,
        title: 'Payment Received',
        message: `Your payment of ₹${paidAmount.toLocaleString('en-IN')} for batch "${batch.name}" has been confirmed. ${result.batch_student?.granted_units || 0} class credits unlocked.`,
        type: 'payment',
      });
    } catch (notifErr) {
      console.warn('⚠️  Payment notification failed (non-fatal):', notifErr.message);
    }

    res.json({
      success: true,
      message: 'Payment verified successfully',
      batch_student_id: result.batch_student?.id,
      payment_status: result.batch_student?.payment_status,
      units_granted: result.batch_student?.granted_units
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('Verify payment error:', error);
    res.status(500).json({ error: 'Failed to verify payment', details: error.message });
  } finally {
    try { client.release(); } catch (_) {}
  }
};

// Webhook handler for Razorpay
exports.razorpayWebhook = async (req, res) => {
  try {
    const webhookSignature = req.headers['x-razorpay-signature'];
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    
    if (webhookSecret) {
      // Verify webhook signature
      const expectedSignature = crypto
        .createHmac('sha256', webhookSecret)
        .update(JSON.stringify(req.body))
        .digest('hex');
      
      if (webhookSignature !== expectedSignature) {
        console.error('Invalid webhook signature');
        return res.status(400).json({ error: 'Invalid signature' });
      }
    }
    
    const event = req.body;
    console.log('Razorpay Webhook Event:', event.event);
    
    // Handle different event types
    if (event.event === 'payment.captured') {
      const payment = event.payload.payment.entity;
      console.log('Payment captured:', payment.id);
    }
    
    res.status(200).json({ message: 'Webhook received' });
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
};

module.exports = exports;
