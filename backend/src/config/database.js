const { Pool } = require('pg');
require('dotenv').config();

// Support Railway's DATABASE_URL or individual DB credentials
const poolConfig = process.env.DATABASE_URL
  ? {
      connectionString: process.env.DATABASE_URL,
      // Railway requires SSL for Postgres connections
      ssl: {
        rejectUnauthorized: false
      },
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    }
  : {
      host: process.env.DB_HOST,
      port: process.env.DB_PORT,
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    };

const pool = new Pool(poolConfig);

// Test connection immediately on startup
pool.connect((err, client, release) => {
  if (err) {
    console.error('❌ CRITICAL: Failed to connect to PostgreSQL database');
    console.error('   Error:', err.message);
    if (!process.env.DATABASE_URL) {
      console.error('   DATABASE_URL is not set!');
      console.error('   Please configure DATABASE_URL in Railway environment variables');
    }
    process.exit(1);
  }
  console.log('✅ PostgreSQL connected successfully');
  release();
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
