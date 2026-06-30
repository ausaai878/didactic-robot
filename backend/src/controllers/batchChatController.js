const pool = require('../config/database');
const chatStorage = require('../utils/chatStorage');
const { checkMessage } = require('../utils/contentFilter');

// ============================================
// HELPER: Check if user has access to a batch
// ============================================
async function checkBatchAccess(userId, userRole, batchId, type) {
  // If internal chat, block students completely
  if (type === 'internal') {
    if (userRole === 'student') return false;
    if (userRole === 'admin' || userRole === 'sub_admin') return true;
    if (userRole === 'channel_partner') {
      const check = await pool.query(
        'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
        [userId, batchId]
      );
      return check.rows.length > 0;
    }
    if (userRole === 'teacher') {
      const check = await pool.query(
        'SELECT 1 FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2',
        [batchId, userId]
      );
      return check.rows.length > 0;
    }
    return false;
  }

  // Standard chat checks:
  if (userRole === 'channel_partner') {
    const check = await pool.query(
      'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
      [userId, batchId]
    );
    return check.rows.length > 0;
  }

  if (userRole === 'admin' || userRole === 'sub_admin') return true;
  if (userRole === 'teacher') {
    const check = await pool.query(
      'SELECT 1 FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2',
      [batchId, userId]
    );
    return check.rows.length > 0;
  }
  // student or demo — must be active or deactivated AND batch must be active
  const check = await pool.query(
    `SELECT bs.access_status, bs.status, b.is_active, b.is_demo_batch
     FROM batch_students bs
     JOIN batches b ON bs.batch_id = b.id
     WHERE bs.batch_id = $1 AND bs.student_id = $2 AND bs.status IN ('active', 'deactivated', 'completed')`,
    [batchId, userId]
  );
  if (check.rows.length === 0) return false;
  const { access_status, status, is_active, is_demo_batch } = check.rows[0];
  // Block if student is deactivated
  if (status === 'deactivated') return { denied: true, reason: 'You are restricted from this batch chat. Please Contact Us for Help.' };
  // Block if batch is deactivated or student's credits are exhausted (on hold)
  if (is_active === false) return { denied: true, reason: 'This batch has been deactivated.' };
  
  // Skip credit check for demo batches
  if (is_demo_batch) return true;

  if (status !== 'completed' && access_status === 'locked') return { denied: true, reason: 'Chat is unavailable while your batch is on hold. Please make a payment to continue.' };
  return true;
}

// ============================================
// GET BATCH CHAT MESSAGES (JSON Storage)
// ============================================
exports.getBatchMessages = async (req, res) => {
  try {
    const { batchId } = req.params;
    const { limit = 100, offset = 0, type } = req.query;

    // For reading messages, allow access even if batch is inactive (messages are preserved)
    // Only block if user has no relationship to the batch at all
    const hasAccess = await checkBatchAccess(req.user.id, req.user.role, batchId, type);
    if (!hasAccess && !hasAccess?.denied) {
      if (type === 'internal') {
        return res.status(403).json({ error: 'Access denied to this internal chat' });
      }
      // Also allow if user was previously in the batch (deactivated student can still read)
      if (req.user.role !== 'admin' && req.user.role !== 'sub_admin') {
        const wasInBatch = await pool.query(
          `SELECT 1 FROM batch_students WHERE batch_id = $1 AND student_id = $2
           UNION
           SELECT 1 FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2`,
          [batchId, req.user.id]
        );
        if (wasInBatch.rows.length === 0) {
          return res.status(403).json({ error: 'Access denied to this batch' });
        }
      }
    }

    // Get messages from JSON storage
    const allMessages = chatStorage.getBatchChat(batchId, type);
    const total = allMessages.length;

    // Apply pagination (return messages in chronological order - oldest first)
    const messages = allMessages
      .slice(parseInt(offset), parseInt(offset) + parseInt(limit));

    res.json({
      messages,
      total,
      limit: parseInt(limit),
      offset: parseInt(offset)
    });
  } catch (error) {
    console.error('Get batch messages error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// SEND BATCH CHAT MESSAGE (JSON Storage)
// ============================================
exports.sendMessage = async (req, res) => {
  try {
    const { batchId } = req.params;
    const { message } = req.body;
    const { type } = req.query;

    // Channel partners are view-only in standard batch chat
    if (req.user.role === 'channel_partner' && type !== 'internal') {
      return res.status(403).json({ error: 'Channel partners are view-only in standard batch chat' });
    }

    if (!message || message.trim().length === 0) {
      return res.status(400).json({ error: 'Message cannot be empty' });
    }

    if (message.length > 2000) {
      return res.status(400).json({ error: 'Message too long (max 2000 characters)' });
    }

    // Block emails and phone numbers
    const contentCheck = checkMessage(message);
    if (contentCheck.blocked) {
      return res.status(400).json({ error: contentCheck.reason, blocked: true });
    }

    const hasAccess = await checkBatchAccess(req.user.id, req.user.role, batchId, type);
    if (!hasAccess || (hasAccess && hasAccess.denied)) {
      const reason = hasAccess?.reason || 'Access denied to this batch';
      return res.status(403).json({ error: reason });
    }

    // Save to JSON storage
    const messageData = chatStorage.addMessage(batchId, {
      batch_id: parseInt(batchId),
      user_id: req.user.id,
      user_name: req.user.name,
      user_email: req.user.email,
      user_role: req.user.role,
      message: message.trim(),
      is_deleted: false
    }, type);

    res.status(201).json({ message: messageData });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// UPLOAD MEDIA
// ============================================
exports.uploadMedia = async (req, res) => {
  try {
    const { batchId } = req.params;
    const { type } = req.query;
    const file = req.file;

    // Channel partners are view-only in standard batch chat
    if (req.user.role === 'channel_partner' && type !== 'internal') {
      return res.status(403).json({ error: 'Channel partners are view-only in standard batch chat' });
    }

    if (!file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const hasAccess = await checkBatchAccess(req.user.id, req.user.role, batchId, type);
    if (!hasAccess || (hasAccess && hasAccess.denied)) {
      const reason = hasAccess?.reason || 'Access denied to this batch';
      return res.status(403).json({ error: reason });
    }

    // Determine file type
    const isImage = file.mimetype.startsWith('image/');
    const isVideo = file.mimetype.startsWith('video/');
    const fileType = isImage ? 'image' : (isVideo ? 'video' : 'file');

    // Save to JSON storage
    const messageData = chatStorage.addMessage(batchId, {
      batch_id: parseInt(batchId),
      user_id: req.user.id,
      user_name: req.user.name,
      user_email: req.user.email,
      user_role: req.user.role,
      message: '', // empty text for media-only messages
      media_url: `/uploads/${file.filename}`,
      media_type: fileType,
      media_name: file.originalname,
      is_deleted: false
    }, type);

    res.status(201).json({ message: messageData });
  } catch (error) {
    console.error('Upload media error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// DELETE BATCH CHAT MESSAGE (JSON Storage)
// ============================================
exports.deleteMessage = async (req, res) => {
  try {
    const { batchId, messageId } = req.params;
    const { type } = req.query;

    // Get current messages to check ownership
    const messages = chatStorage.getBatchChat(batchId, type);
    const message = messages.find(m => m.id === messageId);

    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const isOwner = message.user_id === req.user.id;
    const isAdmin = req.user.role === 'admin';

    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: 'You can only delete your own messages' });
    }

    chatStorage.deleteMessage(batchId, messageId, type);

    res.json({ message: 'Message deleted successfully' });
  } catch (error) {
    console.error('Delete message error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// GET BATCH CHAT STATS (JSON Storage)
// ============================================
exports.getBatchChatStats = async (req, res) => {
  try {
    const { batchId } = req.params;
    const { type } = req.query;

    const hasAccess = await checkBatchAccess(req.user.id, req.user.role, batchId, type);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Access denied to this batch' });
    }

    const stats = chatStorage.getStats(batchId, type);
    res.json({ stats });
  } catch (error) {
    console.error('Get chat stats error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// CLEAR BATCH CHAT (ADMIN ONLY) - JSON Storage
// ============================================
exports.clearBatchChat = async (req, res) => {
  try {
    const { batchId } = req.params;
    const { type } = req.query;

    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only admins can clear batch chat' });
    }

    chatStorage.saveBatchChat(batchId, [], type);

    res.json({ message: 'Batch chat cleared successfully' });
  } catch (error) {
    console.error('Clear chat error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
