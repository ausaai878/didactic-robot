-- Migration: Add external_meeting_link column for Railway deployment fallback
-- This allows classes to use external video conferencing when MediaSoup is unavailable

ALTER TABLE live_classes 
ADD COLUMN IF NOT EXISTS external_meeting_link TEXT;

-- Add comment to explain the purpose
COMMENT ON COLUMN live_classes.external_meeting_link IS 'External meeting link (Google Meet, Zoom, etc.) used when MediaSoup is unavailable';