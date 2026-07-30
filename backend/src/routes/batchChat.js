const express = require('express');
const router = express.Router();
const batchChatController = require('../controllers/batchChatController');
const { auth, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');

// ============================================
// BATCH CHAT ROUTES
// ============================================

// Get batch members (for @ tagging)
router.get('/:batchId/members', auth, batchChatController.getBatchMembers);

// Get batch messages (with pagination)
router.get('/:batchId/messages', auth, batchChatController.getBatchMessages);

// Send message to batch
router.post('/:batchId/messages', auth, batchChatController.sendMessage);

// Edit message in batch
router.put('/:batchId/messages/:messageId', auth, batchChatController.editMessage);

// Upload media to batch chat — 50MB max
router.post('/:batchId/upload', auth, (req, res, next) => {
  upload.chat.single('file')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File too large (max 50MB)' });
      }
      return res.status(400).json({ error: err.message });
    }

    if (req.file) {
      const fs = require('fs');
      const isImage = req.file.mimetype.startsWith('image/');
      const maxImageSize = 25 * 1024 * 1024; // 25MB
      const maxDocSize = 50 * 1024 * 1024; // 50MB

      if (isImage && req.file.size > maxImageSize) {
        try { fs.unlinkSync(req.file.path); } catch (e) {}
        return res.status(400).json({ error: 'Image file too large (max 25MB)' });
      }

      if (!isImage && req.file.size > maxDocSize) {
        try { fs.unlinkSync(req.file.path); } catch (e) {}
        return res.status(400).json({ error: 'Document file too large (max 50MB)' });
      }
    }
    next();
  });
}, batchChatController.uploadMedia);

// Delete message (own message or admin)
router.delete('/:batchId/messages/:messageId', auth, batchChatController.deleteMessage);

// Get batch chat statistics
router.get('/:batchId/stats', auth, batchChatController.getBatchChatStats);

// Clear all batch chat messages (admin only)
router.delete('/:batchId/clear', auth, authorize('admin'), batchChatController.clearBatchChat);

module.exports = router;
