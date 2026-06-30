const pool = require('../config/database');

// Get announcements for enrolled batches (also includes admin notifications)
exports.getMyAnnouncements = async (req, res) => {
  try {
    // Get batch announcements — last 15, not deleted
    const batchResult = await pool.query(
      `SELECT ba.id, ba.title, ba.content, ba.created_at,
              COALESCE(ba.priority, false) as priority,
              b.name as batch_name, c.title as course_title, c.thumbnail,
              u.name as author_name, u.role as author_role,
              ba.type
      FROM batch_announcements ba
      JOIN batches b ON ba.batch_id = b.id
      JOIN courses c ON b.course_id = c.id
      JOIN users u ON ba.created_by = u.id
      JOIN batch_students bs ON b.id = bs.batch_id AND bs.student_id = $1
      WHERE bs.status IN ('active', 'deactivated', 'completed')
        AND COALESCE(ba.is_deleted, false) = false
      ORDER BY ba.created_at DESC
      LIMIT 15`,
      [req.user.id]
    );

    res.json({ announcements: batchResult.rows });
  } catch (error) {
    console.error('Get announcements error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get announcements for a specific batch
exports.getBatchAnnouncements = async (req, res) => {
  try {
    const { batchId } = req.params;
    
    // Verify user has access to this batch (admin, assigned teacher, or enrolled student)
    let hasAccess = false;
    if (req.user.role === 'admin' || req.user.role === 'sub_admin') {
      hasAccess = true;
    } else if (req.user.role === 'teacher') {
      const check = await pool.query(
        'SELECT 1 FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2',
        [batchId, req.user.id]
      );
      hasAccess = check.rows.length > 0;
    } else if (req.user.role === 'channel_partner') {
      const check = await pool.query(
        'SELECT 1 FROM channel_partner_batches WHERE batch_id = $1 AND partner_id = $2',
        [batchId, req.user.id]
      );
      hasAccess = check.rows.length > 0;
    } else {
      const check = await pool.query(
        "SELECT 1 FROM batch_students WHERE batch_id = $1 AND student_id = $2 AND status IN ('active', 'deactivated', 'completed')",
        [batchId, req.user.id]
      );
      hasAccess = check.rows.length > 0;
    }
    
    if (!hasAccess) {
      return res.status(403).json({ error: 'Access denied to this batch' });
    }
    
    const result = await pool.query(
      `SELECT ba.*, u.name as author_name
      FROM batch_announcements ba
      JOIN users u ON ba.created_by = u.id
      WHERE ba.batch_id = $1
      ORDER BY ba.created_at DESC`,
      [batchId]
    );
    
    res.json({ announcements: result.rows });
  } catch (error) {
    console.error('Get batch announcements error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Create announcement (teacher/admin only)
exports.createAnnouncement = async (req, res) => {
  try {
    const { batch_id, title, content } = req.body;
    
    // Verify user can create announcements for this batch
    if (req.user.role === 'teacher') {
      const teacherCheck = await pool.query(
        `SELECT 1 FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2`,
        [batch_id, req.user.id]
      );
      
      if (teacherCheck.rows.length === 0) {
        return res.status(403).json({ error: 'You are not assigned to this batch' });
      }
    } else if (req.user.role === 'channel_partner') {
      const partnerCheck = await pool.query(
        `SELECT 1 FROM channel_partner_batches WHERE batch_id = $1 AND partner_id = $2`,
        [batch_id, req.user.id]
      );
      
      if (partnerCheck.rows.length === 0) {
        return res.status(403).json({ error: 'You are not assigned to this batch' });
      }
    }
    
    const result = await pool.query(
      `INSERT INTO batch_announcements (batch_id, created_by, title, content)
      VALUES ($1, $2, $3, $4)
      RETURNING *`,
      [batch_id, req.user.id, title, content]
    );
    
    res.status(201).json({ announcement: result.rows[0] });
  } catch (error) {
    console.error('Create announcement error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Update announcement (teacher/admin only)
exports.updateAnnouncement = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, content } = req.body;
    
    const result = await pool.query(
      `UPDATE batch_announcements SET
      title = COALESCE($1, title),
      content = COALESCE($2, content),
      updated_at = CURRENT_TIMESTAMP
      WHERE id = $3 AND created_by = $4
      RETURNING *`,
      [title, content, id, req.user.id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Announcement not found or unauthorized' });
    }
    
    res.json({ announcement: result.rows[0] });
  } catch (error) {
    console.error('Update announcement error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Soft-delete announcement (teacher/admin only) — marks as deleted, not removed from DB
exports.deleteAnnouncement = async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      `UPDATE batch_announcements 
       SET is_deleted = true, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND created_by = $2
       RETURNING id`,
      [id, req.user.id]
    );

    if (result.rows.length === 0) {
      // Admin can also soft-delete any announcement
      if (req.user.role === 'admin' || req.user.role === 'sub_admin') {
        await pool.query(
          `UPDATE batch_announcements SET is_deleted = true, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
          [id]
        );
      }
    }
    
    res.json({ message: 'Announcement removed successfully' });
  } catch (error) {
    console.error('Delete announcement error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};


// Create admin note (admin/sub-admin only)
exports.createAdminNote = async (req, res) => {
  try {
    const { batch_id, title, content, student_ids, target_user_id } = req.body;
    
    if (!batch_id || !title || !content) {
      return res.status(400).json({ error: 'batch_id, title, and content are required' });
    }

    // Task 34C: Verify channel partner access to this batch
    if (req.user.role === 'channel_partner') {
      const partnerCheck = await pool.query(
        'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
        [req.user.id, batch_id]
      );
      if (partnerCheck.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied. This batch is not assigned to you.' });
      }
    }
    
    // Determine target students:
    // 1. target_user_id — single specific student (payment reminder use case)
    // 2. student_ids — explicit list
    // 3. fallback — all active students in batch (including demo students)
    let targetStudents;
    let isPrivate = false;
    if (target_user_id) {
      targetStudents = [target_user_id];
      isPrivate = true;
    } else if (student_ids && student_ids.length > 0) {
      targetStudents = student_ids;
      isPrivate = true;
    } else {
      const studentsResult = await pool.query(
        `SELECT student_id FROM batch_students WHERE batch_id = $1 AND status = 'active'`,
        [batch_id]
      );
      targetStudents = studentsResult.rows.map(r => r.student_id);
    }

    let announcementId = null;

    // Only create a global batch announcement if it's NOT private
    if (!isPrivate) {
      const result = await pool.query(
        `INSERT INTO batch_announcements (batch_id, created_by, title, content, priority)
        VALUES ($1, $2, $3, $4, true)
        RETURNING id`,
        [batch_id, req.user.id, title, content]
      );
      announcementId = result.rows[0].id;
    }
    
    // Check if notifications table exists
    const notifCheck = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'notifications' AND column_name = 'user_id'`
    );
    
    if (isPrivate && notifCheck.rows.length > 0 && targetStudents.length > 0) {
      for (const studentId of targetStudents) {
        try {
          await pool.query(
            `INSERT INTO notifications (user_id, type, title, message, reference_id, reference_type)
            VALUES ($1, 'admin_note', $2, $3, $4, 'announcement')
            ON CONFLICT DO NOTHING`,
            [studentId, title, content, announcementId]
          );
        } catch (notifErr) {
          console.error('Failed to create notification for student:', studentId, notifErr.message);
        }
      }
    }
    
    res.status(201).json({ 
      message: isPrivate ? 'Private notification sent successfully' : 'Admin note sent successfully',
      notified_students: targetStudents.length
    });
  } catch (error) {
    console.error('Create admin note error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
