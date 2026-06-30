const pool = require('../config/database');
const bcrypt = require('bcryptjs');

// Convert naive IST datetime string to UTC for DB storage
// Frontend datetime-local inputs send "2026-05-10T10:00" (no timezone = IST)
function toUTCFromIST(dateStr) {
  if (!dateStr) return dateStr;
  const s = String(dateStr).trim();
  if (s.endsWith('Z') || s.includes('+') || (s.includes('-') && s.lastIndexOf('-') > 7)) {
    return new Date(s).toISOString();
  }
  const d = new Date(s);
  if (isNaN(d.getTime())) return dateStr;
  return new Date(d.getTime() - (5.5 * 60 * 60 * 1000)).toISOString();
}

// Create demo request (public endpoint)
exports.createDemoRequest = async (req, res) => {
  try {
    const {
      fullName,
      email,
      phone,
      language,
      language_manual,
      batch_id,        // optional — when provided, language is derived from the batch
      current_level,
      preferred_timing,
      message
    } = req.body;

    // Validate required fields
    if (!fullName || !email || !phone) {
      return res.status(400).json({ error: 'Missing required fields: fullName, email, phone' });
    }

    // ── Source of truth for language ─────────────────────────────────────────
    // If batch_id is provided, fetch language from the batch (not from the request body).
    // This prevents any mismatch between what the UI shows and what gets stored.
    let finalLanguage = language_manual || language;
    let resolvedBatchId = batch_id ? parseInt(batch_id, 10) : null;

    if (resolvedBatchId) {
      const batchRes = await pool.query(
        `SELECT b.id, c.language, c.level
         FROM batches b
         JOIN courses c ON b.course_id = c.id
         WHERE b.id = $1`,
        [resolvedBatchId]
      );
      if (batchRes.rows.length === 0) {
        return res.status(400).json({ error: 'Batch not found' });
      }
      // Override whatever the frontend sent — batch is the source of truth
      finalLanguage = batchRes.rows[0].language;
    }

    finalLanguage = finalLanguage ? finalLanguage.trim().charAt(0).toUpperCase() + finalLanguage.trim().slice(1).toLowerCase() : null;

    if (!finalLanguage) {
      return res.status(400).json({ error: 'Please specify a language' });
    }
    
    // Check if email already has a pending or approved demo request FOR THE SAME LANGUAGE
    // Allow re-submission for a different language
    const existingRequest = await pool.query(
      'SELECT * FROM demo_requests WHERE email = $1 AND language = $2 AND status IN ($3, $4)',
      [email, finalLanguage, 'pending', 'approved']
    );
    
    if (existingRequest.rows.length > 0) {
      return res.status(400).json({ 
        error: `You already have a pending or active demo request for ${finalLanguage}. You can request a demo for a different language.`
      });
    }

    // Check for extra columns
    const colCheck = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'demo_requests' AND column_name IN ('current_level', 'preferred_timing', 'language_manual', 'batch_id')`
    );
    const extraCols = colCheck.rows.map(r => r.column_name);

    let result;
    if (extraCols.includes('current_level') && extraCols.includes('preferred_timing')) {
      if (extraCols.includes('batch_id') && resolvedBatchId) {
        result = await pool.query(
          `INSERT INTO demo_requests
          (full_name, email, phone, language, language_manual, batch_id, current_level, preferred_timing, message, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          RETURNING *`,
          [fullName, email, phone, finalLanguage, language_manual || null, resolvedBatchId, current_level || null, preferred_timing || null, message, 'pending']
        );
      } else {
        result = await pool.query(
          `INSERT INTO demo_requests
          (full_name, email, phone, language, language_manual, current_level, preferred_timing, message, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING *`,
          [fullName, email, phone, finalLanguage, language_manual || null, current_level || null, preferred_timing || null, message, 'pending']
        );
      }
    } else {
      result = await pool.query(
        `INSERT INTO demo_requests
        (full_name, email, phone, language, message, status)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *`,
        [fullName, email, phone, finalLanguage, message, 'pending']
      );
    }
    
    res.status(201).json({
      message: 'Demo request submitted successfully! We will contact you soon.',
      request: result.rows[0]
    });
  } catch (error) {
    console.error('Create demo request error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get all demo requests (Admin only)
exports.getAllDemoRequests = async (req, res) => {
  try {
    const { status } = req.query;
    const isChannelPartner = req.user.role === 'channel_partner';
    
    let query = `
      SELECT dr.*, 
             c.title as course_title,
             u.name as processed_by_name,
             du.email as demo_user_email,
             du.is_demo as is_demo_user,
             du.demo_expires_at,
             t.name as teacher_name,
             db.name as demo_batch_name,
             dr.feedback_rating,
             dr.feedback_ready_to_join,
             dr.feedback_need_different_teacher,
             dr.feedback_notes,
             dr.feedback_submitted_at,
             l.name as operational_language_name,
             cl.level as operational_level_name
      FROM demo_requests dr
      LEFT JOIN courses c ON dr.course_id = c.id
      LEFT JOIN users u ON dr.processed_by = u.id
      LEFT JOIN users du ON dr.demo_user_id = du.id
      LEFT JOIN users t ON dr.teacher_id = t.id
      LEFT JOIN batches db ON dr.demo_batch_id = db.id
      LEFT JOIN languages l ON dr.language_id = l.id
      LEFT JOIN course_levels cl ON dr.level_id = cl.id
      WHERE dr.deleted_at IS NULL
    `;
    
    const params = [];

    // Channel partners only see demo requests for batches assigned to them
    if (isChannelPartner) {
      params.push(req.user.id);
      query += ` AND EXISTS (
        SELECT 1 FROM channel_partner_batches cpb
        WHERE cpb.batch_id = dr.demo_batch_id AND cpb.partner_id = $${params.length}
      )`;
    }
    
    if (status) {
      params.push(status);
      query += ` AND dr.status = $${params.length}`;
    }
    
    query += ' ORDER BY dr.created_at DESC';
    
    const result = await pool.query(query, params);
    
    res.json({ requests: result.rows });
  } catch (error) {
    console.error('Get demo requests error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get scheduled demos (Admin only)
exports.getScheduledDemos = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT dr.*, 
              t.name as teacher_name,
              db.name as demo_batch_name,
              c.title as course_title
       FROM demo_requests dr
       LEFT JOIN users t ON dr.teacher_id = t.id
       LEFT JOIN batches db ON dr.demo_batch_id = db.id
       LEFT JOIN courses c ON dr.course_id = c.id
       WHERE dr.scheduled_at IS NOT NULL 
         AND dr.scheduled_at > NOW()
         AND dr.status = 'approved'
         AND dr.deleted_at IS NULL
       ORDER BY dr.scheduled_at ASC`
    );
    
    res.json({ scheduledDemos: result.rows });
  } catch (error) {
    console.error('Get scheduled demos error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Delete demo request (soft delete)
exports.deleteDemoRequest = async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      `UPDATE demo_requests 
       SET deleted_at = CURRENT_TIMESTAMP, 
           status = CASE WHEN status = 'pending' THEN 'cancelled' ELSE status END
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING *`,
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Demo request not found or already deleted' });
    }
    
    res.json({ message: 'Demo request deleted successfully', request: result.rows[0] });
  } catch (error) {
    console.error('Delete demo request error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Reschedule demo
exports.rescheduleDemo = async (req, res) => {
  try {
    const { id } = req.params;
    const { scheduled_at, teacher_id, notes } = req.body;
    
    if (!scheduled_at) {
      return res.status(400).json({ error: 'scheduled_at is required' });
    }

    // Convert IST naive string to UTC before validation and storage
    const scheduledUTC = toUTCFromIST(scheduled_at);

    // Reject past scheduling — allow up to 6 hours in the past for demos to account for recovery/same-day fixes
    const scheduledDate = new Date(scheduledUTC);
    const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000);
    if (scheduledDate < sixHoursAgo) {
      return res.status(400).json({ error: 'Demo cannot be scheduled more than 6 hours in the past. Please select a valid date and time.' });
    }
    
    // Get current request
    const currentRequest = await pool.query(
      'SELECT * FROM demo_requests WHERE id = $1',
      [id]
    );
    
    if (currentRequest.rows.length === 0) {
      return res.status(404).json({ error: 'Demo request not found' });
    }
    
    const current = currentRequest.rows[0];
    
    // Update with new schedule (store UTC)
    const result = await pool.query(
      `UPDATE demo_requests 
       SET scheduled_at = $1, 
           teacher_id = COALESCE($2, teacher_id),
           rescheduled_from = CASE WHEN rescheduled_from IS NULL THEN id ELSE rescheduled_from END,
           reschedule_count = reschedule_count + 1,
           notes = COALESCE($3, notes)
       WHERE id = $4
       RETURNING *`,
      [scheduledUTC, teacher_id, notes, id]
    );
    
    // Notify teacher if assigned
    if (teacher_id) {
      await pool.query(
        `INSERT INTO notifications (user_id, title, message, type, reference_id, reference_type)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          teacher_id,
          'Demo Rescheduled',
          `Demo for ${current.full_name} has been rescheduled to ${new Date(scheduledUTC).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
          'demo_rescheduled',
          id,
          'demo_request'
        ]
      );
    }
    
    res.json({ 
      message: 'Demo rescheduled successfully', 
      request: result.rows[0],
      reschedule_count: result.rows[0].reschedule_count
    });
  } catch (error) {
    console.error('Reschedule demo error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Approve demo request and create demo account (Admin only)
// teacherId is now MANDATORY — admin must assign a teacher at approval time.
exports.approveDemoRequest = async (req, res) => {
  const client = await pool.connect();
  
  try {
    const { id } = req.params;
    const { 
      password, 
      createNewBatch, 
      batchName, 
      teacherId, 
      startDate, 
      maxStudents,
      languageId, // Admin selected language
      levelId     // Admin selected level
    } = req.body;
    let batchId = req.body.batchId;

    if (!teacherId) {
      return res.status(400).json({ error: 'Teacher assignment is required when approving a demo request' });
    }
    
    await client.query('BEGIN');
    
    // Get demo request
    const requestResult = await client.query(
      'SELECT * FROM demo_requests WHERE id = $1',
      [id]
    );
    
    if (requestResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Demo request not found' });
    }
    
    const request = requestResult.rows[0];
    
    // Use admin-selected language/level if provided, else fallback to request's original values
    const finalLanguageId = languageId ? parseInt(languageId, 10) : request.language_id;
    const finalLevelId = levelId ? parseInt(levelId, 10) : request.level_id;

    if (request.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Request already processed' });
    }
    
    // Check if user with email already exists (case-insensitive)
    const existingUser = await client.query(
      'SELECT * FROM users WHERE LOWER(email) = LOWER($1)',
      [request.email]
    );
    
    let demoUser;
    let isNewUser = false;
    
    let batch;
    let courseId;
    let batchLevel;
    
    if (createNewBatch && batchName) {
      // Create a new demo batch
      // Find course by language_id and level_id (Operational Logic)
      let courseResult;
      if (finalLanguageId && finalLevelId) {
        courseResult = await client.query(
          `SELECT id, level FROM courses 
           WHERE language_id = $1 AND level_id = $2 AND is_published = true 
           ORDER BY created_at DESC LIMIT 1`,
          [finalLanguageId, finalLevelId]
        );
      } else {
        // Fallback to language string if IDs not available
        courseResult = await client.query(
          `SELECT id, level FROM courses 
           WHERE language = $1 AND is_published = true 
           ORDER BY created_at DESC LIMIT 1`,
          [request.language]
        );
      }
      
      if (courseResult.rows.length === 0) {
        // Create a temporary course for this demo if none exists
        // Get language name for title
        let languageName = request.language;
        if (finalLanguageId) {
          const lRes = await client.query('SELECT name FROM languages WHERE id = $1', [finalLanguageId]);
          if (lRes.rows[0]) languageName = lRes.rows[0].name;
        }

        const newCourse = await client.query(
          `INSERT INTO courses 
          (title, description, instructor_id, level, duration, thumbnail, language, language_id, level_id, price, is_published)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          RETURNING *`,
          [
            `${languageName} Demo Course`,
            `Demo course for ${languageName} language`,
            teacherId,
            'Beginner', // Default level string
            '2 weeks',
            '🇮🇳',
            languageName,
            finalLanguageId,
            finalLevelId,
            0,
            true
          ]
        );
        courseId = newCourse.rows[0].id;
        batchLevel = newCourse.rows[0].level;
      } else {
        courseId = courseResult.rows[0].id;
        batchLevel = courseResult.rows[0].level;
      }
      
      // Enforce fixed 48-hour duration for demo batches from the start date
      const demoStartDate = startDate ? new Date(startDate) : new Date();
      const demoEndDate = new Date(demoStartDate.getTime() + 48 * 60 * 60 * 1000);

      // Create demo batch
      const batchResult = await client.query(
        `INSERT INTO batches 
        (course_id, name, description, start_date, end_date, max_students, room_code, is_demo_batch)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *`,
        [
          courseId,
          batchName || `${request.language} Demo Batch`,
          `Demo batch for ${request.full_name}`,
          demoStartDate,
          demoEndDate,
          maxStudents || 10,
          `demo_${Date.now()}`,
          true
        ]
      );
      
      batch = batchResult.rows[0];
      batchId = batch.id;
    } else {
      if (!batchId) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Batch ID is required when not creating new batch' });
      }
      
      const batchResult = await client.query(
        `SELECT b.*, c.id as course_id, c.level, c.title as course_title
         FROM batches b
         JOIN courses c ON b.course_id = c.id
         WHERE b.id = $1`,
        [batchId]
      );
      
      if (batchResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Batch not found' });
      }
      
      batch = batchResult.rows[0];
      courseId = batch.course_id;
      batchLevel = batch.level;
    }

    // Always assign teacher to the batch (idempotent)
    await client.query(
      `INSERT INTO batch_teachers (batch_id, teacher_id, assigned_by, assigned_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (batch_id, teacher_id) DO NOTHING`,
      [batchId, teacherId, req.user.id]
    );

    // Notify teacher about demo batch assignment
    await client.query(
      `INSERT INTO notifications (user_id, title, message, type, reference_id, reference_type)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        teacherId,
        'Demo Student Assigned',
        `${request.full_name} has been assigned to you for a demo in batch "${batch.name}"`,
        'demo_batch_assigned',
        batchId,
        'batch'
      ]
    );
    
    // Create demo user account if it doesn't exist
    if (existingUser.rows.length > 0) {
      demoUser = existingUser.rows[0];
    } else {
      isNewUser = true;
      const plainPassword = password || 'demo123';
      const hashedPassword = await bcrypt.hash(plainPassword, 10);
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours from now
      
      const userResult = await client.query(
        `INSERT INTO users 
        (name, email, password, role, is_demo, demo_expires_at, demo_batch_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id, name, email, role, is_demo, demo_expires_at`,
        [request.full_name, request.email.trim().toLowerCase(), hashedPassword, 'student', true, expiresAt, batchId]
      );
      
      demoUser = { ...userResult.rows[0], password: plainPassword };
    }
    
    // Enroll demo user in the batch
    await client.query(
      `INSERT INTO batch_students (batch_id, student_id, enrolled_by, status)
       VALUES ($1, $2, $3, 'active')
       ON CONFLICT (batch_id, student_id) DO NOTHING`,
      [batchId, demoUser.id, req.user.id]
    );

    // Check if the batch is already scheduled (has a live class)
    // If so, we move the student directly to 'scheduled' status
    const liveClassCheck = await client.query(
      `SELECT scheduled_at FROM live_classes 
       WHERE batch_id = $1 AND status IN ('scheduled', 'live') 
       ORDER BY scheduled_at ASC LIMIT 1`,
      [batchId]
    );

    let targetStatus = 'approved';
    let scheduledAt = null;

    if (liveClassCheck.rows.length > 0) {
      targetStatus = 'scheduled';
      scheduledAt = liveClassCheck.rows[0].scheduled_at;
      console.log(`⏩ Skipping approval step for request ${id} as batch ${batchId} is already scheduled at ${scheduledAt}`);

      // Notify teacher about the skip to scheduled status
      await client.query(
        `INSERT INTO notifications (user_id, title, message, type, reference_id, reference_type)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          teacherId,
          'Demo Auto-Scheduled',
          `Demo for ${request.full_name} has been auto-scheduled for the next live class in batch "${batch.name}"`,
          'demo_scheduled',
          id,
          'demo_request'
        ]
      );
    }
    
    // Update demo request — store teacher_id and demo_batch_id at approval time
    await client.query(
      `UPDATE demo_requests 
       SET status = $1, demo_user_id = $2, batch_id = $3, demo_batch_id = $3,
           course_id = $4, batch_level = $5, teacher_id = $6,
           language_id = $12, level_id = $13,
           scheduled_at = COALESCE($11, scheduled_at),
           demo_password = $14,
           processed_at = NOW(), processed_by = $7,
           converted_to_user = $8, converted_at = $9
       WHERE id = $10`,
      [
        targetStatus, 
        demoUser.id, 
        batchId, 
        courseId, 
        batchLevel, 
        teacherId, 
        req.user.id, 
        false, 
        null, 
        id, 
        scheduledAt, 
        finalLanguageId, 
        finalLevelId, 
        password || 'demo123'
      ]
    );
    
    await client.query('COMMIT');
    
    res.json({
      message: 'Demo account created successfully',
      demoUser: {
        id: demoUser.id,
        email: demoUser.email,
        expiresAt: demoUser.demo_expires_at,
        password: isNewUser ? demoUser.password : null,
        batch: batch.name,
        course: courseId ? 'Demo Course' : batch.course_title,
        level: batchLevel,
        batchId: batchId,
        teacherId: teacherId,
      },
      batchCreated: !!createNewBatch
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Approve demo request error:', error);
    res.status(500).json({ error: 'Server error: ' + error.message });
  } finally {
    client.release();
  }
};

// Reject demo request (Admin only)
// Performs a safe cascade cleanup:
//   1. Mark demo_request as rejected
//   2. Remove demo student from batch_students (status → 'dropped')
//   3. Deactivate demo user account (is_active = false, clear demo_batch_id)
//   4. Cancel any future scheduled/live classes for the demo batch
//   5. If demo batch now has 0 active students → deactivate the batch
//   6. Notify the assigned teacher
// Nothing is hard-deleted — all records are preserved for audit.
exports.rejectDemoRequest = async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;

    await client.query('BEGIN');

    // Fetch the demo request — must not already be rejected/cancelled
    const reqResult = await client.query(
      `SELECT * FROM demo_requests
       WHERE id = $1 AND status NOT IN ('rejected', 'cancelled') AND deleted_at IS NULL`,
      [id]
    );

    if (reqResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Demo request not found or already processed' });
    }

    const demoReq = reqResult.rows[0];
    const demoBatchId  = demoReq.demo_batch_id;
    const demoUserId   = demoReq.demo_user_id;
    const teacherId    = demoReq.teacher_id;

    // ── 1. Mark demo request as rejected ────────────────────────────────────
    await client.query(
      `UPDATE demo_requests
       SET status = 'rejected', processed_at = NOW(), processed_by = $1
       WHERE id = $2`,
      [req.user.id, id]
    );

    // ── 2. Remove demo student from batch (soft — status = 'dropped') ───────
    if (demoUserId && demoBatchId) {
      await client.query(
        `UPDATE batch_students
         SET status = 'dropped', updated_at = NOW()
         WHERE student_id = $1 AND batch_id = $2 AND status = 'active'`,
        [demoUserId, demoBatchId]
      );
    }

    // ── 3. Deactivate demo user account ─────────────────────────────────────
    if (demoUserId) {
      await client.query(
        `UPDATE users
         SET is_active = false,
             demo_batch_id = NULL,
             updated_at = NOW()
         WHERE id = $1 AND is_demo = true`,
        [demoUserId]
      );
    }

    // ── 4. Cancel future scheduled/live classes for this demo batch ──────────
    if (demoBatchId) {
      await client.query(
        `UPDATE live_classes
         SET status = 'cancelled'
         WHERE batch_id = $1
           AND status IN ('scheduled', 'live')
           AND scheduled_at > NOW()`,
        [demoBatchId]
      );

      // ── 5. Deactivate demo batch if it now has no active students ──────────
      const activeStudentsRes = await client.query(
        `SELECT COUNT(*) as cnt
         FROM batch_students
         WHERE batch_id = $1 AND status = 'active'`,
        [demoBatchId]
      );

      if (parseInt(activeStudentsRes.rows[0].cnt) === 0) {
        await client.query(
          `UPDATE batches
           SET is_active = false, updated_at = NOW()
           WHERE id = $1 AND is_demo_batch = true`,
          [demoBatchId]
        );
      }
    }

    // ── 6. Notify assigned teacher ───────────────────────────────────────────
    if (teacherId) {
      await client.query(
        `INSERT INTO notifications (user_id, title, message, type, reference_id, reference_type)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          teacherId,
          'Demo Request Rejected',
          `The demo request for ${demoReq.full_name} (${demoReq.language}) has been rejected. The demo batch has been deactivated.`,
          'demo_rejected',
          id,
          'demo_request',
        ]
      );
    }

    await client.query('COMMIT');

    // Invalidate batch cache so teacher/admin dashboards reflect the change immediately
    const cache = require('../utils/cache');
    cache.invalidate('batches:');

    res.json({
      message: 'Demo request rejected and cleanup completed',
      request: { ...demoReq, status: 'rejected' },
      cleanup: {
        student_dropped: !!(demoUserId && demoBatchId),
        user_deactivated: !!demoUserId,
        batch_deactivated: !!demoBatchId,
        teacher_notified: !!teacherId,
      },
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Reject demo request error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

// Delete expired demo accounts (called periodically)
exports.cleanupExpiredDemoAccounts = async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM users 
       WHERE is_demo = true 
         AND demo_expires_at IS NOT NULL 
         AND demo_expires_at < NOW()
       RETURNING id, email`
    );
    
    console.log(`Deleted ${result.rows.length} expired demo accounts`);
    
    res.json({
      message: `Cleaned up ${result.rows.length} expired demo accounts`,
      deletedAccounts: result.rows
    });
  } catch (error) {
    console.error('Cleanup expired demo accounts error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get demo user dashboard data
exports.getDemoDashboard = async (req, res) => {
  try {
    const userId = req.user.id;
    
    // Verify user is a demo user and still active
    const userResult = await pool.query(
      'SELECT * FROM users WHERE id = $1 AND is_demo = true AND is_active = true',
      [userId]
    );

    if (userResult.rows.length === 0) {
      return res.status(403).json({ error: 'Demo account is no longer active' });
    }
    
    const user = userResult.rows[0];
    
    // Check if demo_batch_id exists
    if (!user.demo_batch_id) {
      return res.json({
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          expiresAt: user.demo_expires_at,
          hoursRemaining: 0,
          minutesRemaining: 0
        },
        batch: null,
        liveClasses: [],
        message: 'Demo account - No batch assigned yet'
      });
    }
    
    // Get demo batch and course details
    const batchResult = await pool.query(
      `SELECT b.*, c.title as course_title, c.description, u.name as instructor_name
       FROM batches b
       JOIN courses c ON b.course_id = c.id
       LEFT JOIN batch_teachers bt ON b.id = bt.batch_id
       LEFT JOIN users u ON bt.teacher_id = u.id
       WHERE b.id = $1
       LIMIT 1`,
      [user.demo_batch_id]
    );
    
    // Get live classes for the demo batch
    const classesResult = await pool.query(
      `SELECT * FROM live_classes 
       WHERE batch_id = $1 
         AND status IN ('scheduled', 'live')
         AND (scheduled_at + (duration * INTERVAL '1 minute')) >= NOW() - INTERVAL '5 minutes'
       ORDER BY scheduled_at ASC
       LIMIT 10`,
      [user.demo_batch_id]
    );

    // Get announcements for the demo batch
    const announcementsResult = await pool.query(
      `SELECT ba.id, ba.title, ba.content, ba.created_at,
              COALESCE(ba.priority, false) as priority,
              b.name as batch_name,
              u.name as author_name, u.role as author_role
      FROM batch_announcements ba
      JOIN batches b ON ba.batch_id = b.id
      JOIN users u ON ba.created_by = u.id
      WHERE ba.batch_id = $1
        AND COALESCE(ba.is_deleted, false) = false
      ORDER BY ba.created_at DESC
      LIMIT 10`,
      [user.demo_batch_id]
    );

    // Get chat stats for the demo batch
    let chatStats = { totalMessages: 0, lastMessageAt: null };
    try {
      const chatStorage = require('../utils/chatStorage');
      chatStats = chatStorage.getStats(user.demo_batch_id);
    } catch (_) {}
    
    // Calculate time remaining
    const now = new Date();
    const expiresAt = new Date(user.demo_expires_at);
    const hoursRemaining = Math.max(0, Math.floor((expiresAt - now) / (1000 * 60 * 60)));
    const minutesRemaining = Math.max(0, Math.floor(((expiresAt - now) % (1000 * 60 * 60)) / (1000 * 60)));
    
    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        expiresAt: user.demo_expires_at,
        hoursRemaining,
        minutesRemaining
      },
      batch: batchResult.rows[0] || null,
      liveClasses: classesResult.rows,
      announcements: announcementsResult.rows,
      chatStats,
      message: 'Demo account - Explore your course and join live classes'
    });
  } catch (error) {
    console.error('Get demo dashboard error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get available teachers for demo batches
exports.getAvailableTeachers = async (req, res) => {
  try {
    const { language, level, language_id, level_id } = req.query;
    
    let query = `
      SELECT u.id, u.name, u.email, u.avatar, u.bio,
      COUNT(DISTINCT bt.batch_id) as batch_count,
      COUNT(DISTINCT CASE WHEN b.is_demo_batch = true THEN bt.batch_id END) as demo_batch_count
      FROM users u
      LEFT JOIN batch_teachers bt ON u.id = bt.teacher_id
      LEFT JOIN batches b ON bt.batch_id = b.id
      WHERE u.role = 'teacher' AND u.is_suspended = false
    `;
    
    const params = [];
    
    if (language_id) {
      // Use explicit language_id from teacher_languages table (Authoritative)
      query += ` AND EXISTS (
        SELECT 1 FROM teacher_languages tl
        WHERE tl.teacher_id = u.id 
          AND tl.language_id = $${params.length + 1}
      )`;
      params.push(language_id);
    } else if (language) {
      // Legacy / Fallback: Find teachers who teach courses in this language string
      query += ` AND EXISTS (
        SELECT 1 FROM batch_teachers bt2
        JOIN batches b2 ON bt2.batch_id = b2.id
        JOIN courses c2 ON b2.course_id = c2.id
        WHERE bt2.teacher_id = u.id AND LOWER(TRIM(c2.language)) = LOWER(TRIM($${params.length + 1}))
      )`;
      params.push(language);
    }
    
    if (!language_id && level) {
      // Legacy / Fallback: Find teachers who teach courses at this level string
      query += ` AND EXISTS (
        SELECT 1 FROM batch_teachers bt2
        JOIN batches b2 ON bt2.batch_id = b2.id
        JOIN courses c2 ON b2.course_id = c2.id
        WHERE bt2.teacher_id = u.id AND c2.level = $${params.length + 1}
      )`;
      params.push(level);
    }
    
    query += ' GROUP BY u.id, u.name, u.email, u.avatar, u.bio ORDER BY u.name';
    
    const result = await pool.query(query, params);
    
    res.json({ teachers: result.rows });
  } catch (error) {
    console.error('Get available teachers error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get demo batches for teacher
exports.getTeacherDemoBatches = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT b.*, c.title as course_title, c.language, c.level,
      COUNT(DISTINCT bs.student_id) as student_count,
      COUNT(DISTINCT dr.id) as demo_request_count,
      json_agg(DISTINCT jsonb_build_object(
        'id', dr.id,
        'full_name', dr.full_name,
        'email', dr.email,
        'phone', dr.phone,
        'language', dr.language,
        'current_level', dr.current_level,
        'preferred_timing', dr.preferred_timing,
        'message', dr.message,
        'notes', dr.notes,
        'scheduled_at', dr.scheduled_at,
        'status', dr.status
      )) FILTER (WHERE dr.id IS NOT NULL) as demo_students
      FROM batches b
      JOIN courses c ON b.course_id = c.id
      JOIN batch_teachers bt ON b.id = bt.batch_id AND bt.teacher_id = $1
      LEFT JOIN batch_students bs ON b.id = bs.batch_id AND bs.status = 'active'
      LEFT JOIN demo_requests dr ON (
        -- Match by demo_batch_id (direct link)
        (b.id = dr.demo_batch_id AND dr.deleted_at IS NULL)
        OR
        -- Match by demo_user_id via batch_students (when demo_batch_id not set)
        (dr.demo_user_id IN (
          SELECT student_id FROM batch_students WHERE batch_id = b.id AND status = 'active'
        ) AND dr.deleted_at IS NULL)
      )
      WHERE b.is_demo_batch = true
        AND b.is_active = true
      GROUP BY b.id, c.title, c.language, c.level
      ORDER BY b.created_at DESC`,
      [req.user.id]
    );
    
    res.json({ demoBatches: result.rows });
  } catch (error) {
    console.error('Get teacher demo batches error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Schedule demo — flexible version that can override teacher/batch or create a new batch.
// Accepts:
//   scheduled_at  (required) — naive IST datetime string
//   notes         (optional)
//   teacher_id    (optional) — override the stored teacher
//   batch_id      (optional) — override the stored batch
//   create_new_batch (optional) — if true, create a new demo batch inline
//   batch_name    (optional) — name for the new batch (used when create_new_batch=true)
//   start_date    (optional) — start date for new batch
//   end_date      (optional) — end date for new batch
exports.scheduleDemoWithBatch = async (req, res) => {
  const client = await pool.connect();

  try {
    const { id } = req.params;
    const {
      scheduled_at,
      notes,
      teacher_id: overrideTeacherId,
      batch_id: overrideBatchId,
      create_new_batch,
      batch_name,
      start_date,
      languageId, // Admin selected language
      levelId,    // Admin selected level
      password    // Custom password from admin
    } = req.body;

    if (!scheduled_at) {
      return res.status(400).json({ error: 'scheduled_at is required' });
    }

    // Reject past scheduling — allow up to 1 minute in the past to account for latency
    const scheduledDate = new Date(scheduled_at);
    if (scheduledDate < new Date(Date.now() - 1 * 60 * 1000)) {
      return res.status(400).json({ error: 'Demo cannot be scheduled in the past. Please select a future date and time.' });
    }

    await client.query('BEGIN');

    // Get demo request — must be approved, scheduled, or demo_taken
    const requestResult = await client.query(
      'SELECT * FROM demo_requests WHERE id = $1 AND status IN ($2, $3, $4)',
      [id, 'approved', 'scheduled', 'demo_taken']
    );

    if (requestResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Demo request not found or not in an approved/scheduled/demo_taken state' });
    }

    const request = requestResult.rows[0];

    // Use admin-selected language/level if provided, else fallback to request's original values
    const finalLanguageId = languageId ? parseInt(languageId, 10) : request.language_id;
    const finalLevelId = levelId ? parseInt(levelId, 10) : request.level_id;

    // Resolve teacher — use override if provided, else fall back to stored value
    let teacherId = overrideTeacherId ? parseInt(overrideTeacherId, 10) : request.teacher_id;
    if (!teacherId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'A teacher is required. Please select a teacher.' });
    }

    // Resolve batch — create new, use override, or fall back to stored value
    let batchId = overrideBatchId ? parseInt(overrideBatchId, 10) : request.demo_batch_id;

    if (create_new_batch) {
      // Create a new demo batch inline
      let courseResult;
      if (finalLanguageId && finalLevelId) {
        courseResult = await client.query(
          `SELECT id FROM courses WHERE language_id = $1 AND level_id = $2 AND is_published = true ORDER BY created_at DESC LIMIT 1`,
          [finalLanguageId, finalLevelId]
        );
      } else {
        courseResult = await client.query(
          `SELECT id FROM courses WHERE language = $1 AND is_published = true ORDER BY created_at DESC LIMIT 1`,
          [request.language]
        );
      }

      let courseId;
      if (courseResult.rows.length > 0) {
        courseId = courseResult.rows[0].id;
      } else {
        // Get language name for title
        let languageName = request.language;
        if (finalLanguageId) {
          const lRes = await client.query('SELECT name FROM languages WHERE id = $1', [finalLanguageId]);
          if (lRes.rows[0]) languageName = lRes.rows[0].name;
        }

        const newCourse = await client.query(
          `INSERT INTO courses (title, language, language_id, level_id, level, price, is_published)
           VALUES ($1, $2, $3, $4, $5, 0, true) RETURNING id`,
          [`${languageName} Demo Course`, languageName, finalLanguageId, finalLevelId, request.current_level || 'Beginner']
        );
        courseId = newCourse.rows[0].id;
      }

      const today = new Date();
      const autoName = batch_name || `Demo - ${request.language} - ${today.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`;

      // Enforce fixed 48-hour duration for demo batches from the start date
      const schedBatchStart = start_date ? new Date(start_date) : today;
      const schedBatchEnd = new Date(schedBatchStart.getTime() + 48 * 60 * 60 * 1000);

      const newBatch = await client.query(
        `INSERT INTO batches (course_id, name, description, start_date, end_date, max_students, room_code, is_demo_batch)
         VALUES ($1, $2, $3, $4, $5, 10, $6, true) RETURNING id, name`,
        [
          courseId,
          autoName,
          `On-the-fly demo batch for ${request.full_name}`,
          schedBatchStart.toISOString().split('T')[0],
          schedBatchEnd.toISOString().split('T')[0],
          `DEMO-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`
        ]
      );
      batchId = newBatch.rows[0].id;
      console.log(`✅ Created new demo batch "${newBatch.rows[0].name}" (id=${batchId}) for request ${id}`);
    } else if (overrideBatchId) {
      batchId = parseInt(overrideBatchId, 10);
    }

    if (!batchId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'A batch is required. Please select or create a demo batch.' });
    }

    // Validate scheduled_at against batch's start and end dates
    const batchRes = await client.query('SELECT start_date, end_date FROM batches WHERE id = $1', [batchId]);
    if (batchRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Batch not found.' });
    }

    const { end_date: bEndDate } = batchRes.rows[0];
    const scheduledUTC = toUTCFromIST(scheduled_at);
    const scheduledDateObj = new Date(scheduledUTC);

    if (bEndDate) {
      const bEndDateObj = new Date(bEndDate);
      bEndDateObj.setUTCHours(18, 29, 59, 999); // 23:59:59 IST
      if (scheduledDateObj > bEndDateObj) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Cannot schedule meeting after the batch expires.' });
      }
    }

    // Ensure teacher is assigned to the batch (idempotent)
    await client.query(
      `INSERT INTO batch_teachers (batch_id, teacher_id, assigned_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (batch_id, teacher_id) DO NOTHING`,
      [batchId, teacherId, req.user.id]
    );

    // Update demo request — persist any teacher/batch changes + new schedule
    // scheduledUTC is already calculated above

    const updateResult = await client.query(
      `UPDATE demo_requests
       SET scheduled_at = $1,
           status = 'scheduled',
           teacher_id = $2,
           demo_batch_id = $3,
           batch_id = $3,
           language_id = $6,
           level_id = $7,
           demo_password = COALESCE($8, demo_password),
           reschedule_count = CASE WHEN status IN ('scheduled', 'demo_taken') THEN reschedule_count + 1 ELSE reschedule_count END,
           notes = COALESCE($4, notes)
       WHERE id = $5
       RETURNING *`,
      [scheduledUTC, teacherId, batchId, notes || null, id, finalLanguageId, finalLevelId, password || null]
    );

    // If password provided, update the user account too
    if (password && request.demo_user_id) {
      const bcrypt = require('bcryptjs');
      const hashedPassword = await bcrypt.hash(password, 10);
      await client.query(
        'UPDATE users SET password = $1 WHERE id = $2',
        [hashedPassword, request.demo_user_id]
      );
    }

    // Check if a meeting already exists for this batch around the same time
    const existingMeeting = await client.query(
      `SELECT id FROM live_classes 
       WHERE batch_id = $1 
         AND scheduled_at = $2 
         AND status IN ('scheduled', 'live')`,
      [batchId, scheduledUTC]
    );

    let liveClassId;
    if (existingMeeting.rows.length > 0) {
      liveClassId = existingMeeting.rows[0].id;
      console.log(`🔗 Reusing existing live class ${liveClassId} for student ${request.full_name}`);
    } else {
      // Create the live class — use UTC timestamp
      const classResult = await client.query(
        `INSERT INTO live_classes
           (batch_id, title, description, instructor_id, scheduled_at, duration)
         VALUES ($1, $2, $3, $4, $5, 60)
         RETURNING id`,
        [
          batchId,
          `Demo Class — ${request.full_name}`,
          `Demo session for ${request.full_name} (${request.language}${request.current_level ? ' ' + request.current_level : ''})`,
          teacherId,
          scheduledUTC,
        ]
      );

      liveClassId = classResult.rows[0].id;
      await client.query(
        'UPDATE live_classes SET mediasoup_room_id = $1 WHERE id = $2',
        [`class-${liveClassId}`, liveClassId]
      );
    }

    // Ensure demo student is enrolled in the (possibly new) batch
    if (request.demo_user_id) {
      await client.query(
        `INSERT INTO batch_students (batch_id, student_id, enrolled_by, status)
         VALUES ($1, $2, $3, 'active')
         ON CONFLICT (batch_id, student_id) DO NOTHING`,
        [batchId, request.demo_user_id, req.user.id]
      );
      await client.query(
        `UPDATE users SET demo_batch_id = $1 WHERE id = $2`,
        [batchId, request.demo_user_id]
      );
    }

    // NEW: Update ALL students in this batch who are 'approved' to 'scheduled'
    // This ensures Student B (who was already in the batch) also moves to 'scheduled' 
    // when Student A's meeting is created.
    await client.query(
      `UPDATE demo_requests
       SET status = 'scheduled',
           scheduled_at = $1,
           teacher_id = $2,
           demo_batch_id = $3,
           batch_id = $3
       WHERE demo_batch_id = $3 
         AND status = 'approved' 
         AND deleted_at IS NULL`,
      [scheduledUTC, teacherId, batchId]
    );

    // Notify teacher
    await client.query(
      `INSERT INTO notifications (user_id, title, message, type, reference_id, reference_type)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        teacherId,
        'Demo Class Scheduled',
        `Demo class for ${request.full_name} is scheduled for ${new Date(scheduled_at).toLocaleString()}`,
        'demo_scheduled',
        id,
        'demo_request',
      ]
    );

    await client.query('COMMIT');

    res.json({
      message: 'Demo scheduled and live class created successfully',
      request: updateResult.rows[0],
      batch_id: batchId,
      live_class_id: liveClassId,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Schedule demo with batch error:', error);
    res.status(500).json({ error: 'Server error: ' + error.message });
  } finally {
    client.release();
  }
};

// ─── Mark Demo as Taken (Admin only) ─────────────────────────────────────────
exports.markDemoTaken = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE demo_requests
       SET status = 'demo_taken',
           demo_taken_date = NOW(),
           processed_at = COALESCE(processed_at, NOW()),
           processed_by = COALESCE(processed_by, $2)
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING *`,
      [id, req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Demo request not found' });
    }
    res.json({ message: 'Demo marked as taken', request: result.rows[0] });
  } catch (error) {
    console.error('Mark demo taken error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ─── Update Notes (Admin only) ────────────────────────────────────────────────
exports.updateNotes = async (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;
    const result = await pool.query(
      `UPDATE demo_requests SET notes = $1 WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [notes, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Demo request not found' });
    }
    // Notify assigned teacher about updated notes
    const req_data = result.rows[0];
    if (req_data.teacher_id) {
      await pool.query(
        `INSERT INTO notifications (user_id, title, message, type, reference_id, reference_type)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          req_data.teacher_id,
          'Demo Notes Updated',
          `Internal notes for ${req_data.full_name}'s demo have been updated.`,
          'demo_notes_updated',
          id,
          'demo_request'
        ]
      );
    }
    res.json({ message: 'Notes updated', request: result.rows[0] });
  } catch (error) {
    console.error('Update notes error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ─── Cleanup rejected + demo_taken requests ───────────────────────────────────
exports.cleanupOldRequests = async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE demo_requests
       SET deleted_at = NOW()
       WHERE status IN ('rejected', 'demo_taken', 'cancelled')
         AND deleted_at IS NULL
         AND created_at < NOW() - INTERVAL '30 days'
       RETURNING id, status, full_name`,
      []
    );
    res.json({
      message: `Cleaned up ${result.rows.length} old demo requests (rejected/demo_taken older than 30 days)`,
      cleaned: result.rows.length,
    });
  } catch (error) {
    console.error('Cleanup old requests error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ─── Convert demo user to real user (Add to User) ────────────────────────────
// Already exists as /admin/users/:id/convert-to-student — just mark converted_to_user
exports.markConvertedToUser = async (req, res) => {
  try {
    const { id } = req.params; // demo_request id
    const result = await pool.query(
      `UPDATE demo_requests
       SET converted_to_user = true, converted_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING *`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Demo request not found' });
    }
    res.json({ message: 'Marked as converted to user', request: result.rows[0] });
  } catch (error) {
    console.error('Mark converted error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
