const express = require('express');
const router = express.Router();
const announcementController = require('../controllers/announcementController');
const { auth, authorize, requirePermission } = require('../middleware/auth');

router.get('/my-announcements', auth, announcementController.getMyAnnouncements);
router.get('/batch/:batchId', auth, announcementController.getBatchAnnouncements);

// Admin/Sub-admin/Channel Partner/Teacher routes
router.post('/', auth, authorize('admin', 'sub_admin', 'channel_partner', 'teacher'), requirePermission('announcements', 'write'), announcementController.createAnnouncement);
router.post('/admin-note', auth, authorize('admin', 'sub_admin', 'channel_partner'), requirePermission('announcements', 'write'), announcementController.createAdminNote);
router.put('/:id', auth, authorize('admin', 'sub_admin', 'channel_partner', 'teacher'), requirePermission('announcements', 'write'), announcementController.updateAnnouncement);
router.delete('/:id', auth, authorize('admin', 'sub_admin', 'channel_partner', 'teacher'), requirePermission('announcements', 'write'), announcementController.deleteAnnouncement);

module.exports = router;
