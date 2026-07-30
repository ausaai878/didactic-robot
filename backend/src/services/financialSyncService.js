/**
 * Financial Synchronization Service
 * 
 * Single source of truth for all financial calculations.
 * All totals are recomputed from payment records (ledger-driven).
 * 
 * Principles:
 * 1. NEVER use cached/incremental totals for financial truth
 * 2. ALWAYS recompute from payment records
 * 3. ALL calculations in integer paise
 * 4. ALL updates wrapped in transactions
 * 5. ALL functions idempotent where possible
 */

const pool = require('../config/database');
const { toPaise, fromPaise, paiseToFixed } = require('../utils/money');
const cache = require('../utils/cache');

/**
 * Recompute all financial totals for a student in a batch from payment records.
 * This is the SINGLE SOURCE OF TRUTH for financial data.
 * 
 * @param {Object} client - Database client (transaction context)
 * @param {number} batchId - Batch ID
 * @param {number} userId - User ID
 * @returns {Object} - Computed totals { paid_amount, due_amount, payment_status, units }
 */
async function recomputeStudentFinancials(client, batchId, userId) {
  // Use provided client or get new one
  const shouldRelease = !client;
  const db = client || await pool.connect();
  
  try {
    // Get batch details
    const batchRes = await db.query(
      'SELECT price, total_classes FROM batches WHERE id = $1',
      [batchId]
    );
    
    if (batchRes.rows.length === 0) {
      throw new Error(`Batch ${batchId} not found`);
    }
    
    const batchPrice = parseFloat(batchRes.rows[0].price) || 0;
    const totalClasses = parseInt(batchRes.rows[0].total_classes) || 0;
    const batchPricePaise = toPaise(batchPrice);
    
    // Sum all completed/partial payments from ledger
    // This is the ONLY source of truth for paid_amount
    const paymentsRes = await db.query(
      `SELECT 
         COALESCE(SUM(amount), 0) as total_paid
       FROM payments 
       WHERE batch_id = $1 
         AND user_id = $2 
         AND payment_status IN ('completed', 'partial')`,
      [batchId, userId]
    );
    
    const totalPaidRupees = parseFloat(paymentsRes.rows[0].total_paid) || 0;
    const totalPaidPaise = toPaise(totalPaidRupees);
    
    // Calculate due amount in paise (never negative)
    const dueAmountPaise = Math.max(0, batchPricePaise - totalPaidPaise);
    
    // Determine payment status
    let paymentStatus = 'pending';
    if (totalPaidPaise >= batchPricePaise && batchPricePaise > 0) {
      paymentStatus = 'completed';
    } else if (totalPaidPaise > 0) {
      paymentStatus = 'partial';
    }
    
    // Calculate units from payment records
    const unitsRes = await db.query(
      `SELECT 
         COALESCE(SUM(classes_unlocked), 0) as total_units
       FROM payments 
       WHERE batch_id = $1 
         AND user_id = $2 
         AND payment_status IN ('completed', 'partial')`,
      [batchId, userId]
    );
    
    const grantedUnits = Math.min(
      totalClasses,
      parseFloat(unitsRes.rows[0].total_units) || 0
    );
    
    // If fully paid but units don't add up to totalClasses, grant all
    const finalGrantedUnits = paymentStatus === 'completed' ? totalClasses : grantedUnits;
    
    return {
      total_course_price: batchPrice,
      paid_amount: fromPaise(totalPaidPaise),
      due_amount: fromPaise(dueAmountPaise),
      payment_status: paymentStatus,
      granted_units: finalGrantedUnits,
      total_classes: totalClasses,
    };
  } finally {
    if (shouldRelease) db.release();
  }
}

/**
 * Synchronize batch_students table with recomputed financials.
 * Call this after ANY payment mutation.
 * 
 * @param {Object} client - Database client (must be in transaction)
 * @param {number} batchId - Batch ID
 * @param {number} userId - User ID
 * @returns {Object} - Updated batch_students record
 */
async function syncStudentFinancials(client, batchId, userId) {
  // Use provided client or get new one
  const shouldRelease = !client;
  const db = client || await pool.connect();

  try {
    // 0. Check if this is a demo batch — bypass financial logic for demos
    const batchCheck = await db.query('SELECT is_demo_batch FROM batches WHERE id = $1', [batchId]);
    const isDemo = batchCheck.rows[0]?.is_demo_batch || false;

    if (isDemo) {
      const result = await db.query(
        `UPDATE batch_students SET
           payment_status     = 'completed',
           payment_type       = 'full',
           access_status      = 'active',
           status             = 'active',
           updated_at         = CURRENT_TIMESTAMP
         WHERE batch_id = $1 AND student_id = $2
         RETURNING *`,
        [batchId, userId]
      );
      return result.rows[0];
    }

    // 1. Recompute from ledger
    const financials = await recomputeStudentFinancials(db, batchId, userId);
    
    // 2. Recompute used_units from the actual credit deduction records (Source of Truth)
    const completedRes = await db.query(`
      SELECT COUNT(*) 
      FROM class_unit_consumption cuc
      JOIN batch_students bs ON cuc.batch_student_id = bs.id
      WHERE bs.batch_id = $1 AND bs.student_id = $2
    `, [batchId, userId]);
    
    const usedUnits = parseInt(completedRes.rows[0].count) || 0;
    const remainingUnits = Math.max(0, (financials.granted_units || 0) - usedUnits);
    const accessStatus = remainingUnits >= 1.0 ? 'active' : 'locked';
    
    const result = await db.query(
      `UPDATE batch_students SET
         payment_status     = $1,
         payment_type       = $2,
         total_course_price = $3,
         paid_amount        = $4,
         pending_amount     = $5,
         due_amount         = $6,
         total_units        = $7,
         granted_units      = $8,
         used_units         = $9,
         remaining_units    = $10,
         access_status      = $11,
         status             = CASE WHEN $10 >= 1.0 AND status = 'deactivated' THEN 'active' ELSE status END,
         updated_at         = CURRENT_TIMESTAMP
       WHERE batch_id = $12 AND student_id = $13
       RETURNING *`,
      [
        financials.payment_status,
        financials.payment_status === 'completed' ? 'full' : 'partial',
        financials.total_course_price,
        financials.paid_amount,
        financials.due_amount,
        financials.due_amount,
        financials.total_classes || 0,
        financials.granted_units || 0,
        usedUnits,
        remainingUnits,
        accessStatus,
        batchId,
        userId,
      ]
    );

    // ── CACHE INVALIDATION ──────────────────────────────────────────────────
    // Clear student-specific caches so the dashboard and batch lists reflect
    // the new financial status (paid_amount, units, access_status) immediately.
    cache.invalidate(`student-batches:${userId}`);
    cache.invalidate(`my-classes:${userId}`);
    
    return result.rows[0];
  } catch (error) {
    console.error(`❌ syncStudentFinancials error [batch=${batchId}, user=${userId}]:`, error);
    throw error;
  } finally {
    if (shouldRelease) db.release();
  }
}

/**
 * Record a payment and synchronize all financials.
 * This is the ONLY function that should be used to record payments.
 * 
 * @param {Object} params - Payment parameters
 * @param {Object} client - Database client (transaction context)
 * @returns {Object} - Payment record and updated batch_student
 */
async function recordPayment(params, client) {
  const {
    user_id,
    batch_id,
    amount,
    payment_method,
    payment_status = 'completed',
    transaction_id = null,
    payment_type = 'full',
    notes = null,
    payment_notes = null,
    verified_by = null,
    course_id = null,
    enrollment_id = null,
  } = params;
  
  const shouldRelease = !client;
  const db = client || await pool.connect();
  
  try {
    if (!client) await db.query('BEGIN');
    
    // Get batch details
    const batchRes = await db.query(
      'SELECT price, total_classes FROM batches WHERE id = $1',
      [batch_id]
    );
    
    if (batchRes.rows.length === 0) {
      throw new Error(`Batch ${batch_id} not found`);
    }
    
    const batchPrice = parseFloat(batchRes.rows[0].price) || 0;
    const totalClasses = parseInt(batchRes.rows[0].total_classes) || 0;
    
    // Calculate units for this payment (proportional)
    const amountPaise = toPaise(amount);
    const batchPricePaise = toPaise(batchPrice);
    
    let classesUnlocked = 0;
    if (batchPricePaise > 0 && totalClasses > 0) {
      // Calculate units with 2 decimal precision
      classesUnlocked = Number(((amountPaise / batchPricePaise) * totalClasses).toFixed(2));
    }
    // For full payments, grant all remaining classes
    if (payment_status === 'completed') {
      classesUnlocked = totalClasses;
    }
    
    // Insert payment record
    const paymentRes = await db.query(
      `INSERT INTO payments (
        user_id, batch_id, course_id, enrollment_id,
        amount, payment_method, payment_status, transaction_id,
        payment_type, classes_unlocked, notes, payment_notes,
        verified_by, verified_at, total_fee
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), $14)
       RETURNING *`,
      [
        user_id,
        batch_id,
        course_id,
        enrollment_id,
        amount,
        payment_method,
        payment_status,
        transaction_id,
        payment_type,
        classesUnlocked,
        notes,
        payment_notes,
        verified_by,
        batchPrice,
      ]
    );
    
    // Sync batch_students with recomputed totals
    const batchStudent = await syncStudentFinancials(db, batch_id, user_id);
    
    // Update payment record with cumulative totals (for audit trail)
    await db.query(
      `UPDATE payments SET
         paid_amount = $1,
         due_amount  = $2
       WHERE id = $3`,
      [batchStudent.paid_amount, batchStudent.due_amount, paymentRes.rows[0].id]
    );
    
    if (!client) await db.query('COMMIT');
    
    return {
      payment: paymentRes.rows[0],
      batch_student: batchStudent,
    };
  } catch (error) {
    if (!client) await db.query('ROLLBACK');
    throw error;
  } finally {
    if (shouldRelease) db.release();
  }
}

/**
 * Process a refund and update financials.
 * 
 * @param {Object} params - Refund parameters
 * @param {Object} client - Database client
 * @returns {Object} - Updated payment and batch_student
 */
async function processRefund(params, client) {
  const {
    payment_id,
    amount,
    user_id,
    batch_id,
    refund_reason = null,
  } = params;
  
  const shouldRelease = !client;
  const db = client || await pool.connect();
  
  try {
    if (!client) await db.query('BEGIN');
    
    // Get original payment
    const paymentRes = await db.query(
      'SELECT * FROM payments WHERE id = $1',
      [payment_id]
    );
    
    if (paymentRes.rows.length === 0) {
      throw new Error(`Payment ${payment_id} not found`);
    }
    
    const originalPayment = paymentRes.rows[0];
    
    // Update payment status to refunded
    await db.query(
      `UPDATE payments SET
         payment_status = 'refunded',
         payment_notes = COALESCE($1, payment_notes || ' | Refunded'),
         updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [refund_reason, payment_id]
    );
    
    // If partial refund, create a new payment record for the remaining amount
    // (This is handled by Razorpay; we just need to sync)
    
    // Sync batch_students with recalculated totals
    const batchStudent = await syncStudentFinancials(db, batch_id || originalPayment.batch_id, user_id || originalPayment.user_id);
    
    if (!client) await db.query('COMMIT');
    
    return {
      payment_id,
      refunded_amount: amount,
      batch_student: batchStudent,
    };
  } catch (error) {
    if (!client) await db.query('ROLLBACK');
    throw error;
  } finally {
    if (shouldRelease) db.release();
  }
}

/**
 * Generate idempotency key for preventing duplicate payments.
 * 
 * @param {string} transactionId - Razorpay payment ID or manual reference
 * @returns {string} - Hashed idempotency key
 */
function generateIdempotencyKey(transactionId) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(transactionId).digest('hex');
}

/**
 * Check if payment already processed (idempotency check).
 * 
 * @param {Object} client - Database client
 * @param {string} transactionId - Transaction ID to check
 * @returns {Object|null} - Existing payment if found
 */
async function checkIdempotency(client, transactionId) {
  const result = await client.query(
    `SELECT * FROM payments WHERE transaction_id = $1`,
    [transactionId]
  );
  return result.rows[0] || null;
}

/**
 * Reconcile all financial data for a batch.
 * Use this to fix any data inconsistencies.
 * 
 * @param {number} batchId - Batch ID to reconcile
 * @returns {Object} - Reconciliation report
 */
async function reconcileBatchFinancials(batchId) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    // Get all students in batch
    const studentsRes = await client.query(
      'SELECT student_id FROM batch_students WHERE batch_id = $1',
      [batchId]
    );
    
    const results = [];
    
    for (const row of studentsRes.rows) {
      const before = await client.query(
        'SELECT * FROM batch_students WHERE batch_id = $1 AND student_id = $2',
        [batchId, row.student_id]
      );
      
      const beforeData = before.rows[0];
      
      // Sync financials
      const after = await syncStudentFinancials(client, batchId, row.student_id);
      
      // Check if values changed
      const changed = 
        Math.abs(parseFloat(beforeData.paid_amount || 0) - after.paid_amount) > 0.01 ||
        Math.abs(parseFloat(beforeData.due_amount || 0) - after.due_amount) > 0.01 ||
        beforeData.payment_status !== after.payment_status ||
        beforeData.granted_units !== after.granted_units;
      
      results.push({
        student_id: row.student_id,
        changed,
        before: {
          paid_amount: beforeData.paid_amount,
          due_amount: beforeData.due_amount,
          payment_status: beforeData.payment_status,
          granted_units: beforeData.granted_units,
        },
        after: {
          paid_amount: after.paid_amount,
          due_amount: after.due_amount,
          payment_status: after.payment_status,
          granted_units: after.granted_units,
        },
      });
    }
    
    await client.query('COMMIT');
    
    return {
      batch_id: batchId,
      total_students: results.length,
      changed_count: results.filter(r => r.changed).length,
      results,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Get financial summary for admin dashboard.
 * All totals computed from payment ledger.
 * 
 * @param {number} batchId - Optional batch ID to filter
 * @returns {Object} - Financial summary
 */
async function getFinancialSummary(batchId = null) {
  const batchFilter = batchId ? 'WHERE batch_id = $1' : '';
  const params = batchId ? [batchId] : [];
  
  const result = await pool.query(
    `SELECT
       COUNT(DISTINCT user_id) as total_students,
       COUNT(*) as total_payments,
       COALESCE(SUM(amount) FILTER (WHERE payment_status IN ('completed', 'partial')), 0) as total_collected,
       COALESCE(SUM(amount) FILTER (WHERE payment_status = 'pending'), 0) as total_pending,
       COALESCE(SUM(amount) FILTER (WHERE payment_status = 'refunded'), 0) as total_refunded,
       COUNT(*) FILTER (WHERE payment_status = 'completed') as completed_payments,
       COUNT(*) FILTER (WHERE payment_status = 'partial') as partial_payments,
       COUNT(*) FILTER (WHERE payment_status = 'pending') as pending_payments,
       COUNT(*) FILTER (WHERE payment_status = 'refunded') as refunded_payments
     FROM payments
     ${batchFilter}`,
    params
  );
  
  return result.rows[0];
}

module.exports = {
  recomputeStudentFinancials,
  syncStudentFinancials,
  recordPayment,
  processRefund,
  generateIdempotencyKey,
  checkIdempotency,
  reconcileBatchFinancials,
  getFinancialSummary,
};
