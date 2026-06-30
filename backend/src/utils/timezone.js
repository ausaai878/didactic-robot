/**
 * Timezone utility functions for IST (Indian Standard Time) handling.
 *
 * ARCHITECTURE:
 *   - All timestamps are stored in UTC in PostgreSQL.
 *   - The DB connection is set to UTC (SET timezone = 'UTC').
 *   - Conversion to IST happens ONLY at the display layer.
 *   - Never apply manual +5:30 offsets to timestamps returned from the DB.
 *
 * IST = UTC + 05:30
 */

/**
 * Convert a UTC Date/ISO string to an IST datetime-local string.
 * Used to pre-fill datetime-local inputs in the teacher scheduling form.
 * The input shows IST to the teacher; the backend converts back to UTC on save.
 *
 * @param {Date|string} date - UTC date or ISO string from DB
 * @returns {string} IST datetime string in format "YYYY-MM-DDTHH:mm"
 */
function toISTString(date) {
  if (!date) return '';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '';
  // Use Intl to get the IST wall-clock time as a sortable string, then slice
  return d.toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 16).replace(' ', 'T');
}

/**
 * Convert a naive IST datetime string (from a datetime-local input) to UTC.
 * The frontend datetime-local input sends "2026-04-22T18:09" with no timezone.
 * JavaScript parses this as local time (UTC on the server), so we must subtract
 * 5h30m to get the correct UTC value.
 *
 * ⚠️  This function is used ONLY for live class scheduling input.
 *     Do NOT use it on timestamps that already came from the DB.
 *
 * @param {string} istString - IST datetime string "YYYY-MM-DDTHH:mm"
 * @returns {Date} UTC Date object
 */
function fromISTString(istString) {
  if (!istString) return null;
  const d = new Date(istString);
  if (isNaN(d.getTime())) return null;
  // Subtract 5h30m to convert IST → UTC
  return new Date(d.getTime() - (5.5 * 60 * 60 * 1000));
}

/**
 * Format a UTC timestamp for display in IST.
 * Conversion is done entirely by the JS Intl API — no manual offset math.
 *
 * @param {Date|string} date - UTC date or ISO string from DB
 * @returns {string} Human-readable IST date string
 */
function formatIST(date) {
  if (!date) return '';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Check if a class is upcoming (scheduled for the future).
 * Both sides are plain UTC Date objects — no manual offset needed.
 *
 * @param {Date|string} scheduledAt - UTC scheduled time from DB
 * @returns {boolean}
 */
function isUpcoming(scheduledAt) {
  if (!scheduledAt) return false;
  const scheduled = new Date(scheduledAt);
  if (isNaN(scheduled.getTime())) return false;
  return scheduled.getTime() > Date.now();
}

/**
 * Check if a class is past (end time has passed).
 *
 * @param {Date|string} scheduledAt - UTC scheduled time from DB
 * @param {number} duration - Class duration in minutes
 * @returns {boolean}
 */
function isPast(scheduledAt, duration = 60) {
  if (!scheduledAt) return false;
  const scheduled = new Date(scheduledAt);
  if (isNaN(scheduled.getTime())) return false;
  const classEnd = new Date(scheduled.getTime() + duration * 60 * 1000);
  return classEnd.getTime() < Date.now();
}

/**
 * Get IST timezone offset string.
 * @returns {string}
 */
function getISTOffset() {
  return '+05:30';
}

/**
 * Get current time as a Date object (UTC internally, as all JS Dates are).
 * @returns {Date}
 */
function getCurrentIST() {
  return new Date();
}

module.exports = {
  toISTString,
  fromISTString,
  formatIST,
  isUpcoming,
  isPast,
  getISTOffset,
  getCurrentIST,
};
