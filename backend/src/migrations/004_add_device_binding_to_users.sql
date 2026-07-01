-- Migration: Add locked_device_id and device_name columns to users table for device binding system, and remove obsolete locked_ip
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_device_id VARCHAR(255) DEFAULT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS device_name VARCHAR(255) DEFAULT NULL;
ALTER TABLE users DROP COLUMN IF EXISTS locked_ip;
