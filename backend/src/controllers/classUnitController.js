const pool = require('../config/database');

/**
 * Class Unit Controller
 * Manages class unit consumption and tracking for batch-based enrollment
 */

// Consume a class unit after class completion
exports.consumeUnit = async (req, res) => {
  const client = await pool.connect();
  
  try {
    const { batch_student_id, live_class_id, units_consumed = 1, notes } = req.body;
    
    if (!batch_student_id || !live_class_id) {
      return res.status(400).json({ error: 'batch_student_id and live_class_id are required' });
    }
    
    await client.query('BEGIN');
    
    // Get current unit status
    const studentResult = await client.query(
      `SELECT bs.*, b.name as batch_name, b.total_classes
       FROM batch_students bs
       JOIN batches b ON bs.batch_id = b.id
       WHERE bs.id = $1 AND bs.status = 'active'
       FOR UPDATE`,
      [batch_student_id]
    );
    
    if (studentResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Active batch student not found' });
    }
    
    const student = studentResult.rows[0];
    
    // Deduct units — idempotent via ON CONFLICT DO NOTHING (matches consumeUnitsForClass)
    // Always deduct even if remaining <= 0 to track actual usage
    const newRemaining = (parseFloat(student.remaining_units) || 0) - units_consumed;
    const newUsed = (parseFloat(student.used_units) || 0) + units_consumed;
    const newAccessStatus = newRemaining < 1.0 ? 'locked' : 'active';
    
    await client.query(
      `UPDATE batch_students 
       SET remaining_units = $1,
           used_units      = $2,
           access_status   = $3,
           updated_at      = CURRENT_TIMESTAMP
       WHERE id = $4`,
      [newRemaining, newUsed, newAccessStatus, batch_student_id]
    );
    
    // Record consumption — idempotent, silently skips if already consumed for this class
    const inserted = await client.query(
      `INSERT INTO class_unit_consumption 
       (batch_student_id, live_class_id, units_consumed, notes)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (batch_student_id, live_class_id) DO NOTHING
       RETURNING id`,
      [batch_student_id, live_class_id, units_consumed, notes]
    );

    if (inserted.rows.length === 0) {
      // Already consumed — roll back the counter update and return success
      await client.query('ROLLBACK');
      return res.json({
        success: true,
        message: 'Unit already consumed for this class (idempotent)',
        remaining_units: student.remaining_units,
        payment_required: student.remaining_units === 0
      });
    }
    
    await client.query('COMMIT');
    
    res.json({
      success: true,
      message: 'Unit consumed successfully',
      previous_units: student.remaining_units,
      consumed: units_consumed,
      remaining_units: newRemaining,
      payment_required: newRemaining === 0
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Consume unit error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

// Get unit status for a batch student
exports.getUnitStatus = async (req, res) => {
  try {
    const { batch_student_id } = req.params;
    
    const result = await pool.query(
      `SELECT 
        bs.id,
        bs.batch_id,
        bs.student_id,
        bs.total_units,
        bs.remaining_units,
        bs.payment_type,
        bs.payment_status,
        b.name as batch_name,
        b.total_classes,
        b.price,
        u.name as student_name,
        (SELECT COUNT(*) FROM class_unit_consumption WHERE batch_student_id = bs.id) as classes_attended
       FROM batch_students bs
       JOIN batches b ON bs.batch_id = b.id
       JOIN users u ON bs.student_id = u.id
       WHERE bs.id = $1`,
      [batch_student_id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Batch student not found' });
    }
    
    const status = result.rows[0];
    
    // Calculate percentage
    const consumedUnits = status.total_units - status.remaining_units;
    const consumptionPercentage = status.total_units > 0 
      ? Math.round((consumedUnits / status.total_units) * 100) 
      : 0;
    
    res.json({
      ...status,
      consumed_units: consumedUnits,
      consumption_percentage: consumptionPercentage,
      is_exhausted: status.remaining_units === 0
    });
  } catch (error) {
    console.error('Get unit status error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get unit status for student's batch
exports.getStudentBatchUnitStatus = async (req, res) => {
  try {
    const { batch_id } = req.params;
    const student_id = req.user.id;
    
    const result = await pool.query(
      `SELECT 
        bs.id as batch_student_id,
        bs.batch_id,
        bs.total_units,
        bs.remaining_units,
        bs.payment_type,
        bs.payment_status,
        b.name as batch_name,
        b.total_classes,
        b.price,
        (SELECT COUNT(*) FROM class_unit_consumption WHERE batch_student_id = bs.id) as classes_attended
       FROM batch_students bs
       JOIN batches b ON bs.batch_id = b.id
       WHERE bs.batch_id = $1 AND bs.student_id = $2 AND bs.status = 'active'`,
      [batch_id, student_id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Batch enrollment not found' });
    }
    
    const status = result.rows[0];
    
    res.json(status);
  } catch (error) {
    console.error('Get student batch unit status error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Add units after payment
exports.addUnits = async (req, res) => {
  const client = await pool.connect();
  
  try {
    const { batch_student_id, units_to_add, payment_id, payment_type } = req.body;
    
    if (!batch_student_id || !units_to_add) {
      return res.status(400).json({ error: 'batch_student_id and units_to_add are required' });
    }
    
    await client.query('BEGIN');
    
    // Get current status
    const studentResult = await client.query(
      'SELECT * FROM batch_students WHERE id = $1 FOR UPDATE',
      [batch_student_id]
    );
    
    if (studentResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Batch student not found' });
    }
    
    const student = studentResult.rows[0];
    
    // Update payment record first (ledger entry)
    if (payment_id) {
      await client.query(
        `UPDATE payments 
         SET classes_unlocked = COALESCE(classes_unlocked, 0) + $1
         WHERE id = $2`,
        [units_to_add, payment_id]
      );
    } else {
      // If no payment_id provided, we still need to record this allocation in the ledger
      // so it survives a sync. We'll create a system adjustment record.
      await client.query(
        `INSERT INTO payments (user_id, batch_id, amount, payment_method, payment_status, notes, classes_unlocked, verified_at)
         VALUES ($1, $2, 0, 'system', 'completed', 'Admin manual unit addition', $3, NOW())`,
        [student.student_id, student.batch_id, units_to_add]
      );
    }

    // Now use the central sync service to compute the truth from the ledger
    const { syncStudentFinancials } = require('../services/financialSyncService');
    const updatedBs = await syncStudentFinancials(client, student.batch_id, student.student_id);
    
    await client.query('COMMIT');
    
    res.json({
      success: true,
      message: 'Units added successfully',
      previous_total: student.total_units,
      previous_remaining: student.remaining_units,
      units_added: units_to_add,
      new_total: updatedBs.total_units,
      new_remaining: updatedBs.remaining_units,
      used_units: updatedBs.used_units
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Add units error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

// Check if student can join a class
exports.checkClassAccess = async (req, res) => {
  try {
    const { batch_id, live_class_id } = req.params;
    const student_id = req.user.id;
    
    // Get batch student record
    const result = await pool.query(
      `SELECT bs.*, b.total_classes, b.price
       FROM batch_students bs
       JOIN batches b ON bs.batch_id = b.id
       WHERE bs.batch_id = $1 AND bs.student_id = $2 AND bs.status = 'active'`,
      [batch_id, student_id]
    );
    
    if (result.rows.length === 0) {
      return res.json({ 
        can_join: false, 
        reason: 'not_enrolled',
        message: 'You are not enrolled in this batch'
      });
    }
    
    const student = result.rows[0];
    
    // Check if already consumed unit for this class
    const alreadyConsumed = await pool.query(
      'SELECT id FROM class_unit_consumption WHERE batch_student_id = $1 AND live_class_id = $2',
      [student.id, live_class_id]
    );
    
    if (alreadyConsumed.rows.length > 0) {
      return res.json({ 
        can_join: true, 
        reason: 'already_paid',
        remaining_units: student.remaining_units
      });
    }
    
    // Check remaining units
    if (parseFloat(student.remaining_units || 0) < 1.0) {
      return res.json({ 
        can_join: false, 
        reason: 'no_units',
        message: 'No remaining class units. Please make a payment to continue.',
        remaining_units: student.remaining_units,
        total_units: student.total_classes,
        price: student.price,
        payment_required: true
      });
    }
    
    res.json({ 
      can_join: true, 
      reason: 'has_units',
      remaining_units: student.remaining_units,
      total_units: student.total_units,
      will_consume_unit: true
    });
  } catch (error) {
    console.error('Check class access error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get consumption history
exports.getConsumptionHistory = async (req, res) => {
  try {
    const { batch_student_id } = req.params;
    const { limit = 50, offset = 0 } = req.query;
    
    const result = await pool.query(
      `SELECT 
        cuc.id,
        cuc.units_consumed,
        cuc.consumed_at,
        cuc.notes,
        lc.id as live_class_id,
        lc.title as class_title,
        lc.scheduled_at
       FROM class_unit_consumption cuc
       JOIN live_classes lc ON cuc.live_class_id = lc.id
       WHERE cuc.batch_student_id = $1
       ORDER BY cuc.consumed_at DESC
       LIMIT $2 OFFSET $3`,
      [batch_student_id, limit, offset]
    );
    
    res.json({ history: result.rows });
  } catch (error) {
    console.error('Get consumption history error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Complete a class and consume teacher units
exports.completeClass = async (req, res) => {
  const { classId } = req.params;
  try {
    const result = await exports.processClassCompletion(classId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Internal logic to handle class completion — used by both REST and Sockets
exports.processClassCompletion = async (classId, manualEndByTeacher = false) => {
  const client = await pool.connect();
  
  try {
    console.log(`[CLASS-END] Processing completion for class ${classId} (manual: ${manualEndByTeacher})`);
    await client.query('BEGIN');

    // 1. Get class details
    const classRes = await client.query(
      `SELECT c.*, b.min_class_duration_minutes 
       FROM live_classes c
       JOIN batches b ON c.batch_id = b.id
       WHERE c.id = $1`,
      [classId]
    );

    if (classRes.rows.length === 0) throw new Error('Class not found');
    const classData = classRes.rows[0];

    // If the class is already 'completed', unit deduction is idempotent (the
    // INSERT ... ON CONFLICT DO NOTHING in consumeUnitsForClass will be a no-op
    // for any class that already has a consumption record), but we still want
    // to clean up the in-memory room + kick sockets on the off-chance the
    // previous end-of-class handler crashed before those side effects ran.
    const alreadyCompleted = classData.status === 'completed';
    if (alreadyCompleted) {
      console.log(`[CLASS-END] Class ${classId} is already marked as completed. Running side-effects only.`);
    }

    // 2. Calculate actual duration (Teacher Presence)
    const hasStarted = !!(classData.teacher_joined_at || classData.started_at);
    let duration = 0;
    if (hasStarted) {
      const endTime = new Date();
      const startTime = new Date(classData.teacher_joined_at || classData.started_at);
      duration = Math.max(0, Math.round((endTime - startTime) / 60000));
    }

    console.log(`[CLASS-END] Final duration for class ${classId}: ${duration} min (hasStarted: ${hasStarted})`);

    // 3. Update Class Status (no-op if already 'completed')
    if (!alreadyCompleted) {
      await client.query(
        `UPDATE live_classes
         SET status = 'completed',
             actual_duration_minutes = $1,
             ended_at = NOW()
         WHERE id = $2`,
        [duration, classId]
      );
    }

    // FEATURE: Clean up and close the mediasoup room + recordings
    const mediasoupSvc = require('../services/mediasoupService');
    try {
      await mediasoupSvc.closeRoom(classId);
    } catch (roomErr) {
      console.warn(`[CLASS-END] Non-fatal error closing room class-${classId}:`, roomErr.message);
    }

    console.log(`[CLASS-END] DB status updated to 'completed' for class ${classId}`);

    // 4. Force disconnect all participants via Socket.IO
    const { getIo } = require('../utils/socketInstance');
    const io = getIo();
    if (io) {
      console.log(`[CLASS-END] Broadcasting end event to meeting-${classId}`);

      // 1. Emit classEnded to the /meeting namespace
      io.of('/meeting').to(`meeting-${classId}`).emit('classEnded', { classId });

      // 2. Emit session-invalidated to force immediate socket disconnection
      const meetingNs = io.of('/meeting');
      meetingNs.to(`meeting-${classId}`).emit('session-invalidated', {
        message: 'The class has been ended by the host.'
      });

      // 3. Force disconnect all sockets in that room for a hard purge
      setTimeout(() => {
        meetingNs.in(`meeting-${classId}`).disconnectSockets(true);
      }, 2000);

      // 4. Standard namespace notification
      io.to(`class-${classId}`).emit('class-ended', { classId });
    }

    // 5. Consume Credits
    // Deduct unit IF:
    // a) Class was actually started
    // b) AND duration meets the threshold (or teacher manually ended)
    // c) AND it is NOT a backlog class (Backlog classes never deduct units)
    const threshold = classData.min_class_duration_minutes || 0;
    const isBacklog = !!classData.is_backlog;

    if (isBacklog) {
      console.log(`[CLASS-END] Class ${classId} is a BACKLOG class. Skipping unit deduction.`);
    }

    let unitsDeducted = false;
    if (!isBacklog && hasStarted && duration >= threshold) {
      // Call the REAL unit-deduction function from liveClassController.
      // It manages its own DB transaction + socket emissions. The threshold /
      // backlog / demo guards inside it are authoritative.
      const { consumeUnitsForClass } = require('./liveClassController');
      await consumeUnitsForClass(classId, classData.batch_id);
      unitsDeducted = true;
    } else {
      console.log(`[CLASS-END] Skipping unit deduction for class ${classId} (isBacklog: ${isBacklog}, hasStarted: ${hasStarted}, duration: ${duration}, threshold: ${threshold})`);
    }

    await client.query('COMMIT');
    return { ok: true, duration, units_deducted: unitsDeducted };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

// Stub kept only so any existing require() of this module path still resolves.
// The real deduction logic lives in liveClassController.consumeUnitsForClass and
// is invoked directly by processClassCompletion above.
async function consumeUnitsForClass(teacherId, classId, client) {
  // Defensive no-op: this is here for backwards-compat with any older code path.
  return { ok: true, skipped: true, note: 'see liveClassController.consumeUnitsForClass' };
}
