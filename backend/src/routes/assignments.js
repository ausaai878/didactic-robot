const express = require('express');
const router = express.Router();
const assignmentController = require('../controllers/assignmentController');
const { auth, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');

router.get('/my-assignments', auth, assignmentController.getMyAssignments);
router.get('/teacher-assignments', auth, authorize('teacher', 'admin'), assignmentController.getTeacherAssignments);
router.get('/course/:courseId', auth, assignmentController.getCourseAssignments);
router.get('/:id/submissions', auth, authorize('teacher', 'admin'), assignmentController.getAssignmentSubmissions);
router.post('/:id/submit', auth, upload.assignment.single('file'), assignmentController.submitAssignment);

// Teacher routes
router.post('/', auth, authorize('teacher', 'admin'), upload.single('file'), assignmentController.createAssignment);
router.put('/:id', auth, authorize('teacher', 'admin'), upload.single('file'), assignmentController.updateAssignment);
router.delete('/:id', auth, authorize('teacher', 'admin'), assignmentController.deleteAssignment);
router.post('/submissions/:id/grade', auth, authorize('teacher', 'admin'), assignmentController.gradeAssignment);

module.exports = router;
