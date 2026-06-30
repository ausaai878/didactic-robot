const bcrypt = require('bcryptjs');
const pool = require('../config/database');
const { generateToken, hashToken, parseDuration } = require('../utils/jwt');

function getClientIp(req) {
  const xForwardedFor = req.headers['x-forwarded-for'];
  let ip = null;
  if (xForwardedFor) {
    const ips = xForwardedFor.split(',');
    ip = ips[0].trim();
  } else {
    ip = req.headers['x-real-ip'] || 
         req.ip || 
         req.connection?.remoteAddress || 
         req.socket?.remoteAddress || 
         null;
  }
  if (ip && ip.startsWith('::ffff:')) {
    ip = ip.substring(7);
  }
  return ip;
}

// Login user
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Please provide email and password' });
    }

    // Normalize email — case-insensitive login
    const normalizedEmail = email.trim().toLowerCase();

    const result = await pool.query(
      'SELECT * FROM users WHERE LOWER(email) = $1',
      [normalizedEmail]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = result.rows[0];

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Block deactivated accounts
    if (user.is_active === false) {
      return res.status(401).json({
        error: 'Account has been deactivated. Please contact support.',
        code: 'ACCOUNT_DEACTIVATED',
      });
    }

    // Block suspended accounts
    if (user.is_suspended) {
      return res.status(401).json({
        error: user.suspension_reason || 'Your account has been suspended. Please contact administration.',
        code: 'ACCOUNT_SUSPENDED',
      });
    }

    // Block expired demo accounts — 48-hour window has passed
    if (user.is_demo && user.demo_expires_at && new Date(user.demo_expires_at) < new Date()) {
      return res.status(401).json({
        error: 'Your demo account has expired. Please contact us to continue.',
        code: 'DEMO_EXPIRED',
      });
    }

    // Device ID locking system for student accounts
    if (user.role === 'student') {
      const deviceId = req.body.device_id;
      const deviceName = req.body.device_name || 'Browser/Unknown Device';

      if (deviceId) {
        if (!user.locked_device_id) {
          // Lock to the current device on first login or after reset
          try {
            await pool.query(
              'UPDATE users SET locked_device_id = $1, device_name = $2 WHERE id = $3',
              [deviceId, deviceName, user.id]
            );
            user.locked_device_id = deviceId;
            user.device_name = deviceName;
          } catch (dbErr) {
            console.error('Error locking user device:', dbErr.message);
          }
        } else if (user.locked_device_id !== deviceId) {
          return res.status(403).json({
            error: 'Login blocked: Device restriction. This account is registered to another device.',
            code: 'DEVICE_LOCKED',
            email: user.email,
            deviceName: user.device_name,
          });
        }
      }
    }

    const token = generateToken(user.id);
    const tokenHash = hashToken(token);

    // Single-session enforcement: invalidate all previous sessions for this user
    try {
      await pool.query(
        'UPDATE user_sessions SET is_active = false WHERE user_id = $1 AND is_active = true',
        [user.id]
      );

      // Calculate expiry from JWT_EXPIRE (e.g. "7d" → 7 days, "24h" → 24 hours)
      const expireStr = process.env.JWT_EXPIRE || process.env.JWT_EXPIRES_IN || '7d';
      const durationMs = parseDuration(expireStr);
      const expiresAt = new Date(Date.now() + durationMs);

      await pool.query(
        `INSERT INTO user_sessions (user_id, token_hash, expires_at, ip_address, user_agent, is_active)
         VALUES ($1, $2, $3, $4, $5, true)`,
        [
          user.id,
          tokenHash,
          expiresAt,
          getClientIp(req),
          req.headers['user-agent'] || null,
        ]
      );
    } catch (sessionErr) {
      // user_sessions table may not exist yet — non-fatal
      if (!sessionErr.message?.includes('user_sessions')) {
        console.error('Session creation error:', sessionErr.message);
      }
    }

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        avatar: user.avatar,
        bio: user.bio,
        phone: user.phone || null,
        is_demo: user.is_demo || false,
        demo_expires_at: user.demo_expires_at || null,
        demo_batch_id: user.demo_batch_id || null,
        permissions: user.permissions || null
      },
      token,
    });

    // ── Post-login cache warm (non-blocking) ─────────────────────────────────
    // Prefetch the user's most-needed data immediately after login so the
    // dashboard loads from cache on first render. Runs after res.json() so
    // it never delays the login response.
    if (user.role === 'student') {
      setImmediate(async () => {
        try {
          const cache = require('../utils/cache');
          const pool = require('../config/database');
          const cacheKey = `student-batches:${user.id}`;
          if (!cache.get(cacheKey)) {
            const result = await pool.query(
              `SELECT b.id, b.name, b.start_date, b.end_date, b.is_active,
                      b.total_classes, b.price, b.payment_months,
                      c.title as course_title, c.language, c.level,
                      bs.id as batch_student_id, bs.enrolled_at, bs.progress,
                      bs.status, bs.total_units, bs.remaining_units,
                      bs.granted_units, bs.used_units, bs.payment_type,
                      bs.payment_status, bs.total_course_price, bs.paid_amount,
                      bs.pending_amount, bs.access_status,
                      (SELECT json_agg(json_build_object('id', u2.id, 'name', u2.name))
                       FROM batch_teachers bt JOIN users u2 ON bt.teacher_id = u2.id
                       WHERE bt.batch_id = b.id) as teachers
               FROM batch_students bs
               JOIN batches b ON bs.batch_id = b.id
               JOIN courses c ON b.course_id = c.id
               WHERE bs.student_id = $1
                 AND bs.status NOT IN ('deactivated', 'dropped')
               ORDER BY b.start_date DESC`,
              [user.id]
            );
            cache.set(cacheKey, { batches: result.rows }, 60);
          }
        } catch (_) {
          // Non-fatal — prefetch failure never affects login
        }
      });
    }
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error during login' });
  }
};

// Get current user
exports.getMe = async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, email, name, role, avatar, bio, phone, is_demo, demo_expires_at, demo_batch_id, permissions, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    
    const user = result.rows[0];
    
    res.json({ user });
  } catch (error) {
    console.error('Get me error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Update user profile
exports.updateProfile = async (req, res) => {
  try {
    const { name, bio, avatar } = req.body;
    
    const result = await pool.query(
      'UPDATE users SET name = COALESCE($1, name), bio = COALESCE($2, bio), avatar = COALESCE($3, avatar), updated_at = CURRENT_TIMESTAMP WHERE id = $4 RETURNING id, email, name, role, avatar, bio, phone',
      [name, bio, avatar, req.user.id]
    );
    
    res.json({ user: result.rows[0] });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Change own password (any authenticated user — student, teacher, sub_admin)
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    // Fetch current hashed password
    const result = await pool.query('SELECT password FROM users WHERE id = $1', [req.user.id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const isValid = await bcrypt.compare(currentPassword, result.rows[0].password);
    if (!isValid) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await pool.query(
      'UPDATE users SET password = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [hashed, req.user.id]
    );

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Logout — invalidate current session
exports.logout = async (req, res) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (token) {
      const tokenHash = hashToken(token);
      await pool.query(
        'UPDATE user_sessions SET is_active = false WHERE token_hash = $1',
        [tokenHash]
      ).catch(() => {});
    }
    res.json({ message: 'Logged out successfully' });
  } catch (error) {
    res.json({ message: 'Logged out' });
  }
};
