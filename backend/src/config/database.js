const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  max: 20,                        // 20 is sufficient for this workload; 30 wastes RAM on a small VPS
  idleTimeoutMillis: 30000,       // Release idle clients after 30s (was 60s)
  connectionTimeoutMillis: 10000, // Wait up to 10s for a connection during bursts
});

pool.on('connect', (client) => {
  // Store and return all timestamps in UTC.
  // Conversion to IST happens only at the display layer (frontend).
  client.query("SET timezone = 'UTC'");
});

pool.on('error', (err) => {
  // Log the error but DO NOT crash the process — a single idle client error
  // should never take down the entire backend.
  console.error('❌ Unexpected database pool error (non-fatal):', err.message);
});

module.exports = pool;
