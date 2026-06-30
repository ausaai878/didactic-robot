const jwt = require('jsonwebtoken');
const crypto = require('crypto');

/**
 * Hash a JWT token for storage/lookup (never store raw tokens).
 */
const hashToken = (token) => {
  if (!token) return null;
  return crypto.createHash('sha256').update(token).digest('hex');
};

/**
 * Parse JWT expiration string (e.g. '7d', '24h') into milliseconds.
 */
const parseDuration = (duration) => {
  if (typeof duration !== 'string') return 7 * 24 * 60 * 60 * 1000;
  
  const match = duration.match(/^(\d+)([smhd])$/);
  if (!match) return 7 * 24 * 60 * 60 * 1000; // Default 7 days
  
  const value = parseInt(match[1]);
  const unit = match[2];
  
  switch (unit) {
    case 's': return value * 1000;
    case 'm': return value * 60 * 1000;
    case 'h': return value * 60 * 60 * 1000;
    case 'd': return value * 24 * 60 * 60 * 1000;
    default: return 7 * 24 * 60 * 60 * 1000;
  }
};

/**
 * Generate a JWT token for a user.
 * Uses JWT_SECRET and JWT_EXPIRE from environment.
 */
const generateToken = (userId) => {
  if (!process.env.JWT_SECRET) {
    console.error('❌ CRITICAL: JWT_SECRET is not defined in environment variables');
    return null;
  }

  // Use JWT_EXPIRE or fallback to JWT_EXPIRES_IN or '7d'
  const expiresIn = process.env.JWT_EXPIRE || process.env.JWT_EXPIRES_IN || '7d';

  return jwt.sign(
    { id: userId },
    process.env.JWT_SECRET,
    { expiresIn }
  );
};

/**
 * Verify a JWT token.
 * Throws error if invalid or expired.
 */
const verifyToken = (token) => {
  if (!token) {
    throw new Error('No token provided');
  }
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET not configured');
  }

  return jwt.verify(token, process.env.JWT_SECRET);
};

module.exports = { generateToken, verifyToken, hashToken, parseDuration };
