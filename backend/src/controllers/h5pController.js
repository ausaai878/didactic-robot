const pool = require('../config/database');

// Get all H5P content for a course
exports.getCourseH5PContent = async (req, res) => {
  try {
    const { courseId } = req.params;
    const { type, is_quiz, is_lesson } = req.query;
    
    let query = `
      SELECT hc.*, ct.title as content_type_title, ct.machine_name,
      u.name as author_name, u.avatar as author_avatar,
      (SELECT COUNT(*) FROM h5p_content_results WHERE content_id = hc.id AND user_id = $2 AND completed = true) as is_completed,
      (SELECT score FROM h5p_content_results WHERE content_id = hc.id AND user_id = $2 ORDER BY finished DESC LIMIT 1) as user_score
      FROM h5p_contents hc
      LEFT JOIN h5p_content_types ct ON hc.content_type_id = ct.id
      LEFT JOIN users u ON hc.author_id = u.id
      WHERE hc.course_id = $1 AND hc.is_published = true
    `;
    
    const params = [courseId, req.user.id];
    
    if (type) {
      params.push(type);
      query += ` AND ct.machine_name = $${params.length}`;
    }
    
    if (is_quiz === 'true') {
      query += ` AND hc.is_quiz = true`;
    }
    
    if (is_lesson === 'true') {
      query += ` AND hc.is_lesson = true`;
    }
    
    query += ' ORDER BY hc.created_at DESC';
    
    const result = await pool.query(query, params);
    res.json({ h5pContent: result.rows });
  } catch (error) {
    console.error('Get H5P content error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get all H5P content for a batch
exports.getBatchH5PContent = async (req, res) => {
  try {
    const { batchId } = req.params;
    const { type, is_quiz, is_lesson } = req.query;

    // Block students whose batch is on hold or restricted (bypass for demo batches)
    if (req.user.role === 'student') {
      const lockCheck = await pool.query(
        `SELECT bs.access_status, bs.status, b.is_demo_batch 
         FROM batch_students bs
         JOIN batches b ON bs.batch_id = b.id
         WHERE bs.batch_id = $1 AND bs.student_id = $2 AND bs.status IN ('active', 'deactivated', 'completed')`,
        [batchId, req.user.id]
      );
      if (lockCheck.rows.length > 0) {
        const { status, access_status, is_demo_batch } = lockCheck.rows[0];
        if (status === 'deactivated') {
          return res.status(403).json({ error: 'You are restricted from this batch. Please Contact Us for Help.', code: 'ACCESS_RESTRICTED' });
        }
        if (status !== 'completed' && access_status === 'locked' && !is_demo_batch) {
          return res.status(403).json({ error: 'Batch on hold. Please make a payment to access interactive content.', code: 'ACCESS_LOCKED' });
        }
      }
    }
    
    let query = `
      SELECT hc.*, ct.title as content_type_title, ct.machine_name,
      u.name as author_name, u.avatar as author_avatar,
      (SELECT COUNT(*) FROM h5p_content_results WHERE content_id = hc.id AND user_id = $2 AND completed = true) as is_completed,
      (SELECT score FROM h5p_content_results WHERE content_id = hc.id AND user_id = $2 ORDER BY finished DESC LIMIT 1) as user_score
      FROM h5p_contents hc
      LEFT JOIN h5p_content_types ct ON hc.content_type_id = ct.id
      LEFT JOIN users u ON hc.author_id = u.id
      WHERE hc.batch_id = $1 AND hc.is_published = true
    `;
    
    const params = [batchId, req.user.id];
    
    if (type) {
      params.push(type);
      query += ` AND ct.machine_name = $${params.length}`;
    }
    
    if (is_quiz === 'true') {
      query += ` AND hc.is_quiz = true`;
    }
    
    if (is_lesson === 'true') {
      query += ` AND hc.is_lesson = true`;
    }
    
    query += ' ORDER BY hc.created_at DESC';
    
    const result = await pool.query(query, params);
    res.json({ h5pContent: result.rows });
  } catch (error) {
    console.error('Get batch H5P content error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get single H5P content
exports.getH5PContent = async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      `SELECT hc.*, ct.title as content_type_title, ct.machine_name,
      u.name as author_name, u.avatar as author_avatar,
      c.title as course_title, b.name as batch_name,
      (SELECT COUNT(*) FROM h5p_content_results WHERE content_id = hc.id AND user_id = $2 AND completed = true) as is_completed,
      (SELECT score FROM h5p_content_results WHERE content_id = hc.id AND user_id = $2 ORDER BY finished DESC LIMIT 1) as user_score,
      (SELECT result_data FROM h5p_content_results WHERE content_id = hc.id AND user_id = $2 ORDER BY finished DESC LIMIT 1) as user_result_data
      FROM h5p_contents hc
      LEFT JOIN h5p_content_types ct ON hc.content_type_id = ct.id
      LEFT JOIN users u ON hc.author_id = u.id
      LEFT JOIN courses c ON hc.course_id = c.id
      LEFT JOIN batches b ON hc.batch_id = b.id
      WHERE hc.id = $1`,
      [id, req.user.id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'H5P content not found' });
    }
    
    // Record access
    await pool.query(
      `INSERT INTO h5p_content_access (content_id, user_id, batch_id, accessed_at)
      VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
      ON CONFLICT (content_id, user_id, batch_id) 
      DO UPDATE SET last_accessed = CURRENT_TIMESTAMP, access_count = h5p_content_access.access_count + 1`,
      [id, req.user.id, result.rows[0].batch_id]
    );
    
    res.json({ h5pContent: result.rows[0] });
  } catch (error) {
    console.error('Get H5P content error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Create H5P content (teacher/admin only)
exports.createH5PContent = async (req, res) => {
  try {
    const {
      course_id,
      batch_id,
      title,
      description,
      content_type_id,
      content_json,
      parameters,
      metadata,
      library_name,
      library_major_version,
      library_minor_version,
      embed_type,
      max_score,
      is_quiz,
      is_lesson,
      tags
    } = req.body;
    
    // Verify user is teacher or admin of the course/batch
    if (batch_id) {
      const batchCheck = await pool.query(
        'SELECT id FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2',
        [batch_id, req.user.id]
      );
      
      if (batchCheck.rows.length === 0 && req.user.role !== 'admin') {
        return res.status(403).json({ error: 'You are not assigned to this batch' });
      }
    }
    
    if (course_id) {
      const courseCheck = await pool.query(
        'SELECT id FROM courses WHERE id = $1 AND instructor_id = $2',
        [course_id, req.user.id]
      );
      
      if (courseCheck.rows.length === 0 && req.user.role !== 'admin') {
        return res.status(403).json({ error: 'You are not the instructor of this course' });
      }
    }
    
    const result = await pool.query(
      `INSERT INTO h5p_contents (
        course_id, batch_id, title, description, content_type_id,
        content_json, parameters, metadata, library_name,
        library_major_version, library_minor_version, embed_type,
        max_score, author_id, is_published, is_quiz, is_lesson, tags
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      RETURNING *`,
      [
        course_id, batch_id, title, description, content_type_id,
        content_json, parameters, metadata, library_name,
        library_major_version, library_minor_version, embed_type,
        max_score, req.user.id, true, is_quiz || false, is_lesson || false,
        tags || []
      ]
    );

    // Notify all active students in the batch when interactive content is published
    if (batch_id) {
      try {
        const batchStudents = await pool.query(
          'SELECT student_id FROM batch_students WHERE batch_id = $1 AND status = $2',
          [batch_id, 'active']
        );
        for (const student of batchStudents.rows) {
          await pool.query(
            `INSERT INTO notifications (user_id, title, message, type, reference_id, reference_type)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              student.student_id,
              'New Interactive Content',
              `${req.user.name} added "${title}" to your batch`,
              'h5p_content',
              result.rows[0].id,
              'h5p_content',
            ]
          );
        }
      } catch (notifErr) {
        // Non-fatal — content was created, notification failure shouldn't block response
        console.warn('H5P notification error (non-fatal):', notifErr.message);
      }
    }

    res.status(201).json({ h5pContent: result.rows[0] });
  } catch (error) {
    console.error('Create H5P content error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Update H5P content (teacher/admin only)
exports.updateH5PContent = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title,
      description,
      content_json,
      parameters,
      metadata,
      is_published,
      is_quiz,
      is_lesson,
      tags
    } = req.body;
    
    // Verify user is author or admin
    const contentCheck = await pool.query(
      'SELECT author_id FROM h5p_contents WHERE id = $1',
      [id]
    );
    
    if (contentCheck.rows.length === 0) {
      return res.status(404).json({ error: 'H5P content not found' });
    }
    
    if (contentCheck.rows[0].author_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You are not the author of this content' });
    }
    
    const result = await pool.query(
      `UPDATE h5p_contents SET
      title = COALESCE($1, title),
      description = COALESCE($2, description),
      content_json = COALESCE($3, content_json),
      parameters = COALESCE($4, parameters),
      metadata = COALESCE($5, metadata),
      is_published = COALESCE($6, is_published),
      is_quiz = COALESCE($7, is_quiz),
      is_lesson = COALESCE($8, is_lesson),
      tags = COALESCE($9, tags),
      updated_at = CURRENT_TIMESTAMP
      WHERE id = $10
      RETURNING *`,
      [
        title, description, content_json, parameters, metadata,
        is_published, is_quiz, is_lesson, tags, id
      ]
    );
    
    res.json({ h5pContent: result.rows[0] });
  } catch (error) {
    console.error('Update H5P content error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Delete H5P content (teacher/admin only)
exports.deleteH5PContent = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Verify user is author or admin
    const contentCheck = await pool.query(
      'SELECT author_id FROM h5p_contents WHERE id = $1',
      [id]
    );
    
    if (contentCheck.rows.length === 0) {
      return res.status(404).json({ error: 'H5P content not found' });
    }
    
    if (contentCheck.rows[0].author_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You are not the author of this content' });
    }
    
    await pool.query('DELETE FROM h5p_contents WHERE id = $1', [id]);
    
    res.json({ message: 'H5P content deleted successfully' });
  } catch (error) {
    console.error('Delete H5P content error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Submit H5P result
exports.submitH5PResult = async (req, res) => {
  try {
    const { id } = req.params;
    const { score, max_score, time_spent, result_data } = req.body;
    
    // Check if content exists
    const contentCheck = await pool.query(
      'SELECT id, max_score as content_max_score FROM h5p_contents WHERE id = $1',
      [id]
    );
    
    if (contentCheck.rows.length === 0) {
      return res.status(404).json({ error: 'H5P content not found' });
    }
    
    const content = contentCheck.rows[0];
    const finalScore = score || 0;
    const finalMaxScore = max_score || content.content_max_score || 100;
    const completed = finalScore >= (finalMaxScore * 0.7); // 70% to pass
    
    const result = await pool.query(
      `INSERT INTO h5p_content_results (
        content_id, user_id, score, max_score, time_spent, result_data, completed, finished
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
      ON CONFLICT (content_id, user_id) 
      DO UPDATE SET 
        score = EXCLUDED.score,
        max_score = EXCLUDED.max_score,
        time_spent = EXCLUDED.time_spent,
        result_data = EXCLUDED.result_data,
        completed = EXCLUDED.completed,
        finished = EXCLUDED.finished
      RETURNING *`,
      [id, req.user.id, finalScore, finalMaxScore, time_spent, result_data, completed]
    );
    
    // Create notification for teacher if content has author
    const authorResult = await pool.query(
      'SELECT author_id FROM h5p_contents WHERE id = $1',
      [id]
    );
    
    if (authorResult.rows.length > 0 && authorResult.rows[0].author_id) {
      const contentTitleResult = await pool.query(
        'SELECT title FROM h5p_contents WHERE id = $1',
        [id]
      );
      
      const contentTitle = contentTitleResult.rows[0]?.title || 'H5P Content';
      
      await pool.query(
        `INSERT INTO notifications (user_id, title, message, type, reference_id, reference_type)
        VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          authorResult.rows[0].author_id,
          'H5P Content Completed',
          `${req.user.name} completed "${contentTitle}" with score ${finalScore}/${finalMaxScore}`,
          'h5p_completed',
          id,
          'h5p_content'
        ]
      );
    }
    
    res.json({ 
      message: 'Result submitted successfully',
      result: result.rows[0],
      completed 
    });
  } catch (error) {
    console.error('Submit H5P result error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get H5P content types
exports.getH5PContentTypes = async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM h5p_content_types ORDER BY title'
    );
    
    res.json({ contentTypes: result.rows });
  } catch (error) {
    console.error('Get H5P content types error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get user H5P progress
exports.getUserH5PProgress = async (req, res) => {
  try {
    const { courseId } = req.params;
    
    const result = await pool.query(
      `SELECT 
        COUNT(hc.id) as total_h5p_content,
        COUNT(CASE WHEN hcr.completed = true THEN 1 END) as completed_h5p_content,
        COALESCE(AVG(CASE WHEN hcr.completed = true THEN hcr.score * 100.0 / hcr.max_score END), 0) as average_score
      FROM h5p_contents hc
      LEFT JOIN h5p_content_results hcr ON hc.id = hcr.content_id AND hcr.user_id = $1
      WHERE hc.course_id = $2 AND hc.is_published = true`,
      [req.user.id, courseId]
    );
    
    res.json({ progress: result.rows[0] });
  } catch (error) {
    console.error('Get user H5P progress error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get H5P content statistics
exports.getH5PStatistics = async (req, res) => {
  try {
    const { id } = req.params;
    
    const stats = await pool.query(
      `SELECT 
        COUNT(DISTINCT hcr.user_id) as total_participants,
        COUNT(CASE WHEN hcr.completed = true THEN 1 END) as total_completions,
        AVG(hcr.score * 100.0 / hcr.max_score) as average_score,
        MIN(hcr.score * 100.0 / hcr.max_score) as min_score,
        MAX(hcr.score * 100.0 / hcr.max_score) as max_score,
        AVG(hcr.time_spent) as average_time_spent
      FROM h5p_content_results hcr
      WHERE hcr.content_id = $1`,
      [id]
    );
    
    const accessStats = await pool.query(
      `SELECT 
        COUNT(*) as total_accesses,
        COUNT(DISTINCT user_id) as unique_users,
        AVG(access_count) as avg_access_per_user
      FROM h5p_content_access
      WHERE content_id = $1`,
      [id]
    );
    
    res.json({ 
      statistics: stats.rows[0],
      accessStatistics: accessStats.rows[0]
    });
  } catch (error) {
    console.error('Get H5P statistics error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};