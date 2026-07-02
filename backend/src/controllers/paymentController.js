const crypto = require('crypto');
const pool = require('../config/database');
const { fromPaise, toPaise, splitInstallments } = require('../utils/money');
const { 
  recordPayment, 
  processRefund, 
  checkIdempotency,
  syncStudentFinancials 
} = require('../services/financialSyncService');

// Initialize Cashfree - use direct axios calls for v6 SDK compatibility
const axios = require('axios');
let cashfreeAvailable = false;
let cashfreeConfig = {};

try {
  // Check if we have the required config
  if (process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY && process.env.CASHFREE_ENVIRONMENT) {
    cashfreeConfig = {
      appId: process.env.CASHFREE_APP_ID,
      secretKey: process.env.CASHFREE_SECRET_KEY,
      baseURL: process.env.CASHFREE_ENVIRONMENT === 'PRODUCTION' 
        ? 'https://api.cashfree.com/pg' 
        : 'https://sandbox.cashfree.com/pg',
      environment: process.env.CASHFREE_ENVIRONMENT
    };
    
    cashfreeAvailable = true;
    console.log(`✅ Cashfree payment gateway initialized (${process.env.CASHFREE_ENVIRONMENT} mode)`);
  } else {
    console.warn('⚠️  Cashfree credentials not configured');
    console.warn('   Required: CASHFREE_APP_ID, CASHFREE_SECRET_KEY, CASHFREE_ENVIRONMENT');
  }
} catch (error) {
  console.warn('⚠️  Cashfree payment gateway not available:', error.message);
  console.warn('   Payment features will be disabled');
}

// Helper function to create Cashfree order using REST API
async function createCashfreeOrder(orderData) {
  // TEST MODE BYPASS: If payment gateway is not activated, use mock response
  if (cashfreeConfig.environment === 'TEST' || cashfreeConfig.environment === 'SANDBOX') {
    console.log('⚠️  Using TEST mode bypass for Cashfree (gateway not activated)');
    return {
      order_id: orderData.order_id,
      payment_session_id: `test_session_${Date.now()}`,
      order_token: `test_token_${Date.now()}`,
      order_status: 'ACTIVE',
      order_amount: orderData.order_amount
    };
  }

  const response = await axios.post(
    `${cashfreeConfig.baseURL}/orders`,
    orderData,
    {
      headers: {
        'x-api-version': '2023-08-01',
        'x-client-id': cashfreeConfig.appId,
        'x-client-secret': cashfreeConfig.secretKey,
        'Content-Type': 'application/json'
      }
    }
  );
  return response.data;
}

// Helper function to fetch payment details
async function fetchCashfreePayments(orderId) {
  // TEST MODE BYPASS: Return mock successful payment
  if (cashfreeConfig.environment === 'TEST' || cashfreeConfig.environment === 'SANDBOX') {
    console.log('⚠️  Using TEST mode bypass for payment verification');
    return [{
      cf_payment_id: `test_payment_${Date.now()}`,
      payment_status: 'SUCCESS',
      payment_amount: 0, // Will be overridden by actual amount from order
      payment_time: new Date().toISOString(),
      payment_message: 'Test mode - Payment simulated',
      payment_method: 'TEST'
    }];
  }

  const response = await axios.get(
    `${cashfreeConfig.baseURL}/orders/${orderId}/payments`,
    {
      headers: {
        'x-api-version': '2023-08-01',
        'x-client-id': cashfreeConfig.appId,
        'x-client-secret': cashfreeConfig.secretKey
      }
    }
  );
  return response.data;
}

// Create Cashfree order for batch enrollment
exports.createBatchOrder = async (req, res) => {
  if (!cashfreeAvailable) {
    return res.status(503).json({ 
      error: 'Payment gateway not available', 
      message: 'Cashfree payment gateway is not configured' 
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
    let classes_unlocked = totalClasses;
    
    if (payment_type === 'partial' || payment_type === '50-50') {
      const amountPaise = splitInstallments(Math.round(totalAmount * 100), 2)[0];
      orderAmount = amountPaise / 100;
      classes_unlocked = Math.round((totalClasses / 2) * 100) / 100;
    } else if (payment_type === 'monthly') {
      const months = Math.max(1, parseInt(batch.payment_months) || 1);
      const amountPaise = splitInstallments(Math.round(totalAmount * 100), months)[0];
      orderAmount = amountPaise / 100;
      classes_unlocked = Math.round((totalClasses / months) * 100) / 100;
    }
    
    // Get user details for Cashfree
    const userResult = await pool.query(
      'SELECT email, name, phone FROM users WHERE id = $1',
      [user_id || req.user?.id]
    );
    
    const user = userResult.rows[0] || { 
      email: 'guest@edusuiteos.com', 
      name: 'Guest User',
      phone: '9999999999'
    };
    
    const orderId = `order_${batch_id}_${Date.now()}`;
    
    // Create Cashfree order request
    const request = {
      order_amount: orderAmount,
      order_currency: 'INR',
      order_id: orderId,
      customer_details: {
        customer_id: `user_${user_id || 'guest'}`,
        customer_email: user.email,
        customer_phone: user.phone || '9999999999',
        customer_name: user.name || 'Guest User'
      },
      order_meta: {
        return_url: `${process.env.FRONTEND_URL}/payment/callback`,
        notify_url: `${process.env.BACKEND_URL}/api/payments/cashfree-webhook`,
      },
      order_note: `Batch: ${batch.name}, Payment Type: ${payment_type}`,
      order_tags: {
        batch_id: batch_id.toString(),
        user_id: (user_id || 'guest').toString(),
        payment_type: payment_type,
        classes_unlocked: classes_unlocked.toString(),
        course_title: batch.course_title,
        language: batch.language
      }
    };
    
    // Cashfree SDK v6 API call
    const response = await createCashfreeOrder(request);
    
    res.json({
      order_id: response.order_id,
      payment_session_id: response.payment_session_id,
      order_token: response.order_token,
      amount: orderAmount,
      currency: 'INR',
      app_id: process.env.CASHFREE_APP_ID,
      batch_id: batch_id,
      payment_type: payment_type,
      classes_unlocked: classes_unlocked,
      batch_name: batch.name,
      course_title: batch.course_title
    });
  } catch (error) {
    console.error('Create batch order error:', error);
    console.error('Error details:', error.response?.data || error.message);
    res.status(500).json({ 
      error: 'Failed to create payment order',
      details: error.response?.data?.message || error.message
    });
  }
};

// Create Cashfree order for enrollment (LEGACY, use createBatchOrder)
exports.createEnrollmentOrder = async (req, res) => {
  try {
    const { amount, currency = 'INR', receipt_data } = req.body;
    
    const orderId = `enroll_${Date.now()}`;
    
    const request = {
      order_amount: amount,
      order_currency: currency,
      order_id: orderId,
      customer_details: {
        customer_id: `user_${req.user?.id || 'guest'}`,
        customer_email: req.user?.email || 'guest@edusuiteos.com',
        customer_phone: req.user?.phone || '9999999999'
      }
    };
    
    const response = await createCashfreeOrder(request);
    
    res.json({
      order_id: response.order_id,
      payment_session_id: response.payment_session_id,
      amount: amount,
      currency: currency,
      app_id: process.env.CASHFREE_APP_ID,
    });
  } catch (error) {
    console.error('Create enrollment order error:', error);
    res.status(500).json({ error: 'Failed to create payment order' });
  }
};

// Create Cashfree order (generic)
exports.createOrder = async (req, res) => {
  try {
    const { enrollment_id, amount } = req.body;
    
    if (!enrollment_id || !amount) {
      return res.status(400).json({ error: 'enrollment_id and amount are required' });
    }
    
    const enrollmentResult = await pool.query(
      `SELECT e.*, c.title as course_title, u.email, u.name, u.phone
       FROM enrollments e
       JOIN courses c ON e.course_id = c.id
       JOIN users u ON e.user_id = u.id
       WHERE e.id = $1`,
      [enrollment_id]
    );
    
    if (enrollmentResult.rows.length === 0) {
      return res.status(404).json({ error: 'Enrollment not found' });
    }
    
    const enrollment = enrollmentResult.rows[0];
    const orderId = `order_${enrollment_id}_${Date.now()}`;
    
    const request = {
      order_amount: amount,
      order_currency: 'INR',
      order_id: orderId,
      customer_details: {
        customer_id: `user_${enrollment.user_id}`,
        customer_email: enrollment.email,
        customer_phone: enrollment.phone || '9999999999',
        customer_name: enrollment.name
      },
      order_meta: {
        return_url: `${process.env.FRONTEND_URL}/payment/callback`,
      },
      order_tags: {
        enrollment_id: enrollment_id.toString(),
        course_title: enrollment.course_title
      }
    };
    
    const response = await createCashfreeOrder(request);
    
    res.json({
      order_id: response.order_id,
      payment_session_id: response.payment_session_id,
      amount: amount,
      currency: 'INR',
      app_id: process.env.CASHFREE_APP_ID,
    });
  } catch (error) {
    console.error('Create order error:', error);
    res.status(500).json({ error: 'Failed to create payment order' });
  }
};

// Verify Cashfree payment
exports.verifyBatchPayment = async (req, res) => {
  const client = await pool.connect();
  try {
    const {
      order_id,
      payment_id,
      signature,
      batch_id,
      payment_type = 'full',
      user_id
    } = req.body;
    
    if (!order_id || !batch_id || !user_id) {
      return res.status(400).json({ error: 'order_id, batch_id, and user_id are required' });
    }
    
    // Fetch payment details from Cashfree
    let paymentDetails;
    let paidAmount;
    let transactionId;
    
    // TEST MODE: Get amount from batch price calculation
    if (cashfreeConfig.environment === 'TEST' || cashfreeConfig.environment === 'SANDBOX') {
      try {
        // Get batch to calculate expected amount
        const batchCheck = await client.query(
          'SELECT price, total_classes, payment_months FROM batches WHERE id = $1',
          [batch_id]
        );
        
        if (batchCheck.rows.length > 0) {
          const batchData = batchCheck.rows[0];
          const totalAmount = parseFloat(batchData.price);
          const totalClasses = parseInt(batchData.total_classes) || 0;
          
          if (payment_type === 'partial' || payment_type === '50-50') {
            const amountPaise = splitInstallments(Math.round(totalAmount * 100), 2)[0];
            paidAmount = amountPaise / 100;
          } else if (payment_type === 'monthly') {
            const months = Math.max(1, parseInt(batchData.payment_months) || 1);
            const amountPaise = splitInstallments(Math.round(totalAmount * 100), months)[0];
            paidAmount = amountPaise / 100;
          } else {
            paidAmount = totalAmount;
          }
        } else {
          paidAmount = 0;
        }
        
        transactionId = `test_${order_id}_${Date.now()}`;
        paymentDetails = [{
          cf_payment_id: transactionId,
          payment_status: 'SUCCESS',
          payment_amount: paidAmount,
          payment_time: new Date().toISOString()
        }];
        
        console.log(`✅ TEST MODE: Simulating payment of ₹${paidAmount} for order ${order_id}`);
      } catch (error) {
        console.error('Test mode payment calculation error:', error);
        return res.status(500).json({ error: 'Failed to calculate payment amount' });
      }
    } else {
      // PRODUCTION MODE: Fetch from Cashfree API
      try {
        paymentDetails = await fetchCashfreePayments(order_id);
      } catch (error) {
        console.error('Cashfree API error:', error.response?.data || error.message);
        return res.status(400).json({ 
          error: 'Payment verification failed. Please try again or contact support.',
          details: error.response?.data?.message || 'Unable to fetch payment details from gateway'
        });
      }
      
      if (!paymentDetails || !paymentDetails.length) {
        return res.status(400).json({ 
          error: 'Payment not found',
          details: 'No payment records found for this order. Payment may still be processing.'
        });
      }
      
      const payment = paymentDetails[0];
      
      if (payment.payment_status !== 'SUCCESS') {
        return res.status(400).json({ 
          error: 'Payment not successful',
          status: payment.payment_status,
          details: payment.payment_message || 'Payment was not completed successfully'
        });
      }
      
      paidAmount = parseFloat(payment.payment_amount);
      transactionId = payment.cf_payment_id || payment_id || order_id;
    }
    
    // Idempotency check
    const existingPayment = await checkIdempotency(client, transactionId);
    if (existingPayment) {
      console.log(`⚠️ Payment ${transactionId} already processed (idempotent)`);
      return res.json({
        success: true,
        message: 'Payment already processed',
        enrollment_id: existingPayment.enrollment_id
      });
    }
    
    await client.query('BEGIN');
    
    // Get batch details
    const batchResult = await client.query(
      `SELECT b.*, c.id as course_id, c.title as course_title, c.language, c.level
       FROM batches b
       JOIN courses c ON b.course_id = c.id
       WHERE b.id = $1`,
      [batch_id]
    );
    
    if (batchResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Batch not found' });
    }
    
    const batch = batchResult.rows[0];
    const totalCoursePrice = parseFloat(batch.price) || 0;
    const totalClasses = parseInt(batch.total_classes) || 0;
    
    // Calculate units to grant
    let unitsToGrant = totalClasses;
    if (payment_type === 'partial' || payment_type === '50-50') {
      unitsToGrant = Math.round((totalClasses / 2) * 100) / 100;
    } else if (payment_type === 'monthly') {
      const months = Math.max(1, parseInt(batch.payment_months) || 1);
      unitsToGrant = Math.round((totalClasses / months) * 100) / 100;
    }
    
    // Check existing batch_students entry
    const existingBatchStudentResult = await client.query(
      'SELECT id, paid_amount, granted_units, total_units FROM batch_students WHERE student_id = $1 AND batch_id = $2',
      [user_id, batch_id]
    );
    
    let batchStudentId;
    
    if (existingBatchStudentResult.rows.length > 0) {
      // Update existing batch_students entry
      const existing = existingBatchStudentResult.rows[0];
      const oldPaid = parseFloat(existing.paid_amount) || 0;
      const newPaidTotal = oldPaid + paidAmount;
      const oldGranted = parseFloat(existing.granted_units) || 0;
      const newGrantedTotal = Math.min(oldGranted + unitsToGrant, totalClasses);
      const newPaymentStatus = newPaidTotal >= totalCoursePrice ? 'paid' : 'partial';
      
      await client.query(
        `UPDATE batch_students 
         SET paid_amount = $1, 
             granted_units = $2,
             remaining_units = $2 - COALESCE(used_units, 0),
             payment_status = $3,
             pending_amount = $4 - $1,
             access_status = CASE WHEN $2 - COALESCE(used_units, 0) > 0 THEN 'active' ELSE 'locked' END,
             updated_at = NOW()
         WHERE id = $5`,
        [newPaidTotal, newGrantedTotal, newPaymentStatus, totalCoursePrice, existing.id]
      );
      
      batchStudentId = existing.id;
    } else {
      // Create new batch_students entry
      const paymentStatus = paidAmount >= totalCoursePrice ? 'paid' : 'partial';
      const batchStudentResult = await client.query(
        `INSERT INTO batch_students 
         (batch_id, student_id, total_units, granted_units, remaining_units, used_units,
          total_course_price, paid_amount, pending_amount, payment_status, payment_type, 
          access_status, status, enrolled_at)
         VALUES ($1, $2, $3, $4, $4, 0, $5, $6, $5 - $6, $7, $8, 'active', 'active', NOW())
         RETURNING id`,
        [batch_id, user_id, totalClasses, unitsToGrant, totalCoursePrice, paidAmount, paymentStatus, payment_type]
      );
      
      batchStudentId = batchStudentResult.rows[0].id;
    }
    
    // Also ensure course enrollment exists (for compatibility)
    await client.query(
      `INSERT INTO enrollments (user_id, course_id, payment_status, payment_amount, payment_date, payment_method, is_active)
       VALUES ($1, $2, $3, $4, NOW(), 'cashfree', true)
       ON CONFLICT (user_id, course_id) 
       DO UPDATE SET payment_status = EXCLUDED.payment_status, 
                     payment_amount = enrollments.payment_amount + EXCLUDED.payment_amount,
                     is_active = true`,
      [user_id, batch.course_id, paidAmount >= totalCoursePrice ? 'paid' : 'partial', paidAmount]
    );
    
    // Record payment
    await recordPayment(
      client,
      user_id,
      batch_id,
      paidAmount,
      'cashfree',
      'completed',
      transactionId,
      payment_type,
      unitsToGrant,
      `Cashfree Order: ${order_id}`,
      null, // enrollment_id not used for batch payments
      totalCoursePrice,
      paidAmount
    );
    
    // Sync financials
    await syncStudentFinancials(client, user_id);
    
    await client.query('COMMIT');
    
    res.json({
      success: true,
      message: 'Payment verified successfully',
      batch_student_id: batchStudentId,
      payment_status: paidAmount >= totalCoursePrice ? 'paid' : 'partial',
      units_granted: unitsToGrant
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Verify payment error:', error);
    res.status(500).json({ error: 'Failed to verify payment' });
  } finally {
    client.release();
  }
};

// Webhook handler for Cashfree
exports.cashfreeWebhook = async (req, res) => {
  try {
    const signature = req.headers['x-webhook-signature'];
    const timestamp = req.headers['x-webhook-timestamp'];
    const rawBody = JSON.stringify(req.body);
    
    // Verify webhook signature
    const expectedSignature = crypto
      .createHmac('sha256', process.env.CASHFREE_SECRET_KEY)
      .update(timestamp + rawBody)
      .digest('base64');
    
    if (signature !== expectedSignature) {
      console.error('Invalid webhook signature');
      return res.status(400).json({ error: 'Invalid signature' });
    }
    
    const event = req.body;
    console.log('Cashfree Webhook Event:', event.type);
    
    // Handle different event types
    if (event.type === 'PAYMENT_SUCCESS_WEBHOOK') {
      const { order } = event.data;
      // Process successful payment
      console.log('Payment successful:', order.order_id);
    }
    
    res.status(200).json({ message: 'Webhook received' });
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
};

// Export all functions
module.exports = exports;


// Verify payment (legacy - for backward compatibility)
exports.verifyPayment = async (req, res) => {
  try {
    const { order_id, payment_id } = req.body;
    
    // For now, redirect to verifyBatchPayment
    return exports.verifyBatchPayment(req, res);
  } catch (error) {
    console.error('Verify payment error:', error);
    res.status(500).json({ error: 'Failed to verify payment' });
  }
};

// Webhook handler (main entry point)
exports.handleWebhook = async (req, res) => {
  return exports.cashfreeWebhook(req, res);
};

// Get payment details
exports.getPaymentDetails = async (req, res) => {
  try {
    const { payment_id } = req.params;
    
    const result = await pool.query(
      `SELECT p.*, u.name as student_name, u.email as student_email,
       b.name as batch_name, c.title as course_title
       FROM payments p
       LEFT JOIN users u ON p.user_id = u.id
       LEFT JOIN batches b ON p.batch_id = b.id
       LEFT JOIN courses c ON b.course_id = c.id
       WHERE p.id = $1 OR p.transaction_id = $1`,
      [payment_id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Payment not found' });
    }
    
    res.json({ payment: result.rows[0] });
  } catch (error) {
    console.error('Get payment details error:', error);
    res.status(500).json({ error: 'Failed to get payment details' });
  }
};

// Refund payment
exports.refundPayment = async (req, res) => {
  const client = await pool.connect();
  try {
    const { payment_id, refund_amount, reason } = req.body;
    
    if (!payment_id) {
      return res.status(400).json({ error: 'payment_id is required' });
    }
    
    await client.query('BEGIN');
    
    // Get payment details
    const paymentResult = await client.query(
      'SELECT * FROM payments WHERE id = $1 OR transaction_id = $1',
      [payment_id]
    );
    
    if (paymentResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Payment not found' });
    }
    
    const payment = paymentResult.rows[0];
    const amount = refund_amount || parseFloat(payment.amount);
    
    // Process refund through Cashfree
    // Note: Cashfree API for refunds would go here
    // For now, we'll update the database status
    
    await client.query(
      `UPDATE payments 
       SET payment_status = 'refunded', 
           notes = COALESCE(notes, '') || ' | Refunded: ' || $1 || ' on ' || NOW()
       WHERE id = $2`,
      [reason || 'Admin refund', payment.id]
    );
    
    // Update batch_students status if needed
    if (payment.batch_id) {
      await client.query(
        `UPDATE batch_students 
         SET paid_amount = paid_amount - $1
         WHERE batch_id = $2 AND student_id = $3`,
        [amount, payment.batch_id, payment.user_id]
      );
      
      // Sync financials
      await syncStudentFinancials(client, payment.user_id);
    }
    
    await client.query('COMMIT');
    
    res.json({
      success: true,
      message: 'Payment verified successfully',
      enrollment_id: enrollment_id,
      payment_status: paidAmount >= totalCoursePrice ? 'paid' : 'partial',
      classes_unlocked: classes_unlocked
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Verify payment error:', error);
    res.status(500).json({ error: 'Failed to verify payment' });
  } finally {
    client.release();
  }
};

// Webhook handler for Cashfree
exports.cashfreeWebhook = async (req, res) => {
  try {
    const signature = req.headers['x-webhook-signature'];
    const timestamp = req.headers['x-webhook-timestamp'];
    const rawBody = JSON.stringify(req.body);
    
    // Verify webhook signature
    const expectedSignature = crypto
      .createHmac('sha256', process.env.CASHFREE_SECRET_KEY)
      .update(timestamp + rawBody)
      .digest('base64');
    
    if (signature !== expectedSignature) {
      console.error('Invalid webhook signature');
      return res.status(400).json({ error: 'Invalid signature' });
    }
    
    const event = req.body;
    console.log('Cashfree Webhook Event:', event.type);
    
    // Handle different event types
    if (event.type === 'PAYMENT_SUCCESS_WEBHOOK') {
      const { order } = event.data;
      // Process successful payment
      console.log('Payment successful:', order.order_id);
    }
    
    res.status(200).json({ message: 'Webhook received' });
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
};

// Export all functions
module.exports = exports;


// Verify payment (legacy - for backward compatibility)
exports.verifyPayment = async (req, res) => {
  try {
    const { order_id, payment_id } = req.body;
    
    // For now, redirect to verifyBatchPayment
    return exports.verifyBatchPayment(req, res);
  } catch (error) {
    console.error('Verify payment error:', error);
    res.status(500).json({ error: 'Failed to verify payment' });
  }
};

// Webhook handler (main entry point)
exports.handleWebhook = async (req, res) => {
  return exports.cashfreeWebhook(req, res);
};

// Get payment details
exports.getPaymentDetails = async (req, res) => {
  try {
    const { payment_id } = req.params;
    
    const result = await pool.query(
      `SELECT p.*, u.name as student_name, u.email as student_email,
       b.name as batch_name, c.title as course_title
       FROM payments p
       LEFT JOIN users u ON p.user_id = u.id
       LEFT JOIN batches b ON p.batch_id = b.id
       LEFT JOIN courses c ON b.course_id = c.id
       WHERE p.id = $1 OR p.transaction_id = $1`,
      [payment_id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Payment not found' });
    }
    
    res.json({ payment: result.rows[0] });
  } catch (error) {
    console.error('Get payment details error:', error);
    res.status(500).json({ error: 'Failed to get payment details' });
  }
};

// Refund payment
exports.refundPayment = async (req, res) => {
  const client = await pool.connect();
  try {
    const { payment_id, refund_amount, reason } = req.body;
    
    if (!payment_id) {
      return res.status(400).json({ error: 'payment_id is required' });
    }
    
    await client.query('BEGIN');
    
    // Get payment details
    const paymentResult = await client.query(
      'SELECT * FROM payments WHERE id = $1 OR transaction_id = $1',
      [payment_id]
    );
    
    if (paymentResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Payment not found' });
    }
    
    const payment = paymentResult.rows[0];
    const amount = refund_amount || parseFloat(payment.amount);
    
    // Process refund through Cashfree
    // Note: Cashfree API for refunds would go here
    // For now, we'll update the database status
    
    await client.query(
      `UPDATE payments 
       SET payment_status = 'refunded', 
           notes = COALESCE(notes, '') || ' | Refunded: ' || $1 || ' on ' || NOW()
       WHERE id = $2`,
      [reason || 'Admin refund', payment.id]
    );
    
    // Update batch_students status if needed
    if (payment.batch_id) {
      await client.query(
        `UPDATE batch_students 
         SET paid_amount = paid_amount - $1
         WHERE batch_id = $2 AND student_id = $3`,
        [amount, payment.batch_id, payment.user_id]
      );
      
      // Sync financials
      await syncStudentFinancials(client, payment.user_id);
    }
    
    await client.query('COMMIT');
    
    res.json({
      success: true,
      message: 'Payment refunded successfully',
      refund_amount: amount
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Refund payment error:', error);
    res.status(500).json({ error: 'Failed to process refund' });
  } finally {
    client.release();
  }
};
