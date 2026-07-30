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

  return true;
}

// ============================================
// GET BATCH MEMBERS (For Tagging/Mentions)
// ============================================
exports.getBatchMembers = async (req, res) => {
  try {
    const { batchId } = req.params;
    const { type } = req.query;

    const hasAccess = await checkBatchAccess(req.user.id, req.user.role, batchId, type);
    if (!hasAccess && !hasAccess?.denied) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const membersRes = await pool.query(
      `SELECT u.id, u.name, u.role
       FROM batch_students bs
       JOIN users u ON bs.student_id = u.id
       WHERE bs.batch_id = $1
       UNION
       SELECT u.id, u.name, u.role
       FROM batch_teachers bt
       JOIN users u ON bt.teacher_id = u.id
       WHERE bt.batch_id = $1
       UNION
       SELECT id, name, role
       FROM users
       WHERE role IN ('admin', 'sub_admin') AND is_active = true
       ORDER BY name ASC`,
      [batchId]
    );

    res.json({ members: membersRes.rows });
  } catch (error) {
    console.error('Get batch members error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// GET BATCH CHAT MESSAGES (JSON Storage - 16 Days Retention)
// ============================================
exports.getBatchMessages = async (req, res) => {
  try {
    const { batchId } = req.params;
    const { limit = 500, offset = 0, type } = req.query;

    // For reading messages, allow access even if batch is inactive (messages are preserved)
    // Only block if user has no relationship to the batch at all
    const hasAccess = await checkBatchAccess(req.user.id, req.user.role, batchId, type);
    if (!hasAccess && !hasAccess?.denied) {
      if (type === 'internal') {
        return res.status(403).json({ error: 'Access denied to this internal chat' });
      }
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

    // Get messages within 16-day retention window
    const allMessages = chatStorage.getMessagesWithinRetention(batchId, type, 16);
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
    const { message, mentions } = req.body;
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
      mentions: Array.isArray(mentions) ? mentions : [],
      is_deleted: false
    }, type);

    // Server-side Socket.IO Broadcast
    broadcastChatMessage(req, batchId, type, 'new-batch-message', {
      batchId: String(batchId),
      type: type || null,
      message: messageData
    });

    res.status(201).json({ message: messageData });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// HELPER: SERVER-SIDE SOCKET BROADCAST
// ============================================
function broadcastChatMessage(req, batchId, type, eventName, payload) {
  try {
    const io = req.app.get('io');
    const roomSuffix = type === 'internal' ? '-internal' : '-standard';
    if (io) {
      io.to(`batch-${batchId}${roomSuffix}`).emit(eventName, payload);
    }
    const meetingNs = req.app.get('meetingNs');
    if (meetingNs) {
      const roomState = require('../services/meetingState');
      const activeRooms = roomState.getAllRooms();
      for (const [clsId, r] of activeRooms.entries()) {
        if (String(r.batchId) === String(batchId)) {
          const meetingMsg = payload.message || payload;
          meetingNs.to(`meeting-${clsId}`).emit(
            eventName === 'new-batch-message' ? 'newMeetingChatMessage' : eventName,
            meetingMsg
          );
        }
      }
    }
  } catch (err) {
    console.warn('[BATCH-CHAT-BROADCAST] Error broadcasting chat event:', err.message);
  }
}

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

    // Server-side Socket.IO Broadcast
    broadcastChatMessage(req, batchId, type, 'new-batch-message', {
      batchId: String(batchId),
      type: type || null,
      message: messageData
    });

    res.status(201).json({ message: messageData });
  } catch (error) {
    console.error('Upload media error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// EDIT BATCH CHAT MESSAGE (JSON Storage)
// ============================================
exports.editMessage = async (req, res) => {
  try {
    const { batchId, messageId } = req.params;
    const { message, mentions } = req.body;
    const { type } = req.query;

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

    const messages = chatStorage.getBatchChat(batchId, type);
    const existingMsg = messages.find(m => String(m.id) === String(messageId));

    if (!existingMsg) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const isOwner = String(existingMsg.user_id) === String(req.user.id);
    const isAdmin = req.user.role === 'admin' || req.user.role === 'sub_admin';

    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: 'You can only edit your own messages' });
    }

    // 15-minute time window limit for non-admin users
    const msgAgeMs = Date.now() - new Date(existingMsg.created_at || Date.now()).getTime();
    if (!isAdmin && msgAgeMs > 15 * 60 * 1000) {
      return res.status(403).json({ error: 'Messages can only be edited within 15 minutes of sending' });
    }

    const updatedMsg = chatStorage.editMessage(batchId, messageId, message.trim(), mentions, type);

    // Server-side Socket.IO Broadcast
    broadcastChatMessage(req, batchId, type, 'batch-message-edited', {
      batchId: String(batchId),
      type: type || null,
      message: updatedMsg
    });

    res.json({ message: updatedMsg });
  } catch (error) {
    console.error('Edit message error:', error);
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
    const message = messages.find(m => String(m.id) === String(messageId));

    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const isOwner = String(message.user_id) === String(req.user.id);
    const isAdmin = req.user.role === 'admin' || req.user.role === 'sub_admin';

    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: 'You can only delete your own messages' });
    }

    // 15-minute time window limit for non-admin users
    const msgAgeMs = Date.now() - new Date(message.created_at || Date.now()).getTime();
    if (!isAdmin && msgAgeMs > 15 * 60 * 1000) {
      return res.status(403).json({ error: 'Messages can only be deleted within 15 minutes of sending' });
    }

    chatStorage.deleteMessage(batchId, messageId, type);

    // Server-side Socket.IO Broadcast
    broadcastChatMessage(req, batchId, type, 'batch-message-deleted', {
      batchId: String(batchId),
      messageId: String(messageId)
    });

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
