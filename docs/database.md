# QueenAxe Language LMS — Database Documentation

> **Engine:** PostgreSQL 15 (Alpine) · **Database:** `language_lms` · **Last updated:** 2026-05-07

---

## Table of Contents

1. [Connection Details](#1-connection-details)
2. [Applied Migrations](#2-applied-migrations)
3. [System Settings](#3-system-settings)
4. [Live Row Counts](#4-live-row-counts)
5. [Schema Overview](#5-schema-overview)
6. [Table Reference](#6-table-reference)
   - 6.1 [users](#61-users)
   - 6.2 [courses](#62-courses)
   - 6.3 [languages](#63-languages)
   - 6.4 [course_levels](#64-course_levels)
   - 6.5 [batches](#65-batches)
   - 6.6 [batch_teachers](#66-batch_teachers)
   - 6.7 [batch_students](#67-batch_students)
   - 6.8 [live_classes](#68-live_classes)
   - 6.9 [class_participants](#69-class_participants)
   - 6.10 [class_recordings](#610-class_recordings)
   - 6.11 [class_unit_consumption](#611-class_unit_consumption)
   - 6.12 [assignments](#612-assignments)
   - 6.13 [assignment_submissions](#613-assignment_submissions)
   - 6.14 [demo_requests](#614-demo_requests)
   - 6.15 [enrollment_requests](#615-enrollment_requests)
   - 6.16 [enrollments](#616-enrollments)
   - 6.17 [payments](#617-payments)
   - 6.18 [user_sessions](#618-user_sessions)
   - 6.19 [notifications](#619-notifications)
   - 6.20 [announcements](#620-announcements)
   - 6.21 [batch_announcements](#621-batch_announcements)
   - 6.22 [batch_chat_messages](#622-batch_chat_messages)
   - 6.23 [class_chat_messages](#623-class_chat_messages)
   - 6.24 [messages](#624-messages)
   - 6.25 [study_materials](#625-study_materials)
   - 6.26 [study_material_access](#626-study_material_access)
   - 6.27 [teacher_languages](#627-teacher_languages)
   - 6.28 [batch_invitations](#628-batch_invitations)
   - 6.29 [system_settings](#629-system_settings)
   - 6.30 [audit_logs](#630-audit_logs)
   - 6.31 [migrations_log](#631-migrations_log)
   - 6.32 [H5P Tables](#632-h5p-tables)
7. [Indexes](#7-indexes)
8. [Key Constraints](#8-key-constraints)
9. [Data Retention & Cleanup Jobs](#9-data-retention--cleanup-jobs)
10. [Chat Storage Architecture](#10-chat-storage-architecture)

---

## 1. Connection Details

### Production

| Parameter  | Value                                      |
|------------|--------------------------------------------|
| Host       | `postgres` (Docker internal network)       |
| Port       | `5432`                                     |
| Database   | `language_lms`                             |
| User       | `lmsuser`                                  |
| Engine     | PostgreSQL 15 (Alpine)                     |
| Container  | `lms-postgres`                             |
| Data volume| `postgres_data` (Docker named volume)      |
| VPS IP     | `31.97.60.80`                              |
| Domain     | `web.queenaxe.com`                         |

The database runs inside a Docker container on the VPS. It is not exposed to the public internet — only the backend container communicates with it over the internal Docker network using the hostname `postgres`.

### Local Development

| Parameter | Value            |
|-----------|------------------|
| Host      | `localhost`      |
| Port      | `5432`           |
| Database  | `language_lms`   |
| User      | `postgres`       |

Connection string (local):
```
postgresql://postgres@localhost:5432/language_lms
```

---

## 2. Applied Migrations

Migrations are tracked in the `migrations_log` table and run automatically by `backend/src/migrations/runner.js` on server startup.

| # | File | Applied |
|---|------|---------|
| 1 | `001_core_columns.sql` | 2026-05-03 |
| 2 | `002_user_sessions.sql` | 2026-05-03 |
| 3 | `003_class_unit_consumption.sql` | 2026-05-03 |
| 4 | `004_recording_columns.sql` | 2026-05-04 |
| 5 | `005_sub_admin_permissions.sql` | 2026-05-06 |
| 6 | `006_demo_request_columns.sql` | 2026-05-06 |
| 7 | `007_cleanup_columns.sql` | 2026-05-07 |

Migration files live at `backend/src/migrations/`. Each file is idempotent (uses `IF NOT EXISTS` / `IF EXISTS` guards). Once a filename is recorded in `migrations_log`, it is never re-applied.

---

## 3. System Settings

Runtime configuration stored in the `system_settings` table. Values are read by the backend at runtime and can be updated via the admin UI without a deployment.

| Key | Live Value | Description |
|-----|-----------|-------------|
| `demo_expiry_hours` | `48` | Hours after which a demo user account expires and is deleted |
| `jibri_enabled` | `false` | Whether Jibri-based recording is active |
| `max_batch_size` | `30` | Maximum number of students per batch |
| `recording_expiry_days` | `3` | Days before a class recording is deleted from VPS and DB |
| `recording_visible_to_students` | `true` | Whether students can view class recordings |
| `recordings_enabled` | `true` | Master switch for the recordings feature |

---

## 4. Live Row Counts

Approximate row counts as of the last recorded state. Useful for understanding data volume and relative table activity.

| Table | Rows |
|-------|-----:|
| `user_sessions` | 354 |
| `class_participants` | 129 |
| `live_classes` | 121 |
| `course_levels` | 98 |
| `class_unit_consumption` | 85 |
| `notifications` | 85 |
| `payments` | 32 |
| `demo_requests` | 24 |
| `courses` | 21 |
| `languages` | 19 |
| `teacher_languages` | 15 |
| `users` | 13 |
| `h5p_content_types` | 13 |
| `batch_students` | 12 |
| `batches` | 10 |
| `batch_teachers` | 10 |
| `migrations_log` | 7 |
| `assignments` | 6 |
| `system_settings` | 6 |
| `batch_announcements` | 4 |
| `enrollments` | 4 |
| `study_materials` | 3 |
| `h5p_contents` | 3 |
| `assignment_submissions` | 3 |
| `class_recordings` | 3 |

---

## 5. Schema Overview

The database is organized into the following functional domains:

| Domain | Tables |
|--------|--------|
| **Identity & Auth** | `users`, `user_sessions` |
| **Catalog** | `languages`, `courses`, `course_levels` |
| **Batches & Enrollment** | `batches`, `batch_teachers`, `batch_students`, `enrollments`, `enrollment_requests` |
| **Live Classes** | `live_classes`, `class_participants`, `class_recordings`, `class_unit_consumption` |
| **Assignments** | `assignments`, `assignment_submissions` |
| **Payments** | `payments` |
| **Demo Flow** | `demo_requests` |
| **Communication** | `notifications`, `announcements`, `batch_announcements`, `batch_chat_messages`, `class_chat_messages`, `messages` |
| **Study Materials** | `study_materials`, `study_material_access` |
| **Teacher Management** | `teacher_languages` |
| **Invitations** | `batch_invitations` |
| **H5P Interactive Content** | `h5p_content_types`, `h5p_libraries`, `h5p_library_dependencies`, `h5p_contents`, `h5p_content_library_dependencies`, `h5p_content_results`, `h5p_content_access` |
| **System** | `system_settings`, `audit_logs`, `migrations_log` |

**Total: 38 tables**

---

## 6. Table Reference

### 6.1 `users`

Central identity table. Covers all roles: students, teachers, admins, sub-admins, and temporary demo users.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `name` | VARCHAR(255) | NOT NULL | |
| `email` | VARCHAR(255) | UNIQUE NOT NULL | |
| `password` | VARCHAR(255) | NOT NULL | Bcrypt hash |
| `role` | VARCHAR(50) | DEFAULT `'student'` | CHECK: `student`, `teacher`, `admin`, `sub_admin` |
| `phone` | VARCHAR(50) | | |
| `avatar` | TEXT | | URL or path |
| `bio` | TEXT | | |
| `is_active` | BOOLEAN | DEFAULT `true` | |
| `is_suspended` | BOOLEAN | DEFAULT `false` | |
| `suspended_until` | TIMESTAMP | | |
| `suspension_reason` | TEXT | | |
| `is_demo` | BOOLEAN | DEFAULT `false` | Marks temporary demo accounts |
| `demo_expires_at` | TIMESTAMP | | Set when demo account is created |
| `hide_contact_from_teachers` | BOOLEAN | DEFAULT `true` | Privacy control |
| `hide_contact_from_students` | BOOLEAN | DEFAULT `true` | Privacy control |
| `demo_batch_id` | INTEGER | FK → `batches(id)` ON DELETE SET NULL | The demo batch assigned to this user |
| `demo_course_id` | INTEGER | FK → `courses(id)` ON DELETE SET NULL | The demo course assigned to this user |
| `permissions` | JSONB | | Granular permission overrides for `sub_admin` role |
| `created_at` | TIMESTAMP | DEFAULT NOW | |
| `updated_at` | TIMESTAMP | DEFAULT NOW | |

**Notes:** Demo users (`is_demo = true`) are hard-deleted by a cron job once `demo_expires_at` has passed. The `permissions` JSONB column is only meaningful for `sub_admin` users.

---

### 6.2 `courses`

Top-level course catalog entries. A course groups batches and content under a single offering.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `title` | VARCHAR(255) | NOT NULL | |
| `description` | TEXT | | |
| `instructor_id` | INTEGER | FK → `users(id)` ON DELETE SET NULL | Primary instructor |
| `level` | VARCHAR(50) | DEFAULT `'Beginner'` | |
| `duration` | VARCHAR(100) | DEFAULT `'3 months'` | Display string |
| `thumbnail` | VARCHAR(10) | DEFAULT `'📚'` | Emoji or short code |
| `language` | VARCHAR(100) | DEFAULT `'English'` | |
| `price` | DECIMAL | DEFAULT `0` | |
| `is_published` | BOOLEAN | DEFAULT `true` | |
| `status` | VARCHAR(20) | DEFAULT `'published'` | |
| `has_h5p_content` | BOOLEAN | DEFAULT `false` | Denormalized flag |
| `h5p_content_count` | INTEGER | DEFAULT `0` | Denormalized count |
| `created_at` | TIMESTAMP | | |
| `updated_at` | TIMESTAMP | | |

---

### 6.3 `languages`

Language catalog. Each language can have multiple levels (`course_levels`) and be taught by multiple teachers (`teacher_languages`).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `name` | VARCHAR(100) | UNIQUE NOT NULL | e.g. `Arabic`, `French` |
| `icon` | VARCHAR(10) | DEFAULT `'🌍'` | Emoji |
| `description` | TEXT | | |
| `is_published` | BOOLEAN | DEFAULT `true` | |
| `created_at` | TIMESTAMP | | |

---

### 6.4 `course_levels`

Defines the levels available for each language (e.g. Beginner, Intermediate, Advanced). Used to structure batch offerings.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `language_id` | INTEGER | FK → `languages(id)` ON DELETE CASCADE | |
| `level` | VARCHAR(50) | NOT NULL | |
| `description` | TEXT | | |
| `price` | DECIMAL | DEFAULT `0` | |
| `duration` | VARCHAR(100) | DEFAULT `'3 months'` | |
| `available_classes` | VARCHAR(100) | DEFAULT `'Group'` | |
| `applicable_for` | VARCHAR(100) | DEFAULT `'Children to Adults'` | |
| `modules` | VARCHAR(255) | DEFAULT `'Speaking, Listening, Reading, Writing'` | |
| `is_active` | BOOLEAN | DEFAULT `true` | |
| `sort_order` | INTEGER | DEFAULT `0` | Display ordering |
| `created_at` | TIMESTAMP | | |

**Unique constraint:** `(language_id, level)` — a language cannot have duplicate level names.

---

### 6.5 `batches`

A batch is a scheduled cohort of students taking a course. It is the primary operational unit — classes, payments, and chat all hang off a batch.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `name` | VARCHAR(255) | NOT NULL | |
| `course_id` | INTEGER | FK → `courses(id)` ON DELETE CASCADE | |
| `language_id` | INTEGER | FK → `languages(id)` ON DELETE SET NULL | |
| `level_id` | INTEGER | FK → `course_levels(id)` ON DELETE SET NULL | |
| `start_date` | DATE | NOT NULL | |
| `end_date` | DATE | NOT NULL | |
| `max_students` | INTEGER | DEFAULT `30` | |
| `is_active` | BOOLEAN | DEFAULT `true` | |
| `description` | TEXT | | |
| `total_classes` | INTEGER | DEFAULT `60` | |
| `price` | DECIMAL | DEFAULT `0` | |
| `payment_months` | INTEGER | DEFAULT `0` | For installment plans |
| `is_demo_batch` | BOOLEAN | DEFAULT `false` | Marks temporary demo batches |
| `demo_request_id` | INTEGER | FK → `demo_requests(id)` | Links back to the originating demo request |
| `jitsi_room_code` | VARCHAR(255) | UNIQUE | Jitsi video room identifier |
| `chat_room_code` | VARCHAR(255) | UNIQUE | Chat room identifier |
| `room_code` | VARCHAR(100) | UNIQUE | General room code |
| `study_material_count` | INTEGER | DEFAULT `0` | Denormalized count |
| `has_study_materials` | BOOLEAN | DEFAULT `false` | Denormalized flag |
| `created_at` | TIMESTAMP | | |
| `updated_at` | TIMESTAMP | | |

**Unique constraint:** `(course_id, name)` — batch names must be unique within a course.

---

### 6.6 `batch_teachers`

Many-to-many join between batches and teachers. A batch can have multiple teachers; a teacher can be in multiple batches.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE CASCADE | |
| `teacher_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `assigned_at` | TIMESTAMP | DEFAULT NOW | |
| `assigned_by` | INTEGER | FK → `users(id)` ON DELETE SET NULL | Admin who made the assignment |

**Unique constraint:** `(batch_id, teacher_id)`

---

### 6.7 `batch_students`

Enrollment record for a student in a batch. Tracks payment state, unit balance, and progress.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE CASCADE | |
| `student_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `enrolled_at` | TIMESTAMP | DEFAULT NOW | |
| `enrolled_by` | INTEGER | FK → `users(id)` ON DELETE SET NULL | Admin who enrolled the student |
| `progress` | INTEGER | DEFAULT `0` | CHECK: 0–100 |
| `status` | VARCHAR(50) | DEFAULT `'active'` | CHECK: `active`, `completed`, `dropped`, `deactivated` |
| `total_units` | INTEGER | DEFAULT `0` | Total class units allocated |
| `remaining_units` | INTEGER | DEFAULT `0` | Units not yet consumed |
| `granted_units` | INTEGER | DEFAULT `0` | Units added by admin |
| `used_units` | INTEGER | DEFAULT `0` | Units consumed by attended classes |
| `payment_type` | VARCHAR(20) | DEFAULT `'full'` | `full` or `installment` |
| `payment_status` | VARCHAR(20) | DEFAULT `'pending'` | |
| `total_course_price` | DECIMAL | DEFAULT `0` | |
| `paid_amount` | DECIMAL | DEFAULT `0` | |
| `pending_amount` | DECIMAL | DEFAULT `0` | |
| `due_amount` | DECIMAL | DEFAULT `0` | |
| `access_status` | VARCHAR(20) | DEFAULT `'active'` | Controls whether student can join classes |
| `updated_at` | TIMESTAMP | | |

**Unique constraint:** `(batch_id, student_id)`

---

### 6.8 `live_classes`

Individual scheduled class sessions within a batch.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `title` | VARCHAR(255) | NOT NULL | |
| `description` | TEXT | | |
| `instructor_id` | INTEGER | FK → `users(id)` ON DELETE SET NULL | |
| `course_id` | INTEGER | FK → `courses(id)` ON DELETE CASCADE | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE CASCADE | |
| `scheduled_at` | TIMESTAMPTZ | NOT NULL | Timezone-aware |
| `duration` | INTEGER | DEFAULT `60` | Planned duration in minutes |
| `status` | VARCHAR(50) | DEFAULT `'scheduled'` | CHECK: `scheduled`, `live`, `completed`, `cancelled` |
| `jitsi_room_name` | VARCHAR(255) | | Jitsi room for this specific class |
| `actual_duration_minutes` | DECIMAL | | Filled when class ends |
| `started_at` | TIMESTAMP | | |
| `ended_at` | TIMESTAMP | | |
| `recording_url` | TEXT | | Legacy field; see `class_recordings` |
| `created_at` | TIMESTAMP | | |

---

### 6.9 `class_participants`

Tracks which users joined a live class and when they left.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `class_id` | INTEGER | FK → `live_classes(id)` ON DELETE CASCADE | |
| `user_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `joined_at` | TIMESTAMP | DEFAULT NOW | |
| `left_at` | TIMESTAMP | | NULL if still in class |

**Unique constraint:** `(class_id, user_id)`

---

### 6.10 `class_recordings`

Stores metadata for recordings of live classes. Files are stored on the VPS and optionally mirrored to Google Drive.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `class_id` | INTEGER | FK → `live_classes(id)` ON DELETE CASCADE | |
| `file_name` | VARCHAR(255) | | Original filename on VPS |
| `file_path` | TEXT | | Absolute path on VPS |
| `file_size` | BIGINT | | Bytes |
| `duration` | INTEGER | | Seconds |
| `drive_file_id` | VARCHAR(255) | | Google Drive file ID |
| `drive_embed_url` | TEXT | | Embeddable Drive URL |
| `drive_expires_at` | TIMESTAMP | | When Drive link expires |
| `is_accessible` | BOOLEAN | DEFAULT `true` | |
| `access_expires_at` | TIMESTAMP | | Controlled by `recording_expiry_days` setting |
| `vps_deleted_at` | TIMESTAMP | | Set when VPS file is removed |
| `started_at` | TIMESTAMP | | |
| `ended_at` | TIMESTAMP | | |
| `created_at` | TIMESTAMP | DEFAULT NOW | |

**Retention:** VPS file and DB row are hard-deleted every 6 hours once `created_at` is older than 48 hours (configurable via `recording_expiry_days`).

---

### 6.11 `class_unit_consumption`

Records each time a student's unit balance is decremented for attending a class. The unique constraint makes deduction idempotent — re-processing the same class for the same student is safe.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `batch_student_id` | INTEGER | FK → `batch_students(id)` ON DELETE CASCADE | |
| `live_class_id` | INTEGER | FK → `live_classes(id)` | |
| `units_consumed` | INTEGER | DEFAULT `1` | |
| `consumed_at` | TIMESTAMP | DEFAULT NOW | |
| `notes` | TEXT | | |

**Unique constraint:** `(batch_student_id, live_class_id)` — critical for idempotent unit deduction.

---

### 6.12 `assignments`

Assignments created by instructors for a batch.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `title` | VARCHAR(255) | NOT NULL | |
| `description` | TEXT | | |
| `course_id` | INTEGER | FK → `courses(id)` ON DELETE CASCADE | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE CASCADE | |
| `instructor_id` | INTEGER | FK → `users(id)` ON DELETE SET NULL | |
| `due_date` | TIMESTAMP | | |
| `max_score` | INTEGER | DEFAULT `100` | |
| `file_url` | TEXT | | Attached file (e.g. PDF brief) |
| `created_at` | TIMESTAMP | | |

---

### 6.13 `assignment_submissions`

Student submissions for assignments, including grading data.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `assignment_id` | INTEGER | FK → `assignments(id)` ON DELETE CASCADE | |
| `student_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `content` | TEXT | | Written submission |
| `file_url` | TEXT | | Uploaded file |
| `grade` | DECIMAL(5,2) | | Numeric grade |
| `letter_grade` | VARCHAR(5) | | e.g. `A`, `B+` |
| `feedback` | TEXT | | Instructor feedback |
| `submitted_at` | TIMESTAMP | DEFAULT NOW | |
| `graded_at` | TIMESTAMP | | |

**Unique constraint:** `(assignment_id, student_id)` — one submission per student per assignment.

---

### 6.14 `demo_requests`

Tracks inbound demo class requests from prospective students, through the full lifecycle from submission to conversion.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `full_name` | VARCHAR(255) | NOT NULL | |
| `email` | VARCHAR(255) | NOT NULL | |
| `phone` | VARCHAR(50) | NOT NULL | |
| `course_id` | INTEGER | FK → `courses(id)` ON DELETE SET NULL | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE SET NULL | Requested batch |
| `language` | VARCHAR(100) | NOT NULL | |
| `language_manual` | VARCHAR(100) | | Free-text override |
| `batch_level` | VARCHAR(50) | | |
| `current_level` | VARCHAR(50) | | Self-reported level |
| `preferred_timing` | TEXT | | |
| `message` | TEXT | | |
| `status` | VARCHAR(50) | DEFAULT `'pending'` | CHECK: `pending`, `approved`, `scheduled`, `demo_taken`, `rejected`, `cancelled` |
| `demo_user_id` | INTEGER | FK → `users(id)` ON DELETE SET NULL | Created demo user account |
| `demo_batch_id` | INTEGER | FK → `batches(id)` ON DELETE SET NULL | Assigned demo batch |
| `teacher_id` | INTEGER | FK → `users(id)` ON DELETE SET NULL | Assigned teacher |
| `scheduled_at` | TIMESTAMP | | |
| `rescheduled_from` | INTEGER | | ID of the previous request if rescheduled |
| `reschedule_count` | INTEGER | DEFAULT `0` | |
| `deleted_at` | TIMESTAMP | | Soft-delete timestamp |
| `notes` | TEXT | | Admin notes |
| `feedback_rating` | VARCHAR(20) | | Post-demo feedback |
| `feedback_ready_to_join` | VARCHAR(20) | | |
| `feedback_need_different_teacher` | VARCHAR(10) | | |
| `feedback_notes` | TEXT | | |
| `feedback_submitted_at` | TIMESTAMP | | |
| `demo_taken_date` | TIMESTAMP | | |
| `converted_to_user` | BOOLEAN | DEFAULT `false` | Whether demo led to enrollment |
| `converted_at` | TIMESTAMP | | |
| `created_at` | TIMESTAMP | DEFAULT NOW | |
| `processed_at` | TIMESTAMP | | |
| `processed_by` | INTEGER | FK → `users(id)` ON DELETE SET NULL | Admin who processed |

---

### 6.15 `enrollment_requests`

Public enrollment form submissions. Processed by admins who then create user accounts and batch enrollments.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `user_id` | INTEGER | FK → `users(id)` ON DELETE SET NULL | Set after user account is created |
| `course_id` | INTEGER | FK → `courses(id)` ON DELETE SET NULL | |
| `full_name` | VARCHAR(255) | NOT NULL | |
| `email` | VARCHAR(255) | NOT NULL | |
| `phone` | VARCHAR(50) | | |
| `country` | VARCHAR(100) | | |
| `city` | VARCHAR(100) | | |
| `preferred_language` | VARCHAR(100) | | |
| `language` | VARCHAR(100) | | |
| `previous_experience` | TEXT | | |
| `learning_goal` | TEXT | | |
| `batch_level` | VARCHAR(50) | | |
| `transaction_id` | VARCHAR(255) | | Payment reference |
| `payment_status` | VARCHAR(50) | DEFAULT `'pending'` | |
| `status` | VARCHAR(50) | DEFAULT `'pending'` | |
| `notes` | TEXT | | |
| `processed_by` | INTEGER | FK → `users(id)` | |
| `user_created` | BOOLEAN | DEFAULT `false` | Whether a user account was created |
| `razorpay_order_id` | VARCHAR(255) | | |
| `razorpay_signature` | VARCHAR(500) | | |
| `created_at` | TIMESTAMP | | |

---

### 6.16 `enrollments`

Formal enrollment record linking a user to a course. Tracks H5P interactive content progress.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `user_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `course_id` | INTEGER | FK → `courses(id)` ON DELETE CASCADE | |
| `progress` | INTEGER | DEFAULT `0` | Overall course progress % |
| `is_active` | BOOLEAN | DEFAULT `true` | |
| `payment_status` | VARCHAR(50) | DEFAULT `'pending'` | |
| `payment_amount` | DECIMAL | | |
| `payment_date` | TIMESTAMP | | |
| `payment_method` | VARCHAR(50) | | |
| `enrolled_at` | TIMESTAMP | DEFAULT NOW | |
| `h5p_completed_count` | INTEGER | DEFAULT `0` | |
| `h5p_total_count` | INTEGER | DEFAULT `0` | |
| `h5p_progress` | INTEGER | DEFAULT `0` | H5P-specific progress % |

**Unique constraint:** `(user_id, course_id)`

---

### 6.17 `payments`

Payment records for batch enrollments. Supports full and partial/installment payment tracking.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `enrollment_id` | INTEGER | FK → `enrollments(id)` ON DELETE SET NULL | |
| `user_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `course_id` | INTEGER | FK → `courses(id)` ON DELETE SET NULL | |
| `batch_id` | INTEGER | FK → `batches(id)` | |
| `amount` | DECIMAL | NOT NULL | Amount for this transaction |
| `payment_method` | VARCHAR(50) | DEFAULT `'razorpay'` | |
| `payment_status` | VARCHAR(50) | DEFAULT `'pending'` | CHECK: `pending`, `completed`, `partial`, `failed`, `refunded` |
| `transaction_id` | VARCHAR(255) | UNIQUE | Gateway transaction reference |
| `payment_type` | VARCHAR(20) | DEFAULT `'full'` | `full` or `installment` |
| `classes_unlocked` | INTEGER | DEFAULT `0` | Classes unlocked by this payment |
| `notes` | TEXT | | |
| `total_fee` | DECIMAL | DEFAULT `0` | Total course fee |
| `paid_amount` | DECIMAL | DEFAULT `0` | Cumulative paid |
| `due_amount` | DECIMAL | DEFAULT `0` | Remaining balance |
| `payment_notes` | TEXT | | Admin notes |
| `verified_by` | INTEGER | FK → `users(id)` ON DELETE SET NULL | Admin who verified |
| `verified_at` | TIMESTAMP | | |
| `payment_date` | TIMESTAMP | DEFAULT NOW | |
| `created_at` | TIMESTAMP | | |

---

### 6.18 `user_sessions`

JWT session tokens. Each login creates a row; logout or expiry marks it inactive. Supports multiple concurrent sessions per user.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `user_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `token_hash` | VARCHAR(64) | UNIQUE NOT NULL | SHA-256 hash of the JWT |
| `created_at` | TIMESTAMP | DEFAULT NOW | |
| `expires_at` | TIMESTAMP | NOT NULL | |
| `last_active` | TIMESTAMP | DEFAULT NOW | Updated on each authenticated request |
| `ip_address` | VARCHAR(45) | | IPv4 or IPv6 |
| `user_agent` | TEXT | | Browser/client string |
| `is_active` | BOOLEAN | DEFAULT `true` | Set to false on logout |

---

### 6.19 `notifications`

In-app notifications delivered to individual users.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `user_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `title` | VARCHAR(255) | NOT NULL | |
| `message` | TEXT | NOT NULL | |
| `type` | VARCHAR(100) | DEFAULT `'general'` | e.g. `class_reminder`, `payment`, `assignment` |
| `is_read` | BOOLEAN | DEFAULT `false` | |
| `reference_id` | INTEGER | | ID of the related entity |
| `reference_type` | VARCHAR(50) | | e.g. `live_class`, `assignment` |
| `created_at` | TIMESTAMP | | |

---

### 6.20 `announcements`

Course/batch-level announcements posted by instructors or admins.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `course_id` | INTEGER | FK → `courses(id)` ON DELETE CASCADE | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE CASCADE | |
| `instructor_id` | INTEGER | FK → `users(id)` ON DELETE SET NULL | |
| `title` | VARCHAR(255) | NOT NULL | |
| `content` | TEXT | NOT NULL | |
| `type` | VARCHAR(20) | DEFAULT `'teacher'` | CHECK: `teacher`, `admin_note` |
| `created_at` | TIMESTAMP | | |

---

### 6.21 `batch_announcements`

Richer announcement system scoped to a batch, with priority and soft-delete support.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE CASCADE | |
| `created_by` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `title` | VARCHAR(255) | NOT NULL | |
| `content` | TEXT | NOT NULL | |
| `priority` | BOOLEAN | DEFAULT `false` | Pinned/highlighted announcements |
| `type` | VARCHAR(50) | DEFAULT `'announcement'` | |
| `is_deleted` | BOOLEAN | DEFAULT `false` | Soft delete |
| `created_at` | TIMESTAMP | | |
| `updated_at` | TIMESTAMP | | |

---

### 6.22 `batch_chat_messages`

DB-backed store for batch group chat messages. See [Section 10](#10-chat-storage-architecture) for the dual-storage architecture.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE CASCADE | |
| `user_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `message` | TEXT | NOT NULL | |
| `created_at` | TIMESTAMP | DEFAULT NOW | |
| `is_deleted` | BOOLEAN | DEFAULT `false` | Soft delete |
| `is_read` | BOOLEAN | DEFAULT `false` | |
| `read_at` | TIMESTAMP | | |

---

### 6.23 `class_chat_messages`

Chat messages sent during a live class session.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `class_id` | INTEGER | FK → `live_classes(id)` ON DELETE CASCADE | |
| `user_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `message` | TEXT | NOT NULL | |
| `created_at` | TIMESTAMP | DEFAULT NOW | |
| `is_deleted` | BOOLEAN | DEFAULT `false` | |
| `is_read` | BOOLEAN | DEFAULT `false` | |
| `read_at` | TIMESTAMP | | |

---

### 6.24 `messages`

Direct messages between users. Currently unused in the application.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `sender_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `receiver_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `content` | TEXT | NOT NULL | |
| `is_read` | BOOLEAN | DEFAULT `false` | |
| `created_at` | TIMESTAMP | | |

> **Status:** Table exists in schema but is not actively used. Reserved for a future DM feature.

---

### 6.25 `study_materials`

Files and links shared with a batch. Supports a wide range of material types.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `title` | VARCHAR(255) | NOT NULL | |
| `description` | TEXT | | |
| `type` | VARCHAR(50) | DEFAULT `'other'` | CHECK: `pdf`, `ppt`, `video`, `audio`, `image`, `link`, `document`, `spreadsheet`, `zip`, `other` |
| `file_url` | TEXT | | Uploaded file URL |
| `file_name` | VARCHAR(255) | | |
| `file_type` | VARCHAR(100) | | MIME type |
| `file_size` | BIGINT | | Bytes |
| `external_url` | VARCHAR(500) | | For `link` type materials |
| `thumbnail_url` | VARCHAR(500) | | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE CASCADE | |
| `course_id` | INTEGER | FK → `courses(id)` ON DELETE CASCADE | |
| `uploaded_by` | INTEGER | FK → `users(id)` ON DELETE SET NULL | |
| `author_id` | INTEGER | FK → `users(id)` ON DELETE SET NULL | |
| `is_published` | BOOLEAN | DEFAULT `true` | |
| `available_before_class` | BOOLEAN | DEFAULT `true` | |
| `available_after_class` | BOOLEAN | DEFAULT `true` | |
| `download_count` | INTEGER | DEFAULT `0` | |
| `view_count` | INTEGER | DEFAULT `0` | |
| `tags` | TEXT[] | | PostgreSQL array of tag strings |
| `created_at` | TIMESTAMP | | |
| `updated_at` | TIMESTAMP | | |

---

### 6.26 `study_material_access`

Tracks which students have accessed which study materials, per batch.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `material_id` | INTEGER | FK → `study_materials(id)` ON DELETE CASCADE | |
| `user_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE CASCADE | |
| `accessed_at` | TIMESTAMP | DEFAULT NOW | First access time |
| `last_accessed` | TIMESTAMP | | Most recent access |
| `access_count` | INTEGER | DEFAULT `1` | |

**Unique constraint:** `(material_id, user_id, batch_id)`

---

### 6.27 `teacher_languages`

Defines which languages and levels a teacher is qualified to teach.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `teacher_id` | INTEGER | FK → `users(id)` ON DELETE CASCADE | |
| `language_id` | INTEGER | FK → `languages(id)` ON DELETE CASCADE | |
| `level_id` | INTEGER | FK → `course_levels(id)` ON DELETE CASCADE | |
| `assigned_at` | TIMESTAMP | DEFAULT NOW | |
| `assigned_by` | INTEGER | FK → `users(id)` ON DELETE SET NULL | Admin who made the assignment |

**Unique constraint:** `(teacher_id, language_id, level_id)`

---

### 6.28 `batch_invitations`

Invitation tokens sent to prospective students to join a batch.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `batch_id` | INTEGER | FK → `batches(id)` ON DELETE CASCADE | |
| `email` | VARCHAR(255) | NOT NULL | Invitee email |
| `phone` | VARCHAR(50) | | |
| `full_name` | VARCHAR(255) | | |
| `invited_by` | INTEGER | FK → `users(id)` | Admin who sent the invite |
| `invitation_token` | VARCHAR(255) | UNIQUE | Secure random token |
| `status` | VARCHAR(20) | DEFAULT `'pending'` | e.g. `pending`, `accepted`, `expired` |
| `expires_at` | TIMESTAMP | | |
| `created_at` | TIMESTAMP | | |
| `updated_at` | TIMESTAMP | | |

---

### 6.29 `system_settings`

Key-value store for runtime configuration. See [Section 3](#3-system-settings) for live values.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `key` | VARCHAR(100) | UNIQUE NOT NULL | Setting name |
| `value` | TEXT | | Setting value (always stored as text) |
| `description` | TEXT | | Human-readable description |
| `updated_at` | TIMESTAMP | DEFAULT NOW | |
| `updated_by` | INTEGER | | User ID of last editor |

---

### 6.30 `audit_logs`

Immutable log of admin and system actions for accountability and debugging.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `user_id` | INTEGER | FK → `users(id)` ON DELETE SET NULL | Actor (NULL for system actions) |
| `action` | VARCHAR(100) | NOT NULL | e.g. `user.suspend`, `batch.create` |
| `entity_type` | VARCHAR(50) | NOT NULL | e.g. `user`, `batch`, `payment` |
| `entity_id` | INTEGER | | ID of the affected record |
| `old_values` | JSONB | | State before the change |
| `new_values` | JSONB | | State after the change |
| `ip_address` | VARCHAR(45) | | |
| `user_agent` | TEXT | | |
| `created_at` | TIMESTAMP | | |

---

### 6.31 `migrations_log`

Tracks which SQL migration files have been applied. Prevents double-application on restart.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | SERIAL | PK | |
| `filename` | VARCHAR(255) | UNIQUE NOT NULL | e.g. `001_core_columns.sql` |
| `applied_at` | TIMESTAMP | DEFAULT NOW | |

---

### 6.32 H5P Tables

Seven tables supporting the H5P interactive content system.

#### `h5p_content_types`

Registry of installed H5P content type definitions.

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `machine_name` | VARCHAR UNIQUE | e.g. `H5P.MultiChoice` |
| `title` | VARCHAR | Display name |
| `version` | — | Split into `major_version`, `minor_version`, `patch_version` integers |
| `runnable` | BOOLEAN | Whether this type can be run standalone |
| `restricted` | BOOLEAN | |
| `fullscreen` | BOOLEAN | |

#### `h5p_libraries`

Installed H5P library versions.

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `machine_name` | VARCHAR | |
| `major_version`, `minor_version`, `patch_version` | INTEGER | Composite version |
| `preloaded_js` | TEXT | JS files to preload |
| `preloaded_css` | TEXT | CSS files to preload |
| `semantics` | JSONB | Library semantics definition |

**Unique constraint:** `(machine_name, major_version, minor_version, patch_version)`

#### `h5p_library_dependencies`

Dependency graph between H5P libraries.

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `library_id` | INTEGER FK → `h5p_libraries(id)` | Dependent library |
| `required_library_id` | INTEGER FK → `h5p_libraries(id)` | Required library |
| `dependency_type` | VARCHAR | e.g. `preloaded`, `dynamic`, `editor` |

#### `h5p_contents`

H5P content items attached to courses or batches.

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `course_id` | INTEGER FK → `courses(id)` | |
| `batch_id` | INTEGER FK → `batches(id)` | |
| `title` | VARCHAR | |
| `content_type_id` | INTEGER FK → `h5p_content_types(id)` | |
| `content_json` | JSONB | Full content definition |
| `content_data` | JSONB | Runtime data |
| `content_parameters` | JSONB | Parameters |
| `library_name` | VARCHAR | |
| `library_version` | VARCHAR | |
| `is_published` | BOOLEAN | |
| `is_quiz` | BOOLEAN | |
| `is_lesson` | BOOLEAN | |
| `tags` | TEXT[] | |

#### `h5p_content_library_dependencies`

Maps which libraries each H5P content item depends on.

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `content_id` | INTEGER FK → `h5p_contents(id)` | |
| `library_id` | INTEGER FK → `h5p_libraries(id)` | |
| `dependency_type` | VARCHAR | |
| `weight` | INTEGER | Load order weight |

#### `h5p_content_results`

Stores student results for H5P content (quiz scores, completion).

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `content_id` | INTEGER FK → `h5p_contents(id)` | |
| `user_id` | INTEGER FK → `users(id)` | |
| `score` | INTEGER | |
| `max_score` | INTEGER | |
| `time_spent` | INTEGER | Seconds |
| `result_data` | JSONB | Full xAPI result |
| `completed` | BOOLEAN | |

**Unique constraint:** `(content_id, user_id)`

#### `h5p_content_access`

Tracks student access to H5P content items.

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `content_id` | INTEGER FK → `h5p_contents(id)` | |
| `user_id` | INTEGER FK → `users(id)` | |
| `batch_id` | INTEGER FK → `batches(id)` | |
| `accessed_at` | TIMESTAMP | First access |
| `last_accessed` | TIMESTAMP | |
| `access_count` | INTEGER | |

---

## 7. Indexes

102 indexes total. Key indexes grouped by domain:

### Users & Sessions

| Index | Columns | Notes |
|-------|---------|-------|
| `idx_users_email` | `email` | Fast login lookup |
| `idx_users_role` | `role` | Filter by role |
| `idx_users_demo` | `is_demo`, `demo_expires_at` | Demo cleanup cron |
| `idx_user_sessions_user` | `user_id` | Sessions per user |
| `idx_user_sessions_token` | `token_hash` | Token validation on every request |

### Courses & Catalog

| Index | Columns |
|-------|---------|
| `idx_courses_published` | `is_published` |
| `idx_courses_language` | `language` |

### Batches

| Index | Columns | Notes |
|-------|---------|-------|
| `idx_batches_course` | `course_id` | |
| `idx_batches_active` | `is_active` | |
| `idx_batches_demo` | `is_demo_batch` | Demo cleanup cron |
| `idx_batch_students_batch` | `batch_id` | |
| `idx_batch_students_student` | `student_id` | |
| `idx_batch_students_status` | `status` | |
| `idx_batch_students_units` | `remaining_units` | Unit balance queries |
| `idx_batch_students_payment` | `payment_status` | |
| `idx_batch_teachers_batch` | `batch_id` | |
| `idx_batch_teachers_teacher` | `teacher_id` | |

### Live Classes

| Index | Columns | Notes |
|-------|---------|-------|
| `idx_live_classes_batch` | `batch_id` | |
| `idx_live_classes_scheduled` | `scheduled_at` | Upcoming class queries |
| `idx_live_classes_batch_scheduled` | `batch_id`, `scheduled_at` | Composite for schedule views |

### Assignments

| Index | Columns |
|-------|---------|
| `idx_assignments_batch` | `batch_id` |

### Demo Requests

| Index | Columns |
|-------|---------|
| `idx_demo_requests_status` | `status` |
| `idx_demo_requests_email` | `email` |
| `idx_demo_requests_scheduled` | `scheduled_at` |
| `idx_demo_requests_teacher` | `teacher_id` |
| `idx_demo_requests_created_at` | `created_at` |

### Recordings

| Index | Columns | Notes |
|-------|---------|-------|
| `idx_recordings_created_at` | `created_at` | Expiry cleanup cron |
| `idx_recordings_access_expires` | `access_expires_at` | Access control checks |

### Unit Consumption

| Index | Columns |
|-------|---------|
| `idx_unit_consumption_class` | `live_class_id` |
| `idx_class_unit_consumption` | `batch_student_id` |

### Notifications & Payments

| Index | Columns | Notes |
|-------|---------|-------|
| `idx_notifications_user` | `user_id` | |
| `idx_notifications_read` | `is_read` | Unread count queries |
| `idx_payments_user` | `user_id` | |
| `idx_payments_batch` | `batch_id` | |
| `idx_payments_partial` | `status` | Partial index on `status = 'partial'` |

### Other

| Index | Columns |
|-------|---------|
| `idx_batch_invitations` | `batch_id`, `status` |
| `idx_enrollments_user` | `user_id` |
| `idx_enrollments_course` | `course_id` |

---

## 8. Key Constraints

These unique constraints enforce business rules at the database level and are critical for correctness:

| Constraint | Table | Columns | Purpose |
|------------|-------|---------|---------|
| Idempotent unit deduction | `class_unit_consumption` | `(batch_student_id, live_class_id)` | Prevents double-charging a student for the same class |
| One enrollment per student per batch | `batch_students` | `(batch_id, student_id)` | |
| One teacher assignment per batch | `batch_teachers` | `(batch_id, teacher_id)` | |
| One participation record per class | `class_participants` | `(class_id, user_id)` | |
| One submission per student per assignment | `assignment_submissions` | `(assignment_id, student_id)` | |
| One enrollment per user per course | `enrollments` | `(user_id, course_id)` | |
| Unique level per language | `course_levels` | `(language_id, level)` | |
| Unique teacher qualification | `teacher_languages` | `(teacher_id, language_id, level_id)` | |
| One H5P result per user per content | `h5p_content_results` | `(content_id, user_id)` | |
| One access record per material per user per batch | `study_material_access` | `(material_id, user_id, batch_id)` | |
| Unique batch name within a course | `batches` | `(course_id, name)` | |
| Unique session token | `user_sessions` | `token_hash` | Prevents token collision |
| Unique user email | `users` | `email` | |
| Unique payment transaction | `payments` | `transaction_id` | Prevents duplicate payment processing |

---

## 9. Data Retention & Cleanup Jobs

Automated cleanup is handled by cron jobs registered in `backend/src/server.js`. All deletions are **hard deletes** (rows are permanently removed) unless noted otherwise.

| Job | Schedule | What it deletes | Condition |
|-----|----------|-----------------|-----------|
| Demo user cleanup | Every hour | `users` rows where `is_demo = true` | `demo_expires_at` has passed |
| Demo batch cleanup | Every 6 hours | `batches` rows where `is_demo_batch = true` | 30+ days past `end_date`, OR batch is empty with no active demo users |
| Demo request cleanup | Daily at 2:00 AM | `demo_requests` rows | Older than 30 days |
| Recording cleanup | Every 6 hours | `class_recordings` row + VPS file | `created_at < NOW() - 48h` (configurable via `recording_expiry_days`) |
| Batch chat pruning | Every hour | JSON chat files at `/backend/chat_data/batch_{id}.json` | Messages older than 48 hours |
| Class history pruning | Daily at 4:00 AM | `live_classes` rows in `completed`/`cancelled` status | Batches with more than 20 such classes; keeps the most recent 20 |
| Recording limit pruning | Weekly, Sunday at 2:00 AM | `class_recordings` rows | Batches with more than 20 recordings; keeps the most recent 20 |

> **Note:** The `recording_expiry_days` system setting controls the recording retention window. The current live value is `3` days, but the cleanup job uses a 48-hour threshold — verify the active cron logic in `server.js` if these diverge.

---

## 10. Chat Storage Architecture

Batch chat uses a **dual-storage** approach for performance and resilience:

### Primary: JSON Files

- **Location:** `/backend/chat_data/batch_{id}.json` on the VPS
- **Purpose:** Real-time read/write. The backend reads and writes these files directly for low-latency chat delivery via WebSocket.
- **Retention:** Messages older than 48 hours are pruned hourly by the cron job.

### Secondary: Database Table

- **Table:** `batch_chat_messages`
- **Purpose:** Persistent reference copy. Written alongside the JSON file but not used as the primary read source.
- **Use case:** Audit trail, admin queries, potential future migration to DB-only storage.

### Class Chat

Class chat (`class_chat_messages`) uses **database only** — no JSON file backing. Class sessions are time-bounded, so the volume is lower and DB storage is sufficient.

### Architecture Diagram

```
Batch Chat Write
      │
      ├──► /chat_data/batch_{id}.json  (primary, real-time)
      │
      └──► batch_chat_messages table   (secondary, persistent)

Class Chat Write
      │
      └──► class_chat_messages table   (only storage)
```

---

*This document was generated from live schema and system data. For the authoritative schema definition, see `backend/src/config/master-schema.sql` and the migration files in `backend/src/migrations/`.*
