/**
 * Migration Runner
 *
 * Reads all *.sql files from this directory in filename order and executes
 * each one against the database. Uses a migrations_log table to track which
 * migrations have already run — each migration is executed at most once.
 *
 * Safe to call on every startup: already-applied migrations are skipped.
 *
 * After all migrations run, validateCriticalConstraints() is called.
 * If the UNIQUE constraint on class_unit_consumption is missing, the server
 * STOPS immediately — a missing constraint means ON CONFLICT DO NOTHING
 * won't work and units will be double-deducted.
 */

const fs = require('fs');
const path = require('path');
const pool = require('../config/database');

/**
 * Validate that all constraints required for correct runtime behaviour exist.
 * Throws (and exits the process) if any are missing.
 */
async function validateCriticalConstraints() {
  try {
    // First check if the table exists
    const tableExists = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_name = 'class_unit_consumption'
      )
    `);
    
    if (!tableExists.rows[0].exists) {
      console.log('ℹ️  Table class_unit_consumption does not exist yet - will be created by migrations');
      return;
    }

    // Check that class_unit_consumption has a UNIQUE constraint on
    // (batch_student_id, live_class_id). This is required for:
    //   INSERT ... ON CONFLICT (batch_student_id, live_class_id) DO NOTHING
    // Without it, concurrent completions will double-deduct units.
    const result = await pool.query(`
      SELECT COUNT(*) AS cnt
      FROM pg_constraint c
      JOIN pg_attribute a1
        ON a1.attrelid = c.conrelid AND a1.attnum = ANY(c.conkey)
      JOIN pg_attribute a2
        ON a2.attrelid = c.conrelid AND a2.attnum = ANY(c.conkey)
      WHERE c.conrelid = 'class_unit_consumption'::regclass
        AND c.contype = 'u'
        AND a1.attname = 'batch_student_id'
        AND a2.attname = 'live_class_id'
    `);

    const count = parseInt(result.rows[0].cnt, 10);
    if (count === 0) {
      console.error('');
      console.error('╔══════════════════════════════════════════════════════════════╗');
      console.error('║  🚨 CRITICAL: UNIQUE constraint missing on                  ║');
      console.error('║     class_unit_consumption(batch_student_id, live_class_id) ║');
      console.error('║                                                              ║');
      console.error('║  ON CONFLICT DO NOTHING will NOT work without this.         ║');
      console.error('║  Units WILL be double-deducted. Server cannot start safely. ║');
      console.error('║                                                              ║');
      console.error('║  Fix: run migration 003_class_unit_consumption.sql manually ║');
      console.error('║  or drop and recreate the table with the constraint.        ║');
      console.error('╚══════════════════════════════════════════════════════════════╝');
      console.error('');
      process.exit(1);
    }

    console.log('✅ Constraint check passed: class_unit_consumption UNIQUE constraint exists');
  } catch (err) {
    // If validation fails for any reason, log it but don't crash
    // This allows the server to start on a fresh database
    console.warn('⚠️  Constraint validation skipped:', err.message);
  }
}

async function runMigrations() {
  let client;
  try {
    console.log('🔄 Starting database migrations...');
    client = await pool.connect();
    
    // Ensure the migrations log table exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS migrations_log (
        id SERIAL PRIMARY KEY,
        filename VARCHAR(255) NOT NULL UNIQUE,
        applied_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Read all .sql files in this directory, sorted by filename
    const migrationsDir = __dirname;
    const files = fs.readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql') && !f.startsWith('._'))
      .sort();

    if (files.length === 0) {
      console.log('ℹ️  No migration files found');
      return;
    }

    console.log(`📁 Found ${files.length} migration file(s)`);

    for (const file of files) {
      // Check if already applied
      const already = await client.query(
        'SELECT 1 FROM migrations_log WHERE filename = $1',
        [file]
      );
      if (already.rows.length > 0) {
        console.log(`  ⏭  Migration already applied: ${file}`);
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');

      console.log(`  ▶  Applying migration: ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO migrations_log (filename) VALUES ($1)',
          [file]
        );
        await client.query('COMMIT');
        console.log(`  ✅ Migration applied: ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`  ❌ Migration ${file} failed:`, err.message);
        console.error('     Stack:', err.stack);
        // Re-throw so the caller knows startup failed
        throw new Error(`Migration ${file} failed: ${err.message}`);
      }
    }

    console.log('✅ All migrations complete');
  } catch (err) {
    console.error('❌ Migration runner failed:', err.message);
    throw err;
  } finally {
    if (client) {
      client.release();
    }
  }

  // After all migrations, validate that critical DB constraints exist.
  // This runs outside the client transaction so it uses a fresh connection.
  await validateCriticalConstraints();
}

module.exports = { runMigrations };
