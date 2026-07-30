const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const pool = require('../config/database');
const { auth, authorize, requirePermission } = require('../middleware/auth');
const { consumeUnitsForClass } = require('../controllers/liveClassController');
const platformSync = require('../services/platformSyncService');
const cache = require('../utils/cache');
const { maskEmail } = require('../utils/privacy');

// Get all users (exclude demo users)
// Sub-admins cannot see admin, other sub-admin accounts, or channel partners
// Channel partners only see students in their assigned batches
router.get('/users', auth, authorize('admin', 'sub_admin', 'channel_partner'), async (req, res) => {
  try {
    const isSubAdmin = req.user.role === 'sub_admin';
    const isChannelPartner = req.user.role === 'channel_partner';
    const partnerId = req.user.id;
    const hideEmails = isSubAdmin || isChannelPartner;

    let query = `
      SELECT
         u.id, u.email, u.name, u.role, u.phone,
         u.is_suspended, u.suspended_until, u.created_at,
         u.permissions, u.locked_device_id, u.device_name,
         COALESCE(
           (SELECT json_agg(DISTINCT bs.batch_id)
            FROM batch_students bs
            WHERE bs.student_id = u.id AND bs.status = 'active'),
           '[]'::json
         ) AS student_batch_ids,
         COALESCE(
           (SELECT json_agg(DISTINCT bt.batch_id)
            FROM batch_teachers bt
            WHERE bt.teacher_id = u.id),
           '[]'::json
         ) AS teacher_batch_ids
       FROM users u
       WHERE (u.is_demo IS NULL OR u.is_demo = false)
    `;

    const params = [];

    // Filter by role visibility
    if (isSubAdmin) {
      query += ` AND u.role NOT IN ('admin', 'sub_admin', 'channel_partner')`;
    } else if (isChannelPartner) {
      // Channel partners only see students in their assigned batches
      params.push(partnerId);
      query += ` AND u.role = 'student' AND u.id IN (
        SELECT student_id FROM batch_students 
        WHERE batch_id IN (SELECT batch_id FROM channel_partner_batches WHERE partner_id = $${params.length})
      )`;
    }

    query += ` ORDER BY u.name ASC`;

    const result = await pool.query(query, params);

    const users = result.rows.map(u => ({
      ...u,
      email: hideEmails ? maskEmail(u.email, req.user.role) : u.email
    }));

    res.json({ users });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create user
router.post('/users', auth, authorize('admin', 'sub_admin'), requirePermission('users', 'write'), async (req, res) => {
  try {
    const { name, email, password, role, phone, permissions } = req.body;

    // Sub-admins (Managers) can only create students or teachers
    if (req.user.role === 'sub_admin' && role !== 'student' && role !== 'teacher') {
      return res.status(403).json({ error: 'Managers (Sub-admins) can only create Students or Teachers' });
    }

    // Normalize email — always store lowercase
    const normalizedEmail = (email || '').trim().toLowerCase();

    if (!normalizedEmail) {
      return res.status(400).json({ error: 'Email is required' });
    }

    // Case-insensitive duplicate check
    const existing = await pool.query(
      'SELECT id FROM users WHERE LOWER(email) = $1',
      [normalizedEmail]
    );

    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'User already exists' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // For sub_admin, store permissions JSON; for other roles it's NULL
    const permissionsJson = (role === 'sub_admin' && permissions) ? JSON.stringify(permissions) : null;

    // Create user — include phone if provided
    const result = await pool.query(
      `INSERT INTO users (name, email, password, role, phone, permissions)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, name, role, phone, permissions, created_at`,
      [name, normalizedEmail, hashedPassword, role, phone || null, permissionsJson]
    );

    res.status(201).json({ user: result.rows[0] });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update user — allows phone update; name, email, role remain immutable
router.put('/users/:id', auth, authorize('admin', 'sub_admin'), requirePermission('users', 'write'), async (req, res) => {
  try {
    const { id } = req.params;
    const { password, phone, permissions } = req.body;

    // Sub-admins cannot edit admin, other sub-admin accounts, or channel partners
    if (req.user.role === 'sub_admin') {
      const targetUser = await pool.query('SELECT role FROM users WHERE id = $1', [id]);
      if (targetUser.rows.length > 0 && ['admin', 'sub_admin', 'channel_partner'].includes(targetUser.rows[0].role)) {
        return res.status(403).json({ error: 'Sub-admins cannot edit admin, sub-admin, or channel partner accounts' });
      }
    }

    const setClauses = ['updated_at = CURRENT_TIMESTAMP'];
    const params = [];

    if (password) {
      const hashedPassword = await bcrypt.hash(password, 10);
      params.push(hashedPassword);
      setClauses.push(`password = $${params.length}`);
    }

    if (phone !== undefined) {
      params.push(phone || null);
      setClauses.push(`phone = $${params.length}`);
    }

    if (permissions !== undefined) {
      params.push(permissions ? JSON.stringify(permissions) : null);
      setClauses.push(`permissions = $${params.length}`);
    }

    params.push(id);
    const query = `UPDATE users SET ${setClauses.join(', ')} WHERE id = $${params.length} RETURNING id, email, name, role, phone, permissions, created_at`;

    const result = await pool.query(query, params);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user: result.rows[0], message: 'User updated successfully' });
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete user with full platform synchronization
router.delete('/users/:id', auth, authorize('admin', 'sub_admin'), requirePermission('users', 'write'), async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.query;

    // Prevent deleting yourself
    if (parseInt(id) === req.user.id) {
      return res.status(400).json({ error: 'Cannot delete your own account' });
    }

    // Sub-admins cannot delete admin, sub-admin, or channel partner accounts
    const targetUser = await pool.query('SELECT role FROM users WHERE id = $1', [id]);
    if (targetUser.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    const targetRole = targetUser.rows[0].role;
    if (req.user.role === 'sub_admin' && ['admin', 'sub_admin', 'channel_partner'].includes(targetRole)) {
      return res.status(403).json({ error: 'Sub-admins cannot delete admin, sub-admin, or channel partner accounts' });
    }

    // Use the new synchronization service for safe deletion
    const result = await platformSync.deleteUserWithSync(
      parseInt(id),
      req.user.id,
      reason || 'Admin deletion'
    );

    res.json({ 
      message: 'User deleted successfully',
      details: {
        paymentsArchived: result.paymentsArchived,
        enrollmentsArchived: result.enrollmentsArchived,
        affectedBatches: result.affectedBatches.length,
      }
    });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ error: error.message || 'Server error' });
  }
});

// Convert demo user to regular student
router.post('/users/:id/convert-to-student', auth, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params; // user id
    const { email } = req.body;

    let query, params;
    if (id === 'by-email' && email) {
      query = 'UPDATE users SET is_demo = false, demo_expires_at = NULL, role = \'student\' WHERE LOWER(email) = LOWER($1) RETURNING id';
      params = [email];
    } else {
      query = 'UPDATE users SET is_demo = false, demo_expires_at = NULL, role = \'student\' WHERE id = $1 RETURNING id';
      params = [id];
    }

    const result = await pool.query(query, params);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ message: 'User converted to student successfully', user_id: result.rows[0].id });
  } catch (error) {
    console.error('Convert to student error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Admin course management
router.post('/courses', auth, authorize('admin'), async (req, res) => {
  try {
    const { title, description, instructor_id, level, duration, thumbnail, language, price } = req.body;
    
    const result = await pool.query(
      `INSERT INTO courses (title, description, instructor_id, level, duration, thumbnail, language, price, is_published)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
      RETURNING *`,
      [title, description, instructor_id || null, level, duration, thumbnail, language, price || 0]
    );
    
    res.status(201).json({ course: result.rows[0] });
  } catch (error) {
    console.error('Create course error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/courses/:id', auth, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, instructor_id, level, duration, thumbnail, language, price, is_published } = req.body;
    
    const result = await pool.query(
      `UPDATE courses SET
      title = COALESCE($1, title),
      description = COALESCE($2, description),
      instructor_id = COALESCE($3, instructor_id),
      level = COALESCE($4, level),
      duration = COALESCE($5, duration),
      thumbnail = COALESCE($6, thumbnail),
      language = COALESCE($7, language),
      price = COALESCE($8, price),
      is_published = COALESCE($9, is_published),
      updated_at = CURRENT_TIMESTAMP
      WHERE id = $10
      RETURNING *`,
      [title, description, instructor_id, level, duration, thumbnail, language, price, is_published, id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Course not found' });
    }
    
    res.json({ course: result.rows[0] });
  } catch (error) {
    console.error('Update course error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/courses/:id', auth, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    
    await pool.query('DELETE FROM courses WHERE id = $1', [id]);
    res.json({ message: 'Course deleted successfully' });
  } catch (error) {
    console.error('Delete course error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Admin enrollment management
router.get('/enrollments', auth, authorize('admin'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT e.*, u.name as student_name, u.email as student_email, 
      c.title as course_title, c.instructor_id
      FROM enrollments e
      JOIN users u ON e.user_id = u.id
      JOIN courses c ON e.course_id = c.id
      ORDER BY e.enrolled_at DESC`
    );
    res.json({ enrollments: result.rows });
  } catch (error) {
    console.error('Get enrollments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/enrollments', auth, authorize('admin'), async (req, res) => {
  try {
    const { user_id, course_id } = req.body;
    
    // Check if already enrolled
    const existing = await pool.query(
      'SELECT id FROM enrollments WHERE user_id = $1 AND course_id = $2',
      [user_id, course_id]
    );
    
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'User already enrolled in this course' });
    }
    
    const result = await pool.query(
      'INSERT INTO enrollments (user_id, course_id) VALUES ($1, $2) RETURNING *',
      [user_id, course_id]
    );
    
    res.status(201).json({ enrollment: result.rows[0] });
  } catch (error) {
    console.error('Create enrollment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/enrollments/:id', auth, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    
    await pool.query('DELETE FROM enrollments WHERE id = $1', [id]);
    res.json({ message: 'Enrollment deleted successfully' });
  } catch (error) {
    console.error('Delete enrollment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});


// Teacher suspension management
router.post('/users/:id/suspend', auth, authorize('admin', 'sub_admin'), requirePermission('users', 'write'), async (req, res) => {
  try {
    const { id } = req.params;
    const { days, reason } = req.body;
    
    const suspendedUntil = new Date();
    suspendedUntil.setDate(suspendedUntil.getDate() + parseInt(days));
    
    const result = await pool.query(
      `UPDATE users SET 
      is_suspended = true, 
      suspended_until = $1, 
      suspension_reason = $2 
      WHERE id = $3 AND role = 'teacher'
      RETURNING id, name, email, role, is_suspended, suspended_until, suspension_reason`,
      [suspendedUntil, reason, id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Teacher not found' });
    }
    
    res.json({ user: result.rows[0], message: 'Teacher suspended successfully' });
  } catch (error) {
    console.error('Suspend teacher error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/users/:id/unsuspend', auth, authorize('admin', 'sub_admin'), requirePermission('users', 'write'), async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      `UPDATE users SET 
      is_suspended = false,
      suspended_until = null,
      suspension_reason = null
      WHERE id = $1
      RETURNING id, name, email, role, is_suspended`,
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    res.json({ user: result.rows[0], message: 'User unsuspended successfully' });
  } catch (error) {
    console.error('Unsuspend user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Reset user Device / IP lock
router.post(['/users/:id/reset-ip', '/users/:id/reset-device'], auth, authorize('admin', 'sub_admin'), requirePermission('users', 'write'), async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      `UPDATE users SET 
      locked_device_id = NULL,
      device_name = NULL
      WHERE id = $1
      RETURNING id, name, email, role, locked_device_id, device_name`,
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    res.json({ user: result.rows[0], message: 'User device lock reset successfully' });
  } catch (error) {
    console.error('Reset user device error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Convert demo user to regular student
router.post('/users/:id/convert-to-student', auth, authorize('admin', 'sub_admin'), requirePermission('users', 'write'), async (req, res) => {
  try {
    const { id } = req.params;
    const email = req.body?.email;

    let query, params;

    if (id === 'by-email' && email) {
      query = `UPDATE users SET
        is_demo = false,
        is_active = true,
        role = COALESCE(role, 'student'),
        demo_expires_at = NULL,
        demo_batch_id = NULL,
        updated_at = NOW()
       WHERE LOWER(email) = LOWER($1) AND (is_demo = true OR is_active = false)
       RETURNING id, name, email, role, is_demo`;
      params = [email.trim()];
    } else if (id === 'by-email' && !email) {
      return res.status(400).json({ error: 'Email is required when using by-email lookup' });
    } else {
      query = `UPDATE users SET
        is_demo = false,
        is_active = true,
        role = COALESCE(role, 'student'),
        demo_expires_at = NULL,
        demo_batch_id = NULL,
        updated_at = NOW()
       WHERE id = $1 AND (is_demo = true OR is_active = false)
       RETURNING id, name, email, role, is_demo`;
      params = [id];
    }

    const result = await pool.query(query, params);

    if (result.rows.length === 0) {
      return res.json({ message: 'User is already a regular student (no changes needed)', already_regular: true });
    }

    res.json({ user: result.rows[0], message: `${result.rows[0].name} converted to regular student successfully` });
  } catch (error) {
    console.error('Convert to student error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/teachers/:teacherId/courses/:courseId', auth, authorize('admin'), async (req, res) => {
  try {
    const { teacherId, courseId } = req.params;
    
    const result = await pool.query(
      'UPDATE courses SET instructor_id = NULL WHERE id = $1 AND instructor_id = $2 RETURNING *',
      [courseId, teacherId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Course assignment not found' });
    }
    
    res.json({ message: 'Teacher removed from course successfully', course: result.rows[0] });
  } catch (error) {
    console.error('Remove teacher from course error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Payment and enrollment management
router.get('/payments', auth, authorize('admin'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT e.*, u.name as student_name, u.email as student_email,
      c.title as course_title, c.price as course_price,
      (SELECT COUNT(*) FROM payments WHERE enrollment_id = e.id) as payment_count,
      (SELECT SUM(amount) FROM payments WHERE enrollment_id = e.id AND payment_status = 'completed') as total_paid
      FROM enrollments e
      JOIN users u ON e.user_id = u.id
      JOIN courses c ON e.course_id = c.id
      ORDER BY e.enrolled_at DESC`
    );
    res.json({ enrollments: result.rows });
  } catch (error) {
    console.error('Get payments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/payments/:enrollmentId/history', auth, authorize('admin'), async (req, res) => {
  try {
    const { enrollmentId } = req.params;
    
    const result = await pool.query(
      `SELECT p.*, u.name as student_name, c.title as course_title
      FROM payments p
      JOIN users u ON p.user_id = u.id
      JOIN courses c ON p.course_id = c.id
      WHERE p.enrollment_id = $1
      ORDER BY p.payment_date DESC`,
      [enrollmentId]
    );
    
    res.json({ payments: result.rows });
  } catch (error) {
    console.error('Get payment history error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/payments', auth, authorize('admin', 'sub_admin'), requirePermission('payments', 'write'), async (req, res) => {
  const client = await pool.connect();
  try {
    const { enrollment_id, user_id, course_id, amount, payment_method, payment_status, transaction_id, notes, batch_id,
            total_fee, paid_amount, due_amount, payment_notes, classes_allowed } = req.body;

    // Channel Partners are restricted to read-only access for payments
    if (req.user.role === 'channel_partner') {
      return res.status(403).json({ error: 'Channel Partners are restricted to read-only access for payments.' });
    }

    if (!user_id) return res.status(400).json({ error: 'user_id is required' });

    const requestedStatus = payment_status || 'completed';
    const requestedPaid   = parseFloat(paid_amount || amount || 0);

    // ── Resolve batch ────────────────────────────────────────────────────────
    let resolvedBatchId = batch_id || null;
    if (!resolvedBatchId && course_id) {
      const bsRes = await client.query(
        `SELECT bs.batch_id FROM batch_students bs
         JOIN batches b ON bs.batch_id = b.id
         WHERE bs.student_id = $1 AND b.course_id = $2
         ORDER BY bs.enrolled_at DESC LIMIT 1`,
        [user_id, course_id]
      );
      if (bsRes.rows.length > 0) resolvedBatchId = bsRes.rows[0].batch_id;
    }

    // ── Validate payment amounts upfront ─────────────────────────────────────
    if (isNaN(requestedPaid) || requestedPaid < 0) {
      return res.status(400).json({ error: 'Invalid payment amount provided.' });
    }

    // ── Read current payment state ───────────────────────────────────────────
    let currentStatus = null;
    let currentPaid   = 0;
    let batchPrice    = parseFloat(total_fee || 0);
    let batchTotalClasses  = 0;

    if (resolvedBatchId) {
      const batchRes = await client.query(
        'SELECT total_classes, price FROM batches WHERE id = $1',
        [resolvedBatchId]
      );
      if (batchRes.rows.length > 0) {
        batchTotalClasses = parseInt(batchRes.rows[0].total_classes) || 0;
        batchPrice   = parseFloat(batchRes.rows[0].price) || batchPrice;
      }

      // ── Validation: batch must have total_classes configured ───────────────
      // RELAXED: Allow manual payment recording even if total_classes is 0
      // (admin may be recording payment before batch setup is complete)
      // Units will be 0 but payment record will exist for financial tracking
      if (batchTotalClasses <= 0) {
        console.warn(`⚠️ Recording payment for batch ${resolvedBatchId} with total_classes=0. Units will not be allocated.`);
      }

      // ── Validation: batch must have a price ────────────────────────────────
      // RELAXED: Allow manual payment recording even if price is 0
      // Use the total_fee from the request body as fallback
      if (batchPrice <= 0 && total_fee) {
        batchPrice = parseFloat(total_fee);
        console.warn(`⚠️ Batch ${resolvedBatchId} has no price. Using total_fee from request: ₹${batchPrice}`);
      }
      if (batchPrice <= 0) {
        console.warn(`⚠️ Recording payment for batch ${resolvedBatchId} with price=0. Payment will be recorded but units may not be calculated correctly.`);
      }

      const bsRes = await client.query(
        'SELECT payment_status, paid_amount FROM batch_students WHERE batch_id = $1 AND student_id = $2',
        [resolvedBatchId, user_id]
      );
      if (bsRes.rows.length > 0) {
        currentStatus = bsRes.rows[0].payment_status;
        currentPaid   = parseFloat(bsRes.rows[0].paid_amount || 0);
      }
    } else {
      // No batch resolved — check if student needs to be enrolled first
      if (batch_id) {
        // batch_id was provided but student might not be enrolled yet
        // Check if batch exists
        const batchCheck = await client.query(
          'SELECT id, name, total_classes, price FROM batches WHERE id = $1',
          [batch_id]
        );
        if (batchCheck.rows.length === 0) {
          return res.status(400).json({
            error: `Batch ID ${batch_id} not found. Please verify the batch exists.`
          });
        }
        
        // Check if student is enrolled
        const enrollmentCheck = await client.query(
          'SELECT id FROM batch_students WHERE batch_id = $1 AND student_id = $2',
          [batch_id, user_id]
        );
        
        if (enrollmentCheck.rows.length === 0) {
          return res.status(400).json({
            error: `Student is not enrolled in this batch. Please enroll the student first before recording payment.`,
            batch_name: batchCheck.rows[0].name
          });
        }
        
        // Student is enrolled, use this batch
        resolvedBatchId = batch_id;
        batchTotalClasses = parseInt(batchCheck.rows[0].total_classes) || 0;
        batchPrice = parseFloat(batchCheck.rows[0].price) || parseFloat(total_fee || 0);
        
        // Get current payment status
        const bsRes = await client.query(
          'SELECT payment_status, paid_amount FROM batch_students WHERE batch_id = $1 AND student_id = $2',
          [resolvedBatchId, user_id]
        );
        if (bsRes.rows.length > 0) {
          currentStatus = bsRes.rows[0].payment_status;
          currentPaid   = parseFloat(bsRes.rows[0].paid_amount || 0);
        }
      } else {
        // No batch_id provided and couldn't resolve from course_id
        return res.status(400).json({
          error: 'Could not resolve batch for this payment. Please specify batch_id or ensure the student is enrolled in a batch.'
        });
      }
    }

    // ── State transition guards ──────────────────────────────────────────────
    // Block re-payment only if already fully paid AND paid_amount is correct.
    // Allow admin to fix records where payment_status='completed' but paid_amount=0 (data corruption).
    if (currentStatus === 'completed' && currentPaid > 0) {
      return res.status(400).json({
        error: 'Student is already fully paid. No further payment entries are allowed.'
      });
    }
    // Allow multiple installments when status is already 'partial' — do NOT block here.

    // ── Determine the actual amount for this transaction ─────────────────────
    // For 'completed' status: always use the full batchPrice so paid_amount is never 0.
    // For partial: use what the admin entered.
    let effectivePaidNow = requestedPaid;
    if (requestedStatus === 'completed' && batchPrice > 0) {
      // Amount to record = remaining unpaid balance (batchPrice - currentPaid)
      // This ensures we never record more than the total fee
      effectivePaidNow = Math.max(0, batchPrice - currentPaid);
      if (effectivePaidNow === 0) effectivePaidNow = batchPrice; // fix corrupted records
    }

    // ── Paise-safe comparison for overpayment guard ──────────────────────────
    const currentPaidPaise   = Math.round(currentPaid * 100);
    const effectivePaidPaise = Math.round(effectivePaidNow * 100);
    const batchPricePaise    = Math.round(batchPrice * 100);
    const newTotalPaidPaise  = currentPaidPaise + effectivePaidPaise;
    
    if (batchPricePaise > 0 && newTotalPaidPaise > batchPricePaise) {
      return res.status(400).json({
        error: `Payment of ₹${effectivePaidNow} would exceed the total fee of ₹${batchPrice}. Already paid: ₹${currentPaid}.`
      });
    }

    // ── Paise-safe auto-upgrade to completed ─────────────────────────────────
    const isFullyPaid = batchPricePaise > 0
      ? newTotalPaidPaise >= batchPricePaise
      : requestedStatus === 'completed';
    const finalStatus    = isFullyPaid ? 'completed' : requestedStatus;
    const finalPaidNow   = effectivePaidNow;
    const finalTotalPaid = newTotalPaidPaise / 100;
    const finalDue       = Math.max(0, (batchPricePaise - newTotalPaidPaise) / 100);
    const finalTxId      = transaction_id && String(transaction_id).trim() ? String(transaction_id).trim() : null;

    // ── Unit allocation logic ────────────────────────────────────────────────
    // Rule: units are allocated proportionally to the amount paid.
    // Each installment adds ONLY the new units earned by that installment.
    let unitsToAdd = 0;
    if (batchTotalClasses > 0 && batchPrice > 0) {
      if (finalStatus === 'completed') {
        // Fully paid — sync service will grant all remaining classes up to batchTotalClasses.
        // We calculate delta for the ledger entry.
        const currentGrantedRes = await client.query(
          'SELECT granted_units FROM batch_students WHERE batch_id = $1 AND student_id = $2',
          [resolvedBatchId, user_id]
        );
        const currentGranted = parseFloat(currentGrantedRes.rows[0]?.granted_units || 0);
        unitsToAdd = Math.max(0, batchTotalClasses - currentGranted);
      } else {
        // Partial installment — proportional to THIS installment's amount
        unitsToAdd = Math.round(((finalPaidNow / batchPrice) * batchTotalClasses) * 100) / 100;
      }
    }

    await client.query('BEGIN');

    // ── IDEMPOTENCY CHECK: Prevent duplicate manual payments ────────────────
    if (finalTxId) {
      const existingPayment = await client.query(
        'SELECT id FROM payments WHERE transaction_id = $1',
        [finalTxId]
      );
      if (existingPayment.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Payment with transaction ID "${finalTxId}" already exists.`
        });
      }
    }

    // Record payment entry
    const paymentResult = await client.query(
      `INSERT INTO payments (enrollment_id, user_id, batch_id, course_id, amount, payment_method, payment_status,
        transaction_id, notes, total_fee, paid_amount, due_amount, payment_notes, verified_by, verified_at, classes_unlocked)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       RETURNING *`,
      [enrollment_id || null, user_id, resolvedBatchId, course_id || null, finalPaidNow,
       payment_method || 'cash', finalStatus, finalTxId, notes || null,
       batchPrice, finalTotalPaid, finalDue, payment_notes || null,
       req.user.id, new Date(), unitsToAdd]
    );

    // Synchronize batch_students using the central financial service.
    // This recomputes granted_units, used_units, and remaining_units from the ledger.
    const { syncStudentFinancials } = require('../services/financialSyncService');
    const updatedBs = await syncStudentFinancials(client, resolvedBatchId, user_id);

    console.log(
      `💳 Payment recorded — student ${user_id} batch ${resolvedBatchId}: ` +
      `paid ₹${finalPaidNow} (total ₹${finalTotalPaid}/₹${batchPrice}), ` +
      `+${unitsToAdd} units → granted ${updatedBs.granted_units}/${batchTotalClasses}, ` +
      `used ${updatedBs.used_units}, remaining ${updatedBs.remaining_units}, status=${updatedBs.payment_status}`
    );

    // Update legacy enrollments table
    if (enrollment_id) {
      await client.query(
        `UPDATE enrollments SET
           payment_status = $1,
           payment_amount = $2,
           payment_date   = CURRENT_TIMESTAMP,
           payment_method = $3
         WHERE id = $4`,
        [finalStatus, finalTotalPaid, payment_method || 'cash', enrollment_id]
      );
    }

    // ── Auto-convert demo user to regular student when payment is completed ──
    if (finalStatus === 'completed') {
      const demoCheck = await client.query(
        'SELECT is_demo FROM users WHERE id = $1',
        [user_id]
      );
      if (demoCheck.rows[0]?.is_demo) {
        await client.query(
          `UPDATE users
           SET is_demo = false, demo_expires_at = NULL, demo_batch_id = NULL, updated_at = NOW()
           WHERE id = $1`,
          [user_id]
        );
        await client.query(
          `UPDATE demo_requests
           SET converted_to_user = true, converted_at = NOW()
           WHERE demo_user_id = $1 AND (converted_to_user IS NULL OR converted_to_user = false)`,
          [user_id]
        );
        console.log(`✅ Demo user ${user_id} auto-converted to regular student after admin payment`);
      }
    }

    await client.query('COMMIT');

    // Invalidate student's batch cache so their payments page reflects the update immediately
    const cache = require('../utils/cache');
    cache.invalidate(`student-batches:${user_id}`);
    cache.invalidate(`my-classes:${user_id}`);

    res.status(201).json({
      payment: paymentResult.rows[0],
      message: `Payment recorded. Status: ${finalStatus}`,
      payment_status: finalStatus,
      total_paid: finalTotalPaid,
      amount_due: finalDue,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    // Log detailed PostgreSQL error info for debugging
    console.error('Record payment error:', error.message, error.detail || '', error.constraint || '');
    res.status(500).json({
      error: 'Server error recording payment',
      detail: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  } finally {
    client.release();
  }
});

// Update payment notes (admin only)
router.put('/payments/:id/notes', auth, authorize('admin', 'sub_admin'), requirePermission('payments', 'write'), async (req, res) => {
  try {
    const { id } = req.params;
    const { payment_notes } = req.body;
    const result = await pool.query(
      `UPDATE payments SET payment_notes = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *`,
      [payment_notes, id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Payment not found' });
    res.json({ payment: result.rows[0], message: 'Notes updated' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/enrollments/:id/activate', auth, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      'UPDATE enrollments SET is_active = true WHERE id = $1 RETURNING *',
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Enrollment not found' });
    }
    
    res.json({ enrollment: result.rows[0], message: 'Student connected to course successfully' });
  } catch (error) {
    console.error('Activate enrollment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/enrollments/:id/deactivate', auth, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      'UPDATE enrollments SET is_active = false WHERE id = $1 RETURNING *',
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Enrollment not found' });
    }
    
    res.json({ enrollment: result.rows[0], message: 'Student disconnected from course successfully' });
  } catch (error) {
    console.error('Deactivate enrollment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/enrollments/:id/payment-status', auth, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { payment_status, payment_amount, payment_method, notes, batch_id } = req.body;

    const result = await pool.query(
      `UPDATE enrollments SET 
      payment_status = $1,
      payment_amount = COALESCE($2, payment_amount),
      payment_method = COALESCE($3, payment_method),
      payment_date = CASE WHEN $1 = 'completed' THEN CURRENT_TIMESTAMP ELSE payment_date END
      WHERE id = $4
      RETURNING *`,
      [payment_status, payment_amount, payment_method, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Enrollment not found' });
    }

    const enrollment = result.rows[0];

    // Also update batch_students so student dashboard reflects payment
    if (payment_status === 'completed' && enrollment.user_id && (enrollment.course_id || batch_id)) {
      let batchQuery, batchParams;
      if (batch_id) {
        batchQuery = `SELECT id as batch_id, total_classes FROM batches WHERE id = $1`;
        batchParams = [batch_id];
      } else {
        batchQuery = `SELECT bs.batch_id, b.total_classes FROM batch_students bs
           JOIN batches b ON bs.batch_id = b.id
           WHERE bs.student_id = $1 AND b.course_id = $2
           ORDER BY bs.enrolled_at DESC LIMIT 1`;
        batchParams = [enrollment.user_id, enrollment.course_id];
      }
      const bsRes = await pool.query(batchQuery, batchParams);
      if (bsRes.rows.length > 0) {
        const { batch_id: resolvedBatchId, total_classes: batchTotalClassesLegacy } = bsRes.rows[0];
        // Use actual batch total_classes - no hardcoded defaults
        const allClasses = parseInt(batchTotalClassesLegacy || 0, 10);
        if (allClasses <= 0) {
          return res.status(400).json({
            error: 'Batch total_classes is not configured. Please set it in Batch Management before updating payment status.',
            batch_id: resolvedBatchId
          });
        }

        // Rule: To mark as 'completed' via this legacy route, we record a system ledger entry
        // for the remaining balance.
        const currentPaidRes = await pool.query(
          'SELECT paid_amount, granted_units FROM batch_students WHERE batch_id = $1 AND student_id = $2',
          [resolvedBatchId, enrollment.user_id]
        );
        const currentPaid = parseFloat(currentPaidRes.rows[0]?.paid_amount || 0);
        const currentGranted = parseFloat(currentPaidRes.rows[0]?.granted_units || 0);
        const batchPrice = parseFloat(enrollment.course_price || 0);
        const amountToRecord = Math.max(0, batchPrice - currentPaid);
        const unitsToAdd = Math.max(0, allClasses - currentGranted);

        await pool.query(
          `INSERT INTO payments (user_id, batch_id, amount, payment_method, payment_status, notes, classes_unlocked, verified_at)
           VALUES ($1, $2, $3, 'system', 'completed', 'Legacy status update to completed', $4, NOW())`,
          [enrollment.user_id, resolvedBatchId, amountToRecord, unitsToAdd]
        );

        // Synchronize using central service
        const { syncStudentFinancials } = require('../services/financialSyncService');
        await syncStudentFinancials(pool, resolvedBatchId, enrollment.user_id);
      }
    }

    // Invalidate student's batch cache
    const cache = require('../utils/cache');
    cache.invalidate(`student-batches:${enrollment.user_id}`);

    res.json({ enrollment, message: 'Payment status updated successfully' });
  } catch (error) {
    console.error('Update payment status error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Batch-wise payment management
router.get('/batch-payments', auth, authorize('admin', 'sub_admin', 'channel_partner'), async (req, res) => {
  try {
    const isChannelPartner = req.user.role === 'channel_partner';
    const partnerId = req.user.id;

    const result = await pool.query(`
      SELECT
        b.id as batch_id,
        b.name as batch_name,
        b.start_date,
        b.end_date,
        b.is_active,
        b.price as batch_price,
        b.total_classes,
        c.language,
        c.level,
        c.title as course_title,
        c.price as course_price,
        COUNT(DISTINCT bs.student_id) as total_students,
        COUNT(DISTINCT CASE WHEN bs.payment_status = 'completed' THEN bs.student_id END) as paid_students,
        COUNT(DISTINCT CASE WHEN bs.payment_status != 'completed' OR bs.payment_status IS NULL THEN bs.student_id END) as pending_students,
        COALESCE(SUM(p.amount) FILTER (WHERE p.payment_status = 'completed' AND $1 = false), 0) as total_collected,
        CASE
          WHEN b.end_date < NOW() THEN 'completed'
          WHEN b.start_date > NOW() THEN 'upcoming'
          ELSE 'live'
        END as batch_status
      FROM batches b
      JOIN courses c ON b.course_id = c.id
      LEFT JOIN batch_students bs ON b.id = bs.batch_id AND bs.status = 'active'
      LEFT JOIN payments p ON p.batch_id = b.id AND ($1 = false)
      WHERE ($1 = false OR b.id IN (SELECT batch_id FROM channel_partner_batches WHERE partner_id = $2))
        AND b.is_demo_batch = false
      GROUP BY b.id, b.name, b.start_date, b.end_date, b.is_active, b.price, b.total_classes, c.language, c.level, c.title, c.price
      ORDER BY b.start_date DESC
    `, [isChannelPartner, partnerId]);
    res.json({ batches: result.rows });
  } catch (error) {
    console.error('Batch payments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Students with pending payments (due in 3 days or overdue)
router.get('/pending-payments', auth, authorize('admin', 'sub_admin', 'channel_partner'), async (req, res) => {
  try {
    const isChannelPartner = req.user.role === 'channel_partner';
    const partnerId = req.user.id;

    const result = await pool.query(`
      SELECT
        u.id as student_id,
        u.name as student_name,
        u.email as student_email,
        b.id as batch_id,
        b.name as batch_name,
        b.start_date,
        c.language,
        c.level,
        c.price as course_price,
        e.payment_status,
        e.enrolled_at,
        e.id as enrollment_id
      FROM batch_students bs
      JOIN users u ON bs.student_id = u.id
      JOIN batches b ON bs.batch_id = b.id
      JOIN courses c ON b.course_id = c.id
      LEFT JOIN enrollments e ON e.user_id = u.id AND e.course_id = c.id
      WHERE u.is_demo = false
        AND b.is_demo_batch = false
        AND (e.payment_status = 'pending' OR e.payment_status IS NULL)
        AND b.is_active = true
        AND bs.status = 'active'
        AND ($1 = false OR b.id IN (SELECT batch_id FROM channel_partner_batches WHERE partner_id = $2))
      ORDER BY b.start_date ASC
    `, [isChannelPartner, partnerId]);

    const hideEmails = req.user.role === 'sub_admin' || req.user.role === 'channel_partner';
    const students = result.rows.map(s => ({
      ...s,
      student_email: hideEmails ? maskEmail(s.student_email, req.user.role) : s.student_email
    }));

    res.json({ students });
  } catch (error) {
    console.error('Pending payments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// All students for payment management (no demo accounts)
router.get('/all-students-payments', auth, authorize('admin', 'sub_admin', 'channel_partner'), async (req, res) => {
  try {
    const isChannelPartner = req.user.role === 'channel_partner';
    const partnerId = req.user.id;

    const result = await pool.query(`
      SELECT
        u.id, u.name, u.email,
        b.id as batch_id, b.name as batch_name, b.start_date, b.end_date,
        b.price as batch_price,
        b.total_classes,
        c.id as course_id, c.language, c.level, c.price as course_price,
        bs.payment_status,
        bs.paid_amount,
        bs.total_course_price,
        bs.granted_units,
        bs.remaining_units,
        bs.total_units,
        COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.batch_id = b.id AND p.user_id = u.id AND p.payment_status IN ('completed', 'partial')), 0) as payment_amount,
        NULL as payment_date,
        NULL as enrollment_id,
        bs.enrolled_at, bs.status as batch_status
      FROM users u
      JOIN batch_students bs ON bs.student_id = u.id
      JOIN batches b ON bs.batch_id = b.id
      JOIN courses c ON b.course_id = c.id
      WHERE u.role = 'student' AND (u.is_demo = false OR u.is_demo IS NULL)
        AND b.is_demo_batch = false
        AND ($1 = false OR b.id IN (SELECT batch_id FROM channel_partner_batches WHERE partner_id = $2))
      ORDER BY u.name, b.start_date DESC
    `, [isChannelPartner, partnerId]);

    const hideEmails = req.user.role === 'sub_admin' || req.user.role === 'channel_partner';
    const students = result.rows.map(s => ({
      ...s,
      email: hideEmails ? maskEmail(s.email, req.user.role) : s.email
    }));

    res.json({ students });
  } catch (error) {
    console.error('All students payments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get detailed student profile (admin/sub-admin only)
router.get('/users/:id/profile', auth, authorize('admin', 'sub_admin', 'channel_partner'), async (req, res) => {
  try {
    const { id } = req.params;
    const isChannelPartner = req.user.role === 'channel_partner';
    const isSubAdmin = req.user.role === 'sub_admin';
    const hideEmails = isSubAdmin || isChannelPartner;

    // For channel partners, verify the user is a student in one of their assigned batches
    if (isChannelPartner) {
      const accessCheck = await pool.query(
        `SELECT 1 FROM batch_students bs
         WHERE bs.student_id = $1 AND bs.batch_id IN (
           SELECT batch_id FROM channel_partner_batches WHERE partner_id = $2
         )`,
        [id, req.user.id]
      );
      if (accessCheck.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied. This student is not in any of your assigned batches.' });
      }
    }

    // Basic user info
    const userResult = await pool.query(
      `SELECT id, name, email, role, phone, avatar, bio, is_suspended, suspended_until,
              is_demo, demo_expires_at, created_at, updated_at
       FROM users WHERE id = $1`,
      [id]
    );
    if (!userResult.rows[0]) return res.status(404).json({ error: 'User not found' });
    const user = userResult.rows[0];

    // Mask sensitive info
    if (hideEmails) {
      user.email = maskEmail(user.email, req.user.role);
      if (user.phone) {
        const { maskPhone } = require('../utils/privacy');
        user.phone = maskPhone(user.phone, req.user.role);
      }
    }

    // Different queries for teachers vs students
    let paidEnrollments = [];
    let teacherBatches = [];
    let attendanceLogs = [];

    if (user.role === 'teacher') {
      // Teacher: show batches they are assigned to with course info
      const teacherRes = await pool.query(
        `SELECT
           bt.batch_id, bt.assigned_at,
           b.name as batch_name, b.start_date, b.end_date, b.is_active,
           c.language, c.level, c.title as course_title, c.price,
           (SELECT COUNT(*) FROM batch_students WHERE batch_id = b.id AND status = 'active') as student_count
         FROM batch_teachers bt
         JOIN batches b ON bt.batch_id = b.id
         JOIN courses c ON b.course_id = c.id
         WHERE bt.teacher_id = $1
         ORDER BY b.start_date DESC`,
        [id]
      );
      teacherBatches = teacherRes.rows;
    } else {
      // Student: show paid enrollments via batch_students
      const paidRes = await pool.query(
        `SELECT
           bs.batch_id, bs.enrolled_at, bs.status as batch_status, bs.progress,
           b.name as batch_name, b.start_date, b.end_date, b.is_active as batch_is_active,
           c.language, c.level, c.title as course_title, c.price,
           COALESCE(e.payment_status, 'pending') as payment_status,
           COALESCE(e.payment_amount, 0) as payment_amount,
           e.payment_date
         FROM batch_students bs
         JOIN batches b ON bs.batch_id = b.id
         JOIN courses c ON b.course_id = c.id
         LEFT JOIN enrollments e ON e.user_id = $1 AND e.course_id = c.id
         WHERE bs.student_id = $1
         ORDER BY bs.enrolled_at DESC`,
        [id]
      );
      paidEnrollments = paidRes.rows;

      // ── Attendance Logs: class participation history ───────────────────────
      const attendanceRes = await pool.query(
        `SELECT 
           cp.joined_at,
           cp.left_at,
           lc.title AS class_title,
           lc.scheduled_at,
           lc.actual_duration_minutes,
           b.name AS batch_name,
           b.min_class_duration_minutes,
           CASE 
             WHEN cp.left_at IS NOT NULL AND cp.joined_at IS NOT NULL 
             THEN EXTRACT(EPOCH FROM (cp.left_at - cp.joined_at)) / 60
             ELSE NULL 
           END AS session_minutes
         FROM class_participants cp
         JOIN live_classes lc ON cp.class_id = lc.id
         JOIN batches b ON lc.batch_id = b.id
         WHERE cp.user_id = $1 AND cp.joined_at IS NOT NULL
         ORDER BY cp.joined_at DESC
         LIMIT 50`,
        [id]
      );
      attendanceLogs = attendanceRes.rows;
    }

    // Demo sessions (students only)
    const demoRes = await pool.query(
      `SELECT dr.id, dr.language, dr.batch_level, dr.status, dr.created_at, dr.processed_at,
              b.name as batch_name, b.start_date, b.end_date,
              u.demo_expires_at
       FROM demo_requests dr
       LEFT JOIN batches b ON dr.batch_id = b.id
       LEFT JOIN users u ON u.email = dr.email AND u.is_demo = true
       WHERE dr.email = (SELECT email FROM users WHERE id = $1)
       ORDER BY dr.created_at DESC`,
      [id]
    );

    // Password change indicator (updated_at vs created_at)
    const pwdHistory = [];
    if (user.updated_at && user.updated_at !== user.created_at) {
      pwdHistory.push({ changed_at: user.updated_at, event: 'Account last updated' });
    }

    // Recent activity
    let activityRes;
    if (user.role === 'teacher') {
      activityRes = await pool.query(
        `SELECT 'Assigned to batch' as event, b.name as detail, bt.assigned_at as timestamp
         FROM batch_teachers bt
         JOIN batches b ON bt.batch_id = b.id
         WHERE bt.teacher_id = $1
         UNION ALL
         SELECT 'Live class completed' as event, lc.title as detail, lc.scheduled_at as timestamp
         FROM live_classes lc
         WHERE lc.instructor_id = $1 AND lc.status = 'completed'
         ORDER BY timestamp DESC
         LIMIT 20`,
        [id]
      );
    } else {
      activityRes = await pool.query(
        `SELECT 'Enrolled in batch' as event, b.name as detail, bs.enrolled_at as timestamp
         FROM batch_students bs
         JOIN batches b ON bs.batch_id = b.id
         WHERE bs.student_id = $1
         UNION ALL
         SELECT 'Joined live class' as event, lc.title as detail, cp.joined_at as timestamp
         FROM class_participants cp
         JOIN live_classes lc ON cp.class_id = lc.id
         WHERE cp.user_id = $1
         ORDER BY timestamp DESC
         LIMIT 20`,
        [id]
      );
    }

    res.json({
      user,
      paidEnrollments,
      teacherBatches,
      demoSessions: user.role === 'student' ? demoRes.rows : [],
      attendanceLogs: user.role === 'student' ? attendanceLogs : [],
      passwordHistory: pwdHistory,
      recentActivity: activityRes.rows
    });
  } catch (error) {
    console.error('Get user profile error:', error);
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

// Update user password (admin only)
router.put('/users/:id/password', auth, authorize('admin', 'sub_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { password } = req.body;

    if (!password || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    // sub_admin cannot change password of admin accounts
    const targetUser = await pool.query('SELECT role FROM users WHERE id = $1', [id]);
    if (targetUser.rows.length > 0 && targetUser.rows[0].role === 'admin' && req.user.role === 'sub_admin') {
      return res.status(403).json({ error: 'Sub-admins cannot change the password of admin accounts' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await pool.query(
      'UPDATE users SET password = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [hashedPassword, id]
    );

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Update password error:', error);
    res.status(500).json({ error: 'Failed to update password' });
  }
});

// Get available languages with their levels for teacher assignment
router.get('/available-assignments', auth, authorize('admin'), async (req, res) => {
  try {
    // Get languages with their levels
    const result = await pool.query(`
      SELECT
        l.id as language_id,
        l.name as language_name,
        l.icon as language_icon,
        l.description as language_description,
        COALESCE(
          json_agg(
            json_build_object(
              'id', cl.id,
              'level', cl.level,
              'price', cl.price,
              'duration', cl.duration,
              'sort_order', cl.sort_order
            ) ORDER BY cl.sort_order
          ) FILTER (WHERE cl.id IS NOT NULL),
          '[]'
        ) as levels
      FROM languages l
      LEFT JOIN course_levels cl ON cl.language_id = l.id
      GROUP BY l.id, l.name, l.icon, l.description
      ORDER BY l.name
    `);

    res.json({ languages: result.rows });
  } catch (error) {
    console.error('Get available assignments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get teacher's language/level assignments
router.get('/teachers/:teacherId/assignments', auth, authorize('admin'), async (req, res) => {
  try {
    const { teacherId } = req.params;

    const result = await pool.query(`
      SELECT
        tl.id,
        tl.language_id,
        tl.level_id,
        tl.assigned_at,
        l.name as language_name,
        l.icon as language_icon,
        cl.level,
        cl.price as level_price,
        cl.duration as level_duration
      FROM teacher_languages tl
      JOIN languages l ON tl.language_id = l.id
      LEFT JOIN course_levels cl ON tl.level_id = cl.id
      WHERE tl.teacher_id = $1
      ORDER BY l.name, cl.sort_order
    `, [teacherId]);

    res.json({ assignments: result.rows });
  } catch (error) {
    console.error('Get teacher assignments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Assign teacher to language (all levels) or specific level
router.post('/teachers/:teacherId/assignments', auth, authorize('admin'), async (req, res) => {
  try {
    const { teacherId } = req.params;
    const { language_id, level_id } = req.body;

    // Verify teacher exists
    const teacherCheck = await pool.query(
      'SELECT id, role FROM users WHERE id = $1',
      [teacherId]
    );

    if (teacherCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Teacher not found' });
    }

    if (teacherCheck.rows[0].role !== 'teacher') {
      return res.status(400).json({ error: 'User is not a teacher' });
    }

    // Validate language_id is required
    if (!language_id) {
      return res.status(400).json({ error: 'language_id is required' });
    }

    // If level_id is provided, verify it belongs to the language
    if (level_id) {
      const levelCheck = await pool.query(
        'SELECT id FROM course_levels WHERE id = $1 AND language_id = $2',
        [level_id, language_id]
      );
      if (levelCheck.rows.length === 0) {
        return res.status(400).json({ error: 'Level does not belong to this language' });
      }
    }

    // Duplicate guard: check if this exact assignment already exists
    const dupCheck = await pool.query(
      `SELECT id FROM teacher_languages
       WHERE teacher_id = $1 AND language_id = $2
         AND (level_id = $3 OR (level_id IS NULL AND $3 IS NULL))`,
      [teacherId, language_id, level_id || null]
    );
    if (dupCheck.rows.length > 0) {
      return res.status(400).json({ error: 'Teacher is already assigned to this language/level' });
    }

    // Conflict guard 1: adding a specific level but full-language access already exists
    if (level_id) {
      const fullLangCheck = await pool.query(
        `SELECT id FROM teacher_languages
         WHERE teacher_id = $1 AND language_id = $2 AND level_id IS NULL`,
        [teacherId, language_id]
      );
      if (fullLangCheck.rows.length > 0) {
        return res.status(400).json({
          error: 'Teacher already has Full Language Access (All Levels) for this language. A specific level assignment is redundant — remove the full-language assignment first if you want to restrict to specific levels.'
        });
      }
    }

    // Conflict guard 2: adding full-language but specific level assignments already exist
    if (!level_id) {
      const specificLevelsCheck = await pool.query(
        `SELECT id FROM teacher_languages
         WHERE teacher_id = $1 AND language_id = $2 AND level_id IS NOT NULL`,
        [teacherId, language_id]
      );
      if (specificLevelsCheck.rows.length > 0) {
        return res.status(400).json({
          error: 'Teacher already has specific level assignments for this language. Remove them first before assigning Full Language Access, or add the remaining levels individually.'
        });
      }
    }

    // Insert assignment (level_id NULL = full language access)
    const result = await pool.query(`
      INSERT INTO teacher_languages (teacher_id, language_id, level_id, assigned_by)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `, [teacherId, language_id, level_id || null, req.user.id]);

    res.status(201).json({
      assignment: result.rows[0],
      message: level_id ? 'Teacher assigned to level successfully' : 'Teacher assigned to language (all levels)'
    });
  } catch (error) {
    console.error('Assign teacher error:', error);
    if (error.code === '23505') {
      return res.status(400).json({ error: 'Teacher already assigned to this language/level' });
    }
    res.status(500).json({ error: 'Server error' });
  }
});

// Sync teacher language/level assignments — replaces current state with desired state.
// PUT /admin/teachers/:teacherId/assignments/sync
// Body: { language_id, level_ids: [1,2,3] }
//   level_ids = [] → remove ALL assignments for this language
//   level_ids = [1,2] → keep/add those levels, remove any others
// This is the single source of truth for the checkbox UI.
router.put('/teachers/:teacherId/assignments/sync', auth, authorize('admin'), async (req, res) => {
  const client = await pool.connect();
  try {
    const { teacherId } = req.params;
    const { language_id, level_ids = [] } = req.body;

    if (!language_id) {
      return res.status(400).json({ error: 'language_id is required' });
    }

    await client.query('BEGIN');

    // Fetch current assignments for this teacher + language
    const currentRes = await client.query(
      `SELECT id, level_id FROM teacher_languages
       WHERE teacher_id = $1 AND language_id = $2`,
      [teacherId, language_id]
    );
    const current = currentRes.rows; // [{id, level_id}, ...]

    const desiredIds = level_ids.map(id => parseInt(id, 10));

    // IDs to remove: currently assigned but not in desired list
    const toRemove = current.filter(row => {
      if (row.level_id === null) return true; // always remove full-language access row
      return !desiredIds.includes(row.level_id);
    });

    // Level IDs to add: desired but not currently assigned
    const currentLevelIds = current
      .filter(r => r.level_id !== null)
      .map(r => r.level_id);
    const toAdd = desiredIds.filter(id => !currentLevelIds.includes(id));

    // Remove stale assignments
    for (const row of toRemove) {
      await client.query(
        'DELETE FROM teacher_languages WHERE id = $1',
        [row.id]
      );
    }

    // Add new assignments
    for (const levelId of toAdd) {
      await client.query(
        `INSERT INTO teacher_languages (teacher_id, language_id, level_id, assigned_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [teacherId, language_id, levelId, req.user.id]
      );
    }

    await client.query('COMMIT');

    // Return updated assignments for this teacher
    const updatedRes = await pool.query(
      `SELECT tl.*, l.name as language_name, l.icon as language_icon,
              cl.level, cl.id as level_id
       FROM teacher_languages tl
       JOIN languages l ON tl.language_id = l.id
       LEFT JOIN course_levels cl ON tl.level_id = cl.id
       WHERE tl.teacher_id = $1
       ORDER BY l.name, cl.level`,
      [teacherId]
    );

    res.json({
      message: 'Assignments synced successfully',
      assignments: updatedRes.rows,
      removed: toRemove.length,
      added: toAdd.length,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Sync teacher assignments error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// Get available teachers for a specific batch based on teacher_languages assignments
router.get('/batches/:batchId/available-teachers', auth, authorize('admin', 'sub_admin', 'channel_partner'), async (req, res) => {
  try {
    const { batchId } = req.params;

    // Get batch info (language_id, level_id)
    const batchRes = await pool.query(
      'SELECT language_id, level_id FROM batches WHERE id = $1',
      [batchId]
    );

    if (batchRes.rows.length === 0) {
      return res.status(404).json({ error: 'Batch not found' });
    }

    const { language_id, level_id } = batchRes.rows[0];

    // Get teachers who are assigned to this batch's language/level
    // Rules:
    // - If teacher has full language access (level_id = NULL), they can teach any level of that language
    // - If teacher has specific level assignment, they can only teach that specific level
    let query;
    let params;

    if (level_id) {
      // Batch has specific level - get teachers with:
      // 1. Full language access for this language, OR
      // 2. Specific level assignment for this level
      query = `
        SELECT DISTINCT u.id, u.name, u.email
        FROM users u
        JOIN teacher_languages tl ON u.id = tl.teacher_id
        WHERE u.role = 'teacher'
          AND tl.language_id = $1
          AND (tl.level_id IS NULL OR tl.level_id = $2)
        ORDER BY u.name
      `;
      params = [language_id, level_id];
    } else {
      // Batch is for full language - get teachers with:
      // 1. Full language access (level_id = NULL)
      query = `
        SELECT DISTINCT u.id, u.name, u.email
        FROM users u
        JOIN teacher_languages tl ON u.id = tl.teacher_id
        WHERE u.role = 'teacher'
          AND tl.language_id = $1
          AND tl.level_id IS NULL
        ORDER BY u.name
      `;
      params = [language_id];
    }

    const result = await pool.query(query, params);

    const hideEmails = req.user.role === 'sub_admin' || req.user.role === 'channel_partner';
    const teachers = result.rows.map(t => ({
      ...t,
      email: hideEmails ? maskEmail(t.email, req.user.role) : t.email
    }));

    res.json({ teachers });
  } catch (error) {
    console.error('Get available teachers error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Remove teacher assignment
router.delete('/teachers/:teacherId/assignments/:assignmentId', auth, authorize('admin'), async (req, res) => {
  try {
    const { teacherId, assignmentId } = req.params;

    const result = await pool.query(
      'DELETE FROM teacher_languages WHERE id = $1 AND teacher_id = $2 RETURNING *',
      [assignmentId, teacherId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Assignment not found' });
    }

    res.json({ message: 'Teacher assignment removed successfully' });
  } catch (error) {
    console.error('Remove teacher assignment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Deactivate student from batch (temporary removal)
router.put('/batch-students/:batchId/:studentId/deactivate', auth, authorize('admin', 'sub_admin', 'channel_partner'), async (req, res) => {
  try {
    const { batchId, studentId } = req.params;

    if (req.user.role === 'channel_partner') {
      const partnerCheck = await pool.query(
        'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
        [req.user.id, batchId]
      );
      if (partnerCheck.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied: this batch is not assigned to you' });
      }
    }

    const result = await pool.query(
      `UPDATE batch_students 
       SET status = 'deactivated'
       WHERE batch_id = $1 AND student_id = $2
       RETURNING *`,
      [batchId, studentId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Student not found in this batch' });
    }

    res.json({ message: 'Student deactivated from batch', assignment: result.rows[0] });
  } catch (error) {
    console.error('Deactivate student error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Reactivate student in batch
router.put('/batch-students/:batchId/:studentId/activate', auth, authorize('admin', 'sub_admin', 'channel_partner'), async (req, res) => {
  try {
    const { batchId, studentId } = req.params;

    if (req.user.role === 'channel_partner') {
      const partnerCheck = await pool.query(
        'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
        [req.user.id, batchId]
      );
      if (partnerCheck.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied: this batch is not assigned to you' });
      }
    }

    const result = await pool.query(
      `UPDATE batch_students 
       SET status = 'active'
       WHERE batch_id = $1 AND student_id = $2
       RETURNING *`,
      [batchId, studentId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Student not found in this batch' });
    }

    res.json({ message: 'Student reactivated in batch', assignment: result.rows[0] });
  } catch (error) {
    console.error('Activate student error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Send admin notification to student
router.post('/notifications/send', auth, authorize('admin', 'sub_admin'), async (req, res) => {
  try {
    const { user_id, title, message, type } = req.body;

    if (!user_id || !title || !message) {
      return res.status(400).json({ error: 'user_id, title, and message are required' });
    }

    // Check if notifications table exists
    const tableCheck = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'notifications' AND column_name = 'user_id'`
    );

    if (tableCheck.rows.length === 0) {
      return res.status(501).json({ error: 'Notifications feature not available' });
    }

    const result = await pool.query(
      `INSERT INTO notifications (user_id, type, title, message)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [user_id, type || 'admin_note', title, message]
    );

    res.status(201).json({ 
      notification: result.rows[0],
      message: 'Notification sent successfully'
    });
  } catch (error) {
    console.error('Send notification error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get notifications for current user
router.get('/notifications', auth, async (req, res) => {
  try {
    const notifCheck = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'notifications' AND column_name = 'user_id'`
    );
    if (notifCheck.rows.length === 0) {
      return res.json({ notifications: [], unread_count: 0 });
    }

    const result = await pool.query(
      `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    const unread = result.rows.filter(n => !n.is_read).length;
    res.json({ notifications: result.rows, unread_count: unread });
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Mark notification as read
router.put('/notifications/:id/read', auth, async (req, res) => {
  try {
    await pool.query(
      'UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );
    res.json({ message: 'Notification marked as read' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Mark all notifications as read
router.put('/notifications/read-all', auth, async (req, res) => {
  try {
    await pool.query(
      'UPDATE notifications SET is_read = true WHERE user_id = $1',
      [req.user.id]
    );
    res.json({ message: 'All notifications marked as read' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ============================================
// BATCH ANALYTICS (admin)
// ============================================

// Get batch analytics including class count, total duration, recordings
router.get('/batches/:batchId/analytics', auth, authorize('admin'), async (req, res) => {
  try {
    const { batchId } = req.params;

    const statsRes = await pool.query(
      `SELECT
         b.id, b.name, b.start_date, b.end_date,
         c.language, c.level, c.title as course_title,
         COUNT(DISTINCT lc.id) FILTER (WHERE lc.status = 'completed') as completed_classes,
         COUNT(DISTINCT lc.id) as total_classes,
         COALESCE(SUM(lc.duration) FILTER (WHERE lc.status = 'completed'), 0) as total_duration_minutes,
         COUNT(DISTINCT bs.student_id) FILTER (WHERE bs.status = 'active') as active_students
       FROM batches b
       JOIN courses c ON b.course_id = c.id
       LEFT JOIN live_classes lc ON lc.batch_id = b.id
       LEFT JOIN batch_students bs ON bs.batch_id = b.id
       WHERE b.id = $1
       GROUP BY b.id, b.name, b.start_date, b.end_date, c.language, c.level, c.title`,
      [batchId]
    );

    if (statsRes.rows.length === 0) {
      return res.status(404).json({ error: 'Batch not found' });
    }

    // Get recordings for this batch
    const recordingsRes = await pool.query(
      `SELECT cr.id, cr.class_id, cr.file_path, cr.file_name, cr.duration, cr.file_size,
              cr.created_at,
              lc.title as class_title, lc.scheduled_at
       FROM class_recordings cr
       JOIN live_classes lc ON cr.class_id = lc.id
       WHERE lc.batch_id = $1
       ORDER BY lc.scheduled_at DESC`,
      [batchId]
    );

    const recordings = recordingsRes.rows.map(r => ({
      ...r,
      stream_url: r.file_path
        ? `${process.env.BACKEND_URL || 'https://web.queenaxe.com'}/class-recordings/${require('path').basename(r.file_path)}`
        : null
    }));

    res.json({ analytics: statsRes.rows[0], recordings });
  } catch (error) {
    console.error('Batch analytics error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});



// Get all teachers (for batch creation dropdown)
router.get('/all-teachers', auth, authorize('admin', 'sub_admin', 'channel_partner'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, email FROM users WHERE role = 'teacher' ORDER BY name`
    );
    res.json({ teachers: result.rows });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Get teachers filtered by language_id + level_id (for batch creation teacher dropdown)
// Returns teachers who have full language access OR the specific level assigned.
// ?language_id=X&level_id=Y  — both required for filtering; omit both to get all teachers.
router.get('/teachers/by-language-level', auth, authorize('admin'), async (req, res) => {
  try {
    const { language_id, level_id } = req.query;

    if (!language_id) {
      // No filter — return all teachers
      const result = await pool.query(
        `SELECT id, name, email FROM users WHERE role = 'teacher' ORDER BY name`
      );
      return res.json({ teachers: result.rows });
    }

    // Teachers with full language access OR specific level assignment
    const result = await pool.query(
      `SELECT DISTINCT u.id, u.name, u.email
       FROM users u
       JOIN teacher_languages tl ON u.id = tl.teacher_id
       WHERE u.role = 'teacher'
         AND tl.language_id = $1
         AND (tl.level_id IS NULL OR ($2::int IS NOT NULL AND tl.level_id = $2::int))
       ORDER BY u.name`,
      [parseInt(language_id), level_id ? parseInt(level_id) : null]
    );

    res.json({ teachers: result.rows });
  } catch (error) {
    console.error('Get teachers by language/level error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Send notification to a user
router.post('/send-notification', auth, authorize('admin'), async (req, res) => {
  try {
    const { user_id, title, message, type } = req.body;
    if (!user_id || !title || !message) {
      return res.status(400).json({ error: 'user_id, title, and message are required' });
    }
    await pool.query(
      `INSERT INTO notifications (user_id, title, message, type, created_at)
       VALUES ($1, $2, $3, $4, NOW())`,
      [user_id, title, message, type || 'general']
    );
    res.json({ message: 'Notification sent successfully' });
  } catch (error) {
    console.error('Send notification error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ============================================================
// FINANCIAL RECONCILIATION (admin only)
// POST /admin/financial/reconcile
// Reconciles all financial data for a batch or all batches.
// Use this to fix any data inconsistencies.
// ============================================================
router.post('/financial/reconcile', auth, authorize('admin'), async (req, res) => {
  try {
    const { batch_id } = req.body;
    const { reconcileBatchFinancials, getFinancialSummary } = require('../services/financialSyncService');
    
    if (batch_id) {
      // Reconcile specific batch
      const result = await reconcileBatchFinancials(batch_id);
      res.json({
        message: `Reconciliation complete for batch ${batch_id}`,
        ...result,
      });
    } else {
      // Reconcile all batches
      const batchesRes = await pool.query(
        'SELECT id FROM batches WHERE is_demo_batch = false OR is_demo_batch IS NULL'
      );
      
      const results = [];
      for (const row of batchesRes.rows) {
        try {
          const result = await reconcileBatchFinancials(row.id);
          results.push(result);
        } catch (err) {
          console.error(`Reconciliation failed for batch ${row.id}:`, err.message);
          results.push({ batch_id: row.id, error: err.message });
        }
      }
      
      const summary = await getFinancialSummary();
      
      res.json({
        message: `Reconciliation complete for ${results.length} batch(es)`,
        batches_processed: results.length,
        batches_with_changes: results.filter(r => r.changed_count > 0).length,
        summary,
        details: results,
      });
    }
  } catch (error) {
    console.error('Financial reconciliation error:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// FINANCIAL SUMMARY (admin only)
// GET /admin/financial/summary
// Returns financial summary computed from payment ledger.
// ============================================================
router.get('/financial/summary', auth, authorize('admin'), async (req, res) => {
  try {
    const { batch_id } = req.query;
    const { getFinancialSummary } = require('../services/financialSyncService');
    
    const summary = await getFinancialSummary(batch_id ? parseInt(batch_id) : null);
    res.json({ summary });
  } catch (error) {
    console.error('Financial summary error:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// UNIT DEDUCTION BACKFILL (admin only)
// POST /admin/units/backfill
// Finds all completed classes that have no unit consumption record
// and triggers deduction for each. Safe to run multiple times (idempotent).
// ============================================================
router.post('/units/backfill', auth, authorize('admin'), async (req, res) => {
  try {
    // Find completed classes that belong to a batch and have at least one
    // active student who has NOT yet had units consumed for that class.
    const result = await pool.query(`
      SELECT DISTINCT lc.id as class_id, lc.batch_id
      FROM live_classes lc
      JOIN batch_students bs ON bs.batch_id = lc.batch_id
        AND bs.status = 'active'
      WHERE lc.status = 'completed'
        AND lc.batch_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM class_unit_consumption cuc
          WHERE cuc.live_class_id = lc.id
            AND cuc.batch_student_id = bs.id
        )
      ORDER BY lc.id
    `);

    const classes = result.rows;
    console.log(`🔄 Unit backfill: found ${classes.length} class(es) with missing deductions`);

    let processed = 0;
    const errors = [];

    for (const cls of classes) {
      try {
        await consumeUnitsForClass(cls.class_id, cls.batch_id);
        processed++;
      } catch (err) {
        console.error(`⚠️ Backfill failed for class ${cls.class_id}:`, err.message);
        errors.push({ class_id: cls.class_id, error: err.message });
      }
    }

    res.json({
      message: `Backfill complete. Processed ${processed} of ${classes.length} class(es).`,
      total_found: classes.length,
      processed,
      errors,
    });
  } catch (error) {
    console.error('Unit backfill error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ============================================================
// UNIT SYSTEM DIAGNOSTIC (admin only)
// GET /admin/units/diagnostic
// Shows the real DB state of live_classes — status, whether the
// completion condition is satisfied, and unit consumption counts.
// Use this to confirm whether classes are actually being marked completed.
// ============================================================
router.get('/units/diagnostic', auth, authorize('admin'), async (req, res) => {
  try {
    // 1. Class status snapshot
    const classesRes = await pool.query(`
      SELECT
        lc.id,
        lc.status,
        lc.scheduled_at,
        lc.scheduled_at AT TIME ZONE 'Asia/Kolkata' AS scheduled_ist,
        lc.duration,
        (lc.scheduled_at + (lc.duration * INTERVAL '1 minute')) AT TIME ZONE 'Asia/Kolkata' AS end_time_ist,
        NOW() AT TIME ZONE 'Asia/Kolkata' AS now_ist,
        ((lc.scheduled_at + (lc.duration * INTERVAL '1 minute')) < NOW() - INTERVAL '5 minutes') AS completion_condition_met,
        b.name AS batch_name,
        b.id AS batch_id,
        (SELECT COUNT(*) FROM class_unit_consumption cuc WHERE cuc.live_class_id = lc.id) AS consumption_records
      FROM live_classes lc
      LEFT JOIN batches b ON lc.batch_id = b.id
      ORDER BY lc.scheduled_at DESC
      LIMIT 30
    `);

    // 2. batch_students unit snapshot
    const studentsRes = await pool.query(`
      SELECT
        bs.id,
        bs.batch_id,
        b.name AS batch_name,
        u.name AS student_name,
        bs.status,
        bs.access_status,
        bs.total_units,
        bs.remaining_units,
        bs.used_units,
        u.is_demo
      FROM batch_students bs
      JOIN users u ON bs.student_id = u.id
      JOIN batches b ON bs.batch_id = b.id
      WHERE bs.status = 'active'
      ORDER BY b.name, u.name
    `);

    // 3. consumption table
    const consumptionRes = await pool.query(`
      SELECT
        cuc.id,
        cuc.batch_student_id,
        cuc.live_class_id,
        cuc.units_consumed,
        cuc.consumed_at,
        cuc.notes
      FROM class_unit_consumption cuc
      ORDER BY cuc.consumed_at DESC
      LIMIT 50
    `);

    // 4. DB server time
    const timeRes = await pool.query(`SELECT NOW() AS db_now, NOW() AT TIME ZONE 'Asia/Kolkata' AS db_now_ist`);

    res.json({
      db_time: timeRes.rows[0],
      classes: classesRes.rows,
      batch_students: studentsRes.rows,
      consumption_records: consumptionRes.rows,
      summary: {
        total_classes: classesRes.rows.length,
        completed: classesRes.rows.filter(r => r.status === 'completed').length,
        scheduled: classesRes.rows.filter(r => r.status === 'scheduled').length,
        live: classesRes.rows.filter(r => r.status === 'live').length,
        should_be_completed_but_arent: classesRes.rows.filter(
          r => r.completion_condition_met && r.status !== 'completed'
        ).length,
        total_consumption_records: consumptionRes.rows.length,
      }
    });
  } catch (error) {
    console.error('Diagnostic error:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// FORCE COMPLETE + DEDUCT (admin only)
// POST /admin/units/force-complete
// Immediately marks ALL classes where the completion condition is met
// as 'completed' and runs unit deduction. Use once to fix historical data.
// ============================================================
router.post('/units/force-complete', auth, authorize('admin'), async (req, res) => {
  const { autoExpireClasses } = require('../controllers/liveClassController');
  try {
    console.log('🔧 force-complete: starting...');

    // Step 1: mark all overdue classes completed (same logic as autoExpireClasses)
    const expiredRes = await pool.query(`
      UPDATE live_classes
      SET status = 'completed'
      WHERE status IN ('live', 'scheduled')
        AND (scheduled_at + (duration * INTERVAL '1 minute')) < NOW() - INTERVAL '5 minutes'
      RETURNING id, batch_id, scheduled_at, duration
    `);

    console.log(`🔧 force-complete: marked ${expiredRes.rows.length} class(es) as completed`);

    // Step 2: deduct units for each (awaited, not fire-and-forget)
    const results = [];
    for (const cls of expiredRes.rows) {
      try {
        await consumeUnitsForClass(cls.id, cls.batch_id);
        results.push({ class_id: cls.id, batch_id: cls.batch_id, status: 'deducted' });
      } catch (err) {
        console.error(`❌ force-complete deduction failed for class ${cls.id}:`, err.message);
        results.push({ class_id: cls.id, batch_id: cls.batch_id, status: 'error', error: err.message });
      }
    }

    // Step 3: also run backfill for any completed classes with missing consumption records
    const backfillRes = await pool.query(`
      SELECT DISTINCT lc.id AS class_id, lc.batch_id
      FROM live_classes lc
      JOIN batch_students bs ON bs.batch_id = lc.batch_id AND bs.status = 'active'
      WHERE lc.status = 'completed'
        AND (lc.started_at IS NOT NULL OR lc.teacher_joined_at IS NOT NULL)
        AND lc.batch_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM class_unit_consumption cuc
          WHERE cuc.live_class_id = lc.id AND cuc.batch_student_id = bs.id
        )
      ORDER BY lc.id
    `);

    console.log(`🔧 force-complete: backfilling ${backfillRes.rows.length} class(es) with missing deductions`);

    for (const cls of backfillRes.rows) {
      try {
        await consumeUnitsForClass(cls.class_id, cls.batch_id);
        results.push({ class_id: cls.class_id, batch_id: cls.batch_id, status: 'backfilled' });
      } catch (err) {
        console.error(`❌ force-complete backfill failed for class ${cls.class_id}:`, err.message);
        results.push({ class_id: cls.class_id, batch_id: cls.batch_id, status: 'error', error: err.message });
      }
    }

    res.json({
      message: 'Force-complete done',
      newly_completed: expiredRes.rows.length,
      backfilled: backfillRes.rows.length,
      results,
    });
  } catch (error) {
    console.error('Force-complete error:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// PLATFORM CONSISTENCY & INTEGRITY ENDPOINTS
// ============================================================

/**
 * GET /api/admin/platform/consistency-check
 * Run a full consistency check across the platform.
 * Returns status of data integrity checks and any orphan records found.
 */
router.get('/platform/consistency-check', auth, authorize('admin'), async (req, res) => {
  try {
    const report = await platformSync.checkPlatformConsistency();
    res.json({
      timestamp: new Date().toISOString(),
      ...report
    });
  } catch (error) {
    console.error('Consistency check error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/admin/platform/repair
 * Repair data inconsistencies across the platform.
 * Removes orphan records and invalidates stale caches.
 */
router.post('/platform/repair', auth, authorize('admin'), async (req, res) => {
  try {
    const results = await platformSync.repairDataConsistency();
    res.json({
      message: 'Platform repair completed',
      timestamp: new Date().toISOString(),
      ...results
    });
  } catch (error) {
    console.error('Platform repair error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/admin/platform/orphan-records
 * List all orphan records that would be cleaned up by repair.
 */
router.get('/platform/orphan-records', auth, authorize('admin'), async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM orphan_records LIMIT 100');
    res.json({
      count: result.rowCount,
      records: result.rows
    });
  } catch (error) {
    console.error('Orphan records query error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/admin/cache/invalidate
 * Invalidate all caches (useful after manual DB changes).
 */
router.post('/cache/invalidate', auth, authorize('admin'), async (req, res) => {
  try {
    const { pattern } = req.body;
    
    if (pattern) {
      cache.invalidate(pattern);
    } else {
      // Invalidate all known cache patterns
      cache.invalidate('batches:');
      cache.invalidate('users:');
      cache.invalidate('courses:');
      cache.invalidate('student-batches:');
      cache.invalidate('my-classes:');
    }
    
    res.json({ 
      message: pattern ? `Cache invalidated for pattern: ${pattern}` : 'All caches invalidated',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Cache invalidation error:', error);
    res.status(500).json({ error: error.message });
  }
});

// ─────────────────────────────────────────────
// CHANNEL PARTNER BATCH ASSIGNMENTS
// ─────────────────────────────────────────────

// Get all batches for channel partner assignment (Admin only)
router.get('/batches-for-assignment', auth, authorize('admin'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT b.id, b.name, b.start_date, b.is_active, b.is_demo_batch,
              c.title as course_title, c.language, c.level
       FROM batches b
       JOIN courses c ON b.course_id = c.id
       WHERE b.is_active = true
       ORDER BY b.start_date DESC`
    );
    res.json({ batches: result.rows });
  } catch (error) {
    console.error('Get batches for assignment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get batches assigned to a channel partner (Admin only)
router.get('/channel-partners/:id/batches', auth, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `SELECT b.id, b.name, b.start_date, c.title as course_title, c.language, c.level
       FROM channel_partner_batches cpb
       JOIN batches b ON cpb.batch_id = b.id
       JOIN courses c ON b.course_id = c.id
       WHERE cpb.partner_id = $1`,
      [id]
    );
    res.json({ batches: result.rows });
  } catch (error) {
    console.error('Get partner batches error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Sync batches for a channel partner (Add new, remove unchecked) (Admin only)
router.put('/channel-partners/:id/batches/sync', auth, authorize('admin'), async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { batch_ids } = req.body; // Array of batch IDs

    if (!Array.isArray(batch_ids)) {
      return res.status(400).json({ error: 'batch_ids must be an array' });
    }

    await client.query('BEGIN');

    // 1. Remove assignments not in the new list
    const removeRes = await client.query(
      'DELETE FROM channel_partner_batches WHERE partner_id = $1 AND NOT (batch_id = ANY($2))',
      [id, batch_ids]
    );

    // 2. Add new assignments (skip existing ones)
    let added = 0;
    for (const batchId of batch_ids) {
      const insRes = await client.query(
        `INSERT INTO channel_partner_batches (partner_id, batch_id, assigned_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (partner_id, batch_id) DO NOTHING`,
        [id, batchId, req.user.id]
      );
      if (insRes.rowCount > 0) added++;
    }

    await client.query('COMMIT');

    // Invalidate batch caches so the partner sees updated assignments immediately
    const cache = require('../utils/cache');
    cache.invalidate(`batches:partner:${id}`);
    cache.invalidate('batches:all'); // Also invalidate global list just in case

    // Get updated list
    const updated = await client.query(
      `SELECT b.id, b.name, b.start_date, c.title as course_title, c.language, c.level
       FROM channel_partner_batches cpb
       JOIN batches b ON cpb.batch_id = b.id
       JOIN courses c ON b.course_id = c.id
       WHERE cpb.partner_id = $1`,
      [id]
    );

    res.json({
      message: 'Batches synced successfully',
      added,
      removed: removeRes.rowCount,
      batches: updated.rows
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Sync partner batches error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

module.exports = router;
