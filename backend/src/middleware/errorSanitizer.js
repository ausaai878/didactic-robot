/**
 * Error Sanitization Middleware
 * 
 * Hides database schema details and stack traces in production.
 * Prevents information disclosure that could help attackers map the database structure.
 */

const isProduction = process.env.NODE_ENV === 'production';

// Patterns that expose database internals
const SENSITIVE_PATTERNS = [
  /relation ".*" does not exist/gi,
  /column ".*" (does not exist|of relation)/gi,
  /table ".*" does not exist/gi,
  /constraint ".*" (on table|for table)/gi,
  /violates (foreign key|unique|check|not-null) constraint/gi,
  /insert or update on table/gi,
  /duplicate key value/gi,
  /syntax error at or near/gi,
  /permission denied for (table|relation|schema)/gi,
  /could not serialize access/gi,
  /deadlock detected/gi,
  /from information_schema/gi,
  /pg_catalog/gi,
];

// Generic safe messages to replace specific errors
const SAFE_MESSAGES = {
  constraint: 'Invalid data provided. Please check your input.',
  permission: 'Access denied.',
  syntax: 'Invalid request format.',
  deadlock: 'Operation timed out. Please try again.',
  duplicate: 'This record already exists.',
  notfound: 'The requested resource was not found.',
};

/**
 * Sanitize error message for production environment
 */
function sanitizeErrorMessage(error) {
  if (!isProduction) {
    // Development: return full error for debugging
    return error.message || 'An error occurred';
  }

  const errorMsg = error.message || '';

  // Check for database-specific patterns
  for (const pattern of SENSITIVE_PATTERNS) {
    if (pattern.test(errorMsg)) {
      // Categorize and return generic message
      if (/constraint|duplicate|violates/i.test(errorMsg)) {
        return SAFE_MESSAGES.constraint;
      }
      if (/permission denied/i.test(errorMsg)) {
        return SAFE_MESSAGES.permission;
      }
      if (/syntax error/i.test(errorMsg)) {
        return SAFE_MESSAGES.syntax;
      }
      if (/deadlock|serialize/i.test(errorMsg)) {
        return SAFE_MESSAGES.deadlock;
      }
      if (/does not exist/i.test(errorMsg)) {
        return SAFE_MESSAGES.notfound;
      }
      return 'An error occurred while processing your request.';
    }
  }

  // PostgreSQL error codes
  if (error.code) {
    const pgErrorCode = error.code;
    // 23xxx = integrity constraint violations
    if (pgErrorCode.startsWith('23')) {
      if (pgErrorCode === '23505') return SAFE_MESSAGES.duplicate;
      if (pgErrorCode === '23503') return 'Referenced resource not found.';
      return SAFE_MESSAGES.constraint;
    }
    // 42xxx = syntax/schema errors
    if (pgErrorCode.startsWith('42')) {
      return SAFE_MESSAGES.notfound;
    }
    // 40xxx = transaction errors
    if (pgErrorCode.startsWith('40')) {
      return SAFE_MESSAGES.deadlock;
    }
  }

  // If no sensitive pattern detected, allow the message through
  // but truncate if excessively long
  if (errorMsg.length > 200) {
    return 'An error occurred while processing your request.';
  }

  return errorMsg;
}

/**
 * Express error handler middleware
 * Must be registered AFTER all routes
 */
function errorSanitizerMiddleware(err, req, res, next) {
  // Log full error server-side for debugging
  console.error('Error caught by sanitizer:', {
    message: err.message,
    code: err.code,
    stack: isProduction ? '(hidden in production)' : err.stack,
    path: req.path,
    method: req.method,
    user: req.user?.id || 'anonymous',
  });

  // Sanitize error message
  const safeMessage = sanitizeErrorMessage(err);

  // Determine status code
  const statusCode = err.statusCode || err.status || 500;

  // Send sanitized response
  res.status(statusCode).json({
    error: safeMessage,
    ...(isProduction ? {} : { 
      originalError: err.message,
      code: err.code,
      stack: err.stack 
    }),
  });
}

module.exports = {
  errorSanitizerMiddleware,
  sanitizeErrorMessage,
};
