-- Migration: Add locked_ip column to users table for IP locking system
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_ip VARCHAR(50) DEFAULT NULL;
