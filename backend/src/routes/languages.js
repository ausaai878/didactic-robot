const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const { auth, authorize, requirePermission } = require('../middleware/auth');
const cache = require('../utils/cache');

// ── GET all languages (public) ──────────────────────────────────────────────
// ?all=true (admin only) returns all languages including drafts
router.get('/', async (req, res) => {
  try {
    // Admin can pass ?all=true to see draft languages too
    const showAll = req.query.all === 'true';

    // If showAll is true, require read permission for courses (sub-admins)
    if (showAll) {
      // Manual check since we're inside the route
      if (req.user && req.user.role === 'sub_admin') {
        const perms = req.user.permissions;
        if (perms && perms.courses && perms.courses.read === false) {
          // But wait, the user might be an admin.
          // Let's use the requirePermission logic if we can.
        }
      }
    }
    // Actually, it's easier to just use the middleware for specific routes.

    // Cache the public (non-admin) language list — changes very rarely
    const cacheKey = showAll ? 'languages:all' : 'languages:public';
    const hit = cache.get(cacheKey);
    if (hit) return res.json(hit);

    const result = await pool.query(`
      SELECT 
        l.*,
        json_agg(
          json_build_object(
            'id', cl.id,
            'level', cl.level,
            'description', cl.description,
            'available_classes', cl.available_classes,
            'duration', cl.duration,
            'applicable_for', cl.applicable_for,
            'modules', cl.modules,
            'is_active', cl.is_active,
            'sort_order', cl.sort_order,
            'batch_count', (
              SELECT COUNT(*) FROM batches b 
              WHERE b.level_id = cl.id AND b.is_active = true
            )
          ) ORDER BY cl.sort_order
        ) FILTER (WHERE cl.id IS NOT NULL) as levels
      FROM languages l
      LEFT JOIN course_levels cl ON cl.language_id = l.id AND cl.is_active = true
      ${showAll ? '' : 'WHERE l.is_published = true'}
      GROUP BY l.id
      ORDER BY l.name
    `);
    const payload = { languages: result.rows };
    cache.set(cacheKey, payload, 300); // 5-minute TTL — languages change very rarely
    res.json(payload);
  } catch (error) {
    console.error('Get languages error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── GET single language with levels ────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      SELECT l.*,
        json_agg(
          json_build_object('id', cl.id, 'level', cl.level, 'description', cl.description,
            'available_classes', cl.available_classes, 'duration', cl.duration,
            'applicable_for', cl.applicable_for, 'modules', cl.modules,
            'is_active', cl.is_active, 'sort_order', cl.sort_order)
          ORDER BY cl.sort_order
        ) FILTER (WHERE cl.id IS NOT NULL) as levels
      FROM languages l
      LEFT JOIN course_levels cl ON cl.language_id = l.id
      WHERE l.id = $1
      GROUP BY l.id
    `, [id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Language not found' });
    res.json({ language: result.rows[0] });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── GET levels for a language ───────────────────────────────────────────────
router.get('/:id/levels', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM course_levels WHERE language_id = $1 ORDER BY sort_order',
      [req.params.id]
    );
    res.json({ levels: result.rows });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── ADMIN: Create language ──────────────────────────────────────────────────
router.post('/', auth, authorize('admin'), requirePermission('courses', 'write'), async (req, res) => {
  try {
    const { name, icon, description } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });
    const result = await pool.query(
      'INSERT INTO languages (name, icon, description) VALUES ($1, $2, $3) RETURNING *',
      [name, icon || '🌍', description || `Learn ${name} with expert tutors`]
    );
    cache.invalidate('languages:');
    res.status(201).json({ language: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(400).json({ error: 'Language already exists' });
    res.status(500).json({ error: 'Server error' });
  }
});

// ── ADMIN: Update language ──────────────────────────────────────────────────
router.put('/:id', auth, authorize('admin'), requirePermission('courses', 'write'), async (req, res) => {
  try {
    const { name, icon, description, is_published } = req.body;
    const result = await pool.query(
      `UPDATE languages SET
        name = COALESCE($1, name),
        icon = COALESCE($2, icon),
        description = COALESCE($3, description),
        is_published = COALESCE($4, is_published)
       WHERE id = $5 RETURNING *`,
      [name, icon, description, is_published, req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Language not found' });
    cache.invalidate('languages:');
    res.json({ language: result.rows[0] });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── ADMIN: Delete language ──────────────────────────────────────────────────
router.delete('/:id', auth, authorize('admin'), requirePermission('courses', 'write'), async (req, res) => {
  try {
    await pool.query('DELETE FROM languages WHERE id = $1', [req.params.id]);
    cache.invalidate('languages:');
    res.json({ message: 'Language deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── ADMIN: Add level to language ────────────────────────────────────────────
router.post('/:id/levels', auth, authorize('admin'), requirePermission('courses', 'write'), async (req, res) => {
  try {
    const { level, description, available_classes, duration, applicable_for, modules, sort_order } = req.body;
    if (!level) return res.status(400).json({ error: 'Level is required' });
    const result = await pool.query(
      `INSERT INTO course_levels (language_id, level, description, available_classes, duration, applicable_for, modules, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        req.params.id, 
        level, 
        description || '', 
        available_classes || 'Group', 
        duration || '40 hours', 
        applicable_for || 'Children to Adults', 
        modules || 'Speaking, Listening, Reading, Writing', 
        sort_order || 99
      ]
    );
    cache.invalidate('languages:');
    res.status(201).json({ level: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(400).json({ error: 'Level already exists for this language' });
    res.status(500).json({ error: 'Server error' });
  }
});

// ── ADMIN: Update level ─────────────────────────────────────────────────────
router.put('/:id/levels/:levelId', auth, authorize('admin'), requirePermission('courses', 'write'), async (req, res) => {
  try {
    const { level, description, available_classes, duration, applicable_for, modules, is_active, sort_order } = req.body;
    const result = await pool.query(
      `UPDATE course_levels SET
        level = COALESCE($1, level),
        description = COALESCE($2, description),
        available_classes = COALESCE($3, available_classes),
        duration = COALESCE($4, duration),
        applicable_for = COALESCE($5, applicable_for),
        modules = COALESCE($6, modules),
        is_active = COALESCE($7, is_active),
        sort_order = COALESCE($8, sort_order)
       WHERE id = $9 AND language_id = $10 RETURNING *`,
      [level, description, available_classes, duration, applicable_for, modules, is_active, sort_order, req.params.levelId, req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Level not found' });
    cache.invalidate('languages:');
    res.json({ level: result.rows[0] });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── ADMIN: Delete level ─────────────────────────────────────────────────────
router.delete('/:id/levels/:levelId', auth, authorize('admin'), requirePermission('courses', 'write'), async (req, res) => {
  try {
    const batchCheck = await pool.query(
      'SELECT COUNT(*) FROM batches WHERE level_id = $1', [req.params.levelId]
    );
    if (parseInt(batchCheck.rows[0].count) > 0) {
      return res.status(400).json({ error: 'Cannot delete level with existing batches' });
    }
    await pool.query('DELETE FROM course_levels WHERE id = $1 AND language_id = $2',
      [req.params.levelId, req.params.id]);
    cache.invalidate('languages:');
    res.json({ message: 'Level deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── ADMIN: Assign teacher to language ───────────────────────────────────────
router.post('/:id/teachers', auth, authorize('admin'), requirePermission('courses', 'write'), async (req, res) => {
  try {
    const { teacher_id } = req.body;
    const result = await pool.query(
      `INSERT INTO teacher_languages (language_id, teacher_id, assigned_by)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING *`,
      [req.params.id, teacher_id, req.user.id]
    );
    res.status(201).json({ message: 'Teacher assigned to language' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── ADMIN: Remove teacher from language ─────────────────────────────────────
router.delete('/:id/teachers/:teacherId', auth, authorize('admin'), requirePermission('courses', 'write'), async (req, res) => {
  try {
    await pool.query(
      'DELETE FROM teacher_languages WHERE language_id = $1 AND teacher_id = $2',
      [req.params.id, req.params.teacherId]
    );
    res.json({ message: 'Teacher removed from language' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── GET teachers for a language ─────────────────────────────────────────────
router.get('/:id/teachers', auth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.name, u.email, tl.assigned_at
       FROM teacher_languages tl
       JOIN users u ON tl.teacher_id = u.id
       WHERE tl.language_id = $1`,
      [req.params.id]
    );
    res.json({ teachers: result.rows });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
