const express = require('express');
const router = express.Router();
const liveClassController = require('../controllers/liveClassController');
const { auth, authorize } = require('../middleware/auth');

router.get('/', auth, liveClassController.getAllClasses);
router.get('/my-classes', auth, liveClassController.getMyClasses);
router.get('/teacher-classes', auth, authorize('teacher', 'admin'), liveClassController.getTeacherClasses);

// Notifications (MUST be defined before /:id routes)
router.get('/notifications', auth, liveClassController.getNotifications);
router.post('/notifications/:id/read', auth, liveClassController.markNotificationRead);
router.post('/notifications/read-all', auth, liveClassController.markAllNotificationsRead);

router.get('/:id', auth, liveClassController.getClassById);
router.post('/:id/join', auth, liveClassController.joinClass);
router.post('/:id/leave', auth, liveClassController.leaveClass);
router.post('/:id/heartbeat', auth, liveClassController.heartbeat);

// Stop recording (delegates to recordingService)
router.post('/:id/stop-recording', auth, authorize('teacher', 'admin'), async (req, res) => {
  try {
    const recordingSvc = require('../services/recordingService');
    const result = await recordingSvc.stopRecording(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Teacher routes
router.post('/', auth, authorize('teacher', 'admin', 'sub_admin'), liveClassController.createClass);
router.put('/:id', auth, authorize('teacher', 'admin', 'sub_admin'), liveClassController.updateClass);
router.delete('/:id', auth, authorize('teacher', 'admin', 'sub_admin'), liveClassController.deleteClass);

// Meeting link route — teacher or admin can set/update external meeting link
router.patch('/:id/meeting-link', auth, authorize('teacher', 'admin', 'sub_admin'), liveClassController.setMeetingLink);

module.exports = router;
