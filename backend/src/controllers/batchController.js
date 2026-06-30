const cache = require('../utils/cache');
const pool = require('../config/database');
const platformSync = require('../services/platformSyncService');
const { syncStudentFinancials } = require('../services/financialSyncService');
const { maskEmail } = require('../utils/privacy');

// ============================================
// BATCH CRUD OPERATIONS
// ============================================

// Get all batches with filters
exports.getAllBatches = async (req, res) => {
  try {
    const { language, level, course_id, is_active, search } = req.query;

    // Cache unfiltered list — invalidated on any batch mutation
    // MUST include role/id in cache key for restricted roles (channel_partner)
    const isUnfiltered = !language && !level && !course_id && !search && is_active === undefined;
    const cacheKey = req.user.role === 'channel_partner' 
      ? `batches:partner:${req.user.id}` 
      : 'batches:all';
    
    if (isUnfiltered) {
      const hit = cache.get(cacheKey);
      if (hit) return res.json(hit);
    }
    
    let query = `
      SELECT
        b.id,
        b.name,
        b.start_date,
        b.end_date,
        b.max_students,
        b.is_active,
        b.is_demo_batch,
        b.room_code,
        b.chat_room_code,
        b.created_at,
        c.id as course_id,
        c.title as course_title,
        c.language,
        c.language_id,
        c.level,
        c.level_id,
        c.price,
        (SELECT COUNT(*) FROM batch_students WHERE batch_id = b.id AND status = 'active') as student_count,
        (SELECT COUNT(*) FROM batch_teachers WHERE batch_id = b.id) as teacher_count,
        (SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'email', u.email))
         FROM batch_teachers bt
         JOIN users u ON bt.teacher_id = u.id
         WHERE bt.batch_id = b.id) as teachers
      FROM batches b
      JOIN courses c ON b.course_id = c.id
      WHERE 1=1
    `;
    
    const params = [];
    
    if (language) {
      params.push(language);
      query += ` AND c.language = $${params.length}`;
    }
    
    if (level) {
      params.push(level);
      query += ` AND c.level = $${params.length}`;
    }
    
    if (course_id) {
      params.push(course_id);
      query += ` AND c.id = $${params.length}`;
    }
    
    if (is_active !== undefined) {
      params.push(is_active === 'true');
      query += ` AND b.is_active = $${params.length}`;
    }
    
    if (search) {
      params.push(`%${search}%`);
      query += ` AND (b.name ILIKE $${params.length} OR c.title ILIKE $${params.length})`;
    }

    // Channel Partner visibility: only see assigned batches
    if (req.user.role === 'channel_partner') {
      params.push(req.user.id);
      query += ` AND b.id IN (SELECT batch_id FROM channel_partner_batches WHERE partner_id = $${params.length})`;
    }
    
    query += ' ORDER BY b.start_date DESC, b.created_at DESC';
    
    const result = await pool.query(query, params);

    const hideEmails = req.user.role === 'sub_admin' || req.user.role === 'channel_partner';

    const batches = result.rows.map(b => ({
      ...b,
      teachers: (b.teachers || []).map(t => ({
        ...t,
        email: hideEmails ? maskEmail(t.email, req.user.role) : t.email
      }))
    }));

    const payload = { batches };
    if (isUnfiltered) cache.set(cacheKey, payload, 60); // 1-minute TTL
    res.json(payload);
  } catch (error) {
    console.error('Get batches error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get single batch details
exports.getBatch = async (req, res) => {
  try {
    const { id } = req.params;

    // Cache key must be user-specific because it contains 'my_status' and 'my_access_status'
    const cacheKey_single = `batches:single:${id}:user:${req.user.id}`;
    const hit_single = cache.get(cacheKey_single);
    if (hit_single) return res.json(hit_single);

    const result = await pool.query(`
      SELECT
        b.*,
        c.title as course_title,
        c.language,
        c.level,
        c.price,
        c.description as course_description,
        (SELECT COUNT(*) FROM batch_students WHERE batch_id = b.id AND status = 'active') as student_count,
        (SELECT COUNT(*) FROM batch_teachers WHERE batch_id = b.id) as teacher_count,
        (SELECT COUNT(*) FROM live_classes WHERE batch_id = b.id) as class_count,
        (SELECT COUNT(*) FROM assignments WHERE batch_id = b.id) as assignment_count,
        (SELECT status FROM batch_students WHERE batch_id = b.id AND student_id = $2) as my_status,
        (SELECT access_status FROM batch_students WHERE batch_id = b.id AND student_id = $2) as my_access_status
      FROM batches b
      JOIN courses c ON b.course_id = c.id
      WHERE b.id = $1
    `, [id, req.user.id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Batch not found' });
    }

    const batch = result.rows[0];

    // Channel Partner visibility: only see assigned batches
    if (req.user.role === 'channel_partner') {
      const assignmentRes = await pool.query(
        'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
        [req.user.id, id]
      );
      if (assignmentRes.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied. This batch is not assigned to you.' });
      }
    }
    
    const payload_single = { batch };
    cache.set(cacheKey_single, payload_single, 60);
    res.json(payload_single);
  } catch (error) {
    console.error('Get batch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Create new batch
exports.createBatch = async (req, res) => {
  const client = await pool.connect();
  try {
    const { 
      name, course_id, language_id, level_id, start_date, end_date, max_students,
      total_classes, price, is_demo_batch, teacher_id, description, payment_months,
      min_class_duration_minutes
    } = req.body;

    if (!name || !start_date) {
      return res.status(400).json({ error: 'Missing required fields: name, start_date' });
    }

    // For regular (non-demo) batches, total_classes is required and must be > 0
    if (!is_demo_batch) {
      const totalClassesValue = parseInt(total_classes) || 0;
      if (totalClassesValue <= 0) {
        return res.status(400).json({ 
          error: 'Total classes is required for regular batches. Please specify the number of classes.',
          field: 'total_classes'
        });
      }
    }

    // For regular batches, end_date is optional — defaults to 1 year from start_date
    // For demo batches, end_date is automatically set to 48h after start_date
    const effectiveEndDate = is_demo_batch 
      ? new Date(new Date(start_date).getTime() + 48 * 60 * 60 * 1000)
      : (end_date || (() => {
          const d = new Date(start_date);
          d.setFullYear(d.getFullYear() + 1);
          return d.toISOString().split('T')[0];
        })());

    await client.query('BEGIN');

    // Resolve course_id from language_id + level_id if not provided directly
    let resolvedCourseId = course_id;
    let resolvedLanguageId = language_id;
    let resolvedLevelId = level_id;

    if (!resolvedCourseId && language_id && level_id) {
      // Find or create a course for this language+level combination
      const cl = await client.query(
        `SELECT cl.*, l.name as language_name FROM course_levels cl
         JOIN languages l ON cl.language_id = l.id
         WHERE cl.id = $1 AND cl.language_id = $2`,
        [level_id, language_id]
      );
      if (cl.rows.length === 0) {
        throw new Error('Level not found for this language');
      }
      const levelData = cl.rows[0];

      // Find matching course (course uses Beginner/Intermediate/Advanced, not A1/A2)
      const levelMapping = {
        'A1': 'Beginner', 'A2': 'Beginner',
        'B1': 'Intermediate', 'B2': 'Intermediate',
        'C1': 'Advanced', 'C2': 'Advanced',
        'N5': 'Beginner', 'N4': 'Beginner', 'N3': 'Intermediate', 'N2': 'Advanced', 'N1': 'Advanced',
        'L1': 'Beginner', 'L2': 'Beginner', 'L3': 'Intermediate', 'L4': 'Advanced', 'L5': 'Advanced', 'L6': 'Advanced',
        'HSK1': 'Beginner', 'HSK2': 'Beginner', 'HSK3': 'Intermediate', 'HSK4': 'Intermediate', 'HSK5': 'Advanced', 'HSK6': 'Advanced'
      };
      const courseLevel = levelMapping[levelData.level] || levelData.level;

      const courseResult = await client.query(
        'SELECT id FROM courses WHERE language = $1 AND level = $2 LIMIT 1',
        [levelData.language_name, courseLevel]
      );
      if (courseResult.rows.length > 0) {
        resolvedCourseId = courseResult.rows[0].id;
      } else {
        // Create course on the fly
        const newCourse = await client.query(
          `INSERT INTO courses (title, language, level, price, duration, is_published)
           VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
          [`${levelData.language_name} ${courseLevel}`, levelData.language_name, courseLevel, levelData.price, levelData.duration]
        );
        resolvedCourseId = newCourse.rows[0].id;
      }
    }

    if (!resolvedCourseId) {
      throw new Error('Either course_id or language_id+level_id is required');
    }

    if (!is_demo_batch && new Date(start_date) >= new Date(effectiveEndDate)) {
      throw new Error('End date must be after start date');
    }

    const courseCheck = await client.query('SELECT id FROM courses WHERE id = $1', [resolvedCourseId]);
    if (courseCheck.rows.length === 0) {
      throw new Error('Course not found');
    }

    const roomCode = `ROOM-${Date.now()}-${Math.random().toString(36).substring(2, 10).toUpperCase()}`;
    const chatRoomCode = `CHAT-${Date.now()}-${Math.random().toString(36).substring(2, 10).toUpperCase()}`;

    const columnCheck = await client.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'batches' AND column_name IN ('room_code', 'chat_room_code', 'language_id', 'level_id', 'total_classes', 'price', 'is_demo_batch', 'description', 'payment_months')
    `);
    const cols = columnCheck.rows.map(r => r.column_name);
    const hasRoomCodes = cols.includes('room_code');
    const hasLangLevel = cols.includes('language_id');
    const hasPaymentFields = cols.includes('total_classes');

    let insertResult;
    if (hasRoomCodes && hasLangLevel && hasPaymentFields) {
      insertResult = await client.query(
        `INSERT INTO batches (name, course_id, language_id, level_id, start_date, end_date, max_students, is_active, room_code, chat_room_code, total_classes, price, is_demo_batch, description, payment_months, min_class_duration_minutes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *`,
        [name, resolvedCourseId, resolvedLanguageId || null, resolvedLevelId || null,
         start_date, effectiveEndDate, max_students || 30, roomCode, chatRoomCode,
         total_classes || 0, price || 0, is_demo_batch || false, description || null, payment_months || 0,
         min_class_duration_minutes || 0]
      );
    } else if (hasRoomCodes && hasLangLevel) {
      insertResult = await client.query(
        `INSERT INTO batches (name, course_id, language_id, level_id, start_date, end_date, max_students, is_active, room_code, chat_room_code)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, $9) RETURNING *`,
        [name, resolvedCourseId, resolvedLanguageId || null, resolvedLevelId || null,
         start_date, effectiveEndDate, max_students || 30, roomCode, chatRoomCode]
      );
    } else if (hasRoomCodes) {
      insertResult = await client.query(
        `INSERT INTO batches (name, course_id, start_date, end_date, max_students, is_active, room_code, chat_room_code)
         VALUES ($1, $2, $3, $4, $5, true, $6, $7) RETURNING *`,
        [name, resolvedCourseId, start_date, effectiveEndDate, max_students || 30, roomCode, chatRoomCode]
      );
    } else {
      insertResult = await client.query(
        `INSERT INTO batches (name, course_id, start_date, end_date, max_students, is_active)
         VALUES ($1, $2, $3, $4, $5, true) RETURNING *`,
        [name, resolvedCourseId, start_date, effectiveEndDate, max_students || 30]
      );
    }

    const newBatch = insertResult.rows[0];

    // If teacher_id provided, assign teacher immediately
    const teacherToAssign = teacher_id || req.body.teacher_id;
    if (teacherToAssign) {
      const teacherCheck = await client.query(
        'SELECT id FROM users WHERE id = $1 AND role = $2',
        [teacherToAssign, 'teacher']
      );
      if (teacherCheck.rows.length === 0) {
        throw new Error('Assigned teacher not found or invalid role');
      }
      await client.query(
        `INSERT INTO batch_teachers (batch_id, teacher_id, assigned_by)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [newBatch.id, teacherToAssign, req.user.id]
      );
    }

    await client.query('COMMIT');

    cache.invalidate('batches:'); // Invalidate list and any single-batch cache
    res.status(201).json({ message: 'Batch created successfully', batch: newBatch });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Create batch error:', error);
    if (error.code === '23505') {
      return res.status(400).json({ error: 'A batch with this name already exists for this course' });
    }
    res.status(500).json({ error: error.message || 'Server error' });
  } finally {
    client.release();
  }
};

// Update batch
exports.updateBatch = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, start_date, end_date, max_students, is_active } = req.body;
    
    // Validate dates if provided
    if (start_date && end_date && new Date(start_date) >= new Date(end_date)) {
      return res.status(400).json({ error: 'End date must be after start date' });
    }

    // For demo batches, enforce 48-hour max duration
    if (start_date || end_date) {
      const batchRes = await pool.query('SELECT is_demo_batch, start_date, end_date FROM batches WHERE id = $1', [id]);
      if (batchRes.rows.length > 0 && batchRes.rows[0].is_demo_batch) {
        const effectiveStart = start_date ? new Date(start_date) : new Date(batchRes.rows[0].start_date);
        const effectiveEnd = end_date ? new Date(end_date) : new Date(batchRes.rows[0].end_date);
        const diffHours = (effectiveEnd.getTime() - effectiveStart.getTime()) / (1000 * 60 * 60);
        if (diffHours > 48) {
          return res.status(400).json({
            error: 'Demo batches cannot exceed 48 hours in duration. Please select an end date within 48 hours of the start date.',
          });
        }
      }
    }
    
    const result = await pool.query(`
      UPDATE batches
      SET 
        name = COALESCE($1, name),
        start_date = COALESCE($2, start_date),
        end_date = COALESCE($3, end_date),
        max_students = COALESCE($4, max_students),
        is_active = COALESCE($5, is_active),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $6
      RETURNING *
    `, [name, start_date, end_date, max_students, is_active, id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Batch not found' });
    }

    // If batch is being deactivated, cancel all scheduled/live classes
    // and invalidate per-student caches so dashboards update immediately
    if (is_active === false || is_active === 'false') {
      const cancelResult = await pool.query(
        `UPDATE live_classes
         SET status = 'cancelled'
         WHERE batch_id = $1
           AND status IN ('scheduled', 'live')
         RETURNING id`,
        [id]
      );
      if (cancelResult.rows.length > 0) {
        console.log(`🚫 Batch ${id} deactivated — cancelled ${cancelResult.rows.length} scheduled/live class(es)`);
        
        // Terminate active socket sessions for these classes
        const { getIo } = require('../utils/socketInstance');
        const io = getIo();
        if (io) {
          for (const cls of cancelResult.rows) {
            io.of('/meeting').to(`meeting-${cls.id}`).emit('classEnded', { 
              classId: cls.id,
              reason: 'Batch deactivated by administrator' 
            });
          }
        }
      }
      // Invalidate per-student caches so their dashboards reflect the change
      const studentsRes = await pool.query(
        'SELECT student_id FROM batch_students WHERE batch_id = $1 AND status = $2',
        [id, 'active']
      );
      for (const s of studentsRes.rows) {
        cache.invalidate(`student-batches:${s.student_id}`);
        cache.invalidate(`my-classes:${s.student_id}`);
      }
    }
    
    cache.invalidate('batches:'); // Invalidate list and single-batch cache
    res.json({ 
      message: 'Batch updated successfully',
      batch: result.rows[0] 
    });
  } catch (error) {
    console.error('Update batch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Delete batch
exports.deleteBatch = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if batch has students
    const studentCheck = await pool.query(
      'SELECT COUNT(*) as count FROM batch_students WHERE batch_id = $1',
      [id]
    );
    
    if (parseInt(studentCheck.rows[0].count) > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete batch with enrolled students. Please remove students first.' 
      });
    }
    
    const result = await pool.query('DELETE FROM batches WHERE id = $1 RETURNING id', [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Batch not found' });
    }
    
    cache.invalidate('batches:');
    res.json({ message: 'Batch deleted successfully' });
  } catch (error) {
    console.error('Delete batch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get batch statistics
exports.getBatchStats = async (req, res) => {
  try {
    const { id } = req.params;

    // Channel Partner visibility: only see assigned batches
    if (req.user.role === 'channel_partner') {
      const assignmentRes = await pool.query(
        'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
        [req.user.id, id]
      );
      if (assignmentRes.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied. This batch is not assigned to you.' });
      }
    }

    const result = await pool.query(`
      SELECT
        b.id,
        b.name,
        b.start_date,
        b.end_date,
        b.max_students,
        b.is_active,
        c.title as course_title,
        c.language,
        c.level,
        (SELECT COUNT(*) FROM batch_students WHERE batch_id = b.id AND status = 'active') as active_students,
        (SELECT COUNT(*) FROM batch_students WHERE batch_id = b.id) as total_students,
        (SELECT COUNT(*) FROM batch_teachers WHERE batch_id = b.id) as total_teachers,
        (SELECT COUNT(*) FROM live_classes WHERE batch_id = b.id) as total_classes,
        (SELECT COUNT(*) FROM live_classes WHERE batch_id = b.id AND status = 'completed') as completed_classes,
        (SELECT COUNT(*) FROM live_classes WHERE batch_id = b.id AND status = 'scheduled' AND scheduled_at > NOW()) as upcoming_classes,
        (SELECT COUNT(*) FROM assignments WHERE batch_id = b.id) as total_assignments,
        (SELECT COUNT(*) FROM assignment_submissions ass
         JOIN assignments a ON ass.assignment_id = a.id
         WHERE a.batch_id = b.id AND ass.grade IS NULL) as pending_assignments,
        (SELECT COALESCE(AVG(progress), 0) FROM batch_students WHERE batch_id = b.id AND status = 'active') as avg_progress
      FROM batches b
      JOIN courses c ON b.course_id = c.id
      WHERE b.id = $1
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Batch not found' });
    }

    res.json({ stats: result.rows[0] });
  } catch (error) {
    console.error('Get batch stats error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// TEACHER ASSIGNMENT
// ============================================

// Get batch teachers
exports.getBatchTeachers = async (req, res) => {
  try {
    const { id } = req.params;

    // Channel Partner visibility: only see assigned batches
    if (req.user.role === 'channel_partner') {
      const assignmentRes = await pool.query(
        'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
        [req.user.id, id]
      );
      if (assignmentRes.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied. This batch is not assigned to you.' });
      }
    }
    
    const result = await pool.query(`
      SELECT 
        u.id,
        u.name,
        u.email,
        bt.assigned_at,
        (SELECT name FROM users WHERE id = bt.assigned_by) as assigned_by_name
      FROM batch_teachers bt
      JOIN users u ON bt.teacher_id = u.id
      WHERE bt.batch_id = $1
      ORDER BY bt.assigned_at DESC
    `, [id]);

    const hideEmails = req.user.role === 'sub_admin' || req.user.role === 'channel_partner';

    const teachers = result.rows.map(t => ({
      ...t,
      email: hideEmails ? maskEmail(t.email, req.user.role) : t.email
    }));
    
    res.json({ teachers });
  } catch (error) {
    console.error('Get batch teachers error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Assign teacher to batch
exports.assignTeacher = async (req, res) => {
  try {
    const { id } = req.params;
    const { teacher_id } = req.body;
    
    console.log('Assign teacher request:', { batchId: id, body: req.body, teacher_id });
    
    if (!teacher_id) {
      return res.status(400).json({ error: 'Teacher ID is required' });
    }
    
    // Verify teacher exists and has teacher role
    const teacherCheck = await pool.query(
      'SELECT id, role FROM users WHERE id = $1',
      [teacher_id]
    );
    
    if (teacherCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Teacher not found' });
    }
    
    if (teacherCheck.rows[0].role !== 'teacher') {
      return res.status(400).json({ error: 'User is not a teacher' });
    }
    
    // Assign teacher
    const result = await pool.query(`
      INSERT INTO batch_teachers (batch_id, teacher_id, assigned_by)
      VALUES ($1, $2, $3)
      RETURNING *
    `, [id, teacher_id, req.user.id]);
    
    res.status(201).json({ 
      message: 'Teacher assigned successfully',
      assignment: result.rows[0]
    });
  } catch (error) {
    console.error('Assign teacher error:', error);
    if (error.code === '23505') { // Unique constraint
      return res.status(400).json({ error: 'Teacher is already assigned to this batch' });
    }
    res.status(500).json({ error: 'Server error' });
  }
};

// Remove teacher from batch
exports.removeTeacher = async (req, res) => {
  try {
    const { id, teacher_id } = req.params;
    
    const result = await pool.query(
      'DELETE FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2 RETURNING *',
      [id, teacher_id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Teacher assignment not found' });
    }
    
    res.json({ message: 'Teacher removed from batch successfully' });
  } catch (error) {
    console.error('Remove teacher error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get teacher's batches — includes BOTH regular and demo batches
exports.getTeacherBatches = async (req, res) => {
  try {
    const { teacher_id } = req.params;

    const result = await pool.query(`
      SELECT
        b.id,
        b.name,
        b.start_date,
        b.end_date,
        b.is_active,
        b.is_demo_batch,
        c.title as course_title,
        c.language,
        c.level,
        bt.assigned_at,
        (SELECT COUNT(*) FROM batch_students WHERE batch_id = b.id AND status = 'active') as student_count
      FROM batch_teachers bt
      JOIN batches b ON bt.batch_id = b.id
      JOIN courses c ON b.course_id = c.id
      WHERE bt.teacher_id = $1
        AND b.is_active = true
      ORDER BY b.is_demo_batch ASC, b.start_date DESC
    `, [teacher_id]);

    res.json({ batches: result.rows });
  } catch (error) {
    console.error('Get teacher batches error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// STUDENT ASSIGNMENT
// ============================================

// Get batch students
exports.getBatchStudents = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.query;

    // Channel Partner visibility: only see assigned batches
    if (req.user.role === 'channel_partner') {
      const assignmentRes = await pool.query(
        'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
        [req.user.id, id]
      );
      if (assignmentRes.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied. This batch is not assigned to you.' });
      }
    }

    // Get batch info for price/total_classes reference
    const batchRes = await pool.query('SELECT total_classes, price FROM batches WHERE id = $1', [id]);
    const batch = batchRes.rows[0] || { total_classes: 0, price: 0 };

    let query = `
      SELECT
        u.id,
        u.name,
        u.email,
        bs.id as batch_student_id,
        bs.enrolled_at,
        bs.progress,
        bs.status,
        bs.total_units,
        bs.remaining_units,
        bs.granted_units,
        bs.used_units,
        bs.payment_type,
        bs.payment_status,
        bs.total_course_price,
        bs.paid_amount,
        bs.pending_amount,
        bs.access_status,
        (SELECT name FROM users WHERE id = bs.enrolled_by) as enrolled_by_name,
        (SELECT COUNT(*) FROM class_unit_consumption WHERE batch_student_id = bs.id) as classes_consumed
      FROM batch_students bs
      JOIN users u ON bs.student_id = u.id
      WHERE bs.batch_id = $1
    `;

    const params = [id];

    if (status) {
      params.push(status);
      query += ` AND bs.status = $${params.length}`;
    }

    query += ' ORDER BY bs.enrolled_at DESC';

    const result = await pool.query(query, params);

    const hideEmails = req.user.role === 'sub_admin' || req.user.role === 'channel_partner';

    // Compute derived fields for any rows missing them (pre-migration data)
    const students = result.rows.map(s => {
      const totalUnits = s.total_units || 0;
      const remaining = s.remaining_units || 0;
      const granted = s.granted_units || totalUnits;
      const used = s.used_units || Math.max(0, granted - remaining);
      const totalPrice = parseFloat(s.total_course_price) || parseFloat(batch.price) || 0;
      const paid = parseFloat(s.paid_amount) || 0;
      const pending = parseFloat(s.pending_amount) || Math.max(0, totalPrice - paid);
      return {
        ...s,
        email: hideEmails ? maskEmail(s.email, req.user.role) : s.email,
        granted_units: granted,
        used_units: used,
        total_course_price: totalPrice,
        paid_amount: paid,
        pending_amount: pending,
        batch_total_classes: batch.total_classes,
        batch_price: batch.price,
      };
    });

    res.json({ students });
  } catch (error) {
    console.error('Get batch students error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Assign student to batch
exports.assignStudent = async (req, res) => {
  const { id } = req.params; // batch_id
  const { student_id } = req.body;

  try {
    // 1. Get batch details for initial config
    const bId = parseInt(id);
    const sId = parseInt(student_id);

    if (isNaN(bId) || isNaN(sId)) {
      return res.status(400).json({ error: 'Invalid batch_id or student_id' });
    }

    const batchDetails = await pool.query(
      'SELECT price, is_demo_batch FROM batches WHERE id = $1',
      [bId]
    );

    if (batchDetails.rows.length === 0) {
      return res.status(404).json({ error: 'Batch not found' });
    }

    const batchInfo = batchDetails.rows[0];
    const totalPrice = parseFloat(batchInfo.price) || 0;
    const isDemo = batchInfo.is_demo_batch;

    // 2. Perform basic UPSERT to ensure the record exists
    // We set the skeleton fields; syncStudentFinancials will handle the units and status logic.
    await pool.query(`
      INSERT INTO batch_students
        (batch_id, student_id, enrolled_by, status, access_status, payment_status, total_course_price)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (batch_id, student_id) DO UPDATE
        SET enrolled_by = EXCLUDED.enrolled_by,
            enrolled_at = CURRENT_TIMESTAMP,
            total_course_price = EXCLUDED.total_course_price,
            status = CASE WHEN batch_students.status = 'deactivated' THEN 'active' ELSE batch_students.status END
    `, [
      bId,
      sId,
      req.user.id,
      'active', // Admin assignment should always be active status
      isDemo ? 'active' : 'locked',
      isDemo ? 'completed' : 'pending',
      totalPrice
    ]);

    // 3. Synchronize using the central service.
    // This will correctly compute used_units (from batch progress), 
    // granted_units (from ledger), and set status/access_status.
    const financialSyncService = require('../services/financialSyncService');
    console.log(`   → Triggering sync for batch ${bId} student ${sId}`);
    const updatedBs = await financialSyncService.syncStudentFinancials(pool, bId, sId);
    console.log(`   → Sync complete: status=${updatedBs.status}, remaining=${updatedBs.remaining_units}`);

    res.status(201).json({
      message: 'Student assigned successfully',
      assignment: updatedBs
    });
  } catch (error) {
    console.error('Assign student error:', error);
    res.status(500).json({ 
      error: 'Server error', 
      details: error.message,
      code: error.code,
      stack: error.stack
    });
  }
};

// Remove student from batch with full synchronization
exports.removeStudent = async (req, res) => {
  try {
    const { id, student_id } = req.params;
    const { reason } = req.query;
    
    // Use the platform sync service for safe removal with archiving
    const result = await platformSync.removeStudentFromBatchWithSync(
      parseInt(id),
      parseInt(student_id),
      req.user?.id || null,
      reason || 'Removed by admin/teacher'
    );
    
    res.json({ 
      message: 'Student removed from batch successfully',
      archived: result.enrollmentArchived
    });
  } catch (error) {
    console.error('Remove student error:', error);
    if (error.message === 'Student not enrolled in this batch') {
      return res.status(404).json({ error: error.message });
    }
    res.status(500).json({ error: 'Server error' });
  }
};

// Update student progress/status
exports.updateStudentProgress = async (req, res) => {
  try {
    const { id, student_id } = req.params;
    const { progress, status } = req.body;
    
    const result = await pool.query(`
      UPDATE batch_students
      SET 
        progress = COALESCE($1, progress),
        status = COALESCE($2, status)
      WHERE batch_id = $3 AND student_id = $4
      RETURNING *
    `, [progress, status, id, student_id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Student assignment not found' });
    }
    
    res.json({ 
      message: 'Student progress updated successfully',
      assignment: result.rows[0]
    });
  } catch (error) {
    console.error('Update student progress error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Update student units (admin only) — add or reduce units manually
exports.updateStudentUnits = async (req, res) => {
  const client = await pool.connect();
  try {
    const { id: batch_id, student_id } = req.params;
    const { units_delta, notes } = req.body; // units_delta: positive = add, negative = reduce

    if (units_delta === undefined || units_delta === null) {
      return res.status(400).json({ error: 'units_delta is required' });
    }

    const delta = parseInt(units_delta, 10);
    if (isNaN(delta) || delta === 0) {
      return res.status(400).json({ error: 'units_delta must be a non-zero integer' });
    }

    await client.query('BEGIN');

    // Lock the row
    const bsRes = await client.query(
      `SELECT bs.*, b.total_classes, b.price
       FROM batch_students bs
       JOIN batches b ON bs.batch_id = b.id
       WHERE bs.batch_id = $1 AND bs.student_id = $2
       FOR UPDATE`,
      [batch_id, student_id]
    );

    if (bsRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Student enrollment not found' });
    }

    const bs = bsRes.rows[0];

    // Record this adjustment in the ledger (payments table) so it persists through syncs
    await client.query(
      `INSERT INTO payments (user_id, batch_id, amount, payment_method, payment_status, notes, classes_unlocked, verified_at)
       VALUES ($1, $2, 0, 'system', 'completed', $3, $4, NOW())`,
      [student_id, batch_id, notes || (delta > 0 ? 'Admin manual unit addition' : 'Admin manual unit reduction'), delta]
    );

    // Now use the central sync service to compute the truth from the ledger
    const { syncStudentFinancials } = require('../services/financialSyncService');
    const updatedBs = await syncStudentFinancials(client, batch_id, student_id);

    await client.query('COMMIT');

    res.json({
      success: true,
      message: delta > 0 ? `Added ${delta} units` : `Reduced ${Math.abs(delta)} units`,
      previous_granted: bs.granted_units || bs.total_units || 0,
      previous_remaining: bs.remaining_units || 0,
      units_delta: delta,
      new_granted: updatedBs.granted_units,
      new_total: updatedBs.total_units,
      new_remaining: updatedBs.remaining_units,
      used_units: updatedBs.used_units,
      access_status: updatedBs.access_status,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Update student units error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

// Get student's batches
exports.getStudentBatches = async (req, res) => {
  try {
    const { student_id } = req.params;
    const { status } = req.query;

    // Cache unfiltered list per student — invalidated on unit deduction, payment, or batch change.
    // TTL 60s: short enough to reflect changes quickly, long enough to absorb dashboard polls.
    const cacheKey = status ? null : `student-batches:${student_id}`;
    if (cacheKey) {
      const hit = cache.get(cacheKey);
      if (hit) return res.json(hit);
    }

    let query = `
      SELECT
        b.id,
        b.name,
        b.start_date,
        b.end_date,
        b.is_active,
        b.is_demo_batch,
        b.total_classes,
        b.price,
        b.payment_months,
        c.title as course_title,
        c.language,
        c.level,
        bs.id as batch_student_id,
        bs.enrolled_at,
        bs.progress,
        bs.status,
        bs.total_units,
        bs.remaining_units,
        bs.granted_units,
        bs.used_units,
        bs.payment_type,
        bs.payment_status,
        bs.total_course_price,
        bs.paid_amount,
        bs.pending_amount,
        bs.access_status,
        (SELECT json_agg(json_build_object('id', u.id, 'name', u.name))
         FROM batch_teachers bt
         JOIN users u ON bt.teacher_id = u.id
         WHERE bt.batch_id = b.id) as teachers
      FROM batch_students bs
      JOIN batches b ON bs.batch_id = b.id
      JOIN courses c ON b.course_id = c.id
      WHERE bs.student_id = $1
        AND bs.status NOT IN ('dropped')
    `;

    const params = [student_id];

    if (status) {
      params.push(status);
      query += ` AND bs.status = $${params.length}`;
    }

    query += ' ORDER BY b.start_date DESC';

    const result = await pool.query(query, params);
    const payload = { batches: result.rows };

    if (cacheKey) cache.set(cacheKey, payload, 60);
    res.json(payload);
  } catch (error) {
    console.error('Get student batches error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
// Get available batches for enrollment (Student/Public)
exports.getAvailableBatches = async (req, res) => {
  try {
    const { language, level, search } = req.query;
    const userId = req.user ? req.user.id : null;

    const params = [];

    // Exclude batches the logged-in student is already enrolled in
    let enrolledExclusion = '';
    if (userId) {
      params.push(userId);
      enrolledExclusion = `
        AND b.id NOT IN (
          SELECT batch_id FROM batch_students
          WHERE student_id = $${params.length} AND status = 'active'
        )
      `;
    }

    // "Upcoming Batches" = batches that haven't started yet (start_date > NOW)
    // This excludes live batches (already in progress) from the "Upcoming" section
    let query = `
      SELECT
        b.id,
        b.name,
        b.start_date,
        b.end_date,
        b.max_students,
        b.total_classes,
        b.price,
        b.is_demo_batch,
        b.payment_months,
        c.title as course_title,
        c.language,
        c.level,
        c.description as course_description,
        (SELECT COUNT(*) FROM batch_students WHERE batch_id = b.id AND status = 'active') as enrolled_count,
        (SELECT json_agg(json_build_object('id', u.id, 'name', u.name))
         FROM batch_teachers bt
         JOIN users u ON bt.teacher_id = u.id
         WHERE bt.batch_id = b.id) as teachers
      FROM batches b
      JOIN courses c ON b.course_id = c.id
      WHERE b.is_active = true
        AND b.is_demo_batch = false
        AND c.is_published = true
        AND b.start_date > NOW()
        ${enrolledExclusion}
    `;

    if (language) {
      params.push(language);
      query += ` AND c.language = $${params.length}`;
    }

    if (level) {
      params.push(level);
      query += ` AND c.level = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      query += ` AND (b.name ILIKE $${params.length} OR c.title ILIKE $${params.length})`;
    }

    query += ' ORDER BY b.start_date ASC';

    const result = await pool.query(query, params);

    const batches = result.rows.map(batch => ({
      ...batch,
      is_enrolled: false, // all returned batches are not enrolled by definition
      spots_available: batch.max_students - parseInt(batch.enrolled_count)
    }));

    res.json({ batches });
  } catch (error) {
    console.error('Get available batches error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get live batches for enrollment (Student/Public) - batches currently running that students can join
exports.getLiveBatches = async (req, res) => {
  try {
    const { language, level, search } = req.query;
    const userId = req.user ? req.user.id : null;

    const params = [];

    // Exclude batches the logged-in student is already enrolled in
    let enrolledExclusion = '';
    if (userId) {
      params.push(userId);
      enrolledExclusion = `
        AND b.id NOT IN (
          SELECT batch_id FROM batch_students
          WHERE student_id = $${params.length} AND status = 'active'
        )
      `;
    }

    // Live batches: start_date <= NOW() AND (end_date > NOW() OR end_date IS NULL)
    // Also include upcoming batches that start within 7 days
    const query = `
      SELECT
        b.id,
        b.name,
        b.start_date,
        b.end_date,
        b.max_students,
        b.total_classes,
        b.price,
        b.is_demo_batch,
        b.payment_months,
        b.is_active as batch_status,
        c.title as course_title,
        c.language,
        c.level,
        c.description as course_description,
        (SELECT COUNT(*) FROM batch_students WHERE batch_id = b.id AND status = 'active') as enrolled_count,
        (SELECT json_agg(json_build_object('id', u.id, 'name', u.name))
         FROM batch_teachers bt
         JOIN users u ON bt.teacher_id = u.id
         WHERE bt.batch_id = b.id) as teachers
      FROM batches b
      JOIN courses c ON b.course_id = c.id
      WHERE b.is_active = true
        AND (b.is_demo_batch = false OR b.is_demo_batch IS NULL)
        AND c.is_published = true
        AND (
          (b.start_date <= NOW() AND (b.end_date > NOW() OR b.end_date IS NULL))
          OR (b.start_date > NOW() AND b.start_date <= NOW() + INTERVAL '7 days')
        )
        ${enrolledExclusion}
      ORDER BY 
        CASE 
          WHEN b.start_date <= NOW() THEN 0
          ELSE 1
        END,
        b.start_date ASC
    `;

    const result = await pool.query(query, params);

    const batches = result.rows.map(batch => ({
      ...batch,
      is_enrolled: false,
      spots_available: Math.max(0, (batch.max_students || 999) - parseInt(batch.enrolled_count || 0))
    }));

    console.log(`📚 Live batches query returned ${batches.length} batches for user ${userId}`);

    res.json({ batches });
  } catch (error) {
    console.error('Get live batches error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ============================================
// BATCH ANALYTICS
// ============================================

// Get batch analytics (admin only)
exports.getBatchAnalytics = async (req, res) => {
  try {
    const { id } = req.params;

    // Channel Partners can only see analytics if assigned to this batch
    if (req.user.role === 'channel_partner') {
      const cpCheck = await pool.query(
        'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
        [req.user.id, id]
      );
      if (cpCheck.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied. Detailed analytics are restricted for your role.' });
      }
    }
    
    const analytics = await pool.query(
      `SELECT
        COUNT(lc.id) as total_classes,
        SUM(COALESCE(lc.duration, 0)) as total_duration_minutes,
        AVG(COALESCE(lc.duration, 0)) as avg_duration,
        COUNT(CASE WHEN lc.status = 'completed' THEN 1 END) as completed_classes,
        COUNT(CASE WHEN lc.status = 'scheduled' THEN 1 END) as scheduled_classes,
        COUNT(CASE WHEN cr.id IS NOT NULL THEN 1 END) as recorded_classes,
        (SELECT COUNT(*) FROM batch_students WHERE batch_id = $1 AND status = 'active') as active_students
      FROM live_classes lc
      LEFT JOIN class_recordings cr ON cr.class_id = lc.id
      WHERE lc.batch_id = $1`,
      [id]
    );

    // Per-student attendance stats: classes attended, total hours, join/leave times
    const studentStats = await pool.query(
      `SELECT
        u.id as student_id,
        u.name as student_name,
        u.email as student_email,
        bs.status as enrollment_status,
        COUNT(DISTINCT cp.class_id) as classes_attended,
        ROUND(
          SUM(
            EXTRACT(EPOCH FROM (COALESCE(cp.left_at, cp.joined_at + INTERVAL '1 hour') - cp.joined_at)) / 3600
          )::numeric, 1
        ) as total_hours,
        json_agg(
          json_build_object(
            'class_id', lc.id,
            'class_title', lc.title,
            'joined_at', cp.joined_at,
            'left_at', cp.left_at,
            'scheduled_at', lc.scheduled_at
          ) ORDER BY lc.scheduled_at DESC
        ) FILTER (WHERE cp.class_id IS NOT NULL) as class_sessions
      FROM batch_students bs
      JOIN users u ON bs.student_id = u.id
      LEFT JOIN class_participants cp ON cp.user_id = u.id
      LEFT JOIN live_classes lc ON cp.class_id = lc.id AND lc.batch_id = $1
      WHERE bs.batch_id = $1
      GROUP BY u.id, u.name, u.email, bs.status
      ORDER BY u.name`,
      [id]
    );

    // Get ALL recordings for this batch (last 20) — local VPS storage only
    const recordings = await pool.query(
      `SELECT cr.id, cr.class_id, cr.file_name, cr.file_path,
              cr.duration, cr.file_size, cr.created_at,
              lc.title as class_title, lc.scheduled_at
       FROM class_recordings cr
       JOIN live_classes lc ON cr.class_id = lc.id
       WHERE lc.batch_id = $1
         AND cr.file_path IS NOT NULL
       ORDER BY lc.scheduled_at DESC
       LIMIT 20`,
      [id]
    );

    const backendUrl = process.env.BACKEND_URL || 'http://localhost:5001';

    const formattedRecordings = recordings.rows.map(r => {
      const streamUrl = r.file_path ? `${backendUrl}/class-recordings/${require('path').basename(r.file_path)}` : null;
      return {
        id: r.id,
        class_id: r.class_id,
        class_title: r.class_title,
        scheduled_at: r.scheduled_at,
        duration: r.duration,
        created_at: r.created_at,
        stream_url: streamUrl,
        has_recording: !!streamUrl,
      };
    });
    
    const isPartner = req.user.role === 'channel_partner';
    
    res.json({ 
      analytics: isPartner ? {
        total_classes: analytics.rows[0]?.total_classes || 0,
        completed_classes: analytics.rows[0]?.completed_classes || 0,
        scheduled_classes: analytics.rows[0]?.scheduled_classes || 0,
        active_students: analytics.rows[0]?.active_students || 0
      } : analytics.rows[0],
      student_stats: isPartner ? [] : studentStats.rows,
      recordings: isPartner ? [] : formattedRecordings
    });
  } catch (error) {
    console.error('Get batch analytics error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
