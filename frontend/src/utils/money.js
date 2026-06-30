// Money helpers (INR) — decimal-safe in the UI.
// We still keep most math on the backend, but when we must sum client-side,
// do it in integer paise to avoid float drift.

export function toPaise(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 100);
  const s = String(value).trim().replace(/,/g, '');
  if (!s) return 0;
  const m = s.match(/^(-?\d+)(?:\.(\d{0,}))?$/);
  if (!m) return 0;
  const sign = m[1].startsWith('-') ? -1 : 1;
  const intPart = Math.abs(parseInt(m[1], 10));
  const decRaw = (m[2] || '').slice(0, 3);
  const decPadded = (decRaw + '000').slice(0, 3);
  const d0 = decPadded.charCodeAt(0) - 48;
  const d1 = decPadded.charCodeAt(1) - 48;
  const d2 = decPadded.charCodeAt(2) - 48;
  let paise = intPart * 100 + d0 * 10 + d1;
  if (d2 >= 5) paise += 1;
  return sign * paise;
}

export function fromPaise(paise) {
  const p = Math.round(Number(paise) || 0);
  return p / 100;
}

export function fmtINR(value) {
  const n = typeof value === 'number' ? value : fromPaise(toPaise(value));
  return '₹' + (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

