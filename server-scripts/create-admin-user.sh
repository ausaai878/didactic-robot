#!/bin/bash
# Create Admin User Script - Server Side Only
# Creates default admin user if not exists

set -e

log() {
    echo "[$(date +'%Y-%m-%d %H:%M:%S')] $1"
}

log "Creating/updating admin user..."

docker exec lms-backend node << 'NODESCRIPT'
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

async function createAdmin() {
  try {
    const password = 'password';
    const hashedPassword = await bcrypt.hash(password, 10);
    
    await pool.query(`
      INSERT INTO users (email, password, full_name, role, created_at)
      VALUES ($1, $2, $3, $4, NOW())
      ON CONFLICT (email) DO UPDATE 
      SET password = EXCLUDED.password, role = EXCLUDED.role
    `, ['admin@queenaxe.com', hashedPassword, 'Admin', 'admin']);
    
    console.log('✅ Admin user created/updated');
    console.log('Email: admin@queenaxe.com');
    console.log('Password: password');
    await pool.end();
    process.exit(0);
  } catch (err) {
    console.error('Error:', err);
    process.exit(1);
  }
}

createAdmin();
NODESCRIPT

log "Admin user ready"
