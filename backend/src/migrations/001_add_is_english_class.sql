-- Migration: Add is_english_class to live_classes
ALTER TABLE live_classes ADD COLUMN IF NOT EXISTS is_english_class BOOLEAN DEFAULT false;
