const Razorpay = require('razorpay');
const crypto = require('crypto');
const pool = require('../config/database');
const { fromPaise, toPaise, splitInstallments } = require('../utils/money');
const { 
  recordPayment, 
  processRefund, 
  checkIdempotency,
  syncStudentFinancials 
} = require('../services/financialSyncService');

// Initialize Razorpay
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Create Razorpay order for batch enrollment (NEW - batch-based)
exports.createBatchOrder = async (req, res) => {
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
    
    // Reject zero-price batches — cannot create a Razorpay order for ₹0
    if (!batch.price || parseFloat(batch.price) <= 0) {
      return res.status(400).json({ error: 'This batch has no price set. Contact admin to enroll you directly.' });
    }

    // Calculate amount in paise based on payment type (decimal-safe)
    const totalPaise = Math.round(parseFloat(batch.price) * 100);
    let amountPaise = totalPaise;
    const totalClasses = parseInt(batch.total_classes) || 0;
    let classes_unlocked = totalClasses;
    
    if (payment_type === 'partial' || payment_type === '50-50') {
      amountPaise = splitInstallments(totalPaise, 2)[0];
      classes_unlocked = Math.round((totalClasses / 2) * 100) / 100;
    } else if (payment_type === 'monthly') {
      const months = Math.max(1, parseInt(batch.payment_months) || 1);
      amountPaise = splitInstallments(totalPaise, months)[0];
      classes_unlocked = Math.round((totalClasses / months) * 100) / 100;
    }
    
    // Create Razorpay order
    const options = {
      amount: amountPaise, // Amount in paise
      currency: 'INR',
      receipt: `batch_${batch_id}_${Date.now()}`,
      notes: {
        batch_id: batch_id,
        user_id: user_id || 'guest',
        payment_type: payment_type,
        classes_unlocked: classes_unlocked,
        course_title: batch.course_title,
        language: batch.language
      },
    };
    
    const order = await razorpay.orders.create(options);
    
    res.json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: process.env.RAZORPAY_KEY_ID,
      batch_id: batch_id,
      payment_type: payment_type,
      classes_unlocked: classes_unlocked,
      batch_name: batch.name,
      course_title: batch.course_title
    });
  } catch (error) {
    console.error('Create batch order error:', error);
    res.status(500).json({ error: 'Failed to create payment order' });
  }
};

// Create Razorpay order for enrollment (public endpoint - LEGACY, use createBatchOrder)
exports.createEnrollmentOrder = async (req, res) => {
  try {
    const { amount, currency = 'INR', receipt_data } = req.body;
    
    // Create Razorpay order
    const options = {
      amount: Math.round(amount * 100), // Amount in paise
      currency: currency,
      receipt: `enrollment_${Date.now()}`,
      notes: receipt_data || {},
    };
    
    const order = await razorpay.orders.create(options);
    
    res.json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error('Create enrollment order error:', error);
    res.status(500).json({ error: 'Failed to create payment order' });
  }
};

// Create Razorpay order
exports.createOrder = async (req, res) => {
  try {
    const { enrollment_id, amount, currency = 'INR' } = req.body;
    
    // Verify enrollment belongs to user
    const enrollmentResult = await pool.query(
      'SELECT e.*, c.title as course_title FROM enrollments e JOIN courses c ON e.course_id = c.id WHERE e.id = $1 AND e.user_id = $2',
      [enrollment_id, req.user.id]
    );
    
    if (enrollmentResult.rows.length === 0) {
      return res.status(404).json({ error: 'Enrollment not found' });
    }
    
    const enrollment = enrollmentResult.rows[0];
    
    // Create Razorpay order
    const options = {
      amount: Math.round(amount * 100), // Amount in paise
      currency: currency,
      receipt: `receipt_${enrollment_id}_${Date.now()}`,
      notes: {
        enrollment_id: enrollment_id,
        user_id: req.user.id,
        course_id: enrollment.course_id,
        course_title: enrollment.course_title,
      },
    };
    
    const order = await razorpay.orders.create(options);
    
    res.json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error('Create order error:', error);
    res.status(500).json({ error: 'Failed to create payment order' });
  }
};

// Verify payment and record (BATCH-BASED - NEW)
exports.verifyBatchPayment = async (req, res) => {
  const client = await pool.connect();
  
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      batch_id,
      payment_type = 'full',
      user_id: provided_user_id,
      invitation_token,
      full_name,
      email,
      phone
    } = req.body;
    
    // Verify signature
    const sign = razorpay_order_id + '|' + razorpay_payment_id;
    const expectedSign = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(sign.toString())
      .digest('hex');
    
    if (razorpay_signature !== expectedSign) {
      return res.status(400).json({ error: 'Invalid payment signature' });
    }

    // Fetch payment from Razorpay to get the exact captured amount (paise).
    // This prevents any split/rounding drift between frontend/backend.
    const rpPayment = await razorpay.payments.fetch(razorpay_payment_id);
    const paidNowPaise = Math.round(Number(rpPayment?.amount || 0));
    if (!paidNowPaise || paidNowPaise <= 0) {
      return res.status(400).json({ error: 'Invalid payment amount' });
    }
    
    // ── IDEMPOTENCY CHECK: Prevent duplicate payment processing ─────────────
    const existingPayment = await checkIdempotency(client, razorpay_payment_id);
    if (existingPayment) {
      console.log(`⚠️ Payment ${razorpay_payment_id} already processed (idempotent)`);
      await client.query('ROLLBACK');
      return res.json({
        success: true,
        message: 'Payment already processed',
        payment: existingPayment,
        idempotent: true,
      });
    }
    
    await client.query('BEGIN');
    
    // Get batch details
    const batchResult = await client.query(
      `SELECT b.*, c.title as course_title, c.language, c.level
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
    
    // Determine user
    let userId = provided_user_id || (req.user ? req.user.id : null);
    let isNewUser = false;
    
    // If no user, check if we need to create one
    if (!userId && email) {
      // Normalize email before lookup/creation
      const normalizedEmail = email.trim().toLowerCase();

      // Check if user exists (case-insensitive)
      const existingUser = await client.query(
        'SELECT id FROM users WHERE LOWER(email) = $1',
        [normalizedEmail]
      );

      if (existingUser.rows.length > 0) {
        userId = existingUser.rows[0].id;
      } else {
        // Create new user
        const bcrypt = require('bcryptjs');
        const tempPassword = Math.random().toString(36).slice(-8);
        const hashedPassword = await bcrypt.hash(tempPassword, 10);

        const newUser = await client.query(
          `INSERT INTO users (name, email, password, phone, role)
           VALUES ($1, $2, $3, $4, 'student')
           RETURNING id`,
          [full_name || 'Student', normalizedEmail, hashedPassword, phone]
        );

        userId = newUser.rows[0].id;
        isNewUser = true;
      }
    }
    
    if (!userId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'User identification required' });
    }
    
    // ── Core business logic ──────────────────────────────────────────────────
    // Batch price = TOTAL course fee. Units = classes the student can attend.
    // Formula: units_for_this_payment = floor((paidNow / totalCoursePrice) * totalClasses)
    // We NEVER replace existing units — we add only the increment for this payment.
    const totalCoursePrice = parseFloat(batch.price) || 0;
    const totalClasses = parseInt(batch.total_classes) || 0;

    // Determine how much is being paid now from Razorpay (2-decimal rupees)
    const paidNow = fromPaise(paidNowPaise);

    // Calculate units earned by THIS payment only (decimal, up to 2 digits)
    let classes_unlocked = totalClasses;
    if (totalCoursePrice > 0 && totalClasses > 0) {
      classes_unlocked = Math.round(((paidNow / totalCoursePrice) * totalClasses) * 100) / 100;
    } else if (payment_type === 'partial' || payment_type === '50-50') {
      classes_unlocked = Math.round((totalClasses / 2) * 100) / 100;
    } else if (payment_type === 'monthly') {
      const months = Math.max(1, parseInt(batch.payment_months) || 1);
      classes_unlocked = Math.round((totalClasses / months) * 100) / 100;
    }

    let batchStudent;

    // ── Record payment record first ──────────────────────────────────────────
    const paymentResult = await client.query(
      `INSERT INTO payments
       (user_id, batch_id, amount, payment_method, payment_status, transaction_id,
        payment_type, classes_unlocked, notes,
        total_fee, paid_amount, due_amount, verified_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
       RETURNING *`,
      [
        userId,
        batch_id,
        paidNow,
        'razorpay',
        'completed',
        razorpay_payment_id,
        payment_type,
        classes_unlocked,
        `Razorpay Order: ${razorpay_order_id}`,
        totalCoursePrice,
        paidNow, // will be corrected by sync
        0, // will be corrected by sync
      ]
    );

    // ── Create or sync batch_student enrollment ──────────────────────────────
    // Check if already enrolled
    const existingEnrollment = await client.query(
      'SELECT id FROM batch_students WHERE batch_id = $1 AND student_id = $2',
      [batch_id, userId]
    );

    if (existingEnrollment.rows.length === 0) {
      // Create initial skeleton record so sync has something to update
      await client.query(
        `INSERT INTO batch_students
         (batch_id, student_id, enrolled_by, status, access_status, payment_status)
         VALUES ($1, $2, $3, 'deactivated', 'locked', 'pending')`,
        [batch_id, userId, userId]
      );
    }

    // Now use the central sync service to compute the truth from the ledger (payments table)
    batchStudent = await syncStudentFinancials(client, batch_id, userId);

    // Also create/update legacy enrollments record for backward compat with admin views
    const enrollmentCheck = await client.query(
      'SELECT id FROM enrollments WHERE user_id = $1 AND course_id = $2',
      [userId, batch.course_id]
    );

    if (enrollmentCheck.rows.length === 0) {
      await client.query(
        `INSERT INTO enrollments (user_id, course_id, payment_status, payment_amount, payment_date, payment_method, is_active)
         VALUES ($1, $2, $3, $4, NOW(), 'razorpay', true)`,
        [userId, batch.course_id, batchStudent.payment_status, batchStudent.paid_amount]
      );
    } else {
      await client.query(
        `UPDATE enrollments SET
           payment_status = $1,
           payment_amount = COALESCE(payment_amount, 0) + $2,
           payment_date = NOW(),
           payment_method = 'razorpay',
           is_active = true
         WHERE id = $3`,
        [batchStudent.payment_status, paidNow, enrollmentCheck.rows[0].id]
      );
    }
    
    // ── Auto-convert demo user to regular student on payment ─────────────────
    // If the paying user is a demo account, promote them to a regular student
    // now that they've made a real payment. This clears the demo expiry and
    // removes the demo flag so they get full access without a time limit.
    let convertedFromDemo = false;
    const demoCheck = await client.query(
      'SELECT is_demo FROM users WHERE id = $1',
      [userId]
    );
    if (demoCheck.rows[0]?.is_demo) {
      await client.query(
        `UPDATE users
         SET is_demo = false,
             demo_expires_at = NULL,
             demo_batch_id = NULL,
             updated_at = NOW()
         WHERE id = $1`,
        [userId]
      );
      // Mark the demo request as converted so admin dashboard reflects it
      await client.query(
        `UPDATE demo_requests
         SET converted_to_user = true, converted_at = NOW()
         WHERE demo_user_id = $1 AND (converted_to_user IS NULL OR converted_to_user = false)`,
        [userId]
      );
      convertedFromDemo = true;
      console.log(`✅ Demo user ${userId} auto-converted to regular student after payment for batch ${batch_id}`);
    }

    await client.query('COMMIT');

    res.json({
      success: true,
      message: 'Payment verified and enrollment created successfully',
      payment: paymentResult.rows[0],
      enrollment: {
        batch_student_id: batchStudent.id,
        batch_id: batch_id,
        batch_name: batch.name,
        course_title: batch.course_title,
        total_units: batchStudent.total_units,
        remaining_units: batchStudent.remaining_units,
        classes_unlocked: classes_unlocked
      },
      is_new_user: isNewUser,
      converted_from_demo: convertedFromDemo,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Verify batch payment error:', error);
    res.status(500).json({ error: 'Failed to verify payment: ' + error.message });
  } finally {
    client.release();
  }
};

// Verify payment and record (LEGACY - for backward compatibility)
exports.verifyPayment = async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      enrollment_id,
      amount,
    } = req.body;
    
    // Verify signature
    const sign = razorpay_order_id + '|' + razorpay_payment_id;
    const expectedSign = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(sign.toString())
      .digest('hex');
    
    if (razorpay_signature !== expectedSign) {
      return res.status(400).json({ error: 'Invalid payment signature' });
    }
    
    // Get enrollment details
    const enrollmentResult = await pool.query(
      'SELECT * FROM enrollments WHERE id = $1 AND user_id = $2',
      [enrollment_id, req.user.id]
    );
    
    if (enrollmentResult.rows.length === 0) {
      return res.status(404).json({ error: 'Enrollment not found' });
    }
    
    const enrollment = enrollmentResult.rows[0];
    
    // Record payment in database
    const paymentResult = await pool.query(
      `INSERT INTO payments (
        enrollment_id, user_id, course_id, amount, 
        payment_method, payment_status, transaction_id, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        enrollment_id,
        req.user.id,
        enrollment.course_id,
        amount / 100, // Convert paise to rupees
        'razorpay',
        'completed',
        razorpay_payment_id,
        `Razorpay Order: ${razorpay_order_id}`,
      ]
    );
    
    // Update enrollment payment status
    await pool.query(
      `UPDATE enrollments SET 
      payment_status = 'completed',
      payment_amount = COALESCE(payment_amount, 0) + $1,
      payment_date = CURRENT_TIMESTAMP,
      payment_method = 'razorpay',
      is_active = true
      WHERE id = $2`,
      [amount / 100, enrollment_id]
    );
    
    res.json({
      success: true,
      message: 'Payment verified and recorded successfully',
      payment: paymentResult.rows[0],
    });
  } catch (error) {
    console.error('Verify payment error:', error);
    res.status(500).json({ error: 'Failed to verify payment' });
  }
};

// Get payment details
exports.getPaymentDetails = async (req, res) => {
  try {
    const { payment_id } = req.params;
    
    const payment = await razorpay.payments.fetch(payment_id);
    
    res.json({ payment });
  } catch (error) {
    console.error('Get payment details error:', error);
    res.status(500).json({ error: 'Failed to fetch payment details' });
  }
};

// Webhook handler for Razorpay events
exports.handleWebhook = async (req, res) => {
  try {
    const webhookSignature = req.headers['x-razorpay-signature'];
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    
    // Verify webhook signature
    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(JSON.stringify(req.body))
      .digest('hex');
    
    if (webhookSignature !== expectedSignature) {
      return res.status(400).json({ error: 'Invalid webhook signature' });
    }
    
    const event = req.body.event;
    const payload = req.body.payload.payment.entity;
    
    // Handle different events
    switch (event) {
      case 'payment.captured':
        // Payment successful
        console.log('Payment captured:', payload.id);
        break;
        
      case 'payment.failed':
        // Payment failed
        console.log('Payment failed:', payload.id);
        // Update payment status in database
        await pool.query(
          `UPDATE payments SET payment_status = 'failed' WHERE transaction_id = $1`,
          [payload.id]
        );
        break;
        
      default:
        console.log('Unhandled event:', event);
    }
    
    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
};

// Refund payment
exports.refundPayment = async (req, res) => {
  const client = await pool.connect();
  
  try {
    const { payment_id, amount, reason } = req.body;
    
    // Only admin can refund
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized' });
    }
    
    await client.query('BEGIN');
    
    // Get original payment details
    const paymentRes = await client.query(
      'SELECT * FROM payments WHERE id = $1',
      [payment_id]
    );
    
    if (paymentRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Payment not found' });
    }
    
    const originalPayment = paymentRes.rows[0];
    
    // Process Razorpay refund
    const refund = await razorpay.payments.refund(originalPayment.transaction_id, {
      amount: amount ? Math.round(amount * 100) : undefined, // Full refund if amount not specified
    });
    
    // Update payment status to refunded
    await client.query(
      `UPDATE payments SET 
         payment_status = 'refunded',
         payment_notes = COALESCE($1, payment_notes || ' | Refunded via Razorpay'),
         updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [reason, payment_id]
    );
    
    // ── SYNCHRONIZE FINANCIALS ──────────────────────────────────────────────
    // Recompute all totals from payment ledger (this handles unit calculation)
    if (originalPayment.batch_id && originalPayment.user_id) {
      const updatedBatchStudent = await syncStudentFinancials(
        client, 
        originalPayment.batch_id, 
        originalPayment.user_id
      );
      
      console.log(
        `💰 Refund processed — payment ${payment_id}, ` +
        `student ${originalPayment.user_id}, batch ${originalPayment.batch_id}: ` +
        `paid ₹${updatedBatchStudent.paid_amount}, due ₹${updatedBatchStudent.due_amount}, ` +
        `status=${updatedBatchStudent.payment_status}`
      );
    }
    
    await client.query('COMMIT');
    
    // Invalidate cache
    const cache = require('../utils/cache');
    cache.invalidate(`student-batches:${originalPayment.user_id}`);
    cache.invalidate(`my-classes:${originalPayment.user_id}`);
    
    res.json({
      success: true,
      message: 'Refund processed successfully',
      refund,
      payment_id,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Refund error:', error);
    res.status(500).json({ error: 'Failed to process refund' });
  } finally {
    client.release();
  }
};
