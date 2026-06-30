const express = require('express');
const router = express.Router();
const recordingController = require('../controllers/recordingController');
const { auth, authorize, requirePermission } = require('../middleware/auth');
const upload = require('../middleware/upload');

// Get ALL recordings (admin only)
router.get('/all', auth, authorize('admin', 'sub_admin', 'channel_partner'), recordingController.getAllRecordings);

// Process specific recording manually (admin only)
router.post('/:recordingId/process', auth, authorize('admin', 'sub_admin'), recordingController.processRecording);

// Purge expired recordings immediately (admin only)
router.post('/purge-expired', auth, authorize('admin', 'sub_admin'), requirePermission('recordings', 'write'), recordingController.purgeExpiredRecordings);

// Get recordings for a batch (students/admin only - last 2 classes)
router.get('/batch/:batchId', auth, recordingController.getBatchRecordings);

// Start recording (mediasoup)
router.post('/class/:classId/start', auth, recordingController.startRecording);

// Stop recording (mediasoup)
router.post('/class/:classId/stop', auth, recordingController.stopRecording);

// Upload recording file (kept for backward compat)
router.post('/class/:classId/upload', auth, upload.single('recording'), recordingController.uploadRecording);

// Get recordings for a class
router.get('/class/:classId', auth, recordingController.getClassRecordings);

// Get recordings for a course
router.get('/course/:courseId', auth, recordingController.getCourseRecordings);

// Download recording
router.get('/:recordingId/download', auth, recordingController.downloadRecording);

// Delete recording
router.delete('/:recordingId', auth, authorize('admin', 'sub_admin'), requirePermission('recordings', 'write'), recordingController.deleteRecording);

module.exports = router;

