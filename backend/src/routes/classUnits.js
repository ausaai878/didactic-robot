const express = require('express');
const router = express.Router();
const classUnitController = require('../controllers/classUnitController');
const { auth, authorize } = require('../middleware/auth');

// Consume a class unit (called after class completion)
router.post('/consume', auth, authorize('admin', 'teacher'), classUnitController.consumeUnit);

// Get unit status for a batch student
router.get('/status/:batch_student_id', auth, classUnitController.getUnitStatus);

// Get unit status for student's own batch
router.get('/my-batch/:batch_id', auth, classUnitController.getStudentBatchUnitStatus);

// Add units after payment
router.post('/add', auth, authorize('admin'), classUnitController.addUnits);

// Check if student can join a class
router.get('/check-access/:batch_id/:live_class_id', auth, classUnitController.checkClassAccess);

// Get consumption history
router.get('/history/:batch_student_id', auth, classUnitController.getConsumptionHistory);

module.exports = router;
