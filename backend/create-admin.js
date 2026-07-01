/**
 * Create Admin User Script
 * Run this ONCE to create an admin account in production
 * Usage: node create-admin.js
 */

require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('./src/config/database');

async function createAdmin() {
  try {
    console.log('🔐 Creating admin user...');

    // Admin credentials
    const email = 'admin@edusuite.com';
    const password = 'Admin@123456'; // Change this to your desired password
    const name = 'Admin User';

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Check if admin already exists
    const existing = await pool.query(
      'SELECT id FROM users WHERE email = $1',
      [email]
    );

    if (existing.rows.length > 0) {
      console.log('⚠️  Admin user already exists!');
      console.log('   Email:', email);
      console.log('   If you want to reset password, delete the user first.');
      process.exit(0);
    }

    // Insert admin user
    const result = await pool.query(
      `INSERT INTO users (email, password, name, role, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
       RETURNING id, email, name, role`,
      [email, hashedPassword, name, 'admin', true]
    );

    console.log('✅ Admin user created successfully!');
    console.log('');
    console.log('📋 Login Credentials:');
    console.log('   Email:', email);
    console.log('   Password:', password);
    console.log('');
    console.log('⚠️  IMPORTANT: Change the password after first login!');
    console.log('');

    process.exit(0);
  } catch (error) {
    console.error('❌ Error creating admin user:', error.message);
    
    if (error.message.includes('does not exist')) {
      console.error('');
      console.error('🔍 The users table does not exist!');
      console.error('   This means migrations have not run.');
      console.error('');
      console.error('   Solution:');
      console.error('   1. Check backend logs in Railway');
      console.error('   2. Look for "✅ All migrations complete"');
      console.error('   3. If missing, restart the backend service');
    }
    
    process.exit(1);
  }
}

createAdmin();
