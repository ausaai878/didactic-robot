/**
 * Money utilities (INR) — decimal-safe.
 *
 * Rule: do all calculations in integer paise and only convert at the edges.
 * This avoids JS floating point rounding issues for financial amounts.
 */

/**
 * Convert an INR value to integer paise.
 * Accepts number or string (e.g. "2000", "666.67").
 */
function toPaise(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value * 100);
  }
  const s = String(value).trim();
  if (!s) return 0;
  // Normalize commas in "1,234.56"
  const normalized = s.replace(/,/g, '');
  // Avoid float parsing: split integer/decimal
  const m = normalized.match(/^(-?\d+)(?:\.(\d{0,}))?$/);
  if (!m) return 0;
  const sign = m[1].startsWith('-') ? -1 : 1;
  const intPart = Math.abs(parseInt(m[1], 10));
  const decRaw = (m[2] || '').slice(0, 3); // keep 3 to round to 2
  const decPadded = (decRaw + '000').slice(0, 3);
  const d0 = decPadded.charCodeAt(0) - 48;
  const d1 = decPadded.charCodeAt(1) - 48;
  const d2 = decPadded.charCodeAt(2) - 48;
  let paise = intPart * 100 + d0 * 10 + d1;
  // round half-up using the 3rd decimal digit
  if (d2 >= 5) paise += 1;
  return sign * paise;
}

/**
 * Convert integer paise to a JS number INR with 2 decimals.
 * (Safe as a representation, but keep paise for math.)
 */
function fromPaise(paise) {
  const p = Number(paise) || 0;
  return Math.round(p) / 100;
}

/**
 * Format integer paise to a fixed "0.00" string.
 */
function paiseToFixed(paise) {
  const p = Math.round(Number(paise) || 0);
  const sign = p < 0 ? '-' : '';
  const abs = Math.abs(p);
  const rupees = Math.floor(abs / 100);
  const cents = abs % 100;
  return `${sign}${rupees}.${String(cents).padStart(2, '0')}`;
}

/**
 * Split a total in paise into N installments that sum exactly to total.
 * We allocate the remainder into the first installment(s).
 */
function splitInstallments(totalPaise, n) {
  const total = Math.max(0, Math.round(Number(totalPaise) || 0));
  const count = Math.max(1, parseInt(n, 10) || 1);
  const base = Math.floor(total / count);
  const rem = total - base * count;
  const arr = Array(count).fill(base);
  arr[count - 1] += rem;
  return arr;
}

module.exports = { toPaise, fromPaise, paiseToFixed, splitInstallments };

