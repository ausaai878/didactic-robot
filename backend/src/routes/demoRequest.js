const express = require('express');
const router = express.Router();
const demoRequestController = require('../controllers/demoRequestController');
const { auth, authorize, requirePermission } = require('../middleware/auth');

// Public routes
router.post('/', demoRequestController.createDemoRequest);

// Demo feedback (authenticated user - demo student submits)
router.post('/feedback', auth, async (req, res) => {
  try {
    const { rating, ready_to_join, need_different_teacher, notes } = req.body;
    if (!rating) return res.status(400).json({ error: 'Rating is required' });

    // Find the demo request for this user
    const pool = require('../config/database');
    const result = await pool.query(
      `UPDATE demo_requests
       SET feedback_rating = $1,
           feedback_ready_to_join = $2,
           feedback_need_different_teacher = $3,
           feedback_notes = $4,
           feedback_submitted_at = NOW()
       WHERE demo_user_id = $5
       RETURNING id`,
      [rating, ready_to_join || null, need_different_teacher || null, notes || null, req.user.id]
    );

    if (result.rows.length === 0) {
      // Try by email match
      await pool.query(
        `UPDATE demo_requests
         SET feedback_rating = $1,
             feedback_ready_to_join = $2,
             feedback_need_different_teacher = $3,
             feedback_notes = $4,
             feedback_submitted_at = NOW()
         WHERE email = $5 AND status IN ('approved','scheduled','demo_taken')
         ORDER BY created_at DESC LIMIT 1`,
        [rating, ready_to_join || null, need_different_teacher || null, notes || null, req.user.email]
      );
    }

    res.json({ message: 'Feedback submitted successfully' });
  } catch (err) {
    console.error('Feedback error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Protected routes
router.get('/demo-dashboard', auth, demoRequestController.getDemoDashboard);
router.get('/available-teachers', auth, authorize('admin'), demoRequestController.getAvailableTeachers);
router.get('/teacher-demo-batches', auth, authorize('teacher', 'admin'), demoRequestController.getTeacherDemoBatches);

// Admin only routes
router.get('/', auth, authorize('admin', 'sub_admin'), demoRequestController.getAllDemoRequests);
router.get('/scheduled', auth, authorize('admin', 'sub_admin'), demoRequestController.getScheduledDemos);
router.post('/:id/approve', auth, authorize('admin', 'sub_admin'), requirePermission('demo_requests', 'write'), demoRequestController.approveDemoRequest);
router.post('/:id/reject', auth, authorize('admin', 'sub_admin'), requirePermission('demo_requests', 'write'), demoRequestController.rejectDemoRequest);
router.post('/:id/reschedule', auth, authorize('admin', 'sub_admin'), requirePermission('demo_requests', 'write'), demoRequestController.rescheduleDemo);
router.post('/:id/schedule-with-batch', auth, authorize('admin', 'sub_admin'), requirePermission('demo_requests', 'write'), demoRequestController.scheduleDemoWithBatch);
router.post('/:id/mark-taken', auth, authorize('admin', 'sub_admin'), requirePermission('demo_requests', 'write'), demoRequestController.markDemoTaken);
router.put('/:id/notes', auth, authorize('admin', 'sub_admin'), requirePermission('demo_requests', 'write'), demoRequestController.updateNotes);
router.post('/:id/mark-converted', auth, authorize('admin', 'sub_admin'), requirePermission('demo_requests', 'write'), demoRequestController.markConvertedToUser);
router.delete('/:id', auth, authorize('admin', 'sub_admin'), requirePermission('demo_requests', 'write'), demoRequestController.deleteDemoRequest);
router.post('/cleanup-expired', auth, authorize('admin', 'sub_admin'), requirePermission('demo_requests', 'write'), demoRequestController.cleanupExpiredDemoAccounts);
router.post('/cleanup-old', auth, authorize('admin', 'sub_admin'), requirePermission('demo_requests', 'write'), demoRequestController.cleanupOldRequests);

module.exports = router;