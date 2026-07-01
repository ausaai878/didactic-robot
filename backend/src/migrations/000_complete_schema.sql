-- ============================================================
-- QueenAxe Language LMS — COMPLETE SCHEMA
-- ============================================================
-- This is the SINGLE source-of-truth schema file.
-- It supersedes master-schema.sql and all 001-020 migrations.
-- It is fully idempotent: every statement is guarded with
--   - CREATE TABLE IF NOT EXISTS
--   - ALTER TABLE ... ADD COLUMN IF NOT EXISTS
--   - CREATE INDEX IF NOT EXISTS
--   - DO $$ ... $$  blocks for constraint / trigger checks
--   - CREATE OR REPLACE FUNCTION
-- Safe to run on a fresh database OR an existing one.
-- ============================================================

BEGIN;

-- ============================================================
-- 0. DEPENDENCY TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS languages (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) UNIQUE NOT NULL,
  icon VARCHAR(10) DEFAULT '🌍',
  description TEXT,
  is_published BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS course_levels (
  id SERIAL PRIMARY KEY,
  language_id INTEGER NOT NULL REFERENCES languages(id) ON DELETE CASCADE,
  level VARCHAR(50) NOT NULL,
  description TEXT,
  price DECIMAL(10,2) DEFAULT 0,
  duration VARCHAR(100) DEFAULT '3 months',
  available_classes VARCHAR(100) DEFAULT 'Group',
  applicable_for VARCHAR(255) DEFAULT 'Children to Adults',
  modules TEXT DEFAULT 'Speaking, Listening, Reading, Writing',
  is_active BOOLEAN DEFAULT true,
  sort_order INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(language_id, level)
);

-- ============================================================
-- 1. USERS
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password VARCHAR(255) NOT NULL,
  role VARCHAR(50) DEFAULT 'student' CHECK (role IN ('student', 'teacher', 'admin', 'sub_admin', 'channel_partner')),
  phone VARCHAR(50),
  avatar TEXT,
  bio TEXT,
  is_active BOOLEAN DEFAULT true,
  is_suspended BOOLEAN DEFAULT false,
  suspended_until TIMESTAMP,
  suspension_reason TEXT,
  is_demo BOOLEAN DEFAULT false,
  demo_expires_at TIMESTAMP,
  hide_contact_from_teachers BOOLEAN DEFAULT true,
  hide_contact_from_students BOOLEAN DEFAULT true,
  permissions JSONB DEFAULT NULL,
  demo_batch_id INTEGER,  -- FK will be added after batches table is created
  demo_course_id INTEGER,  -- FK will be added after courses table is created
  deleted_at TIMESTAMP DEFAULT NULL,
  deleted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  deletion_reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON COLUMN users.permissions IS 'JSON permissions for sub_admin role. NULL = full access (admin).';

-- ============================================================
-- 2. COURSES
-- ============================================================

CREATE TABLE IF NOT EXISTS courses (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  instructor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  level VARCHAR(50) DEFAULT 'Beginner',
  duration VARCHAR(100) DEFAULT '3 months',
  thumbnail VARCHAR(10) DEFAULT '📚',
  language VARCHAR(100) DEFAULT 'English',
  language_id INTEGER REFERENCES languages(id) ON DELETE SET NULL,
  level_id INTEGER REFERENCES course_levels(id) ON DELETE SET NULL,
  price DECIMAL(10,2) DEFAULT 0,
  is_published BOOLEAN DEFAULT true,
  status VARCHAR(20) DEFAULT 'published',
  has_h5p_content BOOLEAN DEFAULT false,
  h5p_content_count INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 3. ENROLLMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS enrollments (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  progress INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  payment_status VARCHAR(50) DEFAULT 'pending',
  payment_amount DECIMAL(10,2),
  payment_date TIMESTAMP,
  payment_method VARCHAR(50),
  h5p_completed_count INTEGER DEFAULT 0,
  h5p_total_count INTEGER DEFAULT 0,
  h5p_progress INTEGER DEFAULT 0,
  enrolled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, course_id)
);

-- ============================================================
-- 4. LIVE CLASSES
-- ============================================================

CREATE TABLE IF NOT EXISTS live_classes (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  instructor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
  batch_id INTEGER,  -- FK added after batches table
  scheduled_at TIMESTAMPTZ NOT NULL,
  duration INTEGER DEFAULT 60,
  status VARCHAR(50) DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'completed', 'cancelled')),
  actual_duration_minutes DECIMAL(10,2),
  started_at TIMESTAMP,
  ended_at TIMESTAMP,
  teacher_joined_at TIMESTAMP,
  teacher_last_seen_at TIMESTAMPTZ,
  is_backlog BOOLEAN DEFAULT false,
  is_english_class BOOLEAN DEFAULT false,
  mediasoup_room_id VARCHAR(100),
  mediasoup_router_id VARCHAR(100),
  recording_url TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS class_participants (
  id SERIAL PRIMARY KEY,
  class_id INTEGER NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  left_at TIMESTAMP,
  UNIQUE(class_id, user_id)
);

-- ============================================================
-- 5. ASSIGNMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS assignments (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
  batch_id INTEGER,
  instructor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  due_date TIMESTAMP,
  max_score INTEGER DEFAULT 100,
  file_url TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS assignment_submissions (
  id SERIAL PRIMARY KEY,
  assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT,
  file_url TEXT,
  grade DECIMAL(5,2),
  letter_grade VARCHAR(5),
  feedback TEXT,
  submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  graded_at TIMESTAMP,
  UNIQUE(assignment_id, student_id)
);

-- ============================================================
-- 6. ANNOUNCEMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS announcements (
  id SERIAL PRIMARY KEY,
  course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
  batch_id INTEGER,
  instructor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  type VARCHAR(20) DEFAULT 'teacher' CHECK (type IN ('teacher', 'admin_note')),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 7. NOTIFICATIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  type VARCHAR(100) DEFAULT 'general',
  is_read BOOLEAN DEFAULT false,
  reference_id INTEGER,
  reference_type VARCHAR(50),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 8. MESSAGES
-- ============================================================

CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  is_read BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 9. RECORDINGS
-- ============================================================

CREATE TABLE IF NOT EXISTS class_recordings (
  id SERIAL PRIMARY KEY,
  class_id INTEGER NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
  file_name VARCHAR(255),
  file_path TEXT,
  file_size BIGINT,
  duration INTEGER,
  recording_provider VARCHAR(50) DEFAULT 'mediasoup',
  ffmpeg_pid INTEGER,
  status VARCHAR(50) DEFAULT 'completed',
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  is_accessible BOOLEAN DEFAULT true,
  access_expires_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 10. PAYMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  enrollment_id INTEGER REFERENCES enrollments(id) ON DELETE SET NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  batch_id INTEGER,
  amount DECIMAL(10,2) NOT NULL,
  payment_method VARCHAR(50) DEFAULT 'razorpay',
  payment_status VARCHAR(50) DEFAULT 'pending' CHECK (payment_status IN ('pending','partial','completed','failed','refunded')),
  transaction_id VARCHAR(255) UNIQUE,
  idempotency_key VARCHAR(64),
  payment_type VARCHAR(20) DEFAULT 'full',
  classes_unlocked DECIMAL(10,2) DEFAULT 0,
  notes TEXT,
  total_fee DECIMAL(10,2) DEFAULT 0,
  paid_amount DECIMAL(10,2) DEFAULT 0,
  due_amount DECIMAL(10,2) DEFAULT 0,
  payment_notes TEXT,
  verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  verified_at TIMESTAMP,
  payment_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 11. BATCHES (core batch system)
-- ============================================================

CREATE TABLE IF NOT EXISTS batches (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  language_id INTEGER REFERENCES languages(id) ON DELETE SET NULL,
  level_id INTEGER REFERENCES course_levels(id) ON DELETE SET NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  max_students INTEGER DEFAULT 30,
  is_active BOOLEAN DEFAULT true,
  description TEXT,
  total_classes INTEGER DEFAULT 60,
  price DECIMAL(10,2) DEFAULT 0,
  payment_months INTEGER DEFAULT 0,
  min_class_duration_minutes INTEGER DEFAULT 0,
  is_demo_batch BOOLEAN DEFAULT false,
  auto_deactivated_at TIMESTAMP DEFAULT NULL,
  deactivation_reason VARCHAR(100) DEFAULT NULL,
  demo_request_id INTEGER,
  chat_room_code VARCHAR(255) UNIQUE,
  room_code VARCHAR(100) UNIQUE,
  study_material_count INTEGER DEFAULT 0,
  has_study_materials BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(course_id, name)
);

CREATE TABLE IF NOT EXISTS batch_teachers (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE(batch_id, teacher_id)
);

CREATE TABLE IF NOT EXISTS batch_students (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enrolled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  enrolled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  progress INTEGER DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  status VARCHAR(50) DEFAULT 'active' CHECK (status IN ('active', 'completed', 'dropped', 'deactivated')),
  total_units DECIMAL(10,2) DEFAULT 0,
  remaining_units DECIMAL(10,2) DEFAULT 0,
  granted_units DECIMAL(10,2) DEFAULT 0,
  used_units DECIMAL(10,2) DEFAULT 0,
  payment_type VARCHAR(20) DEFAULT 'full',
  payment_status VARCHAR(20) DEFAULT 'pending',
  total_course_price DECIMAL(10,2) DEFAULT 0,
  paid_amount DECIMAL(10,2) DEFAULT 0,
  pending_amount DECIMAL(10,2) DEFAULT 0,
  due_amount DECIMAL(10,2) DEFAULT 0,
  access_status VARCHAR(20) DEFAULT 'active',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(batch_id, student_id)
);

CREATE TABLE IF NOT EXISTS batch_chat_messages (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  is_deleted BOOLEAN DEFAULT false,
  is_read BOOLEAN DEFAULT false,
  read_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS batch_announcements (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  priority BOOLEAN DEFAULT false,
  type VARCHAR(50) DEFAULT 'announcement',
  is_deleted BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS channel_partner_batches (
  id SERIAL PRIMARY KEY,
  partner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(partner_id, batch_id)
);

-- Add batch_id FKs to tables created before batches
ALTER TABLE live_classes ADD COLUMN IF NOT EXISTS batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE;
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS batch_id INTEGER REFERENCES batches(id);
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE;

-- Add non-negative remaining units constraint (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_remaining_units_non_negative'
      AND conrelid = 'batch_students'::regclass
  ) THEN
    ALTER TABLE batch_students
      ADD CONSTRAINT chk_remaining_units_non_negative
      CHECK (remaining_units >= 0);
  END IF;
END $$;

-- ============================================================
-- 12. DEMO REQUESTS
-- ============================================================

CREATE TABLE IF NOT EXISTS demo_requests (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(50) NOT NULL,
  course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL,
  language VARCHAR(100) NOT NULL,
  language_manual VARCHAR(100),
  language_id INTEGER REFERENCES languages(id) ON DELETE SET NULL,
  level_id INTEGER REFERENCES course_levels(id) ON DELETE SET NULL,
  batch_level VARCHAR(50),
  current_level VARCHAR(50),
  preferred_timing TEXT,
  message TEXT,
  status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'scheduled', 'demo_taken')),
  demo_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  demo_batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL,
  teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  scheduled_at TIMESTAMP,
  rescheduled_from INTEGER,
  reschedule_count INTEGER DEFAULT 0,
  deleted_at TIMESTAMP,
  notes TEXT,
  feedback_rating INTEGER,
  feedback_ready_to_join BOOLEAN,
  feedback_need_different_teacher BOOLEAN,
  feedback_notes TEXT,
  feedback_submitted_at TIMESTAMP,
  converted_to_user BOOLEAN DEFAULT false,
  converted_at TIMESTAMP DEFAULT NULL,
  demo_taken_date TIMESTAMP DEFAULT NULL,
  demo_password VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  processed_at TIMESTAMP,
  processed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);

-- Add demo_request_id FK to batches now that demo_requests exists
ALTER TABLE batches ADD COLUMN IF NOT EXISTS demo_request_id INTEGER;

-- Add FK constraints to users table now that batches and courses exist
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint 
    WHERE conname = 'users_demo_batch_id_fkey'
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_demo_batch_id_fkey 
    FOREIGN KEY (demo_batch_id) REFERENCES batches(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint 
    WHERE conname = 'users_demo_course_id_fkey'
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_demo_course_id_fkey 
    FOREIGN KEY (demo_course_id) REFERENCES courses(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ============================================================
-- 13. CLASS UNIT CONSUMPTION
-- ============================================================
-- CRITICAL: UNIQUE(batch_student_id, live_class_id) is REQUIRED
-- for the ON CONFLICT (batch_student_id, live_class_id) DO NOTHING clause.
-- Without it, concurrent completions will double-deduct units.

CREATE TABLE IF NOT EXISTS class_unit_consumption (
  id SERIAL PRIMARY KEY,
  batch_student_id INTEGER NOT NULL REFERENCES batch_students(id) ON DELETE CASCADE,
  live_class_id INTEGER REFERENCES live_classes(id),
  units_consumed DECIMAL(10,2) DEFAULT 1,
  consumed_at TIMESTAMP DEFAULT NOW(),
  notes TEXT,
  UNIQUE(batch_student_id, live_class_id)
);

-- Make sure the named constraint exists for any pre-existing table.
DO $mig$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_attribute a1
      ON a1.attrelid = c.conrelid AND a1.attnum = ANY(c.conkey)
    JOIN pg_attribute a2
      ON a2.attrelid = c.conrelid AND a2.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'class_unit_consumption'::regclass
      AND c.contype = 'u'
      AND a1.attname = 'batch_student_id'
      AND a2.attname = 'live_class_id'
  ) THEN
    ALTER TABLE class_unit_consumption
      ADD CONSTRAINT unique_batch_class UNIQUE (batch_student_id, live_class_id);
  END IF;
END $mig$;

CREATE INDEX IF NOT EXISTS idx_unit_consumption_class
  ON class_unit_consumption(live_class_id);

CREATE INDEX IF NOT EXISTS idx_class_unit_consumption
  ON class_unit_consumption(batch_student_id);

-- ============================================================
-- 14. TEACHER LANGUAGES
-- ============================================================

CREATE TABLE IF NOT EXISTS teacher_languages (
  id SERIAL PRIMARY KEY,
  teacher_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  language_id INTEGER REFERENCES languages(id) ON DELETE CASCADE,
  level_id INTEGER REFERENCES course_levels(id) ON DELETE CASCADE,
  assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE(teacher_id, language_id, level_id)
);

-- ============================================================
-- 15. H5P & STUDY MATERIALS
-- ============================================================

CREATE TABLE IF NOT EXISTS h5p_content_types (
  id SERIAL PRIMARY KEY,
  machine_name VARCHAR(255) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  major_version INTEGER NOT NULL,
  minor_version INTEGER NOT NULL,
  patch_version INTEGER NOT NULL,
  runnable BOOLEAN DEFAULT true,
  restricted BOOLEAN DEFAULT false,
  fullscreen BOOLEAN DEFAULT false,
  embed_types TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS h5p_libraries (
  id SERIAL PRIMARY KEY,
  machine_name VARCHAR(255) NOT NULL,
  title VARCHAR(255) NOT NULL,
  major_version INTEGER NOT NULL,
  minor_version INTEGER NOT NULL,
  patch_version INTEGER NOT NULL,
  runnable BOOLEAN DEFAULT true,
  fullscreen BOOLEAN DEFAULT false,
  embed_types TEXT,
  preloaded_js TEXT,
  preloaded_css TEXT,
  drop_library_css TEXT,
  semantics JSONB,
  tutorial_url VARCHAR(500),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(machine_name, major_version, minor_version, patch_version)
);

CREATE TABLE IF NOT EXISTS h5p_library_dependencies (
  id SERIAL PRIMARY KEY,
  library_id INTEGER REFERENCES h5p_libraries(id) ON DELETE CASCADE,
  required_library_id INTEGER REFERENCES h5p_libraries(id) ON DELETE CASCADE,
  dependency_type VARCHAR(50) NOT NULL
);

CREATE TABLE IF NOT EXISTS h5p_contents (
  id SERIAL PRIMARY KEY,
  course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
  batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  content_type_id INTEGER REFERENCES h5p_content_types(id) ON DELETE CASCADE,
  content_json JSONB,
  content_data JSONB,
  parameters JSONB,
  metadata JSONB,
  library_name VARCHAR(255),
  library_major_version INTEGER,
  library_minor_version INTEGER,
  embed_type VARCHAR(50) DEFAULT 'div',
  max_score INTEGER DEFAULT 100,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_published BOOLEAN DEFAULT false,
  is_quiz BOOLEAN DEFAULT false,
  is_lesson BOOLEAN DEFAULT false,
  tags TEXT[],
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS h5p_content_library_dependencies (
  id SERIAL PRIMARY KEY,
  content_id INTEGER REFERENCES h5p_contents(id) ON DELETE CASCADE,
  library_id INTEGER REFERENCES h5p_libraries(id) ON DELETE CASCADE,
  dependency_type VARCHAR(50) NOT NULL,
  weight INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS h5p_content_results (
  id SERIAL PRIMARY KEY,
  content_id INTEGER REFERENCES h5p_contents(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  score INTEGER,
  max_score INTEGER,
  opened TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  finished TIMESTAMP,
  time_spent INTEGER,
  result_data JSONB,
  completed BOOLEAN DEFAULT false,
  UNIQUE(content_id, user_id)
);

CREATE TABLE IF NOT EXISTS h5p_content_access (
  id SERIAL PRIMARY KEY,
  content_id INTEGER REFERENCES h5p_contents(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE,
  accessed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_accessed TIMESTAMP,
  access_count INTEGER DEFAULT 1
);

-- Seed default H5P content types
INSERT INTO h5p_content_types (machine_name, title, description, major_version, minor_version, patch_version) VALUES
  ('H5P.InteractiveVideo',   'Interactive Video',      'Videos enriched with interactions', 1, 25, 0),
  ('H5P.CoursePresentation', 'Course Presentation',    'Presentation with interactive slides', 1, 22, 0),
  ('H5P.MultiChoice',        'Multiple Choice',        'Multiple choice questions', 1, 16, 0),
  ('H5P.TrueFalse',          'True/False Question',    'True or false questions', 1, 8, 0),
  ('H5P.Blanks',             'Fill in the Blanks',     'Fill in the blanks tasks', 1, 16, 0),
  ('H5P.Dialogcards',        'Dialog Cards',           'Cards with text and images', 1, 9, 0),
  ('H5P.Summary',            'Summary',                'Summary task', 1, 10, 0),
  ('H5P.DragQuestion',       'Drag and Drop',          'Drag and drop tasks', 1, 14, 0),
  ('H5P.MemoryGame',         'Memory Game',            'Memory games', 1, 4, 0),
  ('H5P.SingleChoiceSet',    'Single Choice Set',      'Single choice questions', 1, 11, 0)
ON CONFLICT (machine_name) DO NOTHING;

-- ============================================================
-- 16. STUDY MATERIALS
-- ============================================================

CREATE TABLE IF NOT EXISTS study_materials (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  type VARCHAR(50) DEFAULT 'other' CHECK (type IN ('pdf','ppt','video','audio','image','link','document','spreadsheet','zip','other')),
  file_url TEXT,
  file_name VARCHAR(255),
  file_type VARCHAR(100),
  file_size BIGINT,
  external_url VARCHAR(500),
  thumbnail_url VARCHAR(500),
  batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE,
  course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_published BOOLEAN DEFAULT true,
  available_before_class BOOLEAN DEFAULT true,
  available_after_class BOOLEAN DEFAULT true,
  download_count INTEGER DEFAULT 0,
  view_count INTEGER DEFAULT 0,
  tags TEXT[],
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS study_material_access (
  id SERIAL PRIMARY KEY,
  material_id INTEGER REFERENCES study_materials(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE,
  accessed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_accessed TIMESTAMP,
  access_count INTEGER DEFAULT 1,
  UNIQUE(material_id, user_id, batch_id)
);

-- ============================================================
-- 17. USER SESSIONS (single-session enforcement)
-- ============================================================

CREATE TABLE IF NOT EXISTS user_sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP NOT NULL,
  last_active TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ip_address VARCHAR(45),
  user_agent TEXT,
  is_active BOOLEAN DEFAULT true
);

-- ============================================================
-- 18. AUDIT LOGS
-- ============================================================

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id INTEGER,
  old_values JSONB,
  new_values JSONB,
  ip_address VARCHAR(45),
  user_agent TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 19. SYSTEM SETTINGS
-- ============================================================

CREATE TABLE IF NOT EXISTS system_settings (
  id SERIAL PRIMARY KEY,
  key VARCHAR(255) UNIQUE NOT NULL,
  value TEXT NOT NULL,
  description TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Seed default mediasoup / meeting system settings (idempotent)
INSERT INTO system_settings (key, value, description) VALUES
  ('mediasoup_worker_count',         '0',       'mediasoup CPU workers. 0=auto (one per core)'),
  ('mediasoup_announced_ip',         '',        'VPS public IP advertised in ICE candidates'),
  ('mediasoup_max_incoming_bitrate', '1500000', 'Max incoming bitrate per transport (bps)'),
  ('turn_enabled',                   'true',    'Enable coturn TURN for symmetric NAT clients'),
  ('meeting_default_camera_off',     'true',    'Students join with camera off by default'),
  ('meeting_active_speaker_count',   '6',       'Top-N active speakers forwarded at full resolution'),
  ('meeting_tiles_per_page',         '12',      'Tile grid pagination page size')
ON CONFLICT (key) DO NOTHING;

-- ============================================================
-- 20. MEDIASOUP / WEBRTC MEETING TABLES
-- ============================================================
-- This table includes BOTH class_id (master-schema) and live_class_id (mig 020)
-- column names for full backwards compatibility. Also includes the
-- `active_peers JSONB` column required by meetingState.js DB sync.
-- ============================================================

CREATE TABLE IF NOT EXISTS mediasoup_rooms (
  id                 SERIAL PRIMARY KEY,
  room_id            VARCHAR(100) UNIQUE NOT NULL,                 -- 'class-{classId}'
  class_id           INTEGER REFERENCES live_classes(id) ON DELETE CASCADE,
  live_class_id      INTEGER REFERENCES live_classes(id) ON DELETE CASCADE,
  batch_id           INTEGER REFERENCES batches(id) ON DELETE CASCADE,
  router_id          VARCHAR(100),
  worker_pid         INTEGER,
  is_recording       BOOLEAN DEFAULT false,
  recording_path     TEXT,
  participant_count  INTEGER DEFAULT 0,
  active_peers       JSONB DEFAULT '[]'::jsonb,
  created_at         TIMESTAMPTZ DEFAULT NOW(),
  updated_at         TIMESTAMPTZ DEFAULT NOW(),
  closed_at          TIMESTAMPTZ
);

-- Make sure both class_id and live_class_id exist on any pre-existing table
ALTER TABLE mediasoup_rooms ADD COLUMN IF NOT EXISTS class_id INTEGER REFERENCES live_classes(id) ON DELETE CASCADE;
ALTER TABLE mediasoup_rooms ADD COLUMN IF NOT EXISTS live_class_id INTEGER REFERENCES live_classes(id) ON DELETE CASCADE;
ALTER TABLE mediasoup_rooms ADD COLUMN IF NOT EXISTS batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE;
ALTER TABLE mediasoup_rooms ADD COLUMN IF NOT EXISTS router_id VARCHAR(100);
ALTER TABLE mediasoup_rooms ADD COLUMN IF NOT EXISTS worker_pid INTEGER;
ALTER TABLE mediasoup_rooms ADD COLUMN IF NOT EXISTS recording_path TEXT;
ALTER TABLE mediasoup_rooms ADD COLUMN IF NOT EXISTS active_peers JSONB DEFAULT '[]'::jsonb;
ALTER TABLE mediasoup_rooms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE mediasoup_rooms ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_mediasoup_rooms_class
  ON mediasoup_rooms(class_id);
CREATE INDEX IF NOT EXISTS idx_mediasoup_rooms_live_class
  ON mediasoup_rooms(live_class_id);
CREATE INDEX IF NOT EXISTS idx_mediasoup_rooms_batch
  ON mediasoup_rooms(batch_id);
CREATE INDEX IF NOT EXISTS idx_mediasoup_rooms_recording
  ON mediasoup_rooms(is_recording);
CREATE INDEX IF NOT EXISTS idx_mediasoup_rooms_open
  ON mediasoup_rooms(closed_at)
  WHERE closed_at IS NULL;

-- ============================================================
-- 21. PAYMENT AUDIT (archive + log)
-- ============================================================

CREATE TABLE IF NOT EXISTS payment_audit_log (
  id SERIAL PRIMARY KEY,
  payment_id INTEGER,  -- No strict FK; log deletions safely
  user_id INTEGER NOT NULL,
  batch_id INTEGER,
  action VARCHAR(50) NOT NULL,
  old_status VARCHAR(50),
  new_status VARCHAR(50),
  old_amount NUMERIC(10,2),
  new_amount NUMERIC(10,2),
  old_units DECIMAL(10,2),
  new_units DECIMAL(10,2),
  performed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  performed_at TIMESTAMP DEFAULT NOW(),
  notes TEXT
);

CREATE TABLE IF NOT EXISTS payment_audit_archive (
  id SERIAL PRIMARY KEY,
  original_payment_id INTEGER NOT NULL,
  user_id INTEGER,
  user_email VARCHAR(255),
  user_name VARCHAR(255),
  batch_id INTEGER,
  batch_name VARCHAR(255),
  course_id INTEGER,
  course_title VARCHAR(255),
  amount DECIMAL(10,2) NOT NULL,
  payment_method VARCHAR(50),
  payment_status VARCHAR(50),
  transaction_id VARCHAR(255),
  payment_date TIMESTAMP,
  total_fee DECIMAL(10,2),
  paid_amount DECIMAL(10,2),
  due_amount DECIMAL(10,2),
  classes_unlocked DECIMAL(10,2) DEFAULT 0,
  notes TEXT,
  payment_notes TEXT,
  archived_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  archived_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  deletion_context TEXT
);

CREATE TABLE IF NOT EXISTS batch_students_archive (
  id SERIAL PRIMARY KEY,
  original_batch_student_id INTEGER NOT NULL,
  batch_id INTEGER,
  batch_name VARCHAR(255),
  student_id INTEGER,
  student_email VARCHAR(255),
  student_name VARCHAR(255),
  enrolled_at TIMESTAMP,
  enrolled_by INTEGER,
  status VARCHAR(50),
  total_units DECIMAL(10,2) DEFAULT 0,
  remaining_units DECIMAL(10,2) DEFAULT 0,
  granted_units DECIMAL(10,2) DEFAULT 0,
  used_units DECIMAL(10,2) DEFAULT 0,
  total_course_price DECIMAL(10,2) DEFAULT 0,
  paid_amount DECIMAL(10,2) DEFAULT 0,
  due_amount DECIMAL(10,2) DEFAULT 0,
  payment_status VARCHAR(20),
  access_status VARCHAR(20),
  archived_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  archive_reason VARCHAR(50) DEFAULT 'user_deletion',
  archived_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);

-- ============================================================
-- 22. ALL INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_demo ON users(is_demo, demo_expires_at);
CREATE INDEX IF NOT EXISTS idx_users_deleted ON users(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_courses_published ON courses(is_published);
CREATE INDEX IF NOT EXISTS idx_courses_language ON courses(language);
CREATE INDEX IF NOT EXISTS idx_courses_language_id ON courses(language_id);
CREATE INDEX IF NOT EXISTS idx_courses_level_id ON courses(level_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_user ON enrollments(user_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_course ON enrollments(course_id);
CREATE INDEX IF NOT EXISTS idx_live_classes_batch ON live_classes(batch_id);
CREATE INDEX IF NOT EXISTS idx_live_classes_scheduled ON live_classes(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_live_classes_status_scheduled ON live_classes(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_live_classes_batch_scheduled ON live_classes(batch_id, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_assignments_batch ON assignments(batch_id);
CREATE INDEX IF NOT EXISTS idx_batches_course ON batches(course_id);
CREATE INDEX IF NOT EXISTS idx_batches_active ON batches(is_active);
CREATE INDEX IF NOT EXISTS idx_batches_demo ON batches(is_demo_batch);
CREATE INDEX IF NOT EXISTS idx_batch_teachers_batch ON batch_teachers(batch_id);
CREATE INDEX IF NOT EXISTS idx_batch_teachers_teacher ON batch_teachers(teacher_id);
CREATE INDEX IF NOT EXISTS idx_batch_students_batch ON batch_students(batch_id);
CREATE INDEX IF NOT EXISTS idx_batch_students_student ON batch_students(student_id);
CREATE INDEX IF NOT EXISTS idx_batch_students_status ON batch_students(status);
CREATE INDEX IF NOT EXISTS idx_batch_students_units ON batch_students(remaining_units);
CREATE INDEX IF NOT EXISTS idx_batch_students_payment ON batch_students(payment_status);
CREATE INDEX IF NOT EXISTS idx_batch_students_access ON batch_students(access_status, status);
CREATE INDEX IF NOT EXISTS idx_demo_requests_status ON demo_requests(status);
CREATE INDEX IF NOT EXISTS idx_demo_requests_email ON demo_requests(email);
CREATE INDEX IF NOT EXISTS idx_demo_requests_scheduled ON demo_requests(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_demo_requests_teacher ON demo_requests(teacher_id);
CREATE INDEX IF NOT EXISTS idx_demo_requests_created_at ON demo_requests(created_at);
CREATE INDEX IF NOT EXISTS idx_demo_requests_language_id ON demo_requests(language_id);
CREATE INDEX IF NOT EXISTS idx_demo_requests_level_id ON demo_requests(level_id);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_batch ON payments(batch_id);
CREATE INDEX IF NOT EXISTS idx_payments_user_batch ON payments(user_id, batch_id);
CREATE INDEX IF NOT EXISTS idx_payments_idempotency_key ON payments(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_recordings_created_at ON class_recordings(created_at);
CREATE INDEX IF NOT EXISTS idx_recordings_access_expires ON class_recordings(access_expires_at);
CREATE INDEX IF NOT EXISTS idx_payment_audit_user ON payment_audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_payment_audit_batch ON payment_audit_log(batch_id);
CREATE INDEX IF NOT EXISTS idx_payment_audit_performed_at ON payment_audit_log(performed_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_audit_archive_user ON payment_audit_archive(user_id);
CREATE INDEX IF NOT EXISTS idx_payment_audit_archive_batch ON payment_audit_archive(batch_id);
CREATE INDEX IF NOT EXISTS idx_payment_audit_archive_date ON payment_audit_archive(payment_date);
CREATE INDEX IF NOT EXISTS idx_batch_students_archive_batch ON batch_students_archive(batch_id);
CREATE INDEX IF NOT EXISTS idx_batch_students_archive_student ON batch_students_archive(student_id);
CREATE INDEX IF NOT EXISTS idx_cpb_partner_id ON channel_partner_batches(partner_id);
CREATE INDEX IF NOT EXISTS idx_cpb_batch_id ON channel_partner_batches(batch_id);

-- Unique index on payments.transaction_id (allow multiple NULLs)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE indexname = 'uq_payments_transaction_id'
  ) THEN
    CREATE UNIQUE INDEX uq_payments_transaction_id ON payments(transaction_id)
    WHERE transaction_id IS NOT NULL;
  END IF;
END $$;

-- ============================================================
-- 23. ORPHAN DETECTION VIEW
-- ============================================================

CREATE OR REPLACE VIEW orphan_records AS
SELECT 
  'batch_students_without_user' as orphan_type,
  bs.id as record_id,
  bs.student_id as reference_id,
  'Student in batch_students references non-existent user' as description
FROM batch_students bs
LEFT JOIN users u ON bs.student_id = u.id
WHERE u.id IS NULL

UNION ALL

SELECT 
  'batch_students_without_batch' as orphan_type,
  bs.id as record_id,
  bs.batch_id as reference_id,
  'Student in batch_students references non-existent batch' as description
FROM batch_students bs
LEFT JOIN batches b ON bs.batch_id = b.id
WHERE b.id IS NULL

UNION ALL

SELECT 
  'payments_without_user' as orphan_type,
  p.id as record_id,
  p.user_id as reference_id,
  'Payment references non-existent user' as description
FROM payments p
LEFT JOIN users u ON p.user_id = u.id
WHERE u.id IS NULL

UNION ALL

SELECT 
  'class_participants_without_user' as orphan_type,
  cp.id as record_id,
  cp.user_id as reference_id,
  'Class participant references non-existent user' as description
FROM class_participants cp
LEFT JOIN users u ON cp.user_id = u.id
WHERE u.id IS NULL

UNION ALL

SELECT 
  'class_participants_without_class' as orphan_type,
  cp.id as record_id,
  cp.class_id as reference_id,
  'Class participant references non-existent class' as description
FROM class_participants cp
LEFT JOIN live_classes lc ON cp.class_id = lc.id
WHERE lc.id IS NULL

UNION ALL

SELECT 
  'class_unit_consumption_without_student' as orphan_type,
  cuc.id as record_id,
  cuc.batch_student_id as reference_id,
  'Unit consumption references non-existent batch_student' as description
FROM class_unit_consumption cuc
LEFT JOIN batch_students bs ON cuc.batch_student_id = bs.id
WHERE bs.id IS NULL;

-- ============================================================
-- 24. FINANCIAL FUNCTIONS  (column-qualified, no ambiguity)
-- ============================================================

CREATE OR REPLACE FUNCTION recompute_student_financials(
  p_batch_id INTEGER,
  p_user_id INTEGER
)
RETURNS TABLE (
  total_course_price NUMERIC,
  paid_amount NUMERIC,
  due_amount NUMERIC,
  payment_status VARCHAR,
  granted_units INTEGER,
  total_classes INTEGER
) AS $$
DECLARE
  v_batch_price NUMERIC;
  v_total_classes INTEGER;
  v_total_paid NUMERIC;
  v_total_units NUMERIC;
  v_payment_status VARCHAR;
  v_granted_units INTEGER;
BEGIN
  -- Get batch details — qualify ALL column names with table alias
  SELECT b.price, b.total_classes INTO v_batch_price, v_total_classes
  FROM batches b WHERE b.id = p_batch_id;
  
  IF v_batch_price IS NULL THEN v_batch_price := 0; END IF;
  IF v_total_classes IS NULL THEN v_total_classes := 0; END IF;
  
  -- Sum all completed/partial payments — qualify ALL columns
  SELECT COALESCE(SUM(p.amount), 0) INTO v_total_paid
  FROM payments p
  WHERE p.batch_id = p_batch_id
    AND p.user_id = p_user_id
    AND p.payment_status IN ('completed', 'partial');
  
  v_total_paid := COALESCE(v_total_paid, 0);
  
  IF v_total_paid >= v_batch_price AND v_batch_price > 0 THEN
    v_payment_status := 'completed';
  ELSIF v_total_paid > 0 THEN
    v_payment_status := 'partial';
  ELSE
    v_payment_status := 'pending';
  END IF;
  
  SELECT COALESCE(SUM(p.classes_unlocked), 0) INTO v_total_units
  FROM payments p
  WHERE p.batch_id = p_batch_id
    AND p.user_id = p_user_id
    AND p.payment_status IN ('completed', 'partial');
  
  v_granted_units := LEAST(v_total_classes, v_total_units);
  
  IF v_payment_status = 'completed' THEN
    v_granted_units := v_total_classes;
  END IF;
  
  RETURN QUERY SELECT
    v_batch_price,
    v_total_paid,
    GREATEST(0, v_batch_price - v_total_paid),
    v_payment_status,
    v_granted_units,
    v_total_classes;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION sync_batch_students_after_payment()
RETURNS TRIGGER AS $$
DECLARE
  v_total_classes INTEGER;
  v_used_units NUMERIC;
  v_remaining_units NUMERIC;
  v_access_status VARCHAR;
  v_recomputed RECORD;
BEGIN
  IF NEW.payment_status NOT IN ('completed', 'partial') THEN
    RETURN NEW;
  END IF;
  
  SELECT b.total_classes INTO v_total_classes
  FROM batches b WHERE b.id = NEW.batch_id;
  
  SELECT * INTO v_recomputed
  FROM recompute_student_financials(NEW.batch_id, NEW.user_id);
  
  SELECT bs.used_units INTO v_used_units
  FROM batch_students bs
  WHERE bs.batch_id = NEW.batch_id AND bs.student_id = NEW.user_id;
  
  v_used_units := COALESCE(v_used_units, 0);
  v_remaining_units := GREATEST(0, v_recomputed.granted_units - v_used_units);
  
  IF v_remaining_units > 0 THEN
    v_access_status := 'active';
  ELSE
    v_access_status := 'locked';
  END IF;
  
  UPDATE batch_students bs SET
    payment_status = v_recomputed.payment_status,
    payment_type = CASE WHEN v_recomputed.payment_status = 'completed' THEN 'full' ELSE 'partial' END,
    total_course_price = v_recomputed.total_course_price,
    paid_amount = v_recomputed.paid_amount,
    pending_amount = v_recomputed.due_amount,
    due_amount = v_recomputed.due_amount,
    total_units = v_recomputed.granted_units,
    granted_units = v_recomputed.granted_units,
    remaining_units = v_remaining_units,
    access_status = v_access_status,
    updated_at = CURRENT_TIMESTAMP
  WHERE bs.batch_id = NEW.batch_id AND bs.student_id = NEW.user_id;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_batch_students_after_payment ON payments;
CREATE TRIGGER trg_sync_batch_students_after_payment
  AFTER INSERT ON payments
  FOR EACH ROW
  EXECUTE FUNCTION sync_batch_students_after_payment();

-- ============================================================
-- 25. PAYMENT AUDIT LOG TRIGGERS
-- ============================================================

CREATE OR REPLACE FUNCTION log_payment_changes()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    INSERT INTO payment_audit_log (
      payment_id, user_id, batch_id, action,
      old_status, new_status, old_amount, new_amount,
      performed_by, notes
    ) VALUES (
      NEW.id, NEW.user_id, NEW.batch_id, 'UPDATE',
      OLD.payment_status, NEW.payment_status,
      OLD.amount, NEW.amount,
      NULL, 'Payment updated via trigger'
    );
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO payment_audit_log (
      payment_id, user_id, batch_id, action,
      old_status, old_amount, performed_by, notes
    ) VALUES (
      OLD.id, OLD.user_id, OLD.batch_id, 'DELETE',
      OLD.payment_status, OLD.amount,
      NULL, 'Payment deleted'
    );
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_log_payment_changes_update ON payments;
DROP TRIGGER IF EXISTS trg_log_payment_changes_delete ON payments;

CREATE TRIGGER trg_log_payment_changes_update
  AFTER UPDATE ON payments
  FOR EACH ROW
  EXECUTE FUNCTION log_payment_changes();

CREATE TRIGGER trg_log_payment_changes_delete
  BEFORE DELETE ON payments
  FOR EACH ROW
  EXECUTE FUNCTION log_payment_changes();

-- ============================================================
-- 26. USER DELETION AUDIT
-- ============================================================

CREATE OR REPLACE FUNCTION log_user_deletion()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO audit_logs (user_id, action, entity_type, entity_id, old_values, new_values)
  VALUES (
    NULL,
    'USER_DELETED',
    'users',
    OLD.id,
    jsonb_build_object(
      'email', OLD.email,
      'name', OLD.name,
      'role', OLD.role,
      'is_demo', OLD.is_demo,
      'created_at', OLD.created_at
    ),
    NULL
  );
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_user_deletion_audit ON users;
CREATE TRIGGER trg_user_deletion_audit
  BEFORE DELETE ON users
  FOR EACH ROW
  EXECUTE FUNCTION log_user_deletion();

-- ============================================================
-- 27. BATCH STUDENT COUNT TRIGGER
-- ============================================================

CREATE OR REPLACE FUNCTION update_batch_student_count()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE batches 
    SET study_material_count = (
      SELECT COUNT(*) FROM batch_students WHERE batch_id = NEW.batch_id AND status = 'active'
    )
    WHERE id = NEW.batch_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE batches 
    SET study_material_count = (
      SELECT COUNT(*) FROM batch_students WHERE batch_id = OLD.batch_id AND status = 'active'
    )
    WHERE id = OLD.batch_id;
  ELSIF TG_OP = 'UPDATE' AND NEW.status != OLD.status THEN
    UPDATE batches 
    SET study_material_count = (
      SELECT COUNT(*) FROM batch_students WHERE batch_id = NEW.batch_id AND status = 'active'
    )
    WHERE id = NEW.batch_id;
  END IF;
  
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_batch_students_count ON batch_students;
CREATE TRIGGER trg_batch_students_count
  AFTER INSERT OR UPDATE OR DELETE ON batch_students
  FOR EACH ROW
  EXECUTE FUNCTION update_batch_student_count();

-- ============================================================
-- 28. ADVISORY LOCK FOR CONCURRENT PAYMENT UPDATES
-- ============================================================

CREATE OR REPLACE FUNCTION acquire_payment_lock(batch_id INTEGER, user_id INTEGER)
RETURNS VOID AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(
    (batch_id::BIGINT << 32) | user_id::BIGINT
  );
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 29. DATA CONSISTENCY CHECK
-- ============================================================

CREATE OR REPLACE FUNCTION check_data_consistency()
RETURNS TABLE (
  check_name TEXT,
  status TEXT,
  details TEXT
)
AS $$
BEGIN
  RETURN QUERY SELECT 
    'payments_user_integrity'::TEXT,
    CASE WHEN NOT EXISTS (SELECT 1 FROM payments p LEFT JOIN users u ON p.user_id = u.id WHERE u.id IS NULL)
    THEN 'PASS'::TEXT ELSE 'FAIL'::TEXT END,
    'All payments have valid user references'::TEXT;
  
  RETURN QUERY SELECT 
    'batch_students_user_integrity'::TEXT,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM batch_students bs 
      JOIN users u ON bs.student_id = u.id 
      WHERE u.deleted_at IS NOT NULL AND bs.status = 'active'
    )
    THEN 'PASS'::TEXT ELSE 'FAIL'::TEXT END,
    'No active batch_students reference deleted users'::TEXT;
  
  RETURN QUERY SELECT 
    'unit_consumption_integrity'::TEXT,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM class_unit_consumption cuc
      LEFT JOIN batch_students bs ON cuc.batch_student_id = bs.id
      WHERE bs.id IS NULL
    )
    THEN 'PASS'::TEXT ELSE 'FAIL'::TEXT END,
    'All unit consumption records have valid batch_student references'::TEXT;
  
  RETURN QUERY SELECT 
    'class_participants_integrity'::TEXT,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM class_participants cp
      LEFT JOIN users u ON cp.user_id = u.id
      LEFT JOIN live_classes lc ON cp.class_id = lc.id
      WHERE u.id IS NULL OR lc.id IS NULL
    )
    THEN 'PASS'::TEXT ELSE 'FAIL'::TEXT END,
    'All class participants have valid user and class references'::TEXT;
  
  RETURN;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 30. SEED DEFAULT ADMIN USER
-- ============================================================

INSERT INTO users (name, email, password, role) VALUES
  ('Admin', 'admin@queenaxe.com', '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'admin')
ON CONFLICT (email) DO NOTHING;
-- Default password: "password"

COMMIT;

-- ============================================================
-- END OF COMPLETE SCHEMA
-- ============================================================
