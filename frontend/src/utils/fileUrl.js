/**
 * Build a full URL for a file stored on the VPS.
 * file_url from DB is like "/uploads/filename.pdf" or "/class-recordings/file.webm"
 * VITE_API_URL is "https://web.edusuiteos.com/api" — we strip "/api" to get the base.
 */
export function fileUrl(path) {
  if (!path) return '';
  // If already absolute, return as-is
  if (path.startsWith('http')) return path;
  const base = (import.meta.env.VITE_API_URL || 'https://web.edusuiteos.com/api')
    .replace(/\/api\/?$/, '');
  return `${base}${path}`;
}
