const pool = require('../config/database');
const { getIo } = require('./socketInstance');

/**
 * Create a notification for a user and emit via socket if online
 */
exports.createNotification = async ({ userId, title, message, type = 'info' }) => {
  try {
    const res = await pool.query(
      `INSERT INTO notifications (user_id, title, message, type)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [userId, title, message, type]
    );

    const notification = res.rows[0];

    // Emit via socket
    const io = getIo();
    if (io) {
      io.to(`user-${userId}`).emit('notification', notification);
    }

    return notification;
  } catch (error) {
    console.error('[NOTIFICATION-ERROR] Failed to create notification:', error);
    return null;
  }
};

/**
 * Notify all students in a batch
 */
exports.notifyBatchStudents = async (batchId, { title, message, type = 'info' }) => {
  try {
    const studentsRes = await pool.query(
      `SELECT student_id FROM batch_students WHERE batch_id = $1 AND status = 'active'`,
      [batchId]
    );

    const notifications = [];
    for (const row of studentsRes.rows) {
      const n = await exports.createNotification({
        userId: row.student_id,
        title,
        message,
        type
      });
      if (n) notifications.push(n);
    }
    return notifications;
  } catch (error) {
    console.error('[NOTIFICATION-ERROR] Failed to notify batch students:', error);
    return [];
  }
};
