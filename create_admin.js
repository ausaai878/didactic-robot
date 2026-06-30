#!/usr/bin/env node

const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({
  host: '127.0.0.1',
  port: 5433,
  database: 'language_lms',
  user: 'lmsuser',
  password: 'LmsDB2024SecurePass',
});

async function createAdmin() {
  try {
    console.log('🔐 Creating admin user...');
    
    // Generate bcrypt hash for 'admin123'
    const password = 'admin123';
    const hashedPassword = await bcrypt.hash(password, 10);
    
    console.log(`Generated hash: ${hashedPassword}`);
    
    // Insert or update admin user
    const result = await pool.query(
      `INSERT INTO users (name, email, password, role, is_active, created_at) 
       VALUES ($1, $2, $3, $4, $5, NOW()) 
       ON CONFLICT (email) 
       DO UPDATE SET 
         password = EXCLUDED.password, 
         role = EXCLUDED.role, 
         is_active = EXCLUDED.is_active,
         updated_at = NOW()
       RETURNING id, email, name, role`,
      ['Admin User', 'admin@queenaxe.com', hashedPassword, 'admin', true]
    );
    
    console.log('\n✅ Admin user created/updated successfully!');
    console.log('-------------------------------------------');
    console.log('ID:', result.rows[0].id);
    console.log('Email:', result.rows[0].email);
    console.log('Name:', result.rows[0].name);
    console.log('Role:', result.rows[0].role);
    console.log('-------------------------------------------');
    console.log('\n🔐 Login Credentials:');
    console.log('   Email: admin@queenaxe.com');
    console.log('   Password: admin123');
    console.log('\n🔗 Login at: https://web.queenaxe.com/login');
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('❌ Error creating admin user:', error.message);
    await pool.end();
    process.exit(1);
  }
}

createAdmin();
