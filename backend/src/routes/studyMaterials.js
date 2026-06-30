const express = require('express');
const router = express.Router();
const studyMaterialController = require('../controllers/studyMaterialController');
const { auth, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');

// Protected routes — static paths MUST come before /:id to avoid shadowing
router.get('/batch/:batchId', auth, studyMaterialController.getBatchStudyMaterials);
router.get('/types', auth, studyMaterialController.getStudyMaterialTypes);
router.get('/:id/statistics', auth, authorize('teacher', 'admin'), studyMaterialController.getStudyMaterialStatistics);
router.post('/:id/record-download', auth, studyMaterialController.recordDownload);
router.get('/:id', auth, studyMaterialController.getStudyMaterial);

// Teacher/Admin only routes
router.post('/', auth, authorize('teacher', 'admin'), upload.single('file'), studyMaterialController.createStudyMaterial);
router.put('/:id', auth, authorize('teacher', 'admin'), studyMaterialController.updateStudyMaterial);
router.delete('/:id', auth, authorize('teacher', 'admin'), studyMaterialController.deleteStudyMaterial);

module.exports = router;