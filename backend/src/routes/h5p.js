const express = require('express');
const router = express.Router();
const h5pController = require('../controllers/h5pController');
const { auth, authorize } = require('../middleware/auth');

// Public routes
router.get('/content-types', h5pController.getH5PContentTypes);

// Protected routes
router.get('/course/:courseId', auth, h5pController.getCourseH5PContent);
router.get('/batch/:batchId', auth, h5pController.getBatchH5PContent);
router.get('/:id', auth, h5pController.getH5PContent);
router.post('/:id/submit', auth, h5pController.submitH5PResult);
router.get('/:id/statistics', auth, authorize('teacher', 'admin'), h5pController.getH5PStatistics);
router.get('/progress/:courseId', auth, h5pController.getUserH5PProgress);

// Teacher/Admin only routes
router.post('/', auth, authorize('teacher', 'admin'), h5pController.createH5PContent);
router.put('/:id', auth, authorize('teacher', 'admin'), h5pController.updateH5PContent);
router.delete('/:id', auth, authorize('teacher', 'admin'), h5pController.deleteH5PContent);

module.exports = router;