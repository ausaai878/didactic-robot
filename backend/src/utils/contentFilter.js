/**
 * Content Filter Utility
 * Blocks email addresses and phone numbers from chat messages.
 */

// Email pattern
const EMAIL_PATTERN = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g;

// Phone patterns — covers Indian (+91), international (+XX), and plain 10-digit numbers
const PHONE_PATTERN = /(\+?\d[\d\s\-().]{7,}\d)/g;

// Minimum digits to consider something a phone number (avoids false positives on years etc.)
const MIN_PHONE_DIGITS = 8;

function countDigits(str) {
  return (str.match(/\d/g) || []).length;
}

/**
 * Check if a message contains an email or phone number.
 * Returns { blocked: true, reason: '...' } or { blocked: false }
 */
function checkMessage(text) {
  if (!text || typeof text !== 'string') return { blocked: false };

  // Check email
  if (EMAIL_PATTERN.test(text)) {
    EMAIL_PATTERN.lastIndex = 0; // reset regex state
    return { blocked: true, reason: 'Sharing email addresses is not allowed in chat.' };
  }
  EMAIL_PATTERN.lastIndex = 0;

  // Check phone — only flag if enough digits
  const phoneMatches = text.match(PHONE_PATTERN);
  if (phoneMatches) {
    for (const match of phoneMatches) {
      if (countDigits(match) >= MIN_PHONE_DIGITS) {
        return { blocked: true, reason: 'Sharing phone numbers is not allowed in chat.' };
      }
    }
  }

  return { blocked: false };
}

/**
 * Sanitize a message — returns null if blocked, or the trimmed message.
 */
function sanitizeMessage(text) {
  const result = checkMessage(text);
  if (result.blocked) return null;
  return text.trim();
}

module.exports = { checkMessage, sanitizeMessage };
