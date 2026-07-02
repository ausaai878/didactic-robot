const pool = require('../config/database');
const { fromISTString, formatIST, isUpcoming, isPast } = require('../utils/timezone');
const { notifyBatchStudents } = require('../utils/notifications');
const { getIo } = require('../utils/socketInstance');
const cache = require('../utils/cache');
// mediasoup services (lazy-require to avoid circular deps at startup)
function getMediasoupSvc() {
  return require('../services/mediasoupService');
}
function getRecordingSvc() {
  return require('../services/recordingService');
}

/**
 * Convert a datetime string from IST to UTC.
 * The frontend datetime-local input sends "2026-04-22T18:09" with no timezone.
 */
function toUTCFromIST(dateStr) {
  if (!dateStr) return dateStr;
  const s = String(dateStr).trim();
  // Already has timezone info — trust it
  if (s.endsWith('Z') || s.includes('+') || s.includes('-', 10)) {
    return new Date(s).toISOString();
  }
  // Naive string (e.g. from datetime-local) — treat as IST.
  // We append "+05:30" to force parsing as IST regardless of server local time.
  const istStr = s.includes('T') ? `${s}:00+05:30` : `${s}T00:00:00+05:30`;
  const d = new Date(istStr);
  if (isNaN(d.getTime())) return new Date(s).toISOString(); // fallback to default parsing
  return d.toISOString();
}
exports.toUTCFromIST = toUTCFromIST;

/**
 * Get the count of completed classes for a batch that met the minimum duration.
 * This is used to initialize used_units for new students.
 * 
 * @param {number} batchId 
 * @param {Object} [client] - Optional database client for transaction
 * @returns {Promise<number>}
 */
async function getCompletedClassesCount(batchId, client = pool) {
  const result = await client.query(`
    SELECT COUNT(*) 
    FROM live_classes lc
    JOIN batches b ON lc.batch_id = b.id
    WHERE lc.batch_id = $1 
      AND lc.status = 'completed'
      AND (
        b.min_class_duration_minutes IS NULL 
        OR b.min_class_duration_minutes = 0
        OR COALESCE(lc.actual_duration_minutes, EXTRACT(EPOCH FROM (COALESCE(lc.ended_at, lc.scheduled_at + (lc.duration * INTERVAL '1 minute')) - COALESCE(lc.started_at, lc.scheduled_at))) / 60) >= b.min_class_duration_minutes
      )
  `, [batchId]);
  return parseInt(result.rows[0].count);
}
exports.getCompletedClassesCount = getCompletedClassesCount;

/**
 * Auto-expire stale classes:
 * 1. Any LIVE class where the teacher has been absent for more than 15 minutes.
 * 2. Any LIVE class where scheduled end time + 2 hours grace has passed.
 * 3. Any SCHEDULED class where scheduled start time + 24 hours has passed (never started).
 */
async function autoExpireClasses() {
  try {
    const expired = await pool.query(`
      UPDATE live_classes
      SET status = 'completed',
          ended_at = CASE WHEN ended_at IS NULL THEN NOW() ELSE ended_at END,
          actual_duration_minutes = CASE
            WHEN started_at IS NOT NULL AND ended_at IS NULL
            THEN EXTRACT(EPOCH FROM (NOW() - started_at)) / 60
            ELSE actual_duration_minutes
          END
      WHERE status IN ('live', 'scheduled')
        AND (
          -- Rule 1: Live class where teacher has been absent for 15m (Task 29C)
          -- Modified: teacher_last_seen_at check only triggers if teacher was ever there.
          -- Grace period notification handled in Rule 1.1 logic.
          (status = 'live' AND teacher_last_seen_at IS NOT NULL AND teacher_last_seen_at < NOW() - INTERVAL '15 minutes')
          OR
          -- Rule 1.1: Live class where teacher NEVER joined within 15m of start
          (status = 'live' AND teacher_joined_at IS NULL AND started_at < NOW() - INTERVAL '15 minutes')
          OR 
          -- Rule 2: Live class where scheduled end time + 15 minutes grace has passed
          (status = 'live' AND (scheduled_at + (duration * INTERVAL '1 minute')) < NOW() - INTERVAL '15 minutes')
          OR
          -- Rule 3: Scheduled class that never started and is now 24 hours past its START time
          (status = 'scheduled' AND scheduled_at < NOW() - INTERVAL '24 hours')
          OR
          -- Rule 4: Overlapping live classes (keep only the most recently started one per batch)
          (status = 'live' AND id IN (
             SELECT id FROM (
               SELECT id, ROW_NUMBER() OVER (PARTITION BY batch_id ORDER BY started_at DESC NULLS LAST, id DESC) as rank
               FROM live_classes WHERE status = 'live'
             ) t WHERE rank > 1
          ))
          OR
          -- Rule 5: A newer class is scheduled and its time has arrived (within 1 min)
          (status = 'live' AND EXISTS (
             SELECT 1 FROM live_classes lc2
             WHERE lc2.batch_id = live_classes.batch_id
               AND (lc2.status = 'live' OR lc2.status = 'scheduled')
               AND (lc2.scheduled_at <= NOW() + INTERVAL '1 minute' OR lc2.started_at IS NOT NULL)
               AND lc2.id > live_classes.id
          ))
        )
      RETURNING id, batch_id
    `);

    if (expired.rows.length > 0) {
      console.log(`🏁 autoExpireClasses: marked ${expired.rows.length} class(es) as completed: [${expired.rows.map(r => r.id).join(', ')}]`);
    } else {
      console.log('🏁 autoExpireClasses: no classes to expire');
    }

    // Await each deduction sequentially — fire-and-forget hides failures silently
    const { processClassCompletion } = require('./classUnitController');
    for (const cls of expired.rows) {
      if (cls.batch_id) {
        console.log(`[AUTO-PURGE] Triggering completion logic for class ${cls.id}`);
        try {
          await processClassCompletion(cls.id, false);
        } catch (err) {
          console.error(`❌ Auto-purge failed for class ${cls.id}:`, err.message);
        }
      }
    }
  } catch (err) {
    console.warn('autoExpireClasses error:', err.message);
  }
}
exports.autoExpireClasses = autoExpireClasses;

/**
 * Heartbeat for teacher presence tracking (Task 29B/C)
 */
exports.heartbeat = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'UPDATE live_classes SET teacher_last_seen_at = NOW() WHERE id = $1 AND (instructor_id = $2 OR $3 = true) RETURNING id',
      [id, req.user.id, req.user.role === 'admin' || req.user.role === 'sub_admin']
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found or unauthorized' });
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Heartbeat error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

/**
 * Deduct 1 class credit from every active, non-demo student in a batch
 * when a class is completed.
 *
 * Rules:
 *  - Students with status = 'active' are processed (regardless of access_status).
 *    access_status = 'locked' means they already hit zero — we still record the
 *    consumption event so history is accurate, but we don't go below 0.
 *  - Demo users (is_demo = true) are never deducted.
 *  - Idempotent: INSERT ... ON CONFLICT DO NOTHING prevents double-deduction.
 *  - After deduction, if remaining_units reaches 0, access_status is set to 'locked'.
 *
 * @param {number} classId
 * @param {number} batchId
 */
async function consumeUnitsForClass(classId, batchId) {
  console.log(`🚨 consumeUnitsForClass START — class ${classId}, batch ${batchId}`);

  // ── Demo batch guard ──────────────────────────────────────────────────────
  const batchCheck = await pool.query(
    'SELECT is_demo_batch, min_class_duration_minutes FROM batches WHERE id = $1',
    [batchId]
  );
  if (batchCheck.rows[0]?.is_demo_batch) {
    console.log(`⏭  consumeUnitsForClass SKIPPED — batch ${batchId} is a demo batch, no unit deduction`);
    return;
  }

  // ── Backlog class guard ──────────────────────────────────────────────────
  const classCheckRes = await pool.query(
    'SELECT is_backlog FROM live_classes WHERE id = $1',
    [classId]
  );
  if (classCheckRes.rows[0]?.is_backlog) {
    console.log(`⏭  consumeUnitsForClass SKIPPED — class ${classId} is a backlog class, no unit deduction`);
    return;
  }

  // ── Minimum duration threshold check ─────────────────────────────────────
  // If the batch has a min_class_duration_minutes set, check that the class
  // actually ran for at least that long before deducting units.
  const minDuration = parseInt(batchCheck.rows[0]?.min_class_duration_minutes || 0, 10);
  if (minDuration > 0) {
    const classCheck = await pool.query(
      `SELECT actual_duration_minutes, started_at, ended_at,
              EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - COALESCE(started_at, scheduled_at))) / 60 AS computed_minutes
       FROM live_classes WHERE id = $1`,
      [classId]
    );
    if (classCheck.rows.length > 0) {
      const cls = classCheck.rows[0];
      // Use actual_duration_minutes if set, otherwise compute from timestamps
      const actualMinutes = parseFloat(cls.actual_duration_minutes || cls.computed_minutes || 0);
      if (actualMinutes < minDuration) {
        console.log(`⏭  consumeUnitsForClass SKIPPED — class ${classId} ran ${actualMinutes.toFixed(1)} min, threshold is ${minDuration} min`);
        return;
      }
      console.log(`✅ Duration check passed — class ${classId} ran ${actualMinutes.toFixed(1)} min (threshold: ${minDuration} min)`);
    }
  }

  const client = await pool.connect();

  // Collect student_ids that were actually deducted so we can notify them via socket
  const notifyStudentIds = [];

  try {
    await client.query('BEGIN');

    // Get ALL active, non-demo students — regardless of access_status.
    // We removed the access_status = 'active' filter because a student with
    // access_status = 'locked' (already at 0 units) should still have the
    // consumption event recorded so history stays accurate.
    // Include granted_units to skip students who never paid (no payment recorded).
    const studentsRes = await client.query(
      `SELECT bs.id as batch_student_id, bs.student_id, bs.remaining_units, bs.used_units, bs.access_status, bs.granted_units
       FROM batch_students bs
       JOIN users u ON bs.student_id = u.id
       WHERE bs.batch_id = $1
         AND bs.status = 'active'
         AND (u.is_demo IS NULL OR u.is_demo = false)`,
      [batchId]
    );

    console.log(`🚨 consumeUnitsForClass — found ${studentsRes.rows.length} student(s) in batch ${batchId}`);
    let deducted = 0;
    let skipped = 0;

    for (const student of studentsRes.rows) {
      console.log(`   → student bs_id=${student.batch_student_id} remaining=${student.remaining_units} access=${student.access_status} granted=${student.granted_units}`);

      // Idempotent insert — silently skips if already consumed for this class
      const inserted = await client.query(
        `INSERT INTO class_unit_consumption (batch_student_id, live_class_id, units_consumed, notes)
         VALUES ($1, $2, 1, 'auto-deducted on class completion')
         ON CONFLICT (batch_student_id, live_class_id) DO NOTHING
         RETURNING id`,
        [student.batch_student_id, classId]
      );

      if (inserted.rows.length === 0) {
        // Already consumed for this class — skip counter update
        console.log(`   → SKIP (already consumed)`);
        skipped++;
        continue;
      }

      // Always deduct 1 from remaining and add 1 to used, even if remaining <= 0.
      // This ensures that "Used Classes" always reflects actual conducted classes.
      // If a student is on hold (granted=0), remaining will become negative, 
      // which is corrected when they later make a payment.
      const newRemaining = (parseFloat(student.remaining_units) || 0) - 1;
      const newUsed = (parseFloat(student.used_units) || 0) + 1;
      
      // Lock access when remaining drops below 1 (handles decimal credits)
      const newAccessStatus = newRemaining < 1.0 ? 'locked' : 'active';

      await client.query(
        `UPDATE batch_students
         SET remaining_units = $1,
             used_units      = $2,
             access_status   = $3,
             updated_at      = NOW()
         WHERE id = $4`,
        [newRemaining, newUsed, newAccessStatus, student.batch_student_id]
      );

      console.log(`   → DEDUCTED: bs_id=${student.batch_student_id} remaining ${student.remaining_units} → ${newRemaining}, access=${newAccessStatus}`);
      deducted++;

      // Queue this student for socket notification (deducted OR recorded at 0)
      notifyStudentIds.push(student.student_id);
    }

    await client.query('COMMIT');
    console.log(`✅ consumeUnitsForClass DONE — class ${classId} batch ${batchId}: ${deducted} deducted, ${skipped} skipped`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`❌ consumeUnitsForClass FAILED — class ${classId} batch ${batchId}:`, err.message);
    throw err;
  } finally {
    client.release();
  }

  // ── Emit real-time socket event to each affected student ──────────────────
  // This fires AFTER the transaction commits so the DB is consistent before
  // the frontend re-fetches. Students listening on their user room will
  // immediately call fetchBatches() to show the updated remaining_units.
  const io = getIo();
  if (io && notifyStudentIds.length > 0) {
    for (const studentId of notifyStudentIds) {
      io.to(`user-${studentId}`).emit('units-updated', {
        batch_id: batchId,
        class_id: classId,
      });
      console.log(`   📡 Emitted units-updated → user-${studentId}`);
      // Invalidate per-student caches so the next HTTP fetch is fresh
      cache.invalidate(`student-batches:${studentId}`);
      cache.invalidate(`my-classes:${studentId}`);
    }
  }
}
exports.consumeUnitsForClass = consumeUnitsForClass;

// Get all live classes
// Admin/sub_admin: sees all classes.
// Teacher: sees only classes in batches they are assigned to.
// Channel Partner: sees only classes in batches they are assigned to.
exports.getAllClasses = async (req, res) => {
  try {
    const { status, courseId, batchId } = req.query;
    const isTeacher = req.user.role === 'teacher';
    const isPartner = req.user.role === 'channel_partner';

    let query = `
      SELECT lc.*, c.title as course_title, c.thumbnail,
      b.name as batch_name, b.id as batch_id,
      u.name as instructor_name,
      (SELECT COUNT(*) FROM class_participants WHERE class_id = lc.id) as participant_count
      FROM live_classes lc
      LEFT JOIN batches b ON lc.batch_id = b.id
      LEFT JOIN courses c ON b.course_id = c.id
      LEFT JOIN users u ON lc.instructor_id = u.id
      WHERE 1=1
    `;
    const params = [];

    // Teachers only see classes in their assigned batches
    if (isTeacher) {
      params.push(req.user.id);
      query += ` AND EXISTS (
        SELECT 1 FROM batch_teachers bt
        WHERE bt.batch_id = lc.batch_id AND bt.teacher_id = $${params.length}
      )`;
    }

    // Channel Partners only see classes in their assigned batches
    if (isPartner) {
      params.push(req.user.id);
      query += ` AND EXISTS (
        SELECT 1 FROM channel_partner_batches cpb
        WHERE cpb.batch_id = lc.batch_id AND cpb.partner_id = $${params.length}
      )`;
    }

    if (status) {
      params.push(status);
      query += ` AND lc.status = $${params.length}`;
    }

    if (courseId) {
      params.push(courseId);
      query += ` AND c.id = $${params.length}`;
    }

    if (batchId) {
      // For teachers, verify they are assigned to the requested batch before filtering
      if (isTeacher) {
        const assignCheck = await pool.query(
          'SELECT id FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2',
          [batchId, req.user.id]
        );
        if (assignCheck.rows.length === 0) {
          return res.status(403).json({ error: 'You are not assigned to this batch' });
        }
      }
      if (isPartner) {
        const cpCheck = await pool.query(
          'SELECT 1 FROM channel_partner_batches WHERE partner_id = $1 AND batch_id = $2',
          [req.user.id, batchId]
        );
        if (cpCheck.rows.length === 0) {
          return res.status(403).json({ error: 'Access denied. You are not assigned to this batch.' });
        }
      }
      params.push(batchId);
      query += ` AND lc.batch_id = $${params.length}`;
    }

    query += ' ORDER BY lc.scheduled_at ASC';

    const result = await pool.query(query, params);

    const classesWithIST = result.rows.map(cls => {
      const isClassUpcoming = isUpcoming(cls.scheduled_at);
      const isClassPast = isPast(cls.scheduled_at, cls.duration);
      return {
        ...cls,
        scheduled_at_ist: formatIST(cls.scheduled_at),
        is_upcoming: isClassUpcoming,
        is_past: isClassPast,
        display_category: isClassUpcoming ? 'upcoming' : (isClassPast ? 'past' : 'live'),
      };
    });

    res.json({ classes: classesWithIST });
  } catch (error) {
    console.error('Get classes error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get my enrolled classes (student - from batches)
exports.getMyClasses = async (req, res) => {
  try {
    // Fetch student's active or deactivated batches and their access status
    const studentBatches = await pool.query(
      `SELECT batch_id, access_status, status FROM batch_students WHERE student_id = $1 AND status IN ('active', 'deactivated', 'completed')`,
      [req.user.id]
    );

    const relevantBatchIds = studentBatches.rows
      .map(b => b.batch_id);

    if (relevantBatchIds.length === 0) {
      return res.json({ classes: [] });
    }

    // Serve from cache if available
    const cacheKey = `my-classes:${req.user.id}`;
    const hit = cache.get(cacheKey);
    if (hit) return res.json(hit);

    const result = await pool.query(
      `SELECT lc.*,
      b.name as batch_name, b.id as batch_id, b.is_demo_batch as batch_is_demo, b.end_date as batch_end_date,
      c.title as course_title, c.thumbnail, c.language,
      u.name as instructor_name,
      (SELECT COUNT(*) FROM class_participants WHERE class_id = lc.id) as participant_count,
      cp.joined_at as my_joined_at,
      bs.access_status as batch_access_status,
      bs.status as batch_status,
      bs.remaining_units as batch_remaining_units,
      bs.used_units as batch_used_units,
      bs.total_units as batch_total_units
      FROM live_classes lc
      JOIN batches b ON lc.batch_id = b.id
      JOIN courses c ON b.course_id = c.id
      LEFT JOIN users u ON lc.instructor_id = u.id
      JOIN batch_students bs ON b.id = bs.batch_id AND bs.student_id = $1 AND bs.status IN ('active', 'deactivated', 'completed')
      LEFT JOIN class_participants cp ON lc.id = cp.class_id AND cp.user_id = $1
      WHERE lc.batch_id = ANY($2)
        AND (lc.scheduled_at >= NOW() - INTERVAL '30 days'
          OR lc.status IN ('live', 'scheduled'))
        AND NOT (
          (bs.status = 'completed' OR b.end_date < NOW() OR (bs.total_units > 0 AND bs.used_units >= bs.total_units))
          AND (
            SELECT COUNT(*) 
            FROM class_recordings cr 
            JOIN live_classes lc2 ON cr.class_id = lc2.id 
            WHERE lc2.batch_id = b.id 
              AND cr.file_path IS NOT NULL 
              AND cr.is_accessible = true 
              AND cr.status != 'failed'
          ) = 0
        )
      ORDER BY
        CASE WHEN lc.status = 'live' THEN 0
             WHEN lc.status = 'scheduled' THEN 1
             ELSE 2 END,
        lc.scheduled_at ASC`,
      [req.user.id, relevantBatchIds]
    );
    
    console.log('Student classes query result:', result.rows.length, 'classes found for user', req.user.id);
    
    // Add IST formatted time and categorize as upcoming/past
    const classesWithIST = result.rows.map(cls => {
      const isClassUpcoming = isUpcoming(cls.scheduled_at);
      const isClassPast = isPast(cls.scheduled_at, cls.duration);
      
      return {
        ...cls,
        scheduled_at_ist: formatIST(cls.scheduled_at),
        is_upcoming: isClassUpcoming,
        is_past: isClassPast,
        display_category: isClassUpcoming ? 'upcoming' : (isClassPast ? 'past' : 'live')
      };
    });

    const payload = { classes: classesWithIST };
    // Cache for 30s — short TTL because class status can change (live → completed)
    cache.set(cacheKey, payload, 30);
    res.json(payload);
  } catch (error) {
    console.error('Get my classes error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get single class by ID
exports.getClassById = async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      `SELECT lc.*, 
      b.name as batch_name, b.id as batch_id,
      c.title as course_title, c.thumbnail, c.language,
      u.name as instructor_name,
      (SELECT COUNT(*) FROM class_participants WHERE class_id = lc.id) as participant_count
      FROM live_classes lc
      LEFT JOIN batches b ON lc.batch_id = b.id
      LEFT JOIN courses c ON b.course_id = c.id
      LEFT JOIN users u ON lc.instructor_id = u.id
      WHERE lc.id = $1`,
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found' });
    }
    
    const cls = result.rows[0];
    const isClassUpcoming = isUpcoming(cls.scheduled_at);
    const isClassPast = isPast(cls.scheduled_at, cls.duration);
    
    const classWithIST = {
      ...cls,
      scheduled_at_ist: formatIST(cls.scheduled_at),
      is_upcoming: isClassUpcoming,
      is_past: isClassPast,
      display_category: isClassUpcoming ? 'upcoming' : (isClassPast ? 'past' : 'live')
    };
    
    res.json({ class: classWithIST });
  } catch (error) {
    console.error('Get class by ID error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get teacher classes (teacher only - from batches) - last 25 classes with duration
exports.getTeacherClasses = async (req, res) => {
  try {
    const msState = require('../services/meetingState');
    
    // Fetch upcoming/live classes (no limit) + last 20 past/cancelled classes
    const result = await pool.query(
      `SELECT lc.*,
      b.name as batch_name, b.id as batch_id,
      c.title as course_title, c.language, c.level,
      (SELECT COUNT(*) FROM class_participants WHERE class_id = lc.id) as participant_count
      FROM live_classes lc
      JOIN batches b ON lc.batch_id = b.id
      JOIN courses c ON b.course_id = c.id
      WHERE lc.instructor_id = $1
        AND (
          lc.status IN ('scheduled', 'live')
          OR lc.scheduled_at >= NOW() - INTERVAL '30 days'
        )
      ORDER BY
        CASE WHEN lc.status IN ('scheduled', 'live') THEN 0 ELSE 1 END ASC,
        lc.scheduled_at ASC`,
      [req.user.id]
    );
    
    // Add IST formatted time and categorize as upcoming/past
    const classesWithIST = result.rows.map(cls => {
      const isClassUpcoming = isUpcoming(cls.scheduled_at);
      const isClassPast = isPast(cls.scheduled_at, cls.duration);
      
      // Check if class is orphaned (live but teacher not in room)
      let isOrphaned = false;
      let graceRemainingSeconds = null;

      if (cls.status === 'live') {
        const room = msState.getRoom(cls.id);
        const teacherInRoom = room && room.peers.has(String(req.user.id));
        
        if (!teacherInRoom) {
          // Calculate grace remaining based on teacher_last_seen_at or started_at
          const lastSeenTime = cls.teacher_last_seen_at ? new Date(cls.teacher_last_seen_at).getTime() : (cls.started_at ? new Date(cls.started_at).getTime() : 0);
          
          if (lastSeenTime > 0) {
            const diffMs = Date.now() - lastSeenTime;
            const fifteenMinMs = 15 * 60 * 1000;
            const oneMinMs = 60 * 1000;

            // Only mark as orphaned if they've been gone for at least 1 minute
            // This prevents the warning from showing immediately after an intentional "End Class"
            // while the DB update or navigation is in progress.
            if (diffMs > oneMinMs) {
              isOrphaned = true;
              graceRemainingSeconds = Math.max(0, Math.ceil((fifteenMinMs - diffMs) / 1000));
            }
          }
        }
      }

      return {
        ...cls,
        scheduled_at_ist: formatIST(cls.scheduled_at),
        is_upcoming: isClassUpcoming,
        is_past: isClassPast,
        display_category: isClassUpcoming ? 'upcoming' : (isClassPast ? 'past' : 'live'),
        is_orphaned: isOrphaned,
        grace_remaining_seconds: graceRemainingSeconds
      };
    });
    
    res.json({ classes: classesWithIST });
  } catch (error) {
    console.error('Get teacher classes error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get notifications for current user
exports.getNotifications = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM notifications 
       WHERE user_id = $1 
       ORDER BY created_at DESC 
       LIMIT 50`,
      [req.user.id]
    );
    res.json({ notifications: result.rows });
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Mark a notification as read
exports.markNotificationRead = async (req, res) => {
  try {
    await pool.query(
      'UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );
    res.json({ message: 'Notification marked as read' });
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Mark all notifications as read
exports.markAllNotificationsRead = async (req, res) => {
  try {
    await pool.query(
      'UPDATE notifications SET is_read = TRUE WHERE user_id = $1',
      [req.user.id]
    );
    res.json({ message: 'All notifications marked as read' });
  } catch (error) {
    console.error('Mark all notifications read error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Join class — returns mediasoup room info instead of Jitsi token
exports.joinClass = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if class exists
    const classResult = await pool.query(
      `SELECT lc.*, b.id as batch_id, b.name as batch_name, b.is_demo_batch, c.language 
       FROM live_classes lc 
       LEFT JOIN batches b ON lc.batch_id = b.id 
       LEFT JOIN courses c ON b.course_id = c.id 
       WHERE lc.id = $1`,
      [id]
    );

    if (classResult.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found' });
    }

    const liveClass = classResult.rows[0];
    const isDemoBatch = liveClass.is_demo_batch;

    // Check if user is enrolled in the batch or is the instructor
    const isInstructor = String(liveClass.instructor_id) === String(req.user.id);
    const isAdmin = req.user.role === 'admin' || req.user.role === 'sub_admin';
    let isEnrolled = false;
    let batchStudent = null;

    if (liveClass.batch_id) {
      const enrollmentResult = await pool.query(
        'SELECT id, access_status, remaining_units FROM batch_students WHERE student_id = $1 AND batch_id = $2 AND status = $3',
        [req.user.id, liveClass.batch_id, 'active']
      );
      if (enrollmentResult.rows.length > 0) {
        isEnrolled = true;
        batchStudent = enrollmentResult.rows[0];
      }
    }

    const isDemoUser = req.user.is_demo;

    // Demo expiry check
    if (isDemoUser && req.user.demo_expires_at && new Date(req.user.demo_expires_at) < new Date()) {
      return res.status(403).json({ error: 'Your demo session has expired.', code: 'DEMO_EXPIRED' });
    }

    // Enrollment check
    if (!isInstructor && !isAdmin && !isEnrolled && !isDemoUser && req.user.role === 'student') {
      return res.status(403).json({ error: 'Not enrolled in this batch' });
    }

    // ── Credit / access check (students only, not demo, not teacher, not admin) ──
    if (
      req.user.role === 'student' &&
      !isDemoUser &&
      !isDemoBatch &&
      isEnrolled &&
      batchStudent &&
      parseFloat(batchStudent.remaining_units) < 1.0
    ) {
      return res.status(403).json({
        error: 'Insufficient class credits. You need at least 1 credit to join.',
        code: 'INSUFFICIENT_CREDITS',
        remaining_units: batchStudent.remaining_units,
        batch_id: liveClass.batch_id,
      });
    }

    console.log(`✅ User ${req.user.id} (${req.user.role}) joining class ${id} - ${liveClass.batch_name || 'No batch'}`);

    // Record participation
    await pool.query(
      `INSERT INTO class_participants (class_id, user_id)
      VALUES ($1, $2)
      ON CONFLICT (class_id, user_id) DO UPDATE SET joined_at = CURRENT_TIMESTAMP`,
      [id, req.user.id]
    );

    const isModerator = isInstructor || isAdmin;
    
    // Check MediaSoup availability and fall back to external meeting if needed
    let useExternalMeeting = false;
    let meetingLink = null;
    
    try {
      const mediasoupSvc = getMediasoupSvc();
      
      // Ensure mediasoup room exists (teacher creates it; students join after)
      const roomId = `class-${id}`;
      let mediasoupRoomId = liveClass.mediasoup_room_id || roomId;

      if (isModerator) {
        // Teacher/admin: create or ensure room exists
        await mediasoupSvc.createRoom(id, liveClass.batch_id);
        mediasoupRoomId = roomId;

        // Update class status to live
        if (liveClass.status === 'scheduled') {
          await pool.query(
            'UPDATE live_classes SET status = $1, started_at = NOW() WHERE id = $2',
            ['live', id]
          );
        }
      }

      // Get router RTP capabilities (may fail if room not yet created by teacher)
      let rtpCapabilities = null;
      try {
        rtpCapabilities = mediasoupSvc.getRouterRtpCapabilities(id);
      } catch (_) {
        // Room not yet created by teacher — client will retry via socket
      }

      res.json({
        mediasoup_room_id: mediasoupRoomId,
        rtpCapabilities,
        is_moderator: isModerator,
        class: liveClass,
      });
      
    } catch (error) {
      // MediaSoup not available, fall back to external meeting
      console.warn('MediaSoup unavailable, using external meeting:', error.message);
      useExternalMeeting = true;
      
      // Generate or retrieve external meeting link
      meetingLink = liveClass.external_meeting_link;
      
      if (!meetingLink && isModerator) {
        // Generate a meeting room link for this class
        const roomCode = `edusuite-${id}-${Date.now().toString(36)}`;
        meetingLink = `https://meet.google.com/${roomCode}`;
        
        // Save the meeting link and update class status
        await pool.query(
          `UPDATE live_classes 
           SET external_meeting_link = $1,
               status = CASE WHEN status = 'scheduled' THEN 'live' ELSE status END,
               started_at = CASE WHEN status = 'scheduled' THEN NOW() ELSE started_at END
           WHERE id = $2`,
          [meetingLink, id]
        );
      }
      
      res.json({
        external_meeting_link: meetingLink,
        use_external_meeting: true,
        meeting_platform: 'Google Meet',
        is_moderator: isModerator,
        class: {
          ...liveClass,
          external_meeting_link: meetingLink
        },
        message: 'Video conferencing via external meeting (MediaSoup unavailable)'
      });
    }
  } catch (error) {
    console.error('Join class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};


// Leave class
exports.leaveClass = async (req, res) => {
  try {
    const { id } = req.params;
    
    await pool.query(
      'UPDATE class_participants SET left_at = CURRENT_TIMESTAMP WHERE class_id = $1 AND user_id = $2',
      [id, req.user.id]
    );
    
    res.json({ message: 'Left class successfully' });
  } catch (error) {
    console.error('Leave class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Create class (teacher only - for batch; admin can create on behalf of teacher)
exports.createClass = async (req, res) => {
  try {
    const { batch_id, title, description, scheduled_at, duration, instructor_id, is_backlog, is_english_class } = req.body;
    
    if (!batch_id) {
      return res.status(400).json({ error: 'Batch ID is required' });
    }

    const isAdmin = req.user.role === 'admin' || req.user.role === 'sub_admin';
    
    // Determine the instructor: admin can pass instructor_id, teacher uses their own id
    let resolvedInstructorId = req.user.id;
    if (isAdmin && instructor_id) {
      resolvedInstructorId = instructor_id;
    }

    if (!isAdmin) {
      // Verify teacher is assigned to this batch
      const batchCheck = await pool.query(
        'SELECT id FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2',
        [batch_id, req.user.id]
      );
      if (batchCheck.rows.length === 0) {
        return res.status(403).json({ error: 'You are not assigned to this batch' });
      }
    } else if (instructor_id) {
      // Admin: verify the provided instructor is assigned to this batch (or assign them)
      const batchCheck = await pool.query(
        'SELECT id FROM batch_teachers WHERE batch_id = $1 AND teacher_id = $2',
        [batch_id, instructor_id]
      );
      if (batchCheck.rows.length === 0) {
        // Auto-assign teacher to batch for demo purposes
        await pool.query(
          'INSERT INTO batch_teachers (batch_id, teacher_id, assigned_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [batch_id, instructor_id, req.user.id]
        );
      }
    }
    
    // Convert scheduled_at to UTC.
    // The frontend sends a datetime-local string like "2026-04-22T18:09" which is IST.
    // If it has no timezone info, treat it as IST (UTC+5:30) and convert to UTC.
    const scheduledUTC = toUTCFromIST(scheduled_at);

    // FEATURE: Auto-end any currently live class in the same batch
    try {
      const liveClassRes = await pool.query(
        "SELECT id FROM live_classes WHERE batch_id = $1 AND status = 'live'",
        [batch_id]
      );
      if (liveClassRes.rows.length > 0) {
        const classUnitController = require('./classUnitController');
        for (const liveCls of liveClassRes.rows) {
          console.log(`[AUTO-END] Ending live class ${liveCls.id} in batch ${batch_id} before scheduling new class.`);
          await classUnitController.processClassCompletion(liveCls.id, true);
        }
      }
    } catch (err) {
      console.error('[AUTO-END] Error ending live classes:', err.message);
    }

    // Validate: scheduled class must not be before the batch start date
    const batchRes = await pool.query('SELECT start_date, end_date, is_active, is_demo_batch FROM batches WHERE id = $1', [batch_id]);
    if (batchRes.rows.length === 0) {
      return res.status(404).json({ error: 'Batch not found' });
    }
    const batchData = batchRes.rows[0];
    const batchStartDate = new Date(batchData.start_date);
    const batchEndDate = batchData.end_date ? new Date(batchData.end_date) : null;
    const scheduledDate = new Date(scheduledUTC);

    // For demo batches, allow scheduling up to 24 hours before the batch start date for recovery
    const threshold = batchData.is_demo_batch 
      ? new Date(batchStartDate.getTime() - 24 * 60 * 60 * 1000)
      : batchStartDate;

    if (scheduledDate < threshold) {
      return res.status(400).json({
        error: `Class cannot be scheduled before the batch start date (${batchStartDate.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })})`
      });
    }

    // For demo batches, prevent scheduling after the batch expires (48h limit)
    if (batchData.is_demo_batch && batchEndDate) {
      // Set end date to end of day if it's just a DATE, but for demos we want precision
      // If it's stored as TIMESTAMPTZ, it has precision. If DATE, it's 00:00:00.
      // We'll allow meetings to start up until the exact end_date.
      if (scheduledDate > batchEndDate) {
        return res.status(400).json({
          error: `Demo class cannot be scheduled after the batch expires (${batchEndDate.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true })})`
        });
      }
    }

    const result = await pool.query(
      `INSERT INTO live_classes (batch_id, title, description, instructor_id, scheduled_at, duration, is_backlog, is_english_class)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *`,
      [batch_id, title, description, resolvedInstructorId, scheduledUTC, duration, is_backlog || false, is_english_class || false]
    );

    const newClass = result.rows[0];

    // NOTIFICATION: Notify all students in the batch
    try {
      const istTime = formatIST(newClass.scheduled_at);
      await notifyBatchStudents(batch_id, {
        title: 'New Class Scheduled',
        message: `A new class "${title}" has been scheduled for ${istTime}.`,
        type: 'info'
      });
    } catch (nErr) {
      console.error('[NOTIFICATION-ERROR] Failed to notify about new class:', nErr.message);
    }

    res.status(201).json({ class: newClass });

    // Trigger auto-expiry immediately to purge any newly overlapping classes
    setImmediate(() => {
      autoExpireClasses().catch(e => console.error('[AUTO-EXPIRE] Immediate trigger failed:', e.message));
    });
  } catch (error) {
    console.error('Create class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Update class (teacher only)
exports.updateClass = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, scheduled_at, duration, status, is_backlog, is_english_class } = req.body;

    const isAdmin = req.user.role === 'admin' || req.user.role === 'sub_admin';

    // Convert IST naive string to UTC if needed
    const scheduledUTC = scheduled_at ? toUTCFromIST(scheduled_at) : null;

    // For teachers: verify they are still assigned to the batch this class belongs to.
    // This prevents editing a class after being removed from the batch.
    if (!isAdmin) {
      const assignmentCheck = await pool.query(
        `SELECT bt.id FROM live_classes lc
         JOIN batch_teachers bt ON lc.batch_id = bt.batch_id AND bt.teacher_id = $1
         WHERE lc.id = $2 AND lc.instructor_id = $1`,
        [req.user.id, id]
      );
      if (assignmentCheck.rows.length === 0) {
        return res.status(403).json({ error: 'You are not assigned to the batch for this class' });
      }
    }

    // Fetch previous status BEFORE the update so we can detect a transition to 'completed'.
    const prevResult = await pool.query('SELECT status, batch_id FROM live_classes WHERE id = $1', [id]);
    const previousStatus = prevResult.rows[0]?.status;
    const batch_id_for_validation = prevResult.rows[0]?.batch_id;

    // Validate scheduled date if it's being updated
    if (scheduledUTC && batch_id_for_validation) {
      const bRes = await pool.query('SELECT start_date, end_date, is_demo_batch FROM batches WHERE id = $1', [batch_id_for_validation]);
      if (bRes.rows.length > 0) {
        const bData = bRes.rows[0];
        const bStart = new Date(bData.start_date);
        const bEnd = bData.end_date ? new Date(bData.end_date) : null;
        const sched = new Date(scheduledUTC);

        const thresh = bData.is_demo_batch ? new Date(bStart.getTime() - 24 * 60 * 60 * 1000) : bStart;
        if (sched < thresh) {
          return res.status(400).json({ error: `Class cannot be scheduled before the batch start date (${bStart.toLocaleDateString()})` });
        }
        if (bData.is_demo_batch && bEnd && sched > bEnd) {
          return res.status(400).json({ error: `Demo class cannot be scheduled after the batch expires (${bEnd.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })})` });
        }
      }
    }

    const whereClause = isAdmin
      ? `WHERE id = $8`
      : `WHERE id = $8 AND instructor_id = $9`;
    const params = isAdmin
      ? [title, description, scheduledUTC, duration, status, is_backlog, is_english_class, id]
      : [title, description, scheduledUTC, duration, status, is_backlog, is_english_class, id, req.user.id];

    const result = await pool.query(
      `UPDATE live_classes SET
      title = COALESCE($1, title),
      description = COALESCE($2, description),
      scheduled_at = COALESCE($3, scheduled_at),
      duration = COALESCE($4, duration),
      status = COALESCE($5, status),
      is_backlog = COALESCE($6, is_backlog),
      is_english_class = COALESCE($7, is_english_class),
      ended_at = CASE WHEN $5 = 'completed' AND ended_at IS NULL THEN NOW() ELSE ended_at END,
      actual_duration_minutes = CASE
        WHEN $5 = 'completed' AND started_at IS NOT NULL AND ended_at IS NULL
        THEN EXTRACT(EPOCH FROM (NOW() - started_at)) / 60
        ELSE actual_duration_minutes
      END
      ${whereClause}
      RETURNING *`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found or unauthorized' });
    }

    const updatedClass = result.rows[0];

    // ── Unit consumption on class completion ──────────────────────────────────
    // Only trigger when the status is TRANSITIONING to 'completed' for the first time.
    // Checking previousStatus prevents a redundant call when editing an already-completed
    // class (e.g. fixing the title). consumeUnitsForClass is idempotent either way, but
    // this keeps logs clean and avoids unnecessary DB work.
    const isNewlyCompleted = status === 'completed' && previousStatus !== 'completed';
    if (isNewlyCompleted && updatedClass.batch_id) {
      console.log(`Processing class: ${updatedClass.id}`);
      // Invalidate class list cache for all students in this batch — their status changed
      cache.invalidate('my-classes:');
      try {
        await consumeUnitsForClass(updatedClass.id, updatedClass.batch_id);
      } catch (err) {
        console.error(`❌ Unit consumption (updateClass) failed for class ${updatedClass.id}:`, err.message);
      }
    }

    // NOTIFICATION: Notify all students in the batch if class is cancelled
    const isNewlyCancelled = status === 'cancelled' && previousStatus !== 'cancelled';
    if (isNewlyCancelled && updatedClass.batch_id) {
      try {
        const istTime = formatIST(updatedClass.scheduled_at);
        await notifyBatchStudents(updatedClass.batch_id, {
          title: 'Class Cancelled',
          message: `The class "${updatedClass.title}" scheduled for ${istTime} has been cancelled.`,
          type: 'warning'
        });
      } catch (nErr) {
        console.error('[NOTIFICATION-ERROR] Failed to notify about cancelled class:', nErr.message);
      }
    }

    console.log(`✅ Class ${id} status updated to: ${status}`);

    res.json({ class: updatedClass });
  } catch (error) {
    console.error('Update class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Delete class (teacher only)
exports.deleteClass = async (req, res) => {
  try {
    const { id } = req.params;

    const isAdmin = req.user.role === 'admin' || req.user.role === 'sub_admin';

    // For teachers: verify they are still assigned to the batch this class belongs to.
    if (!isAdmin) {
      const assignmentCheck = await pool.query(
        `SELECT bt.id FROM live_classes lc
         JOIN batch_teachers bt ON lc.batch_id = bt.batch_id AND bt.teacher_id = $1
         WHERE lc.id = $2 AND lc.instructor_id = $1`,
        [req.user.id, id]
      );
      if (assignmentCheck.rows.length === 0) {
        return res.status(403).json({ error: 'You are not assigned to the batch for this class' });
      }
    }

    const whereClause = isAdmin ? `WHERE id = $1` : `WHERE id = $1 AND instructor_id = $2`;
    const params = isAdmin ? [id] : [id, req.user.id];

    // Get class info before deleting for notification
    const classRes = await pool.query(`SELECT title, batch_id, scheduled_at FROM live_classes ${whereClause}`, params);
    
    await pool.query(`DELETE FROM live_classes ${whereClause}`, params);

    if (classRes.rows.length > 0) {
      const deletedClass = classRes.rows[0];
      try {
        const istTime = formatIST(deletedClass.scheduled_at);
        await notifyBatchStudents(deletedClass.batch_id, {
          title: 'Class Cancelled',
          message: `The class "${deletedClass.title}" scheduled for ${istTime} has been removed.`,
          type: 'warning'
        });
      } catch (nErr) {
        console.error('[NOTIFICATION-ERROR] Failed to notify about deleted class:', nErr.message);
      }
    }

    res.json({ message: 'Class deleted successfully' });
  } catch (error) {
    console.error('Delete class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Set/update external meeting link for a class (admin/teacher)
exports.setMeetingLink = async (req, res) => {
  try {
    const { id } = req.params;
    const { meeting_link, meeting_platform } = req.body;

    if (!meeting_link) {
      return res.status(400).json({ error: 'meeting_link is required' });
    }

    // Validate URL format
    try {
      new URL(meeting_link);
    } catch {
      return res.status(400).json({ error: 'Invalid URL format for meeting_link' });
    }

    const result = await pool.query(
      `UPDATE live_classes 
       SET external_meeting_link = $1
       WHERE id = $2
       RETURNING id, title, external_meeting_link, status`,
      [meeting_link, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found' });
    }

    console.log(`✅ Meeting link set for class ${id}: ${meeting_link}`);
    res.json({ 
      success: true, 
      class: result.rows[0],
      meeting_platform: meeting_platform || 'External Meeting'
    });
  } catch (error) {
    console.error('Set meeting link error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
