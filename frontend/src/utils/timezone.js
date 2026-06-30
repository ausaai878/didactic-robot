/**
 * Timezone utility functions for IST (Indian Standard Time) display.
 *
 * ARCHITECTURE:
 *   - The DB stores all timestamps in UTC.
 *   - The backend returns raw UTC ISO strings.
 *   - Conversion to IST happens ONLY here, at the display layer.
 *   - Never apply manual +5:30 offsets — use the JS Intl API instead.
 *
 * IST = UTC + 05:30
 */

/**
 * @deprecated Manual offset math is no longer needed.
 * Kept for backward compatibility with any callers that pass the result
 * to toLocaleString — since JS Dates are always UTC internally, this is
 * now a no-op that just returns a new Date from the input.
 *
 * @param {Date|string} date
 * @returns {Date}
 */
export function toIST(date) {
  if (!date) return null;
  const d = new Date(date);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * @deprecated No longer needed — inputs to the backend are handled by
 * the backend's fromISTString utility.
 *
 * @param {Date|string} date
 * @returns {Date}
 */
export function fromIST(date) {
  if (!date) return null;
  const d = new Date(date);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Check if a class is upcoming (scheduled for the future).
 * Compares UTC timestamps directly — no offset math needed.
 *
 * @param {Date|string} scheduledAt - UTC timestamp from DB
 * @returns {boolean}
 */
export function isUpcoming(scheduledAt) {
  if (!scheduledAt) return false;
  const scheduled = new Date(scheduledAt);
  if (isNaN(scheduled.getTime())) return false;
  return scheduled.getTime() > Date.now();
}

/**
 * Check if a class is past (end time has passed).
 *
 * @param {Date|string} scheduledAt - UTC timestamp from DB
 * @param {number} duration - Class duration in minutes
 * @returns {boolean}
 */
export function isPast(scheduledAt, duration = 60) {
  if (!scheduledAt) return false;
  const scheduled = new Date(scheduledAt);
  if (isNaN(scheduled.getTime())) return false;
  const classEnd = new Date(scheduled.getTime() + duration * 60 * 1000);
  return classEnd.getTime() < Date.now();
}

/**
 * Format a UTC timestamp for display in IST.
 * Uses the JS Intl API — no manual offset math.
 *
 * @param {Date|string} date - UTC timestamp from DB
 * @returns {string} Human-readable IST date string
 */
export function formatIST(date) {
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
 * Get hours difference between now and a scheduled UTC time.
 * Positive = future, negative = past.
 *
 * @param {Date|string} scheduledAt - UTC timestamp from DB
 * @returns {number}
 */
export function getHoursDiffIST(scheduledAt) {
  if (!scheduledAt) return 0;
  const scheduled = new Date(scheduledAt);
  if (isNaN(scheduled.getTime())) return 0;
  return (scheduled.getTime() - Date.now()) / (1000 * 60 * 60);
}

/**
 * Get current time as a Date (UTC internally, as all JS Dates are).
 * @returns {Date}
 */
export function getCurrentIST() {
  return new Date();
}
