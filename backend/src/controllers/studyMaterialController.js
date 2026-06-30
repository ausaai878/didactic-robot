const pool = require('../config/database');
const path = require('path');
const fs = require('fs').promises;

// Get all study materials for a batch
exports.getBatchStudyMaterials = async (req, res) => {
  try {
    const { batchId } = req.params;
    const { type, before_class, after_class } = req.query;

    // Block students whose batch is on hold OR deactivated (bypass for demo batches)
    if (req.user.role === 'student') {
      const lockCheck = await pool.query(
        `SELECT bs.access_status, bs.status, b.is_demo_batch 
         FROM batch_students bs
         JOIN batches b ON bs.batch_id = b.id
         WHERE bs.batch_id = $1 AND bs.student_id = $2`,
        [batchId, req.user.id]
      );
      // Not enrolled at all
      if (lockCheck.rows.length === 0) {
        return res.status(403).json({ error: 'You are not enrolled in this batch.', code: 'NOT_ENROLLED' });
      }
      
      const { status, access_status, is_demo_batch } = lockCheck.rows[0];

      // Deactivated or dropped
      if (status === 'deactivated' || status === 'dropped') {
        return res.status(403).json({ error: 'You are restricted from this batch. Please Contact Us for Help.', code: 'ACCESS_RESTRICTED' });
      }
      // Batch on hold due to insufficient credits (bypass if demo batch)
      if (status === 'active' && access_status === 'locked' && !is_demo_batch) {
        return res.status(403).json({ error: 'Batch on hold. Please make a payment to access study materials.', code: 'ACCESS_LOCKED' });
      }
    }
    
    let query = `
      SELECT sm.*, u.name as author_name, u.avatar as author_avatar,
      b.name as batch_name,
      (SELECT COUNT(*) FROM study_material_access WHERE material_id = sm.id AND user_id = $2) as access_count,
      (SELECT accessed_at FROM study_material_access WHERE material_id = sm.id AND user_id = $2 ORDER BY accessed_at DESC LIMIT 1) as last_accessed
      FROM study_materials sm
      LEFT JOIN users u ON sm.author_id = u.id
      LEFT JOIN batches b ON sm.batch_id = b.id
      WHERE sm.batch_id = $1 AND sm.is_published = true
    `;
    
    const params = [batchId, req.user.id];
    
    if (type) {
      params.push(type);
      query += ` AND sm.type = $${params.length}`;
    }
    
    if (before_class === 'true') {
      query += ` AND sm.available_before_class = true`;
    }
    
    if (after_class === 'true') {
      query += ` AND sm.available_after_class = true`;
    }
    
    query += ' ORDER BY sm.created_at DESC';
    
    const result = await pool.query(query, params);
    res.json({ materials: result.rows });
  } catch (error) {
    console.error('Get study materials error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get single study material
exports.getStudyMaterial = async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      `SELECT sm.*, u.name as author_name, u.avatar as author_avatar,
      b.name as batch_name, c.title as course_title
      FROM study_materials sm
      LEFT JOIN users u ON sm.author_id = u.id
      LEFT JOIN batches b ON sm.batch_id = b.id
      LEFT JOIN courses c ON b.course_id = c.id
      WHERE sm.id = $1`,
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Study material not found' });
    }
    
    // Record access
    await pool.query(
      `INSERT INTO study_material_access (material_id, user_id, batch_id, accessed_at)
      VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
      ON CONFLICT (material_id, user_id, batch_id) 
      DO UPDATE SET last_accessed = CURRENT_TIMESTAMP, access_count = study_material_access.access_count + 1`,
      [id, req.user.id, result.rows[0].batch_id]
    );
    
    res.json({ material: result.rows[0] });
  } catch (error) {
    console.error('Get study material error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Create study material (teacher/admin only)
exports.createStudyMaterial = async (req, res) => {
  try {
    const {
      batch_id,
      title,
      description,
      type,
      file_url,
      file_name,
      file_type,
      file_size,
      external_url,
      thumbnail_url,
      available_before_class,
      available_after_class,
      tags
    } = req.body;
    
    // Verify user is teacher or admin of the batch
    const batchCheck = await pool.query(
      'SELECT id FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2',
      [batch_id, req.user.id]
    );
    
    if (batchCheck.rows.length === 0 && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You are not assigned to this batch' });
    }
    
    // Handle uploaded file from multer
    let resolvedFileUrl = file_url || null;
    let resolvedFileName = file_name || null;
    let resolvedFileType = file_type || null;
    let resolvedFileSize = file_size || null;

    if (req.file) {
      resolvedFileUrl = `/uploads/${req.file.filename}`;
      resolvedFileName = req.file.originalname;
      resolvedFileType = req.file.originalname.split('.').pop().toLowerCase();
      resolvedFileSize = req.file.size;
    }

    // Validate file type if provided
    const allowedTypes = ['pdf', 'ppt', 'pptx', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'gif', 'mp4', 'mp3', 'zip'];
    if (resolvedFileType && !allowedTypes.includes(resolvedFileType.toLowerCase())) {
      return res.status(400).json({ error: 'File type not allowed' });
    }
    
    const result = await pool.query(
      `INSERT INTO study_materials (
        batch_id, title, description, type, file_url, file_name, file_type, file_size,
        external_url, thumbnail_url, available_before_class, available_after_class,
        author_id, tags
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      RETURNING *`,
      [
        batch_id, title, description, type || 'other', resolvedFileUrl, resolvedFileName,
        resolvedFileType, resolvedFileSize, external_url, thumbnail_url,
        available_before_class !== false, available_after_class !== false,
        req.user.id, tags || []
      ]
    );
    
    // Create notification for batch students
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
          'New Study Material',
          `${req.user.name} shared "${title}" in your batch`,
          'study_material',
          result.rows[0].id,
          'study_material'
        ]
      );
    }
    
    res.status(201).json({ material: result.rows[0] });
  } catch (error) {
    console.error('Create study material error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Update study material (teacher/admin only)
exports.updateStudyMaterial = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title,
      description,
      available_before_class,
      available_after_class,
      is_published,
      tags
    } = req.body;
    
    // Verify user is author or admin
    const materialCheck = await pool.query(
      'SELECT author_id FROM study_materials WHERE id = $1',
      [id]
    );
    
    if (materialCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Study material not found' });
    }
    
    if (materialCheck.rows[0].author_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You are not the author of this material' });
    }
    
    const result = await pool.query(
      `UPDATE study_materials SET
      title = COALESCE($1, title),
      description = COALESCE($2, description),
      available_before_class = COALESCE($3, available_before_class),
      available_after_class = COALESCE($4, available_after_class),
      is_published = COALESCE($5, is_published),
      tags = COALESCE($6, tags),
      updated_at = CURRENT_TIMESTAMP
      WHERE id = $7
      RETURNING *`,
      [
        title, description, available_before_class, available_after_class,
        is_published, tags, id
      ]
    );
    
    res.json({ material: result.rows[0] });
  } catch (error) {
    console.error('Update study material error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Delete study material (teacher/admin only)
exports.deleteStudyMaterial = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Verify user is author or admin
    const materialCheck = await pool.query(
      'SELECT author_id, file_url FROM study_materials WHERE id = $1',
      [id]
    );
    
    if (materialCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Study material not found' });
    }
    
    if (materialCheck.rows[0].author_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You are not the author of this material' });
    }
    
    // Delete file from storage if it exists
    const fileUrl = materialCheck.rows[0].file_url;
    if (fileUrl && fileUrl.startsWith('/uploads/')) {
      try {
        const filePath = path.join(__dirname, '..', '..', fileUrl);
        await fs.unlink(filePath);
      } catch (fileError) {
        console.warn('Could not delete file:', fileError.message);
      }
    }
    
    await pool.query('DELETE FROM study_materials WHERE id = $1', [id]);
    
    res.json({ message: 'Study material deleted successfully' });
  } catch (error) {
    console.error('Delete study material error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get study material statistics
exports.getStudyMaterialStatistics = async (req, res) => {
  try {
    const { id } = req.params;
    
    const stats = await pool.query(
      `SELECT 
        COUNT(DISTINCT sma.user_id) as total_students_accessed,
        COUNT(*) as total_accesses,
        AVG(sma.access_count) as avg_access_per_student,
        MIN(sma.accessed_at) as first_access,
        MAX(sma.last_accessed) as last_access
      FROM study_material_access sma
      WHERE sma.material_id = $1`,
      [id]
    );
    
    const batchStats = await pool.query(
      `SELECT 
        COUNT(DISTINCT bs.student_id) as total_batch_students,
        COUNT(DISTINCT sma.user_id) * 100.0 / COUNT(DISTINCT bs.student_id) as access_percentage
      FROM batch_students bs
      LEFT JOIN study_material_access sma ON bs.student_id = sma.user_id AND sma.material_id = $1
      WHERE bs.batch_id = (SELECT batch_id FROM study_materials WHERE id = $1) AND bs.status = $2`,
      [id, 'active']
    );
    
    res.json({ 
      statistics: stats.rows[0],
      batchStatistics: batchStats.rows[0]
    });
  } catch (error) {
    console.error('Get study material statistics error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get study material types
exports.getStudyMaterialTypes = async (req, res) => {
  try {
    const types = [
      { id: 'pdf', name: 'PDF Document', icon: '📄', description: 'PDF files for reading' },
      { id: 'ppt', name: 'PowerPoint', icon: '📊', description: 'Presentation slides' },
      { id: 'video', name: 'Video', icon: '🎥', description: 'Video lessons' },
      { id: 'audio', name: 'Audio', icon: '🎵', description: 'Audio recordings' },
      { id: 'image', name: 'Image', icon: '🖼️', description: 'Images and diagrams' },
      { id: 'link', name: 'External Link', icon: '🔗', description: 'Web links and resources' },
      { id: 'document', name: 'Document', icon: '📝', description: 'Word documents' },
      { id: 'spreadsheet', name: 'Spreadsheet', icon: '📈', description: 'Excel sheets' },
      { id: 'zip', name: 'Archive', icon: '📦', description: 'ZIP files containing multiple resources' },
      { id: 'other', name: 'Other', icon: '📎', description: 'Other file types' }
    ];
    
    res.json({ types });
  } catch (error) {
    console.error('Get study material types error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Record study material download
exports.recordDownload = async (req, res) => {
  try {
    const { id } = req.params;
    
    await pool.query(
      `UPDATE study_materials SET download_count = COALESCE(download_count, 0) + 1 WHERE id = $1`,
      [id]
    );
    
    res.json({ message: 'Download recorded' });
  } catch (error) {
    console.error('Record download error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};