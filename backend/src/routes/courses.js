const express = require('express');
const router = express.Router();
const courseController = require('../controllers/courseController');
const { auth, authorize, requirePermission } = require('../middleware/auth');

// Public route for landing page
router.get('/public', courseController.getPublicCourses);

router.get('/', auth, requirePermission('courses', 'read'), courseController.getAllCourses);
router.get('/my-courses', auth, courseController.getMyEnrolledCourses);
router.get('/:id', auth, requirePermission('courses', 'read'), courseController.getCourse);
router.post('/:id/enroll', auth, courseController.enrollCourse);
router.put('/:id/progress', auth, courseController.updateProgress);

// Teacher/Admin routes
router.post('/', auth, authorize('teacher', 'admin', 'sub_admin'), requirePermission('courses', 'write'), courseController.createCourse);
router.put('/:id', auth, authorize('teacher', 'admin', 'sub_admin'), requirePermission('courses', 'write'), courseController.updateCourse);
router.delete('/:id', auth, authorize('teacher', 'admin', 'sub_admin'), requirePermission('courses', 'write'), courseController.deleteCourse);

// Admin only — update course status (draft/published)
router.patch('/:id/status', auth, authorize('admin', 'sub_admin'), requirePermission('courses', 'write'), courseController.updateCourseStatus);

module.exports = router;
