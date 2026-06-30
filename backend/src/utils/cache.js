/**
 * Lightweight in-process cache for the LMS backend.
 *
 * Uses a plain Map with per-entry TTL. No external dependencies.
 * Designed to cache slow-changing read endpoints (courses, batches,
 * languages, settings) so repeated requests are served from RAM
 * instead of hitting PostgreSQL every time.
 *
 * Usage:
 *   const cache = require('../utils/cache');
 *
 *   // Read
 *   const hit = cache.get('courses:all');
 *   if (hit) return res.json(hit);
 *
 *   // Write
 *   cache.set('courses:all', data, 60); // 60-second TTL
 *
 *   // Read-through (preferred — eliminates boilerplate)
 *   const data = await cache.getOrSet('courses:all', () => fetchFromDB(), 60);
 *
 *   // Invalidate on mutation
 *   cache.invalidate('courses');        // deletes all keys starting with 'courses'
 */

const store = new Map();

/**
 * Get a cached value. Returns null on miss or expiry.
 * @param {string} key
 * @returns {any|null}
 */
function get(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

/**
 * Store a value with a TTL.
 * @param {string} key
 * @param {any} value
 * @param {number} ttlSeconds  Default: 60
 */
function set(key, value, ttlSeconds = 60) {
  store.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

/**
 * Read-through helper. Returns cached value if present, otherwise calls
 * fetchFn(), caches the result, and returns it.
 *
 * @param {string}   key
 * @param {Function} fetchFn   Async function that returns the value to cache
 * @param {number}   ttlSeconds
 * @returns {Promise<any>}
 */
async function getOrSet(key, fetchFn, ttlSeconds = 60) {
  const hit = get(key);
  if (hit !== null) return hit;
  const value = await fetchFn();
  set(key, value, ttlSeconds);
  return value;
}

/**
 * Delete all keys that start with the given prefix.
 * Call this after any write/update/delete mutation.
 * @param {string} prefix
 */
function invalidate(prefix) {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

/**
 * Delete a single exact key.
 * @param {string} key
 */
function del(key) {
  store.delete(key);
}

/**
 * Return cache stats — useful for health checks / debugging.
 */
function stats() {
  const now = Date.now();
  let active = 0;
  let expired = 0;
  for (const entry of store.values()) {
    if (now > entry.expiresAt) expired++;
    else active++;
  }
  return { total: store.size, active, expired };
}

// Sweep expired entries every 5 minutes so the Map doesn't grow unbounded.
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (now > entry.expiresAt) store.delete(key);
  }
}, 5 * 60 * 1000);

module.exports = { get, set, getOrSet, invalidate, del, stats };
