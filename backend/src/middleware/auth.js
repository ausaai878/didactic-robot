const pool = require('../config/database');
const { verifyToken, hashToken } = require('../utils/jwt');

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

/**
 * Auth middleware — verifies JWT and enforces single active session.
 * If the token is valid but a newer session exists for this user, reject it.
 */
const auth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ error: 'No authentication token provided' });
    }

    // verifyToken now throws error on failure
    const decoded = verifyToken(token);

    const result = await pool.query(
      'SELECT id, email, name, role, is_demo, demo_expires_at, is_active, is_suspended, suspension_reason, permissions FROM users WHERE id = $1',
      [decoded.id]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'User not found' });
    }

    const user = result.rows[0];

    // Block deactivated users
    if (user.is_active === false) {
      return res.status(401).json({
        error: 'Account has been deactivated. Please contact support.',
        code: 'ACCOUNT_DEACTIVATED',
      });
    }

    // Block suspended users
    if (user.is_suspended) {
      return res.status(401).json({
        error: user.suspension_reason || 'Your account has been suspended. Please contact administration.',
        code: 'ACCOUNT_SUSPENDED',
      });
    }

    // Block expired demo users — their 48-hour window has passed
    if (user.is_demo && user.demo_expires_at && new Date(user.demo_expires_at) < new Date()) {
      return res.status(401).json({
        error: 'Your demo account has expired. Please contact us to continue.',
        code: 'DEMO_EXPIRED',
      });
    }

    // Single-session check
    try {
      const tokenHash = hashToken(token);
      const sessionResult = await pool.query(
        `SELECT id, is_active, ip_address FROM user_sessions
         WHERE user_id = $1 AND token_hash = $2 AND expires_at > NOW()
         LIMIT 1`,
        [user.id, tokenHash]
      );

      if (sessionResult.rows.length === 0) {
        // Check if any sessions exist for this user at all
        const anySession = await pool.query(
          'SELECT id FROM user_sessions WHERE user_id = $1 LIMIT 1',
          [user.id]
        );
        if (anySession.rows.length > 0) {
          return res.status(401).json({
            error: 'Session expired. Please log in again.',
            code: 'SESSION_INVALIDATED',
          });
        }
        // No sessions at all → backward compat, allow through
      } else if (!sessionResult.rows[0].is_active) {
        return res.status(401).json({
          error: 'You have been logged in on another device. Please log in again.',
          code: 'SESSION_INVALIDATED',
        });
      } else {
        const session = sessionResult.rows[0];
        // Update last_active — fully non-blocking, never delays the request
        pool.query(
          'UPDATE user_sessions SET last_active = NOW() WHERE user_id = $1 AND token_hash = $2',
          [user.id, tokenHash]
        ).catch(() => {});
      }
    } catch (sessionErr) {
      // Skip session check on any error (table missing, pool timeout, etc.)
      // A transient DB error during session check must NEVER log the user out.
      // The JWT itself is already verified above — that's sufficient.
      if (sessionErr.message && !sessionErr.message.includes('user_sessions') && !sessionErr.message.includes('timeout')) {
        console.error('Session check error:', sessionErr.message);
      }
      // Fall through — allow the request with the valid JWT
    }

    req.user = result.rows[0];
    next();
  } catch (error) {
    // Specific error handling for JWT
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token expired. Please log in again.' });
    }
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: 'Invalid authentication token' });
    }
    
    console.error(`❌ Auth Middleware Error: ${error.message}`);
    res.status(401).json({ error: error.message || 'Authentication failed' });
  }
};

/**
 * Role-based authorization.
 * sub_admin is treated as admin for most operations.
 */
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const userRole = req.user.role ? req.user.role.toLowerCase() : '';
    // sub_admin gets admin-level access
    const effectiveRole = userRole === 'sub_admin' ? 'admin' : userRole;

    const normalizedRoles = roles.map(r => r.toLowerCase());

    if (!normalizedRoles.includes(userRole) && !normalizedRoles.includes(effectiveRole)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${roles.join(' or ')}`,
      });
    }

    next();
  };
};

/**
 * Permission-based access control for sub-admins.
 * Usage: requirePermission('payments', 'write')
 *
 * - Full admins always pass through.
 * - sub_admins must have the specified permission level.
 * - Permissions can be legacy boolean (true = read+write) or
 *   new object { read: bool, write: bool }.
 *
 * @param {string} module  - e.g. 'payments', 'users', 'batches'
 * @param {'read'|'write'} level - required access level
 */
const requirePermission = (module, level = 'read') => {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Not authenticated' });

    // Full admins always have all permissions
    if (req.user.role === 'admin') return next();

    // sub_admins must have the specified permission level
    if (req.user.role === 'sub_admin') {
      const perms = req.user.permissions;

      // null permissions = full access (same as admin)
      if (!perms) return next();

      const val = perms[module];

      // No permission entry at all → denied
      if (val === null || val === undefined || val === false) {
        return res.status(403).json({
          error: `Access denied. You do not have ${level} access to ${module}.`,
          code: 'PERMISSION_DENIED',
        });
      }

      // Legacy boolean true = full read+write access
      if (val === true) return next();

      // New object structure { read: bool, write: bool }
      if (typeof val === 'object') {
        // Announcements is a single Access/No Access toggle.
        // Backward compatible behavior: any truthy read OR write should be treated as access.
        if (module === 'announcements') {
          if (val.read === true || val.write === true) return next();
          return res.status(403).json({
            error: `Access denied. You do not have access to ${module}.`,
            code: 'PERMISSION_DENIED',
          });
        }
        if (level === 'read' && val.read) return next();
        if (level === 'write' && val.write) return next();
        return res.status(403).json({
          error: `Access denied. You have ${val.read ? 'read-only' : 'no'} access to ${module}.`,
          code: 'PERMISSION_DENIED',
        });
      }
    }

    // Task 34C: Channel Partners & Teachers can send notifications (announcements) 
    // without needing explicit sub_admin-style permissions object.
    // They are still restricted to their assigned batches in the controller logic.
    if ((req.user.role === 'channel_partner' || req.user.role === 'teacher') && module === 'announcements') {
      return next();
    }

    // Any other role (student, teacher, demo, channel_partner) should NOT be hitting 
    // permission-protected admin routes. 
    return res.status(403).json({ 
      error: 'Access denied. This action requires administrative permissions.', 
      code: 'PERMISSION_DENIED' 
    });
  };
};

module.exports = { auth, authorize, hashToken, requirePermission };
