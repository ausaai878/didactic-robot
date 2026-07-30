/**
 * Recording Controller — VPS local storage only
 * Videos are served directly from the VPS via range-request streaming.
 * Access controlled: students only see recordings when enrolled in the batch.
 */

const pool = require('../config/database');
const fs = require('fs');
const path = require('path');

const RECORDINGS_DIR = path.join(__dirname, '../../class-recordings');

if (!fs.existsSync(RECORDINGS_DIR)) {
  fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
}

// ─────────────────────────────────────────────
// START RECORDING — delegates to recorder service (browser-based recording)
// ─────────────────────────────────────────────
exports.startRecording = async (req, res) => {
  try {
    const { classId } = req.params;
    const isAdmin = req.user.role === 'admin' || req.user.role === 'sub_admin';

    // Only the instructor or admin can start recording
    const classCheck = await pool.query(
      'SELECT * FROM live_classes WHERE id = $1',
      [classId]
    );
    if (classCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found' });
    }
    const cls = classCheck.rows[0];
    if (!isAdmin && cls.instructor_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the instructor can start recording' });
    }

    // Use local media transport recorder service
    const recordingService = require('../services/recordingService');
    const result = await recordingService.startRecording(classId);
    res.status(201).json(result);
  } catch (error) {
    console.error('Start recording error:', error);
    res.status(500).json({ error: error.message || 'Server error' });
  }
};

// ─────────────────────────────────────────────
// STOP RECORDING — delegates to recorder service
// ─────────────────────────────────────────────
exports.stopRecording = async (req, res) => {
  try {
    const { classId } = req.params;
    const isAdmin = req.user.role === 'admin' || req.user.role === 'sub_admin';

    const classCheck = await pool.query(
      'SELECT * FROM live_classes WHERE id = $1',
      [classId]
    );
    if (classCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found' });
    }
    const cls = classCheck.rows[0];
    if (!isAdmin && cls.instructor_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the instructor can stop recording' });
    }

    // Use local media transport recorder service
    const recordingService = require('../services/recordingService');
    const result = await recordingService.stopRecording(classId);
    res.json(result);
  } catch (error) {
    console.error('Stop recording error:', error);
    res.status(500).json({ error: error.message || 'Server error' });
  }
};

// ─────────────────────────────────────────────
// UPLOAD RECORDING (client-side)
// ─────────────────────────────────────────────
exports.uploadRecording = async (req, res) => {
  try {
    const { classId } = req.params;
    const file = req.file;
    const { duration, fileSize } = req.body;

    if (!file) return res.status(400).json({ error: 'No file uploaded' });

    const classCheck = await pool.query(
      'SELECT * FROM live_classes WHERE id = $1 AND instructor_id = $2',
      [classId, req.user.id]
    );
    if (classCheck.rows.length === 0) {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      return res.status(403).json({ error: 'Only the instructor can upload recordings' });
    }

    const finalPath = path.join(RECORDINGS_DIR, file.filename);
    try { fs.renameSync(file.path, finalPath); }
    catch (_) { fs.copyFileSync(file.path, finalPath); fs.unlinkSync(file.path); }

    const stats = fs.statSync(finalPath);
    const filePath = `/class-recordings/${file.filename}`;

    let existing = await pool.query(
      'SELECT * FROM class_recordings WHERE class_id = $1 ORDER BY created_at DESC LIMIT 1',
      [classId]
    );

    let recordingData;
    if (existing.rows.length === 0) {
      const r = await pool.query(
        `INSERT INTO class_recordings (class_id, file_name, file_path, started_at, ended_at, duration, file_size)
         VALUES ($1, $2, $3, NOW(), NOW(), $4, $5) RETURNING *`,
        [classId, file.filename, filePath, duration || 0, stats.size]
      );
      recordingData = r.rows[0];
    } else {
      const r = await pool.query(
        `UPDATE class_recordings SET file_name=$1, file_path=$2, ended_at=NOW(), duration=$3, file_size=$4
         WHERE id=$5 RETURNING *`,
        [file.filename, filePath, duration || 0, stats.size, existing.rows[0].id]
      );
      recordingData = r.rows[0];
    }

    await pool.query('UPDATE live_classes SET recording_url = $1 WHERE id = $2', [filePath, classId]);

    res.json({ message: 'Recording saved', recording: recordingData });
  } catch (error) {
    console.error('Upload recording error:', error);
    if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
    }
    res.status(500).json({ error: 'Server error: ' + error.message });
  }
};

// ─────────────────────────────────────────────
// GET BATCH RECORDINGS
// Students + admin/sub_admin + assigned channel_partner only
// ─────────────────────────────────────────────
exports.getBatchRecordings = async (req, res) => {
  try {
    const { batchId } = req.params;

    if (req.user.role === 'channel_partner') {
      return res.status(403).json({ error: 'Access denied. Channel partners do not have access to recordings.' });
    }

    if (req.user.role === 'student') {
      // Students must be enrolled and not on hold or restricted (bypass for demo batches)
      const enrollCheck = await pool.query(
        `SELECT bs.access_status, bs.status, b.is_demo_batch 
         FROM batch_students bs
         JOIN batches b ON bs.batch_id = b.id
         WHERE bs.batch_id = $1 AND bs.student_id = $2 AND bs.status IN ('active', 'deactivated', 'completed')`,
        [batchId, req.user.id]
      );
      if (enrollCheck.rows.length === 0) {
        return res.status(403).json({ error: 'Not enrolled in this batch' });
      }
      
      const { status, access_status, is_demo_batch } = enrollCheck.rows[0];

      if (status === 'deactivated') {
        return res.status(403).json({ error: 'You are restricted from this batch. Please Contact Us for Help.', code: 'ACCESS_RESTRICTED' });
      }
      if (status !== 'completed' && access_status === 'locked' && !is_demo_batch) {
        return res.status(403).json({ error: 'Batch on hold. Please make a payment to access class recordings.', code: 'ACCESS_LOCKED' });
      }
    }

    // Get last 2 completed classes with recordings
    const result = await pool.query(
      `SELECT cr.id, cr.class_id, cr.file_name, cr.file_path,
              cr.duration, cr.file_size, cr.created_at, cr.status,
              lc.title as class_title, lc.scheduled_at, lc.batch_id
       FROM class_recordings cr
       JOIN live_classes lc ON cr.class_id = lc.id
       WHERE lc.batch_id = $1
         AND lc.status = 'completed'
         AND cr.file_path IS NOT NULL
         AND cr.is_accessible = true
         AND cr.status != 'failed'
       ORDER BY lc.scheduled_at DESC
       LIMIT 2`,
      [batchId]
    );

    const backendUrl = process.env.BACKEND_URL || 'https://web.queenaxe.com';
    const path = require('path');

    const recordings = result.rows
      .filter(r => r.file_path) // only need a valid path — don't check filesystem (may run in Docker)
      .map(r => ({
        id: r.id,
        class_id: r.class_id,
        class_title: r.class_title,
        scheduled_at: r.scheduled_at,
        duration: r.duration,
        created_at: r.created_at,
        status: r.status,
        stream_url: r.status === 'recording' || r.status === 'processing' || r.status === 'queued' ? null : `${backendUrl}/class-recordings/${path.basename(r.file_path)}`,
        has_recording: true,
      }));

    res.json({ recordings });
  } catch (error) {
    console.error('Get batch recordings error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ─────────────────────────────────────────────
// GET ALL RECORDINGS (admin/sub_admin/channel_partner only)
// Returns all class recordings across all batches
// ─────────────────────────────────────────────
exports.getAllRecordings = async (req, res) => {
  try {
    if (req.user.role === 'channel_partner') {
      return res.status(403).json({ error: 'Access denied. Channel partners do not have access to recordings.' });
    }

    const { batchId, courseId } = req.query;
    const isPartner = req.user.role === 'channel_partner';

    if (req.user.role !== 'admin' && req.user.role !== 'sub_admin') {
      return res.status(403).json({ error: 'Administrative access required' });
    }

    let query = `
      SELECT
         cr.id, cr.class_id, cr.file_name, cr.file_path,
         cr.duration, cr.file_size, cr.created_at, cr.status,
         lc.title as class_title, lc.scheduled_at, lc.batch_id,
         b.name as batch_name, b.is_demo_batch,
         c.language, c.level
       FROM class_recordings cr
       JOIN live_classes lc ON cr.class_id = lc.id
       LEFT JOIN batches b ON lc.batch_id = b.id
       LEFT JOIN courses c ON b.course_id = c.id
       WHERE cr.created_at >= NOW() - INTERVAL '48 hours'
    `;

    const params = [];

    if (isPartner) {
      params.push(req.user.id);
      query += ` AND b.id IN (SELECT batch_id FROM channel_partner_batches WHERE partner_id = $${params.length})`;
    }

    query += ` ORDER BY cr.created_at DESC LIMIT 200`;

    const result = await pool.query(query, params);

    const backendUrl = process.env.BACKEND_URL || 'https://web.queenaxe.com';

    const recordings = result.rows.map(r => {
      const status = r.status || 'completed';
      const isAvailable = status !== 'recording' && status !== 'processing' && status !== 'queued' && status !== 'failed';
      return {
        id: r.id,
        class_id: r.class_id,
        class_title: r.class_title,
        scheduled_at: r.scheduled_at,
        batch_id: r.batch_id,
        batch_name: r.batch_name,
        is_demo_batch: r.is_demo_batch || false,
        language: r.language,
        level: r.level,
        duration: r.duration,
        file_size: r.file_size,
        created_at: r.created_at,
        file_name: r.file_name,
        status: status,
        file_exists: (isAvailable && r.file_name) ? fs.existsSync(path.join(RECORDINGS_DIR, r.file_name)) : false,
        stream_url: (isAvailable && r.file_path) ? `${backendUrl}/class-recordings/${path.basename(r.file_path)}` : null,
        download_url: (isAvailable && r.file_path) ? `${backendUrl}/class-recordings/${path.basename(r.file_path)}?download=1` : null,
      };
    });

    // Storage stats
    let totalMb = 0;
    try {
      const files = fs.readdirSync(RECORDINGS_DIR);
      for (const f of files) {
        const stat = fs.statSync(path.join(RECORDINGS_DIR, f));
        totalMb += stat.size;
      }
      totalMb = Math.round(totalMb / (1024 * 1024));
    } catch (_) {}

    res.json({ recordings, total_count: recordings.length, total_mb: totalMb });
  } catch (error) {
    console.error('Get all recordings error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// ─────────────────────────────────────────────
// GET CLASS RECORDINGS
// ─────────────────────────────────────────────
exports.getClassRecordings = async (req, res) => {
  try {
    if (req.user.role === 'channel_partner') {
      return res.status(403).json({ error: 'Access denied. Channel partners do not have access to recordings.' });
    }
    const { classId } = req.params;
    const result = await pool.query(
      'SELECT * FROM class_recordings WHERE class_id = $1 ORDER BY created_at DESC',
      [classId]
    );
    res.json({ recordings: result.rows });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
};

// ─────────────────────────────────────────────
// GET COURSE RECORDINGS
// ─────────────────────────────────────────────
exports.getCourseRecordings = async (req, res) => {
  try {
    if (req.user.role === 'channel_partner') {
      return res.status(403).json({ error: 'Access denied. Channel partners do not have access to recordings.' });
    }
    const { courseId } = req.params;
    const result = await pool.query(
      `SELECT cr.*, lc.title as class_title, lc.scheduled_at
       FROM class_recordings cr JOIN live_classes lc ON cr.class_id = lc.id
       WHERE lc.course_id = $1 ORDER BY lc.scheduled_at DESC`,
      [courseId]
    );
    res.json({ recordings: result.rows });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
};

// ─────────────────────────────────────────────
// PROCESS RECORDING (Admin - manual trigger)
// ─────────────────────────────────────────────
exports.processRecording = async (req, res) => {
  try {
    const { recordingId } = req.params;
    if (req.user.role !== 'admin' && req.user.role !== 'sub_admin') {
      return res.status(403).json({ error: 'Administrative access required' });
    }

    const recordingService = require('../services/recordingService');
    // Start processing in the background to prevent HTTP request timeouts
    setImmediate(() => {
      recordingService.processSpecificRecording(recordingId).catch((error) => {
        console.error(`[BACKGROUND PROCESS] Error processing recording ${recordingId}:`, error.message);
      });
    });
    
    res.json({ message: 'Recording processing started in background' });
  } catch (error) {
    console.error('Process recording error:', error);
    res.status(500).json({ error: error.message || 'Server error' });
  }
};

// ─────────────────────────────────────────────
// DELETE RECORDING
// ─────────────────────────────────────────────
exports.deleteRecording = async (req, res) => {
  try {
    const { recordingId } = req.params;
    const recording = await pool.query('SELECT * FROM class_recordings WHERE id = $1', [recordingId]);
    if (recording.rows.length === 0) return res.status(404).json({ error: 'Recording not found' });

    const r = recording.rows[0];
    const accessCheck = await pool.query(
      `SELECT lc.* FROM live_classes lc WHERE lc.id = $1 AND (lc.instructor_id = $2 OR $3 = 'admin')`,
      [r.class_id, req.user.id, req.user.role]
    );
    if (accessCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Only instructor or admin can delete recordings' });
    }

    if (r.file_name) {
      const localPath = path.join(RECORDINGS_DIR, r.file_name);
      if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
    }
    await pool.query('DELETE FROM class_recordings WHERE id = $1', [recordingId]);
    res.json({ message: 'Recording deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
};

// ─────────────────────────────────────────────
// PURGE EXPIRED RECORDINGS (admin — manual trigger or startup)
// Marks recordings older than 48h as inaccessible and deletes VPS files > 24h
// ─────────────────────────────────────────────
exports.purgeExpiredRecordings = async (req, res) => {
  try {
    if (req.user.role !== 'admin' && req.user.role !== 'sub_admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const { deleted } = await runRecordingCleanup();
    res.json({ message: `Cleanup complete: ${deleted} recording(s) older than 48h deleted`, deleted });
  } catch (error) {
    console.error('Purge recordings error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

/**
 * Shared cleanup logic — called by cron and manual purge endpoint.
 * Deletes VPS files AND DB records older than 48 hours.
 * ALSO enforces a quota of max 2 recordings per batch.
 * Returns { deleted: number }
 */
async function runRecordingCleanup() {
  // 1. Delete recordings older than 48 hours
  const toDelete = await pool.query(
    `SELECT id, file_name, file_path FROM class_recordings
     WHERE created_at < NOW() - INTERVAL '48 hours'
       AND COALESCE(status, 'completed') != 'recording'`
  );

  let deleted = 0;
  for (const rec of toDelete.rows) {
    // Delete VPS file — try absolute file_path first, then basename fallback
    const filesToTry = [
      rec.file_path,
      rec.file_path ? path.join(RECORDINGS_DIR, path.basename(rec.file_path)) : null,
      rec.file_name ? path.join(RECORDINGS_DIR, rec.file_name) : null,
    ].filter(Boolean);

    for (const fp of filesToTry) {
      try {
        if (fs.existsSync(fp)) { fs.unlinkSync(fp); break; }
      } catch (err) {
        console.error(`Failed to delete recording file ${fp}:`, err.message);
      }
    }
    // Delete DB record
    await pool.query('DELETE FROM class_recordings WHERE id = $1', [rec.id]);
    deleted++;
  }

  if (deleted > 0) console.log(`🗑️  Recording cleanup: deleted ${deleted} recording(s) older than 48h`);

  // 2. Enforce max 2 recordings per batch quota
  let quotaDeleted = 0;
  const quotaQuery = await pool.query(
    `SELECT cr.id, cr.file_name, cr.file_path
     FROM class_recordings cr
     JOIN live_classes lc ON cr.class_id = lc.id
     WHERE cr.id NOT IN (
       SELECT ranked.id FROM (
         SELECT cr2.id, ROW_NUMBER() OVER(PARTITION BY lc2.batch_id ORDER BY cr2.created_at DESC) as rn
         FROM class_recordings cr2
         JOIN live_classes lc2 ON cr2.class_id = lc2.id
         WHERE COALESCE(cr2.status, 'completed') != 'recording'
           AND lc2.batch_id IS NOT NULL
       ) ranked WHERE ranked.rn <= 2
     )
     AND COALESCE(cr.status, 'completed') != 'recording'`
  );

  for (const rec of quotaQuery.rows) {
    const filesToTry = [
      rec.file_path,
      rec.file_path ? path.join(RECORDINGS_DIR, path.basename(rec.file_path)) : null,
      rec.file_name ? path.join(RECORDINGS_DIR, rec.file_name) : null,
    ].filter(Boolean);

    for (const fp of filesToTry) {
      try {
        if (fs.existsSync(fp)) { fs.unlinkSync(fp); break; }
      } catch (err) {
        console.error(`Failed to delete quota-exceeded recording file ${fp}:`, err.message);
      }
    }
    await pool.query('DELETE FROM class_recordings WHERE id = $1', [rec.id]);
    quotaDeleted++;
  }

  if (quotaDeleted > 0) console.log(`🗑️  Recording cleanup: deleted ${quotaDeleted} recording(s) to enforce 2-per-batch quota`);

  // 3. Clean up residual temp/part files older than 24 hours in parts and parts-tmp
  const partsTmpDir = path.join(RECORDINGS_DIR, 'parts-tmp');
  const partsDir = path.join(RECORDINGS_DIR, 'parts');
  const cutoffTime = Date.now() - 24 * 60 * 60 * 1000;

  for (const dir of [partsTmpDir, partsDir]) {
    if (fs.existsSync(dir)) {
      try {
        const files = fs.readdirSync(dir);
        for (const file of files) {
          const fp = path.join(dir, file);
          const stat = fs.statSync(fp);
          if (stat.mtimeMs < cutoffTime) {
            try { fs.unlinkSync(fp); } catch (_) {}
          }
        }
      } catch (err) {
        console.error(`Failed to clean residual parts in ${dir}:`, err.message);
      }
    }
  }

  return { deleted: deleted + quotaDeleted };
}

exports.runRecordingCleanup = runRecordingCleanup;
exports.downloadRecording = async (req, res) => {
  try {
    if (req.user.role !== 'admin' && req.user.role !== 'sub_admin' && req.user.role !== 'teacher') {
      return res.status(403).json({ error: 'Access denied' });
    }
    const recording = await pool.query('SELECT * FROM class_recordings WHERE id = $1', [req.params.recordingId]);
    if (recording.rows.length === 0) return res.status(404).json({ error: 'Recording not found' });

    const r = recording.rows[0];
    // Try absolute file_path first (mediasoup recordings), then basename fallback (legacy)
    const filePath = (r.file_path && fs.existsSync(r.file_path))
      ? r.file_path
      : (r.file_name ? path.join(RECORDINGS_DIR, r.file_name) : null);

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Recording file not found on disk' });
    }

    res.setHeader('Content-Disposition', 'inline');
    res.sendFile(filePath);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
};
