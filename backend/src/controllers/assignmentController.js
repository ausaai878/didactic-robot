const pool = require('../config/database');

// Get all assignments for a batch
exports.getCourseAssignments = async (req, res) => {
  try {
    const { courseId } = req.params;
    const { batchId } = req.query;

    let query = `
      SELECT a.*, a.max_score as points,
      b.name as batch_name,
      (SELECT COUNT(*) FROM assignment_submissions WHERE assignment_id = a.id) as submission_count,
      s.id as submission_id, s.submitted_at, s.grade, s.feedback
      FROM assignments a
      JOIN batches b ON a.batch_id = b.id
      LEFT JOIN assignment_submissions s ON a.id = s.assignment_id AND s.student_id = $1
    `;

    const params = [req.user.id];

    if (batchId) {
      // Block students whose batch is on hold or restricted
      if (req.user.role === 'student') {
        const lockCheck = await pool.query(
          `SELECT access_status, status FROM batch_students WHERE batch_id = $1 AND student_id = $2 AND status IN ('active', 'deactivated', 'completed')`,
          [batchId, req.user.id]
        );
        if (lockCheck.rows.length > 0) {
          if (lockCheck.rows[0].status === 'deactivated') {
            return res.status(403).json({ error: 'You are restricted from this batch. Please Contact Us for Help.', code: 'ACCESS_RESTRICTED' });
          }
          if (lockCheck.rows[0].status !== 'completed' && lockCheck.rows[0].access_status === 'locked') {
            return res.status(403).json({ error: 'Batch on hold. Please make a payment to access assignments.', code: 'ACCESS_LOCKED' });
          }
        }
      }
      params.push(batchId);
      query += ` WHERE a.batch_id = $${params.length}`;
    } else if (courseId) {
      params.push(courseId);
      query += ` WHERE b.course_id = $${params.length}`;
    }

    query += ' ORDER BY a.due_date ASC';

    const result = await pool.query(query, params);
    res.json({ assignments: result.rows });
  } catch (error) {
    console.error('Get assignments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get my assignments (student - from batches)
exports.getMyAssignments = async (req, res) => {
  try {
    const { status } = req.query;

    let query = `
      SELECT a.*, a.max_score as points,
      a.file_url as attachment_url,
      b.name as batch_name, b.id as batch_id, b.is_demo_batch as batch_is_demo, b.end_date as batch_end_date,
      c.title as course_title, c.thumbnail,
      bs.access_status as batch_access_status,
      bs.status as batch_status,
      bs.used_units as batch_used_units,
      bs.total_units as batch_total_units,
      s.id as submission_id, s.submitted_at, s.grade, s.feedback, s.file_url
      FROM assignments a
      JOIN batches b ON a.batch_id = b.id
      JOIN courses c ON b.course_id = c.id
      JOIN batch_students bs ON b.id = bs.batch_id AND bs.student_id = $1 AND bs.status IN ('active', 'deactivated', 'completed')
      LEFT JOIN assignment_submissions s ON a.id = s.assignment_id AND s.student_id = $1
      WHERE 1=1
    `;

    if (status === 'pending') {
      query += ' AND s.id IS NULL';
    } else if (status === 'submitted') {
      query += ' AND s.id IS NOT NULL AND s.grade IS NULL';
    } else if (status === 'graded') {
      query += ' AND s.grade IS NOT NULL';
    }

    query += ' ORDER BY a.due_date ASC';

    const result = await pool.query(query, [req.user.id]);
    res.json({ assignments: result.rows });
  } catch (error) {
    console.error('Get my assignments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get teacher assignments (teacher only - from batches)
exports.getTeacherAssignments = async (req, res) => {
  try {
    const query = `
      SELECT a.*, a.max_score as points,
      b.name as batch_name, b.id as batch_id,
      c.title as course_title, c.language, c.level,
      (SELECT COUNT(*) FROM assignment_submissions WHERE assignment_id = a.id) as submission_count,
      (SELECT COUNT(*) FROM assignment_submissions WHERE assignment_id = a.id AND grade IS NULL) as pending_count
      FROM assignments a
      JOIN batches b ON a.batch_id = b.id
      JOIN courses c ON b.course_id = c.id
      JOIN batch_teachers bt ON b.id = bt.batch_id AND bt.teacher_id = $1
      ORDER BY a.due_date DESC
    `;

    const result = await pool.query(query, [req.user.id]);
    res.json({ assignments: result.rows });
  } catch (error) {
    console.error('Get teacher assignments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Submit assignment
exports.submitAssignment = async (req, res) => {
  try {
    const { id } = req.params;
    const { comments } = req.body;
    const file_url = req.file ? `/uploads/${req.file.filename}` : null;

    // Verify student is enrolled in the batch for this assignment
    const assignmentCheck = await pool.query(
      `SELECT a.id, a.batch_id, bs.access_status, bs.status FROM assignments a
       JOIN batch_students bs ON a.batch_id = bs.batch_id
       WHERE a.id = $1 AND bs.student_id = $2 AND bs.status IN ('active', 'completed')`,
      [id, req.user.id]
    );

    if (assignmentCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Not enrolled in this batch or assignment not found' });
    }

    // Block submission if batch is on hold
    if (assignmentCheck.rows[0].status !== 'completed' && assignmentCheck.rows[0].access_status === 'locked') {
      return res.status(403).json({ error: 'Your batch is on hold due to exhausted credits. Please make a payment to continue submitting assignments.' });
    }

    // Check if already submitted
    const existing = await pool.query(
      'SELECT id FROM assignment_submissions WHERE assignment_id = $1 AND student_id = $2',
      [id, req.user.id]
    );

    if (existing.rows.length > 0) {
      const result = await pool.query(
        `UPDATE assignment_submissions
        SET file_url = COALESCE($1, file_url), content = $2, submitted_at = CURRENT_TIMESTAMP
        WHERE assignment_id = $3 AND student_id = $4
        RETURNING *`,
        [file_url, comments, id, req.user.id]
      );
      return res.json({ submission: result.rows[0] });
    }

    // Create new submission
    const result = await pool.query(
      `INSERT INTO assignment_submissions (assignment_id, student_id, file_url, content)
      VALUES ($1, $2, $3, $4)
      RETURNING *`,
      [id, req.user.id, file_url, comments]
    );

    // Notify teacher (non-fatal)
    try {
      const assignmentRes = await pool.query(
        `SELECT a.title, bt.teacher_id
         FROM assignments a
         JOIN batch_teachers bt ON a.batch_id = bt.batch_id
         WHERE a.id = $1`,
        [id]
      );
      const studentRes = await pool.query('SELECT name FROM users WHERE id = $1', [req.user.id]);
      const studentName = studentRes.rows[0]?.name || 'A student';
      for (const row of assignmentRes.rows) {
        await pool.query(
          `INSERT INTO notifications (user_id, type, title, message, reference_id, reference_type)
           VALUES ($1, 'assignment_submission', 'New Assignment Submission', $2, $3, 'assignment')`,
          [row.teacher_id, `${studentName} submitted "${row.title}"`, parseInt(id)]
        );
      }
    } catch (notifErr) {
      console.error('Notification error (non-fatal):', notifErr.message);
    }

    res.status(201).json({ submission: result.rows[0] });
  } catch (error) {
    console.error('Submit assignment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Grade assignment (teacher only)
exports.gradeAssignment = async (req, res) => {
  try {
    const { id } = req.params;
    const { grade, feedback, letter_grade } = req.body;

    const result = await pool.query(
      `UPDATE assignment_submissions
      SET grade = $1, feedback = $2, graded_at = CURRENT_TIMESTAMP,
          letter_grade = $3
      WHERE id = $4
      RETURNING *`,
      [grade, feedback, letter_grade || null, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Submission not found' });
    }

    // Notify student (non-fatal)
    try {
      const submission = result.rows[0];
      const assignmentRes = await pool.query(
        'SELECT title FROM assignments WHERE id = $1',
        [submission.assignment_id]
      );
      if (assignmentRes.rows.length > 0) {
        await pool.query(
          `INSERT INTO notifications (user_id, type, title, message, reference_id, reference_type)
           VALUES ($1, 'assignment_feedback', 'Assignment Graded', $2, $3, 'assignment_submission')`,
          [
            submission.student_id,
            `Your assignment "${assignmentRes.rows[0].title}" has been graded. Marks: ${grade}`,
            submission.id
          ]
        );
      }
    } catch (notifErr) {
      console.error('Notification error (non-fatal):', notifErr.message);
    }

    res.json({ submission: result.rows[0] });
  } catch (error) {
    console.error('Grade assignment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Create assignment (teacher only)
exports.createAssignment = async (req, res) => {
  try {
    const { batch_id, title, description, due_date, points, total_marks } = req.body;
    const max_score = parseInt(total_marks || points || 100, 10);
    const file_url = req.file ? `/uploads/${req.file.filename}` : null;

    if (!batch_id) {
      return res.status(400).json({ error: 'Batch ID is required' });
    }

    const batchCheck = await pool.query(
      'SELECT id FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2',
      [batch_id, req.user.id]
    );

    if (batchCheck.rows.length === 0 && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You are not assigned to this batch' });
    }

    // Ensure file_url column exists (safe to run repeatedly)
    await pool.query(
      `ALTER TABLE assignments ADD COLUMN IF NOT EXISTS file_url TEXT`
    );

    const result = await pool.query(
      `INSERT INTO assignments (batch_id, title, description, due_date, max_score, file_url)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *`,
      [batch_id, title, description, due_date, max_score, file_url]
    );

    res.status(201).json({ assignment: result.rows[0] });
  } catch (error) {
    console.error('Create assignment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Update assignment (teacher only)
exports.updateAssignment = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, due_date, points, total_marks } = req.body;
    const max_score = points || total_marks ? parseInt(total_marks || points, 10) : null;
    const file_url = req.file ? `/uploads/${req.file.filename}` : null;

    const result = await pool.query(
      `UPDATE assignments SET
      title = COALESCE($1, title),
      description = COALESCE($2, description),
      due_date = COALESCE($3, due_date),
      max_score = COALESCE($4, max_score),
      file_url = COALESCE($5, file_url)
      WHERE id = $6
      RETURNING *`,
      [title, description, due_date, max_score, file_url, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Assignment not found' });
    }

    res.json({ assignment: result.rows[0] });
  } catch (error) {
    console.error('Update assignment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Delete assignment (teacher only)
exports.deleteAssignment = async (req, res) => {
  try {
    const { id } = req.params;
    // Teachers can delete any assignment regardless of submission state
    await pool.query('DELETE FROM assignments WHERE id = $1', [id]);
    res.json({ message: 'Assignment deleted successfully' });
  } catch (error) {
    console.error('Delete assignment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get submissions for an assignment (teacher only)
exports.getAssignmentSubmissions = async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(
      `SELECT
        s.id, s.assignment_id, s.student_id, s.file_url, s.content as comments,
        s.submitted_at, s.grade, s.letter_grade, s.feedback, s.graded_at,
        u.name as student_name
      FROM assignment_submissions s
      JOIN users u ON s.student_id = u.id
      WHERE s.assignment_id = $1
      ORDER BY s.submitted_at DESC`,
      [id]
    );

    res.json({ submissions: result.rows });
  } catch (error) {
    console.error('Get assignment submissions error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
