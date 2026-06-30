const express = require('express');
const router = express.Router();
const batchController = require('../controllers/batchController');
const { auth, authorize, requirePermission } = require('../middleware/auth');
const { filterContactInfo } = require('../middleware/privacy');
const pool = require('../config/database');

// ============================================
// USER-SPECIFIC ROUTES (must be before /:id to avoid conflicts)
// ============================================

// Get teacher's batches
router.get('/teacher/:teacher_id/batches', auth, batchController.getTeacherBatches);

// Get student's batches
router.get('/student/:student_id/batches', auth, batchController.getStudentBatches);

// Get student's full payment history (batch summaries + individual transactions)
router.get('/student/:student_id/payment-history', auth, async (req, res) => {
  try {
    const { student_id } = req.params;

    // Students can only see their own history; admins/sub_admins can see anyone's
    if (req.user.role === 'student' && req.user.id !== parseInt(student_id)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Batch-level summary — single source of truth from batch_students
    const batchSummary = await pool.query(`
      SELECT
        b.id            AS batch_id,
        b.name          AS batch_name,
        b.total_classes,
        b.price         AS batch_price,
        c.title         AS course_title,
        c.language,
        c.level,
        bs.payment_status,
        bs.payment_type,
        bs.total_course_price,
        bs.paid_amount,
        bs.pending_amount,
        bs.total_units,
        bs.granted_units,
        bs.remaining_units,
        bs.used_units,
        bs.access_status,
        bs.enrolled_at
      FROM batch_students bs
      JOIN batches b  ON bs.batch_id  = b.id
      JOIN courses  c ON b.course_id  = c.id
      WHERE bs.student_id = $1
        AND bs.status NOT IN ('dropped')
        AND (b.is_demo_batch = false OR b.is_demo_batch IS NULL)
      ORDER BY b.start_date DESC
    `, [student_id]);

    // Individual payment transactions recorded by admin
    const transactions = await pool.query(`
      SELECT
        p.id,
        p.batch_id,
        p.amount,
        p.payment_method,
        p.payment_status,
        p.transaction_id,
        p.payment_notes,
        p.notes,
        p.total_fee,
        p.paid_amount   AS cumulative_paid,
        p.due_amount,
        p.verified_at,
        p.created_at,
        b.name          AS batch_name,
        c.title         AS course_title
      FROM payments p
      LEFT JOIN batches b ON p.batch_id  = b.id
      LEFT JOIN courses c ON b.course_id = c.id
      WHERE p.user_id = $1
      ORDER BY p.created_at DESC
    `, [student_id]);

    res.json({
      batches:      batchSummary.rows,
      transactions: transactions.rows,
    });
  } catch (error) {
    console.error('Student payment history error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get available batches for enrollment (authenticated students)
router.get('/available', auth, batchController.getAvailableBatches);

// Get live batches for enrollment (authenticated students) - batches currently running
router.get('/live', auth, batchController.getLiveBatches);

// ============================================
// BATCH CRUD ROUTES
// ============================================

// Get all batches (admin, teacher, student can see their own)
router.get('/', auth, batchController.getAllBatches);

// Get single batch
router.get('/:id', auth, batchController.getBatch);

// Get batch statistics
router.get('/:id/stats', auth, batchController.getBatchStats);

// Get batch analytics (admin only)
router.get('/:id/analytics', auth, authorize('admin', 'sub_admin', 'channel_partner'), batchController.getBatchAnalytics);

// Create batch (admin only)
router.post('/', auth, authorize('admin', 'sub_admin'), requirePermission('batches', 'write'), batchController.createBatch);

// Update batch (admin only)
router.put('/:id', auth, authorize('admin', 'sub_admin'), requirePermission('batches', 'write'), batchController.updateBatch);

// Delete batch (admin only)
router.delete('/:id', auth, authorize('admin', 'sub_admin'), requirePermission('batches', 'write'), batchController.deleteBatch);

// ============================================
// TEACHER ASSIGNMENT ROUTES
// ============================================

// Get batch teachers
router.get('/:id/teachers', auth, batchController.getBatchTeachers);

// Assign teacher to batch (admin only)
router.post('/:id/teachers', auth, authorize('admin', 'sub_admin'), requirePermission('batches', 'write'), batchController.assignTeacher);

// Remove teacher from batch (admin only)
router.delete('/:id/teachers/:teacher_id', auth, authorize('admin', 'sub_admin'), requirePermission('batches', 'write'), batchController.removeTeacher);

// ============================================
// STUDENT ASSIGNMENT ROUTES
// ============================================

// Get batch students
router.get('/:id/students', auth, filterContactInfo, batchController.getBatchStudents);

// Assign student to batch (admin only)
router.post('/:id/students', auth, authorize('admin', 'sub_admin'), requirePermission('batches', 'write'), batchController.assignStudent);

// Remove student from batch (admin only)
router.delete('/:id/students/:student_id', auth, authorize('admin', 'sub_admin'), requirePermission('batches', 'write'), batchController.removeStudent);

// Update student progress/status (admin, teacher)
router.put('/:id/students/:student_id', auth, authorize('admin', 'sub_admin', 'teacher'), requirePermission('batches', 'write'), batchController.updateStudentProgress);

// Update student units (admin only)
router.patch('/:id/students/:student_id/units', auth, authorize('admin', 'sub_admin'), requirePermission('batches', 'write'), batchController.updateStudentUnits);

// ============================================
// INVITATION ROUTES — removed (batch_invitations feature removed)
// ============================================

module.exports = router;
