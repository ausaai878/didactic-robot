/**
 * Privacy Middleware
 * Strips email and phone from responses for non-admin users.
 * Admin sees all data. Teachers/students see only names.
 */

const SENSITIVE_FIELDS = ['email', 'phone'];

function stripSensitiveFields(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(stripSensitiveFields);
  const cleaned = { ...obj };
  for (const field of SENSITIVE_FIELDS) {
    delete cleaned[field];
  }
  // Recurse into nested objects
  for (const key of Object.keys(cleaned)) {
    if (cleaned[key] && typeof cleaned[key] === 'object') {
      cleaned[key] = stripSensitiveFields(cleaned[key]);
    }
  }
  return cleaned;
}

/**
 * Apply to any route where teachers/students should not see contact info.
 * Admin users bypass this filter entirely.
 */
const filterContactInfo = (req, res, next) => {
  // Admin sees everything
  if (req.user && req.user.role === 'admin') {
    return next();
  }

  const originalJson = res.json.bind(res);

  res.json = (data) => {
    try {
      const filtered = stripSensitiveFields(data);
      return originalJson(filtered);
    } catch (err) {
      return originalJson(data);
    }
  };

  next();
};

module.exports = { filterContactInfo, stripSensitiveFields };
