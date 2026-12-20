-- =====================================================================
-- Teacher Workspace - FULL DATABASE SCHEMA (tự sinh, KHÔNG sửa tay)
-- Sinh bởi: npm run db:export-sql   |   Migrations: 001_init.sql, 002_admin_email.sql, 003_core01_core03_foundation.sql, 004_core02_f01_foundation.sql, 005_core01_relationships.sql, 006_f02_gradebook.sql, 007_f03_assignments.sql, 008_f04_notifications.sql, 009_f05_ai_grading.sql, 010_f06_calendar.sql, 011_f07_analytics.sql, 012_f08_assistant.sql, 013_core04_subscriptions.sql, 014_core02_workflows.sql, 015_f02_policy_lifecycle.sql, 016_f07_report_alert_rules.sql, 017_core04_f05_quota_trigger.sql, 018_admin_email_compatibility.sql, 019_enable_pgcrypto.sql, 020_f09_web_assistant.sql, 021_f10_chat.sql, 022_fix_ai_routing_chat_rooms.sql, 023_seed_user_guide_kb.sql, 024_fix_user_guide_versions.sql, 025_question_cognitive_levels.sql, 026_user_guide_rag_references.sql, 027_knowledge_library.sql, 028_ai_routing_matrix.sql, 029_v2_learning_flow.sql, 030_exam_answer_key.sql, 031_subject_catalog.sql, 032_subject_with_grade.sql, 033_notification_channel_policies.sql, 034_exam_share_code.sql, 035_exam_bookmarks.sql, 036_ai_routing_fallback.sql, 037_self_grading.sql, 038_friends_community.sql, 039_ui_screen_visibility.sql, 040_exam_library_ai_origin_illustrations.sql, 041_exam_score_comment_box.sql, 042_chat_community_rooms_and_hourly_limit.sql, 043_registration_terms_and_guide_refresh.sql, 044_class_qr_join_and_optional_phone.sql, 045_assignment_score_analytics.sql, 046_self_study.sql, 047_user_login_count.sql, 048_admin_email_broadcasts.sql, 049_exam_business_origins.sql, 050_exam_oral_assessment_type.sql, 051_public_assignment_submissions.sql, 052_user_last_seen.sql, 053_user_avatar.sql, 054_exam_participation_stats.sql, 055_exam_generation_errors.sql, 056_exam_source_url.sql, 057_chat_media_mentions.sql, 058_welcome_pro_gift.sql
--
-- Cách dùng trên server (PostgreSQL 13+):
--   1) sudo -u postgres psql -p <cổng-postgres> -f create_database.sql
--   2) psql -h 127.0.0.1 -p <cổng-postgres> -U teacher_app -d teacher_workspace -f schema.sql   (PHẢI chạy bằng teacher_app để app là chủ các bảng)
--
-- Tài khoản quản trị hệ thống mặc định:
--   Email: admin@lophoctructuyen.com.vn   Mật khẩu: Admin@123   (bắt buộc đổi khi đăng nhập lần đầu)
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());

-- ---------------------------------------------------------------------
-- Migration: 001_init.sql
-- ---------------------------------------------------------------------
-- Teacher Workspace - schema khởi tạo (PostgreSQL 13+)
-- Nguyên tắc: mọi dữ liệu nghiệp vụ thuộc đúng MỘT workspace (cá nhân hoặc tổ chức).

-- ========== Tài khoản ==========
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name     text NOT NULL,
  account_type  text NOT NULL DEFAULT 'teacher' CHECK (account_type IN ('teacher','student','parent')),
  locale        text NOT NULL DEFAULT 'vi',
  phone         text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ========== Không gian làm việc ==========
CREATE TABLE workspaces (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type          text NOT NULL CHECK (type IN ('personal','organization')),
  name          text NOT NULL,
  org_kind      text CHECK (org_kind IN ('school','center')),
  owner_user_id uuid NOT NULL REFERENCES users(id),
  settings      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX workspaces_one_personal ON workspaces(owner_user_id) WHERE type = 'personal';

-- ========== Phân quyền (RBAC + phạm vi dữ liệu) ==========
CREATE TABLE permissions (
  key         text PRIMARY KEY,
  description text NOT NULL DEFAULT ''
);

CREATE TABLE roles (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE, -- NULL = vai trò hệ thống
  key          text NOT NULL,
  name         text NOT NULL,
  is_system    boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX roles_system_key ON roles(key) WHERE workspace_id IS NULL;
CREATE UNIQUE INDEX roles_ws_key ON roles(workspace_id, key) WHERE workspace_id IS NOT NULL;

CREATE TABLE role_permissions (
  role_id        uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE workspace_members (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       uuid REFERENCES users(id) ON DELETE CASCADE,
  role_id       uuid NOT NULL REFERENCES roles(id),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','disabled')),
  invited_email text,
  invite_token  text UNIQUE,
  invited_by    uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  joined_at     timestamptz
);
CREATE UNIQUE INDEX wm_ws_user ON workspace_members(workspace_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX wm_user ON workspace_members(user_id);
CREATE INDEX wm_invited_email ON workspace_members(lower(invited_email)) WHERE status = 'invited';

-- ========== File ==========
CREATE TABLE file_assets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  uploaded_by   uuid REFERENCES users(id),
  storage_path  text NOT NULL,
  original_name text,
  mime_type     text,
  size_bytes    integer,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ========== Lớp học & học sinh ==========
CREATE TABLE classes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name         text NOT NULL,
  subject      text,
  grade_level  text,
  school_year  text,
  description  text,
  color        text,
  join_code    text NOT NULL UNIQUE,
  archived     boolean NOT NULL DEFAULT false,
  created_by   uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX classes_ws ON classes(workspace_id);

CREATE TABLE class_teachers (
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role     text NOT NULL DEFAULT 'main' CHECK (role IN ('main','assistant')),
  PRIMARY KEY (class_id, user_id)
);

-- Học sinh KHÁC tài khoản đăng nhập: user_id có thể NULL (HS nhỏ tuổi chưa có tài khoản)
CREATE TABLE students (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id        uuid REFERENCES users(id) ON DELETE SET NULL,
  student_code   text NOT NULL,
  full_name      text NOT NULL,
  dob            date,
  gender         text CHECK (gender IN ('male','female','other')),
  guardian_name  text,
  guardian_phone text,
  guardian_email text,
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, student_code)
);
CREATE INDEX students_user ON students(user_id);

CREATE TABLE class_enrollments (
  class_id    uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id  uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','left')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (class_id, student_id)
);
CREATE INDEX enroll_student ON class_enrollments(student_id);

CREATE TABLE attendance_records (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id    uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id  uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  date        date NOT NULL,
  status      text NOT NULL CHECK (status IN ('present','absent','late','excused')),
  note        text,
  recorded_by uuid REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (class_id, student_id, date)
);

-- ========== Học liệu ==========
CREATE TABLE materials (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  class_id     uuid REFERENCES classes(id) ON DELETE SET NULL,
  title        text NOT NULL,
  type         text NOT NULL CHECK (type IN ('note','link','file','lesson_plan')),
  content      text,
  url          text,
  file_id      uuid REFERENCES file_assets(id) ON DELETE SET NULL,
  source_id    uuid,
  created_by   uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX materials_ws ON materials(workspace_id);

-- ========== Ngân hàng câu hỏi (có phiên bản) ==========
CREATE TABLE questions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id       uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  type               text NOT NULL CHECK (type IN ('single_choice','multiple_choice','true_false','short_answer','essay')),
  subject            text,
  grade_level        text,
  topic              text,
  difficulty         text NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard')),
  tags               text[] NOT NULL DEFAULT '{}',
  current_version    integer NOT NULL DEFAULT 1,
  archived           boolean NOT NULL DEFAULT false,
  source_question_id uuid,
  created_by         uuid REFERENCES users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX questions_ws ON questions(workspace_id);

CREATE TABLE question_versions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id    uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  version        integer NOT NULL,
  content        text NOT NULL,
  options        jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{id:'A', text:'...'}]
  correct_answer jsonb,                                -- 'A' | ['A','C'] | true | ['đáp án 1', ...]
  explanation    text,
  rubric         text,                                 -- hướng dẫn chấm cho tự luận
  default_points numeric(6,2) NOT NULL DEFAULT 1,
  created_by     uuid REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (question_id, version)
);

-- ========== Đề thi / bài tập ==========
CREATE TABLE exams (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title             text NOT NULL,
  subject           text,
  grade_level       text,
  kind              text NOT NULL DEFAULT 'exercise' CHECK (kind IN ('exercise','test')),
  description       text,
  duration_minutes  integer,
  shuffle_questions boolean NOT NULL DEFAULT false,
  status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_review','published','archived')),
  reviewed_by       uuid REFERENCES users(id),
  reviewed_at       timestamptz,
  source_exam_id    uuid,
  created_by        uuid REFERENCES users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX exams_ws ON exams(workspace_id);

-- Đề trỏ tới PHIÊN BẢN câu hỏi => sửa câu hỏi không làm sai lệch bài đã nộp
CREATE TABLE exam_questions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id             uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  question_version_id uuid NOT NULL REFERENCES question_versions(id),
  position            integer NOT NULL,
  points              numeric(6,2) NOT NULL DEFAULT 1
);
CREATE INDEX exam_questions_exam ON exam_questions(exam_id);

-- ========== Giao bài & nộp bài ==========
CREATE TABLE assignments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  exam_id      uuid NOT NULL REFERENCES exams(id),
  class_id     uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  title        text NOT NULL,
  instructions text,
  mode         text NOT NULL DEFAULT 'online' CHECK (mode IN ('online','paper')),
  start_at     timestamptz,
  due_at       timestamptz,
  allow_late   boolean NOT NULL DEFAULT true,
  show_result  text NOT NULL DEFAULT 'after_grading' CHECK (show_result IN ('immediately','after_grading')),
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed')),
  created_by   uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assignments_class ON assignments(class_id);
CREATE INDEX assignments_ws ON assignments(workspace_id);

CREATE TABLE submissions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id   uuid NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id      uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status          text NOT NULL DEFAULT 'in_progress'
                  CHECK (status IN ('in_progress','submitted','ai_processing','ai_suggested','graded')),
  answers         jsonb NOT NULL DEFAULT '{}'::jsonb,   -- { exam_question_id: answer }
  attachments     jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{file_id, url, name}]
  started_at      timestamptz NOT NULL DEFAULT now(),
  submitted_at    timestamptz,
  is_late         boolean NOT NULL DEFAULT false,
  graded_at       timestamptz,
  graded_by       uuid REFERENCES users(id),
  auto_score      numeric(6,2),
  final_score     numeric(6,2),
  max_score       numeric(6,2),
  teacher_comment text,
  ai_error        text,
  UNIQUE (assignment_id, student_id)
);
CREATE INDEX submissions_status ON submissions(assignment_id, status);

-- Lịch sử chấm: tách điểm tự động / AI đề xuất / giáo viên duyệt
CREATE TABLE grading_results (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id    uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  exam_question_id uuid NOT NULL REFERENCES exam_questions(id) ON DELETE CASCADE,
  source           text NOT NULL CHECK (source IN ('auto','ai','teacher')),
  score            numeric(6,2),
  max_score        numeric(6,2),
  feedback         text,
  details          jsonb,
  created_by       uuid REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX grading_results_sub ON grading_results(submission_id, exam_question_id, created_at DESC);

-- ========== Sổ điểm ==========
CREATE TABLE grade_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id      uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  name          text NOT NULL,
  category      text NOT NULL DEFAULT 'other'
                CHECK (category IN ('oral','quiz','test','midterm','final','assignment','other')),
  weight        numeric(4,2) NOT NULL DEFAULT 1,
  max_score     numeric(6,2) NOT NULL DEFAULT 10,
  assignment_id uuid REFERENCES assignments(id) ON DELETE SET NULL,
  term          text,
  locked        boolean NOT NULL DEFAULT false,
  locked_by     uuid REFERENCES users(id),
  locked_at     timestamptz,
  position      integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX grade_items_class ON grade_items(class_id);

CREATE TABLE grades (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grade_item_id uuid NOT NULL REFERENCES grade_items(id) ON DELETE CASCADE,
  student_id    uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  score         numeric(6,2),
  source        text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','assignment')),
  updated_by    uuid REFERENCES users(id),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (grade_item_id, student_id)
);

CREATE TABLE grade_history (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grade_id   uuid NOT NULL REFERENCES grades(id) ON DELETE CASCADE,
  old_score  numeric(6,2),
  new_score  numeric(6,2),
  reason     text,
  changed_by uuid REFERENCES users(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);

-- ========== Hệ thống ==========
CREATE TABLE notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  type         text NOT NULL,
  title        text NOT NULL,
  body         text,
  link         text,
  read_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user ON notifications(user_id, created_at DESC);

CREATE TABLE audit_logs (
  id           bigserial PRIMARY KEY,
  workspace_id uuid,
  user_id      uuid,
  action       text NOT NULL,
  entity       text,
  entity_id    uuid,
  data         jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_ws ON audit_logs(workspace_id, created_at DESC);
INSERT INTO schema_migrations(name) VALUES ('001_init.sql');

-- ---------------------------------------------------------------------
-- Migration: 002_admin_email.sql
-- ---------------------------------------------------------------------
-- Quản trị hệ thống, trạng thái tài khoản, xác nhận qua email

ALTER TABLE users
  ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','disabled')),
  ADD COLUMN is_system_admin boolean NOT NULL DEFAULT false,
  ADD COLUMN email_verified_at timestamptz,
  ADD COLUMN must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN password_changed_at timestamptz,
  ADD COLUMN last_login_at timestamptz,
  ADD COLUMN created_by uuid REFERENCES users(id) ON DELETE SET NULL;

-- Tài khoản đã tồn tại trước migration này coi như đã xác minh
UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL;

-- Token gửi qua email (chỉ lưu HASH của token)
CREATE TABLE email_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    text NOT NULL CHECK (purpose IN ('verify_email','reset_password','set_password','change_password')),
  token_hash text NOT NULL UNIQUE,
  payload    jsonb,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_tokens_user ON email_tokens(user_id, purpose);

-- Nhật ký gửi email (để quản trị kiểm tra mail server)
CREATE TABLE email_logs (
  id         bigserial PRIMARY KEY,
  to_email   text NOT NULL,
  subject    text NOT NULL,
  template   text,
  category   text,
  correlation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  provider_message_id text,
  status     text NOT NULL CHECK (status IN ('sent','failed','logged','disabled','dry_run')),
  error      text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_logs_created ON email_logs(created_at DESC);

-- Tài khoản quản trị hệ thống mặc định
--   Email:    admin@lophoctructuyen.com.vn
--   Mật khẩu: Admin@123   (bắt buộc đổi ở lần đăng nhập đầu tiên)
-- Hãy đổi email thật của bạn trong màn hình Quản trị > Người dùng sau khi đăng nhập.
INSERT INTO users (email, password_hash, full_name, account_type, locale, status, is_system_admin, email_verified_at, must_change_password)
VALUES ('admin@lophoctructuyen.com.vn', '$2a$10$Qr3W0BFaT/Wj07ZU1AP3EO6bPEK4C.IErPOnp.w75aAQoAlcQqhDC', 'Quản trị hệ thống',
        'teacher', 'vi', 'active', true, now(), true)
ON CONFLICT (email) DO NOTHING;
INSERT INTO schema_migrations(name) VALUES ('002_admin_email.sql');

-- ---------------------------------------------------------------------
-- Migration: 003_core01_core03_foundation.sql
-- ---------------------------------------------------------------------
-- P1: CORE01 identity foundation + CORE03 versioned configuration.
-- Additive migration: `users` remains the account compatibility table while
-- every account is linked 1:1 to a durable Person.

CREATE TABLE persons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name varchar(200) NOT NULL,
  birth_date date,
  status varchar(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active','merged','archived')),
  origin_workspace_id uuid REFERENCES workspaces(id) ON DELETE RESTRICT,
  merged_into_id uuid REFERENCES persons(id) ON DELETE RESTRICT,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (merged_into_id IS NULL OR merged_into_id <> id)
);
CREATE INDEX persons_origin_status ON persons(origin_workspace_id, status);

CREATE TABLE person_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  kind varchar(10) NOT NULL CHECK (kind IN ('email','phone')),
  normalized_value text NOT NULL,
  display_value text NOT NULL,
  verified_at timestamptz,
  revoked_at timestamptz,
  source varchar(20) NOT NULL DEFAULT 'account' CHECK (source IN ('account','import','manual','invitation')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX person_contacts_lookup ON person_contacts(kind, normalized_value) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX person_contacts_account_active ON person_contacts(person_id, kind)
  WHERE source = 'account' AND revoked_at IS NULL;

ALTER TABLE users
  ADD COLUMN person_id uuid REFERENCES persons(id) ON DELETE RESTRICT,
  ADD COLUMN phone_verified_at timestamptz,
  ADD COLUMN auth_version bigint NOT NULL DEFAULT 1,
  ADD COLUMN row_version bigint NOT NULL DEFAULT 1;

INSERT INTO persons(id, full_name, status, created_at, updated_at)
SELECT id, full_name, CASE WHEN status = 'disabled' THEN 'archived' ELSE 'active' END, created_at, created_at
FROM users
ON CONFLICT (id) DO NOTHING;
UPDATE users SET person_id = id WHERE person_id IS NULL;
ALTER TABLE users ALTER COLUMN person_id SET NOT NULL;
CREATE UNIQUE INDEX users_person_unique ON users(person_id);

INSERT INTO person_contacts(person_id, kind, normalized_value, display_value, verified_at, source)
SELECT person_id, 'email', lower(trim(email)), email, email_verified_at, 'account' FROM users
ON CONFLICT DO NOTHING;
INSERT INTO person_contacts(person_id, kind, normalized_value, display_value, verified_at, source)
SELECT person_id, 'phone', regexp_replace(phone, '[^0-9+]', '', 'g'), phone, phone_verified_at, 'account'
FROM users WHERE phone IS NOT NULL AND trim(phone) <> ''
ON CONFLICT DO NOTHING;

CREATE UNIQUE INDEX users_login_phone_unique ON users(phone) WHERE phone IS NOT NULL;

CREATE TABLE auth_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  purpose varchar(24) NOT NULL CHECK (purpose IN ('verify_email','verify_phone','admin_mfa','contact_change')),
  channel varchar(24) NOT NULL CHECK (channel IN ('email','phone')),
  destination_hash text NOT NULL,
  secret_hash text NOT NULL,
  payload jsonb,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX auth_challenges_rate ON auth_challenges(destination_hash, purpose, created_at DESC);

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  family_id uuid NOT NULL,
  refresh_hash text NOT NULL UNIQUE,
  user_agent text,
  ip_hash text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX auth_sessions_account ON auth_sessions(account_id, created_at DESC);

CREATE TABLE user_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_code varchar(40) NOT NULL,
  scope_type varchar(24) NOT NULL CHECK (scope_type IN ('system','workspace','school','class','student')),
  scope_id uuid,
  granted_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope_type = 'system' AND scope_id IS NULL) OR (scope_type <> 'system' AND scope_id IS NOT NULL)),
  CHECK (valid_until IS NULL OR valid_until > valid_from)
);
CREATE INDEX role_assignments_lookup ON user_role_assignments(user_id, scope_type, scope_id);
CREATE UNIQUE INDEX role_assignments_active_system ON user_role_assignments(user_id, role_code)
  WHERE scope_type = 'system' AND revoked_at IS NULL;
CREATE UNIQUE INDEX role_assignments_active_scope ON user_role_assignments(user_id, role_code, scope_type, scope_id)
  WHERE scope_type <> 'system' AND revoked_at IS NULL;

INSERT INTO user_role_assignments(user_id, role_code, scope_type, granted_by)
SELECT id, 'system_admin', 'system', id FROM users WHERE is_system_admin
ON CONFLICT DO NOTHING;

CREATE TABLE system_config_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_key text NOT NULL,
  version integer NOT NULL,
  value jsonb NOT NULL,
  status varchar(20) NOT NULL CHECK (status IN ('draft','validated','active','superseded')),
  created_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  activated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  activated_at timestamptz,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(config_key, version)
);
CREATE UNIQUE INDEX system_config_one_active ON system_config_versions(config_key) WHERE status = 'active';

INSERT INTO system_config_versions(config_key, version, value, status, reason, activated_at)
VALUES ('auth.verification', 1, '{"mode":"EMAIL_ONLY"}'::jsonb, 'active', 'P1 default policy', now());

ALTER TABLE audit_logs
  ADD COLUMN outcome varchar(20) NOT NULL DEFAULT 'success',
  ADD COLUMN correlation_id uuid,
  ADD COLUMN ip_hash text;
CREATE INDEX audit_actor_created ON audit_logs(user_id, created_at DESC);
INSERT INTO schema_migrations(name) VALUES ('003_core01_core03_foundation.sql');

-- ---------------------------------------------------------------------
-- Migration: 004_core02_f01_foundation.sql
-- ---------------------------------------------------------------------
-- Phase 02 working migration. The project is greenfield; this file will be
-- folded into the clean baseline before the first deployment migration run.

CREATE TABLE schools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(250) NOT NULL,
  name_norm varchar(250) NOT NULL,
  phone varchar(32) NOT NULL,
  phone_norm varchar(32) NOT NULL,
  address text NOT NULL,
  website text,
  official_code varchar(80),
  status varchar(32) NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (status IN ('UNVERIFIED','PENDING_VERIFICATION','VERIFIED','REJECTED','SUSPENDED','MERGED')),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  verified_at timestamptz,
  merged_into_id uuid REFERENCES schools(id) ON DELETE RESTRICT,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(name_norm, phone_norm),
  CHECK (merged_into_id IS NULL OR merged_into_id <> id)
);
CREATE INDEX schools_search ON schools(status, name_norm);
CREATE INDEX schools_phone ON schools(phone_norm);

CREATE TABLE school_education_levels (
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,
  level_code varchar(24) NOT NULL CHECK (level_code IN
    ('PRESCHOOL','PRIMARY','LOWER_SECONDARY','UPPER_SECONDARY','VOCATIONAL','HIGHER_EDUCATION','OTHER')),
  PRIMARY KEY(school_id, level_code)
);

CREATE TABLE school_verification_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  claimed_position varchar(24) NOT NULL CHECK (claimed_position IN ('PRINCIPAL','VICE_PRINCIPAL')),
  status varchar(24) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','SUBMITTED','IN_REVIEW','NEEDS_INFO','APPROVED','REJECTED','CANCELLED')),
  submitted_at timestamptz,
  reviewer_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  decided_at timestamptz,
  reason text,
  evidence_version integer NOT NULL DEFAULT 0,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX school_verification_one_open ON school_verification_requests(school_id)
  WHERE status IN ('DRAFT','SUBMITTED','IN_REVIEW','NEEDS_INFO');
CREATE INDEX school_verification_queue ON school_verification_requests(status, created_at);

CREATE TABLE school_verification_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES school_verification_requests(id) ON DELETE RESTRICT,
  file_id uuid NOT NULL REFERENCES file_assets(id) ON DELETE RESTRICT,
  kind varchar(32) NOT NULL,
  version integer NOT NULL,
  uploaded_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(request_id, file_id)
);

CREATE TABLE school_staff_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,
  person_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  position varchar(32) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'INVITED' CHECK (status IN ('INVITED','ACTIVE','REVOKED','DECLINED','EXPIRED')),
  started_at timestamptz,
  ended_at timestamptz,
  granted_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX school_membership_active ON school_staff_memberships(school_id, person_id)
  WHERE status IN ('INVITED','ACTIVE');

CREATE TABLE academic_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid REFERENCES schools(id) ON DELETE RESTRICT,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE RESTRICT,
  code varchar(20) NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((school_id IS NULL) <> (workspace_id IS NULL)),
  CHECK (start_date < end_date)
);
CREATE UNIQUE INDEX academic_year_school_code ON academic_years(school_id, code) WHERE school_id IS NOT NULL;
CREATE UNIQUE INDEX academic_year_workspace_code ON academic_years(workspace_id, code) WHERE workspace_id IS NOT NULL;

CREATE TABLE academic_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year_id uuid NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  code varchar(20) NOT NULL,
  name varchar(100) NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(academic_year_id, code),
  CHECK (start_date <= end_date)
);

ALTER TABLE classes
  ADD COLUMN school_id uuid REFERENCES schools(id) ON DELETE RESTRICT,
  ADD COLUMN school_name_snapshot text,
  ADD COLUMN school_link_status varchar(20) NOT NULL DEFAULT 'INDEPENDENT'
    CHECK (school_link_status IN ('INDEPENDENT','UNLINKED','PENDING','LINKED')),
  ADD COLUMN academic_year_id uuid REFERENCES academic_years(id) ON DELETE RESTRICT,
  ADD COLUMN class_code_norm text,
  ADD COLUMN status varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ARCHIVED','MERGED')),
  ADD COLUMN merged_into_id uuid REFERENCES classes(id) ON DELETE RESTRICT,
  ADD COLUMN row_version bigint NOT NULL DEFAULT 1,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
UPDATE classes SET class_code_norm = upper(trim(name)), status = CASE WHEN archived THEN 'ARCHIVED' ELSE 'ACTIVE' END;
ALTER TABLE classes ALTER COLUMN class_code_norm SET NOT NULL;
CREATE UNIQUE INDEX classes_school_year_code ON classes(school_id, academic_year_id, class_code_norm)
  WHERE school_id IS NOT NULL AND status <> 'MERGED';
CREATE UNIQUE INDEX classes_workspace_year_code ON classes(workspace_id, academic_year_id, class_code_norm)
  WHERE school_id IS NULL AND academic_year_id IS NOT NULL AND status <> 'MERGED';

CREATE TABLE subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO subjects(code,name) VALUES
  ('MATH','Toán'),('LITERATURE','Ngữ văn'),('ENGLISH','Tiếng Anh'),('SCIENCE','Khoa học'),('OTHER','Khác');

CREATE TABLE subject_classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  physical_class_id uuid NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  group_code text NOT NULL DEFAULT 'MAIN',
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ARCHIVED')),
  created_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(physical_class_id, subject_id, group_code)
);

ALTER TABLE students ADD COLUMN person_id uuid REFERENCES persons(id) ON DELETE RESTRICT;
INSERT INTO persons(id, full_name, birth_date, origin_workspace_id, created_at, updated_at)
SELECT s.id, s.full_name, s.dob, s.workspace_id, s.created_at, s.created_at FROM students s
ON CONFLICT (id) DO NOTHING;
UPDATE students SET person_id = id WHERE person_id IS NULL;
ALTER TABLE students ALTER COLUMN person_id SET NOT NULL;
CREATE UNIQUE INDEX students_person_workspace ON students(workspace_id, person_id);

ALTER TABLE class_enrollments
  ADD COLUMN id uuid DEFAULT gen_random_uuid(),
  ADD COLUMN started_on date NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN ended_on date,
  ADD COLUMN row_version bigint NOT NULL DEFAULT 1,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE class_enrollments DROP CONSTRAINT class_enrollments_pkey;
ALTER TABLE class_enrollments ADD PRIMARY KEY(id);
ALTER TABLE class_enrollments DROP CONSTRAINT class_enrollments_status_check;
ALTER TABLE class_enrollments ADD CONSTRAINT class_enrollments_status_check
  CHECK (status IN ('active','left','transferred','completed'));
ALTER TABLE class_enrollments ADD CONSTRAINT class_enrollments_dates_check CHECK (ended_on IS NULL OR ended_on >= started_on);
CREATE UNIQUE INDEX class_enrollment_active ON class_enrollments(class_id, student_id) WHERE status = 'active';

CREATE TABLE class_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  physical_class_id uuid NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'PREVIEW' CHECK(status IN ('PREVIEW','COMMITTED','FAILED','EXPIRED')),
  preview_hash text NOT NULL,
  base_version bigint NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz,
  UNIQUE(created_by,idempotency_key)
);
CREATE TABLE class_import_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES class_import_batches(id) ON DELETE RESTRICT,
  row_no integer NOT NULL,
  normalized_data jsonb NOT NULL,
  resolution text NOT NULL CHECK(resolution IN ('NEW','MATCH','CONFLICT','INVALID')),
  matched_person_id uuid REFERENCES persons(id) ON DELETE RESTRICT,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE(batch_id,row_no)
);

CREATE TABLE class_join_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  physical_class_id uuid NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
  subject_class_id uuid REFERENCES subject_classes(id) ON DELETE RESTRICT,
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  requested_role text NOT NULL CHECK(requested_role IN ('MAIN_TEACHER','SUBJECT_TEACHER','ASSISTANT')),
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED','CANCELLED','EXPIRED')),
  decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  reason text,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE UNIQUE INDEX class_join_pending ON class_join_requests(physical_class_id,requester_id,requested_role)
  WHERE status='PENDING';

CREATE TABLE subject_teacher_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_class_id uuid NOT NULL REFERENCES subject_classes(id) ON DELETE RESTRICT,
  teacher_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK(role IN ('SUBJECT_TEACHER','ASSISTANT')),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','REVOKED')),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX subject_teacher_active ON subject_teacher_assignments(subject_class_id,teacher_id,role)
  WHERE status='ACTIVE';

CREATE TABLE class_transfer_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_enrollment_id uuid NOT NULL REFERENCES class_enrollments(id) ON DELETE RESTRICT,
  target_class_id uuid NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
  effective_on date NOT NULL,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  reason text,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE UNIQUE INDEX class_transfer_pending ON class_transfer_requests(source_enrollment_id) WHERE status='PENDING';

CREATE TABLE class_clone_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_class_id uuid NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
  target_class_id uuid NOT NULL UNIQUE REFERENCES classes(id) ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  source_roster_version bigint NOT NULL,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(actor_user_id,idempotency_key)
);
CREATE TABLE class_clone_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES class_clone_batches(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK(action IN ('KEEP','ADD','EXCLUDE')),
  UNIQUE(batch_id,student_id)
);
INSERT INTO schema_migrations(name) VALUES ('004_core02_f01_foundation.sql');

-- ---------------------------------------------------------------------
-- Migration: 005_core01_relationships.sql
-- ---------------------------------------------------------------------
-- CORE-01 role profiles, verified relationships, account linking and Person merge.
-- Working migration; folded into the clean baseline before first deployment.

CREATE TABLE teacher_profiles (
  person_id uuid PRIMARY KEY REFERENCES persons(id) ON DELETE RESTRICT,
  professional_title text,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE guardian_profiles (
  person_id uuid PRIMARY KEY REFERENCES persons(id) ON DELETE RESTRICT,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE student_guardians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  guardian_id uuid NOT NULL REFERENCES guardian_profiles(person_id) ON DELETE RESTRICT,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  relationship varchar(30) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','REVOKED')),
  can_view_grades boolean NOT NULL DEFAULT true,
  can_submit boolean NOT NULL DEFAULT true,
  can_notify boolean NOT NULL DEFAULT true,
  approved_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  revoked_at timestamptz,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX student_guardian_open ON student_guardians(student_id,guardian_id,workspace_id)
  WHERE status IN ('PENDING','ACTIVE');
CREATE INDEX student_guardians_guardian ON student_guardians(guardian_id,status);
CREATE INDEX student_guardians_student ON student_guardians(student_id,status);

CREATE TABLE account_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_person_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  contact_hash text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  purpose varchar(24) NOT NULL CHECK (purpose IN ('ACCOUNT_LINK','GUARDIAN_LINK','WORKSPACE_MEMBER')),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);

CREATE TABLE account_link_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  target_person_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  invitation_id uuid REFERENCES account_invitations(id) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED','EXPIRED')),
  reason text,
  decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  decided_at timestamptz,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX account_link_pending ON account_link_requests(requester_id,target_person_id,workspace_id)
  WHERE status='PENDING';
CREATE INDEX account_link_queue ON account_link_requests(workspace_id,status,created_at);

CREATE TABLE guardian_link_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  relation_id uuid NOT NULL REFERENCES student_guardians(id) ON DELETE RESTRICT,
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED','EXPIRED')),
  decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  decided_at timestamptz,
  reason text,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX guardian_link_pending ON guardian_link_requests(relation_id,requester_id) WHERE status='PENDING';

CREATE TABLE person_merge_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  target_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','EXECUTED','FAILED')),
  conflict_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  reason text,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (source_id<>target_id)
);
CREATE UNIQUE INDEX person_merge_pending ON person_merge_requests(source_id,target_id) WHERE status='PENDING';

CREATE TABLE person_merge_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE REFERENCES person_merge_requests(id) ON DELETE RESTRICT,
  source_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  target_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  affected_refs jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO schema_migrations(name) VALUES ('005_core01_relationships.sql');

-- ---------------------------------------------------------------------
-- Migration: 006_f02_gradebook.sql
-- ---------------------------------------------------------------------
-- F02 versioned gradebook. Working migration; folded into greenfield baseline.
CREATE TABLE grading_policy_templates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,education_level text,definition jsonb NOT NULL,active boolean NOT NULL DEFAULT true);
CREATE TABLE grading_policies(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),subject_class_id uuid NOT NULL REFERENCES subject_classes(id) ON DELETE RESTRICT,term_id uuid NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,active_version_id uuid,row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(subject_class_id,term_id));
CREATE TABLE grading_policy_versions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),policy_id uuid NOT NULL REFERENCES grading_policies(id) ON DELETE RESTRICT,version integer NOT NULL,scale numeric(8,3) NOT NULL CHECK(scale>0),rounding_digits integer NOT NULL DEFAULT 2 CHECK(rounding_digits BETWEEN 0 AND 4),rules jsonb NOT NULL DEFAULT '{}'::jsonb,created_by uuid REFERENCES users(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(policy_id,version));
ALTER TABLE grading_policies ADD CONSTRAINT grading_policy_active_version_fk FOREIGN KEY(active_version_id) REFERENCES grading_policy_versions(id) ON DELETE RESTRICT;
CREATE TABLE assessment_types(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),policy_version_id uuid NOT NULL REFERENCES grading_policy_versions(id) ON DELETE RESTRICT,code text NOT NULL,label text NOT NULL,weight numeric(8,3) NOT NULL CHECK(weight>0),mode text NOT NULL CHECK(mode IN ('NUMERIC','QUALITATIVE','COMPLETION','MIXED')),required boolean NOT NULL DEFAULT false,UNIQUE(policy_version_id,code));
CREATE TABLE assessments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),subject_class_id uuid NOT NULL REFERENCES subject_classes(id) ON DELETE RESTRICT,term_id uuid NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,type_id uuid NOT NULL REFERENCES assessment_types(id) ON DELETE RESTRICT,title text NOT NULL,assessed_on date NOT NULL,max_score numeric(10,4),status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ACTIVE','LOCKED')),row_version bigint NOT NULL DEFAULT 1,created_by uuid REFERENCES users(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),CHECK(max_score IS NULL OR max_score>0));
CREATE INDEX assessments_scope ON assessments(subject_class_id,term_id);
CREATE TABLE student_grades(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE RESTRICT,enrollment_id uuid NOT NULL REFERENCES class_enrollments(id) ON DELETE RESTRICT,score numeric(10,4),state text NOT NULL DEFAULT 'EMPTY' CHECK(state IN ('EMPTY','SCORED','ABSENT','EXEMPT')),comment text,level text,row_version bigint NOT NULL DEFAULT 1,source text NOT NULL DEFAULT 'MANUAL' CHECK(source IN ('MANUAL','AI_REVIEWED','IMPORT')),updated_by uuid REFERENCES users(id) ON DELETE RESTRICT,updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(assessment_id,enrollment_id));
CREATE INDEX student_grades_enrollment ON student_grades(enrollment_id);
CREATE TABLE student_grade_revisions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),grade_id uuid NOT NULL REFERENCES student_grades(id) ON DELETE RESTRICT,revision integer NOT NULL,before_value jsonb NOT NULL,after_value jsonb NOT NULL,actor_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,reason text,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(grade_id,revision));
CREATE TABLE grade_publications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),subject_class_id uuid NOT NULL REFERENCES subject_classes(id) ON DELETE RESTRICT,term_id uuid NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,policy_version_id uuid NOT NULL REFERENCES grading_policy_versions(id) ON DELETE RESTRICT,published_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,published_at timestamptz NOT NULL DEFAULT now(),sequence integer NOT NULL,reason text,UNIQUE(subject_class_id,term_id,sequence));
CREATE TABLE grade_period_snapshots(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),publication_id uuid NOT NULL REFERENCES grade_publications(id) ON DELETE RESTRICT,enrollment_id uuid NOT NULL REFERENCES class_enrollments(id) ON DELETE RESTRICT,payload jsonb NOT NULL,average numeric(10,4),UNIQUE(publication_id,enrollment_id));
INSERT INTO schema_migrations(name) VALUES ('006_f02_gradebook.sql');

-- ---------------------------------------------------------------------
-- Migration: 007_f03_assignments.sql
-- ---------------------------------------------------------------------
-- F03 immutable assignment and submission revisions. Fold into greenfield baseline.
ALTER TABLE file_assets ADD COLUMN storage_key text,ADD COLUMN sha256 text,ADD COLUMN scan_status text NOT NULL DEFAULT 'READY' CHECK(scan_status IN('STAGING','SCANNING','READY','REJECTED')),ADD COLUMN private boolean NOT NULL DEFAULT true;
CREATE UNIQUE INDEX file_assets_storage_key ON file_assets(storage_key) WHERE storage_key IS NOT NULL;
ALTER TABLE assignments ALTER COLUMN exam_id DROP NOT NULL;
ALTER TABLE assignments ADD COLUMN subject_class_id uuid REFERENCES subject_classes(id) ON DELETE RESTRICT,ADD COLUMN term_id uuid REFERENCES academic_terms(id) ON DELETE RESTRICT,ADD COLUMN current_version_id uuid,ADD COLUMN late_policy text NOT NULL DEFAULT 'ALLOW_MARK_LATE' CHECK(late_policy IN('ALLOW_MARK_LATE','BLOCK')),ADD COLUMN row_version bigint NOT NULL DEFAULT 1,ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE assignments DROP CONSTRAINT assignments_status_check;
ALTER TABLE assignments ADD CONSTRAINT assignments_status_check CHECK(status IN('DRAFT','PUBLISHED','CLOSED','ARCHIVED'));
CREATE TABLE assignment_versions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),assignment_id uuid NOT NULL REFERENCES assignments(id) ON DELETE RESTRICT,version integer NOT NULL,content jsonb NOT NULL,created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,confirmed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(assignment_id,version));
ALTER TABLE assignments ADD CONSTRAINT assignment_current_version_fk FOREIGN KEY(current_version_id) REFERENCES assignment_versions(id) ON DELETE RESTRICT;
CREATE TABLE assignment_questions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),version_id uuid NOT NULL REFERENCES assignment_versions(id) ON DELETE RESTRICT,stable_key uuid NOT NULL,ordinal integer NOT NULL,content jsonb NOT NULL,max_points numeric(10,4),answer_key jsonb,rubric jsonb,UNIQUE(version_id,ordinal),UNIQUE(version_id,stable_key));
CREATE TABLE assignment_recipients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),assignment_id uuid NOT NULL REFERENCES assignments(id) ON DELETE RESTRICT,enrollment_id uuid NOT NULL REFERENCES class_enrollments(id) ON DELETE RESTRICT,assigned_version_id uuid NOT NULL REFERENCES assignment_versions(id) ON DELETE RESTRICT,due_override timestamptz,status text NOT NULL DEFAULT 'ASSIGNED' CHECK(status IN('ASSIGNED','SUBMITTED','GRADED','CANCELLED')),row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(assignment_id,enrollment_id));
CREATE TABLE assignment_attachments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),version_id uuid NOT NULL REFERENCES assignment_versions(id) ON DELETE RESTRICT,file_id uuid NOT NULL REFERENCES file_assets(id) ON DELETE RESTRICT,purpose text NOT NULL CHECK(purpose IN('SOURCE','QUESTION_IMAGE','REFERENCE')),UNIQUE(version_id,file_id,purpose));
ALTER TABLE submissions ADD COLUMN recipient_id uuid REFERENCES assignment_recipients(id) ON DELETE RESTRICT,ADD COLUMN current_revision integer NOT NULL DEFAULT 0,ADD COLUMN row_version bigint NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX submissions_recipient ON submissions(recipient_id) WHERE recipient_id IS NOT NULL;
CREATE TABLE submission_versions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE RESTRICT,assignment_version_id uuid NOT NULL REFERENCES assignment_versions(id) ON DELETE RESTRICT,revision integer NOT NULL,submitted_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,submitted_at timestamptz NOT NULL DEFAULT now(),is_late boolean NOT NULL,UNIQUE(submission_id,revision));
CREATE TABLE submission_attachments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),submission_version_id uuid NOT NULL REFERENCES submission_versions(id) ON DELETE RESTRICT,file_id uuid NOT NULL REFERENCES file_assets(id) ON DELETE RESTRICT,ordinal integer NOT NULL,UNIQUE(submission_version_id,ordinal));
CREATE TABLE submission_answers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),submission_version_id uuid NOT NULL REFERENCES submission_versions(id) ON DELETE RESTRICT,question_id uuid NOT NULL REFERENCES assignment_questions(id) ON DELETE RESTRICT,content jsonb NOT NULL,UNIQUE(submission_version_id,question_id));
CREATE TABLE ai_processing_jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),kind text NOT NULL CHECK(kind IN('ASSIGNMENT_OCR','SUBMISSION_OCR','AI_GRADING','ASSISTANT')),workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,entity_type text NOT NULL,entity_id uuid NOT NULL,status text NOT NULL DEFAULT 'QUEUED' CHECK(status IN('QUEUED','RUNNING','SUCCEEDED','FAILED','CANCELLED')),progress integer NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),input jsonb NOT NULL DEFAULT '{}'::jsonb,result jsonb,error_code text,attempts integer NOT NULL DEFAULT 0,created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());

CREATE FUNCTION create_submission_for_recipient() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid uuid;
BEGIN
  SELECT student_id INTO sid FROM class_enrollments WHERE id=NEW.enrollment_id;
  INSERT INTO submissions(assignment_id,student_id,recipient_id) VALUES(NEW.assignment_id,sid,NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER assignment_recipient_submission AFTER INSERT ON assignment_recipients FOR EACH ROW EXECUTE FUNCTION create_submission_for_recipient();

CREATE FUNCTION validate_submission_assignment_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM submissions s JOIN assignment_recipients r ON r.id=s.recipient_id WHERE s.id=NEW.submission_id AND r.assigned_version_id=NEW.assignment_version_id) THEN
    RAISE EXCEPTION 'assignment version does not match recipient snapshot' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER submission_version_snapshot BEFORE INSERT ON submission_versions FOR EACH ROW EXECUTE FUNCTION validate_submission_assignment_version();
INSERT INTO schema_migrations(name) VALUES ('007_f03_assignments.sql');

-- ---------------------------------------------------------------------
-- Migration: 008_f04_notifications.sql
-- ---------------------------------------------------------------------
-- F04 transactional notification outbox and deliveries. Fold into greenfield baseline.
ALTER TABLE notifications ADD COLUMN event_id uuid,ADD COLUMN category text NOT NULL DEFAULT 'LEARNING',ADD COLUMN campaign_id uuid;
CREATE UNIQUE INDEX notifications_event_recipient ON notifications(event_id,user_id) WHERE event_id IS NOT NULL;
CREATE TABLE notification_outbox(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL UNIQUE,event_type text NOT NULL,aggregate_id uuid NOT NULL,payload jsonb NOT NULL DEFAULT '{}'::jsonb,status text NOT NULL DEFAULT 'PENDING' CHECK(status IN('PENDING','PROCESSING','PROCESSED','FAILED')),available_at timestamptz NOT NULL DEFAULT now(),attempts integer NOT NULL DEFAULT 0,created_at timestamptz NOT NULL DEFAULT now(),processed_at timestamptz);
CREATE INDEX notification_outbox_claim ON notification_outbox(status,available_at);
CREATE TABLE notification_templates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text NOT NULL,version integer NOT NULL,channel text NOT NULL CHECK(channel IN('IN_APP','EMAIL','SMS','WEB_PUSH')),subject text,body text NOT NULL,active boolean NOT NULL DEFAULT true,UNIQUE(code,version,channel));
CREATE TABLE notification_campaigns(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,class_id uuid REFERENCES classes(id) ON DELETE RESTRICT,created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,title text NOT NULL,body text NOT NULL,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN('DRAFT','SCHEDULED','PROCESSING','SENT','CANCELLED')),scheduled_at timestamptz,audience_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,preview_hash text,row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE notifications ADD CONSTRAINT notifications_campaign_fk FOREIGN KEY(campaign_id) REFERENCES notification_campaigns(id) ON DELETE RESTRICT;
CREATE TABLE notification_deliveries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE RESTRICT,channel text NOT NULL CHECK(channel IN('IN_APP','EMAIL','SMS','WEB_PUSH')),status text NOT NULL DEFAULT 'QUEUED' CHECK(status IN('QUEUED','SENDING','ACCEPTED','DELIVERED','FAILED_RETRYABLE','FAILED_PERMANENT','CANCELLED','UNKNOWN')),next_attempt_at timestamptz,provider_message_id text,attempt_count integer NOT NULL DEFAULT 0,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(notification_id,channel));
CREATE INDEX notification_delivery_claim ON notification_deliveries(status,next_attempt_at);
CREATE TABLE notification_attempts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),delivery_id uuid NOT NULL REFERENCES notification_deliveries(id) ON DELETE RESTRICT,attempt_no integer NOT NULL,result text NOT NULL,error_code text,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(delivery_id,attempt_no));
CREATE TABLE notification_preferences(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,event_type text NOT NULL,channel text NOT NULL CHECK(channel IN('IN_APP','EMAIL','SMS','WEB_PUSH')),enabled boolean NOT NULL DEFAULT true,UNIQUE(account_id,event_type,channel));
CREATE TABLE notification_quiet_hours(account_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,timezone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',start_local time NOT NULL DEFAULT '21:00',end_local time NOT NULL DEFAULT '07:00',enabled boolean NOT NULL DEFAULT true,updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE notification_suppressions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),channel text NOT NULL,destination_hash text NOT NULL,reason text NOT NULL,active boolean NOT NULL DEFAULT true,UNIQUE(channel,destination_hash));
CREATE TABLE notification_provider_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),provider text NOT NULL,external_event_id text NOT NULL,delivery_id uuid REFERENCES notification_deliveries(id) ON DELETE RESTRICT,event_type text NOT NULL,received_at timestamptz NOT NULL DEFAULT now(),UNIQUE(provider,external_event_id));
CREATE TABLE web_push_subscriptions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,endpoint text NOT NULL UNIQUE,p256dh text NOT NULL,auth text NOT NULL,user_agent text,active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX web_push_subscriptions_account ON web_push_subscriptions(account_id) WHERE active;
INSERT INTO schema_migrations(name) VALUES ('008_f04_notifications.sql');

-- ---------------------------------------------------------------------
-- Migration: 009_f05_ai_grading.sql
-- ---------------------------------------------------------------------
-- F05 provider-neutral OCR/grading review workflow. Fold into greenfield baseline.
ALTER TABLE ai_processing_jobs ADD COLUMN account_id uuid REFERENCES users(id) ON DELETE RESTRICT,ADD COLUMN capability text,ADD COLUMN provider text,ADD COLUMN model text,ADD COLUMN policy_version text,ADD COLUMN idempotency_key text,ADD COLUMN lease_until timestamptz,ADD COLUMN cancellation_requested_at timestamptz;
CREATE UNIQUE INDEX ai_job_idempotency ON ai_processing_jobs(account_id,idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE TABLE grading_rubric_versions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),assignment_version_id uuid NOT NULL REFERENCES assignment_versions(id) ON DELETE RESTRICT,version integer NOT NULL,definition jsonb NOT NULL,status text NOT NULL DEFAULT 'LOCKED' CHECK(status IN('DRAFT','LOCKED')),created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(assignment_version_id,version));
CREATE TABLE ocr_results(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL UNIQUE REFERENCES ai_processing_jobs(id) ON DELETE RESTRICT,submission_version_id uuid NOT NULL REFERENCES submission_versions(id) ON DELETE RESTRICT,blocks jsonb NOT NULL,warnings jsonb NOT NULL DEFAULT '[]'::jsonb,schema_version integer NOT NULL DEFAULT 1,private_asset_id uuid REFERENCES file_assets(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ai_grading_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),submission_version_id uuid NOT NULL REFERENCES submission_versions(id) ON DELETE RESTRICT,rubric_version_id uuid NOT NULL REFERENCES grading_rubric_versions(id) ON DELETE RESTRICT,job_id uuid NOT NULL UNIQUE REFERENCES ai_processing_jobs(id) ON DELETE RESTRICT,ocr_result_id uuid REFERENCES ocr_results(id) ON DELETE RESTRICT,status text NOT NULL DEFAULT 'QUEUED' CHECK(status IN('QUEUED','PROCESSING','READY_FOR_REVIEW','APPROVED','STALE','FAILED','CANCELLED')),max_score numeric(10,4) NOT NULL,proposed_score numeric(10,4),row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ai_question_grades(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),run_id uuid NOT NULL REFERENCES ai_grading_runs(id) ON DELETE RESTRICT,question_id uuid NOT NULL REFERENCES assignment_questions(id) ON DELETE RESTRICT,criterion_scores jsonb NOT NULL DEFAULT '{}'::jsonb,evidence jsonb NOT NULL DEFAULT '{}'::jsonb,proposed_score numeric(10,4) NOT NULL,flags jsonb NOT NULL DEFAULT '[]'::jsonb,UNIQUE(run_id,question_id));
CREATE TABLE grading_reviews(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),run_id uuid NOT NULL REFERENCES ai_grading_runs(id) ON DELETE RESTRICT,reviewer_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,revision integer NOT NULL,approved_scores jsonb NOT NULL,reason text NOT NULL,state text NOT NULL CHECK(state IN('DRAFT','APPROVED','REJECTED')),created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(run_id,revision));
CREATE TABLE ai_grade_links(review_id uuid PRIMARY KEY REFERENCES grading_reviews(id) ON DELETE RESTRICT,grade_id uuid NOT NULL REFERENCES student_grades(id) ON DELETE RESTRICT,grade_revision_id uuid NOT NULL REFERENCES student_grade_revisions(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ai_usage_ledger(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,job_id uuid REFERENCES ai_processing_jobs(id) ON DELETE RESTRICT,capability text NOT NULL,provider text NOT NULL,status text NOT NULL CHECK(status IN('RESERVED','SETTLED','RELEASED','UNKNOWN')),units_reserved numeric(14,4) NOT NULL DEFAULT 1,units_used numeric(14,4),cost_amount numeric(14,6),currency text,created_at timestamptz NOT NULL DEFAULT now(),settled_at timestamptz);
CREATE INDEX ai_usage_account ON ai_usage_ledger(account_id,created_at DESC);
INSERT INTO schema_migrations(name) VALUES ('009_f05_ai_grading.sql');

-- ---------------------------------------------------------------------
-- Migration: 010_f06_calendar.sql
-- ---------------------------------------------------------------------
-- F06 calendar, recurrence, exception and teaching plans. Fold into greenfield baseline.
CREATE TABLE calendar_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,owner_account_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,subject_class_id uuid REFERENCES subject_classes(id) ON DELETE RESTRICT,physical_class_id uuid REFERENCES classes(id) ON DELETE RESTRICT,kind text NOT NULL CHECK(kind IN('LESSON','EXAM','MEETING','PERSONAL','DEADLINE')),title text NOT NULL,description text,starts_at timestamptz,ends_at timestamptz,timezone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',all_day boolean NOT NULL DEFAULT false,start_date date,end_date date,state text NOT NULL DEFAULT 'DRAFT' CHECK(state IN('DRAFT','PUBLISHED','CANCELLED')),row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),CHECK((all_day AND start_date IS NOT NULL AND end_date IS NOT NULL) OR (NOT all_day AND starts_at IS NOT NULL AND ends_at IS NOT NULL)),CHECK(all_day OR starts_at<ends_at));
CREATE INDEX calendar_event_range ON calendar_events(workspace_id,starts_at,ends_at);
CREATE TABLE calendar_recurrences(event_id uuid PRIMARY KEY REFERENCES calendar_events(id) ON DELETE RESTRICT,rule jsonb NOT NULL,until_at timestamptz,count integer,timezone text NOT NULL, CHECK(count IS NULL OR count>0));
CREATE TABLE calendar_exceptions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES calendar_events(id) ON DELETE RESTRICT,occurrence_key text NOT NULL,override jsonb NOT NULL DEFAULT '{}'::jsonb,cancelled boolean NOT NULL DEFAULT false,UNIQUE(event_id,occurrence_key));
CREATE TABLE calendar_event_revisions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES calendar_events(id) ON DELETE RESTRICT,revision integer NOT NULL,payload jsonb NOT NULL,actor_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(event_id,revision));
CREATE TABLE teaching_plans(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),subject_class_id uuid NOT NULL REFERENCES subject_classes(id) ON DELETE RESTRICT,term_id uuid NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,week_start date NOT NULL,title text NOT NULL,goals text,content text,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN('DRAFT','PUBLISHED','ARCHIVED')),row_version bigint NOT NULL DEFAULT 1,created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(subject_class_id,term_id,week_start));
CREATE TABLE calendar_reminders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,account_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,remind_at timestamptz NOT NULL,status text NOT NULL DEFAULT 'PENDING' CHECK(status IN('PENDING','SENT','CANCELLED','FAILED')),created_at timestamptz NOT NULL DEFAULT now(),sent_at timestamptz,UNIQUE(event_id,account_id,remind_at));
CREATE INDEX calendar_reminders_due ON calendar_reminders(status,remind_at);
INSERT INTO schema_migrations(name) VALUES ('010_f06_calendar.sql');

-- ---------------------------------------------------------------------
-- Migration: 011_f07_analytics.sql
-- ---------------------------------------------------------------------
CREATE TABLE analytics_report_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT, report_type text NOT NULL CHECK (report_type IN ('CLASS','ASSIGNMENT','STUDENT')),
  parameters jsonb NOT NULL DEFAULT '{}'::jsonb, status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED','CANCELLED')),
  result_uri text, error_code text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE INDEX analytics_report_jobs_owner_idx ON analytics_report_jobs(workspace_id,requested_by,created_at DESC);

CREATE TABLE analytics_metric_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  subject_type text NOT NULL CHECK (subject_type IN ('CLASS','ASSIGNMENT','STUDENT')), subject_id uuid NOT NULL,
  as_of timestamptz NOT NULL, metrics jsonb NOT NULL, source_publication_id uuid REFERENCES grade_publications(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(subject_type,subject_id,as_of)
);

CREATE TABLE analytics_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  subject_type text NOT NULL CHECK (subject_type IN ('CLASS','ASSIGNMENT','STUDENT')), subject_id uuid NOT NULL,
  kind text NOT NULL, severity text NOT NULL CHECK (severity IN ('INFO','WARNING','CRITICAL')), message text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACKNOWLEDGED','RESOLVED')), reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analytics_alerts_scope_idx ON analytics_alerts(workspace_id,status,created_at DESC);
INSERT INTO schema_migrations(name) VALUES ('011_f07_analytics.sql');

-- ---------------------------------------------------------------------
-- Migration: 012_f08_assistant.sql
-- ---------------------------------------------------------------------
CREATE TABLE assistant_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, title text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assistant_threads_owner_idx ON assistant_threads(workspace_id,owner_id,updated_at DESC);

CREATE TABLE assistant_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), thread_id uuid NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('USER','ASSISTANT','SYSTEM')), content text NOT NULL, task text CHECK (task IN ('DRAFT_ASSIGNMENT','DRAFT_TEACHING_PLAN','SUMMARIZE_CLASS','EXPLAIN_GRADEBOOK')),
  job_id uuid REFERENCES ai_processing_jobs(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assistant_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), thread_id uuid NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  source_message_id uuid REFERENCES assistant_messages(id) ON DELETE SET NULL, kind text NOT NULL CHECK (kind IN ('ASSIGNMENT_DRAFT','TEACHING_PLAN_DRAFT','TEXT')),
  payload jsonb NOT NULL, payload_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assistant_action_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), artifact_id uuid NOT NULL REFERENCES assistant_artifacts(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, action text NOT NULL CHECK (action IN ('CREATE_ASSIGNMENT_DRAFT','CREATE_TEACHING_PLAN_DRAFT')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CONFIRMED','EXECUTED','REJECTED','FAILED')),
  target_id uuid, error_code text, created_at timestamptz NOT NULL DEFAULT now(), confirmed_at timestamptz, executed_at timestamptz
);
INSERT INTO schema_migrations(name) VALUES ('012_f08_assistant.sql');

-- ---------------------------------------------------------------------
-- Migration: 013_core04_subscriptions.sql
-- ---------------------------------------------------------------------
-- CORE-04 account plans, manual payment review and atomic AI quota. Fold into greenfield baseline.
CREATE TABLE subscription_plans(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text NOT NULL UNIQUE CHECK(code IN('FREE','VIP','SUPER_VIP')),name text NOT NULL,active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE plan_versions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),plan_id uuid NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,version integer NOT NULL,annual_price_vnd bigint CHECK(annual_price_vnd>=0),status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN('DRAFT','ACTIVE','RETIRED')),effective_at timestamptz,row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(plan_id,version));
CREATE TABLE plan_feature_policies(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),plan_version_id uuid NOT NULL REFERENCES plan_versions(id) ON DELETE RESTRICT,feature_code text NOT NULL,enabled boolean NOT NULL DEFAULT false,limits jsonb NOT NULL DEFAULT '{}'::jsonb,UNIQUE(plan_version_id,feature_code));
CREATE TABLE ai_routing_policies(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),plan_version_id uuid NOT NULL REFERENCES plan_versions(id) ON DELETE RESTRICT,capability text NOT NULL,provider text NOT NULL CHECK(provider IN('DISABLED','LOCAL','OPENAI')),model text,quota_units bigint NOT NULL DEFAULT 0 CHECK(quota_units>=0),UNIQUE(plan_version_id,capability));
CREATE TABLE upgrade_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,target_plan_version_id uuid NOT NULL REFERENCES plan_versions(id) ON DELETE RESTRICT,quoted_vnd bigint NOT NULL CHECK(quoted_vnd>=0),reference text NOT NULL UNIQUE,status text NOT NULL DEFAULT 'AWAITING_PAYMENT' CHECK(status IN('DRAFT','AWAITING_PAYMENT','SUBMITTED','IN_REVIEW','APPROVED','REJECTED','NEEDS_INFO','CANCELLED')),submitted_at timestamptz,row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE account_subscriptions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,plan_version_id uuid NOT NULL REFERENCES plan_versions(id) ON DELETE RESTRICT,starts_at timestamptz NOT NULL,ends_at timestamptz,state text NOT NULL DEFAULT 'ACTIVE' CHECK(state IN('ACTIVE','EXPIRED','CANCELLED')),source_request_id uuid UNIQUE REFERENCES upgrade_requests(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX account_subscriptions_effective ON account_subscriptions(account_id,state,starts_at,ends_at);
CREATE TABLE payment_evidence(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL REFERENCES upgrade_requests(id) ON DELETE RESTRICT,asset_id uuid NOT NULL REFERENCES file_assets(id) ON DELETE RESTRICT,claimed_reference text NOT NULL,claimed_amount_vnd bigint NOT NULL CHECK(claimed_amount_vnd>=0),created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(request_id,asset_id));
CREATE TABLE payment_reviews(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL REFERENCES upgrade_requests(id) ON DELETE RESTRICT,reviewer_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,verified_reference text UNIQUE,verified_amount_vnd bigint CHECK(verified_amount_vnd>=0),decision text NOT NULL CHECK(decision IN('APPROVE','REJECT','NEEDS_INFO')),reason text,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ai_usage_counters(account_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,capability text NOT NULL,period_key text NOT NULL,used bigint NOT NULL DEFAULT 0,reserved bigint NOT NULL DEFAULT 0,row_version bigint NOT NULL DEFAULT 1,PRIMARY KEY(account_id,capability,period_key));
CREATE TABLE ai_usage_reservations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL UNIQUE REFERENCES ai_processing_jobs(id) ON DELETE RESTRICT,account_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,capability text NOT NULL,period_key text NOT NULL,reserved_units bigint NOT NULL CHECK(reserved_units>0),actual_units bigint,state text NOT NULL DEFAULT 'RESERVED' CHECK(state IN('RESERVED','SETTLED','RELEASED','UNKNOWN')),created_at timestamptz NOT NULL DEFAULT now(),settled_at timestamptz);
INSERT INTO subscription_plans(code,name) VALUES('FREE','Free'),('VIP','VIP'),('SUPER_VIP','Super VIP');
INSERT INTO plan_versions(plan_id,version,annual_price_vnd,status,effective_at) SELECT id,1,0,'ACTIVE',now() FROM subscription_plans WHERE code='FREE';
CREATE TABLE system_daily_limits(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),channel text NOT NULL CHECK(channel IN('EMAIL','SMS','OPENAI')),category text NOT NULL,daily_limit bigint CHECK(daily_limit IS NULL OR daily_limit>=0),enabled boolean NOT NULL DEFAULT true,updated_by uuid REFERENCES users(id) ON DELETE RESTRICT,updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(channel,category));
CREATE TABLE system_daily_usage(channel text NOT NULL CHECK(channel IN('EMAIL','SMS','OPENAI')),category text NOT NULL,usage_date date NOT NULL DEFAULT CURRENT_DATE,used bigint NOT NULL DEFAULT 0 CHECK(used>=0),updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(channel,category,usage_date));
CREATE TABLE system_channel_settings(channel text PRIMARY KEY CHECK(channel IN('EMAIL','SMS','OPENAI')),enabled boolean NOT NULL DEFAULT false,dry_run boolean NOT NULL DEFAULT true,updated_by uuid REFERENCES users(id) ON DELETE RESTRICT,updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO system_channel_settings(channel,enabled,dry_run) VALUES('SMS',false,true);
INSERT INTO schema_migrations(name) VALUES ('013_core04_subscriptions.sql');

-- ---------------------------------------------------------------------
-- Migration: 014_core02_workflows.sql
-- ---------------------------------------------------------------------
-- CORE-02 remaining governed workflows. Fold into greenfield baseline.
CREATE TABLE school_profile_change_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,changes jsonb NOT NULL,status text NOT NULL DEFAULT 'PENDING' CHECK(status IN('PENDING','APPROVED','REJECTED','CANCELLED')),reason text,decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,decided_at timestamptz,row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE school_member_invitations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,person_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,position text NOT NULL,invited_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,status text NOT NULL DEFAULT 'PENDING' CHECK(status IN('PENDING','ACCEPTED','DECLINED','REVOKED','EXPIRED')),token_hash text NOT NULL UNIQUE,expires_at timestamptz NOT NULL,row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX school_member_invitation_open ON school_member_invitations(school_id,person_id) WHERE status='PENDING';
CREATE TABLE class_school_link_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),class_id uuid NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,status text NOT NULL DEFAULT 'PENDING' CHECK(status IN('PENDING','APPROVED','REJECTED','CANCELLED')),reason text,decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,decided_at timestamptz,row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX class_school_link_open ON class_school_link_requests(class_id) WHERE status='PENDING';
CREATE TABLE school_merge_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source_school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,target_school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,preview jsonb NOT NULL,preview_hash text NOT NULL,status text NOT NULL DEFAULT 'PENDING' CHECK(status IN('PENDING','EXECUTED','REJECTED')),requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,reason text,row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),decided_at timestamptz,CHECK(source_school_id<>target_school_id));
CREATE TABLE school_merge_history(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE REFERENCES school_merge_requests(id) ON DELETE RESTRICT,source_school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,target_school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,affected_refs jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO schema_migrations(name) VALUES ('014_core02_workflows.sql');

-- ---------------------------------------------------------------------
-- Migration: 015_f02_policy_lifecycle.sql
-- ---------------------------------------------------------------------
-- F02 policy draft/preview/activation lifecycle. Fold into greenfield baseline.
ALTER TABLE grading_policy_versions ADD COLUMN status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN('DRAFT','ACTIVE','RETIRED')),ADD COLUMN preview_hash text;
INSERT INTO schema_migrations(name) VALUES ('015_f02_policy_lifecycle.sql');

-- ---------------------------------------------------------------------
-- Migration: 016_f07_report_alert_rules.sql
-- ---------------------------------------------------------------------
-- F07 report result and teacher-controlled support rules. Fold into greenfield baseline.
ALTER TABLE analytics_report_jobs ADD COLUMN result jsonb;
CREATE TABLE analytics_alert_rules(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,subject_class_id uuid NOT NULL REFERENCES subject_classes(id) ON DELETE RESTRICT,kind text NOT NULL DEFAULT 'LOW_PUBLISHED_AVERAGE',threshold numeric(10,4) NOT NULL,enabled boolean NOT NULL DEFAULT true,created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,row_version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(subject_class_id,kind));
INSERT INTO schema_migrations(name) VALUES ('016_f07_report_alert_rules.sql');

-- ---------------------------------------------------------------------
-- Migration: 017_core04_f05_quota_trigger.sql
-- ---------------------------------------------------------------------
-- Bridge the existing F05 ledger to CORE-04 atomic counters. Fold into greenfield baseline.
CREATE FUNCTION reserve_ai_usage_from_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plan_version uuid; quota bigint; period text; current_used bigint; current_reserved bigint;
BEGIN
  SELECT COALESCE((SELECT s.plan_version_id FROM account_subscriptions s WHERE s.account_id=NEW.account_id AND s.state='ACTIVE' AND s.starts_at<=now() AND (s.ends_at IS NULL OR s.ends_at>now()) ORDER BY s.starts_at DESC LIMIT 1),(SELECT v.id FROM plan_versions v JOIN subscription_plans p ON p.id=v.plan_id WHERE p.code='FREE' AND v.status='ACTIVE' ORDER BY v.version DESC LIMIT 1)) INTO plan_version;
  SELECT quota_units INTO quota FROM ai_routing_policies WHERE plan_version_id=plan_version AND capability=NEW.capability AND provider=NEW.provider AND provider<>'DISABLED';
  IF quota IS NULL THEN RAISE EXCEPTION 'FEATURE_NOT_INCLUDED' USING ERRCODE='P0001'; END IF;
  period:=to_char((now() AT TIME ZONE 'UTC'),'YYYY-MM');
  INSERT INTO ai_usage_counters(account_id,capability,period_key) VALUES(NEW.account_id,NEW.capability,period) ON CONFLICT DO NOTHING;
  SELECT used,reserved INTO current_used,current_reserved FROM ai_usage_counters WHERE account_id=NEW.account_id AND capability=NEW.capability AND period_key=period FOR UPDATE;
  IF current_used+current_reserved+ceil(NEW.units_reserved)::bigint>quota THEN RAISE EXCEPTION 'AI_QUOTA_EXCEEDED' USING ERRCODE='P0001'; END IF;
  UPDATE ai_usage_counters SET reserved=reserved+ceil(NEW.units_reserved)::bigint,row_version=row_version+1 WHERE account_id=NEW.account_id AND capability=NEW.capability AND period_key=period;
  INSERT INTO ai_usage_reservations(job_id,account_id,capability,period_key,reserved_units) VALUES(NEW.job_id,NEW.account_id,NEW.capability,period,ceil(NEW.units_reserved)::bigint);
  RETURN NEW;
END $$;
CREATE TRIGGER ai_usage_ledger_reserve AFTER INSERT ON ai_usage_ledger FOR EACH ROW WHEN(NEW.status='RESERVED') EXECUTE FUNCTION reserve_ai_usage_from_ledger();
CREATE FUNCTION finalize_ai_usage_from_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r ai_usage_reservations%ROWTYPE; actual bigint;
BEGIN
  IF OLD.status<>'RESERVED' OR NEW.status NOT IN('SETTLED','RELEASED','UNKNOWN') THEN RETURN NEW; END IF;
  SELECT * INTO r FROM ai_usage_reservations WHERE job_id=NEW.job_id FOR UPDATE;
  IF NOT FOUND OR r.state<>'RESERVED' THEN RETURN NEW; END IF;
  IF NEW.status='SETTLED' THEN
    actual:=LEAST(r.reserved_units,GREATEST(0,ceil(COALESCE(NEW.units_used,NEW.units_reserved))::bigint));
    UPDATE ai_usage_counters SET reserved=reserved-r.reserved_units,used=used+actual,row_version=row_version+1 WHERE account_id=r.account_id AND capability=r.capability AND period_key=r.period_key;
    UPDATE ai_usage_reservations SET state='SETTLED',actual_units=actual,settled_at=now() WHERE id=r.id;
  ELSIF NEW.status='RELEASED' THEN
    UPDATE ai_usage_counters SET reserved=reserved-r.reserved_units,row_version=row_version+1 WHERE account_id=r.account_id AND capability=r.capability AND period_key=r.period_key;
    UPDATE ai_usage_reservations SET state='RELEASED',settled_at=now() WHERE id=r.id;
  ELSE UPDATE ai_usage_reservations SET state='UNKNOWN' WHERE id=r.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ai_usage_ledger_finalize AFTER UPDATE OF status ON ai_usage_ledger FOR EACH ROW EXECUTE FUNCTION finalize_ai_usage_from_ledger();
INSERT INTO schema_migrations(name) VALUES ('017_core04_f05_quota_trigger.sql');

-- ---------------------------------------------------------------------
-- Migration: 018_admin_email_compatibility.sql
-- ---------------------------------------------------------------------
-- Server may already have applied the original 002_admin_email.sql.
-- Keep this migration idempotent so fresh and existing pre-launch databases converge.

ALTER TABLE email_logs
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS correlation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS provider_message_id text;

ALTER TABLE email_logs DROP CONSTRAINT IF EXISTS email_logs_status_check;
ALTER TABLE email_logs
  ADD CONSTRAINT email_logs_status_check
  CHECK (status IN ('sent','failed','logged','disabled','dry_run'));

UPDATE users
SET email = 'admin@lophoctructuyen.com.vn'
WHERE email = 'admin@teacher.local'
  AND NOT EXISTS (
    SELECT 1 FROM users WHERE email = 'admin@lophoctructuyen.com.vn'
  );
INSERT INTO schema_migrations(name) VALUES ('018_admin_email_compatibility.sql');

-- ---------------------------------------------------------------------
-- Migration: 019_enable_pgcrypto.sql
-- ---------------------------------------------------------------------
-- Required by notification suppression queries using digest(..., 'sha256').
CREATE EXTENSION IF NOT EXISTS pgcrypto;
INSERT INTO schema_migrations(name) VALUES ('019_enable_pgcrypto.sql');

-- ---------------------------------------------------------------------
-- Migration: 020_f09_web_assistant.sql
-- ---------------------------------------------------------------------
-- F09 Web Assistant: config versions, KB articles, sessions, turns, runs, feedback
CREATE TABLE wa_config_versions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode            text NOT NULL DEFAULT 'LOCAL_FIRST'
                    CHECK (mode IN ('LOCAL_FIRST','LOCAL_ONLY','OPENAI_ONLY')),
  local_url       text NOT NULL DEFAULT '',
  local_model     text NOT NULL DEFAULT '',
  cloud_model     text NOT NULL DEFAULT '',
  timeout_ms      integer NOT NULL DEFAULT 15000,
  fallback_enabled boolean NOT NULL DEFAULT true,
  limits_json     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_config_created_idx ON wa_config_versions(created_at DESC);

CREATE TABLE wa_articles (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug               text NOT NULL UNIQUE,
  role_scope         text NOT NULL DEFAULT 'ALL'
                       CHECK (role_scope IN ('ALL','teacher','student','parent')),
  route_key          text NOT NULL DEFAULT '',
  status             text NOT NULL DEFAULT 'DRAFT'
                       CHECK (status IN ('DRAFT','PUBLISHED','ARCHIVED')),
  current_version_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_articles_status_role_idx ON wa_articles(status, role_scope);
CREATE INDEX wa_articles_route_idx ON wa_articles(route_key) WHERE status = 'PUBLISHED';

CREATE TABLE wa_article_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id  uuid NOT NULL REFERENCES wa_articles(id) ON DELETE CASCADE,
  version     integer NOT NULL,
  body        text NOT NULL,
  locale      text NOT NULL DEFAULT 'vi',
  published_at timestamptz,
  author_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE(article_id, version)
);

ALTER TABLE wa_articles ADD CONSTRAINT wa_articles_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES wa_article_versions(id) ON DELETE SET NULL;

CREATE TABLE wa_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_scope  text NOT NULL DEFAULT 'ALL',
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL DEFAULT (now() + INTERVAL '24 hours')
);
CREATE INDEX wa_sessions_account_idx ON wa_sessions(account_id, created_at DESC);
CREATE INDEX wa_sessions_expires_idx ON wa_sessions(expires_at);

CREATE TABLE wa_turns (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id          uuid NOT NULL REFERENCES wa_sessions(id) ON DELETE CASCADE,
  request_id          text NOT NULL,
  sanitized_question  text NOT NULL,
  answer              text NOT NULL DEFAULT '',
  article_version_ids uuid[] NOT NULL DEFAULT '{}',
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE(session_id, request_id)
);
CREATE INDEX wa_turns_session_idx ON wa_turns(session_id, created_at DESC);

CREATE TABLE wa_runs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turn_id           uuid NOT NULL REFERENCES wa_turns(id) ON DELETE CASCADE,
  provider          text NOT NULL CHECK (provider IN ('LOCAL','OPENAI')),
  status            text NOT NULL
                      CHECK (status IN ('OK','FALLBACK','ERROR','TIMEOUT','CIRCUIT_OPEN')),
  error_code        text,
  latency_ms        integer,
  token_count       integer,
  config_version_id uuid REFERENCES wa_config_versions(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_runs_turn_idx ON wa_runs(turn_id);

CREATE TABLE wa_feedback (
  turn_id    uuid NOT NULL REFERENCES wa_turns(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  helpful    boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (turn_id, account_id)
);
INSERT INTO schema_migrations(name) VALUES ('020_f09_web_assistant.sql');

-- ---------------------------------------------------------------------
-- Migration: 021_f10_chat.sql
-- ---------------------------------------------------------------------
-- F10 Chat & Communication: rooms, DM pairs, members, messages, reports, blocks, audit
CREATE TABLE chat_rooms (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       text NOT NULL CHECK (kind IN ('SCHOOL','CLASS','DM')),
  scope_id   uuid,            -- school_id for SCHOOL, class_id for CLASS, NULL for DM
  status     text NOT NULL DEFAULT 'ACTIVE'
               CHECK (status IN ('ACTIVE','LOCKED','ARCHIVED')),
  next_seq   bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Idempotent provision: each school or class has exactly one room
CREATE UNIQUE INDEX chat_rooms_scope_unique
  ON chat_rooms(kind, scope_id) WHERE scope_id IS NOT NULL;

-- DM room uniqueness enforced via chat_dm_pairs
CREATE TABLE chat_dm_pairs (
  room_id      uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  account_low  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_high uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (room_id),
  UNIQUE (account_low, account_high),
  CHECK (account_low < account_high)
);

CREATE TABLE chat_members (
  room_id      uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  account_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         text NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('MEMBER','MODERATOR')),
  joined_seq   bigint NOT NULL DEFAULT 0,
  left_at      timestamptz,
  muted_until  timestamptz,
  last_read_seq bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (room_id, account_id)
);
CREATE INDEX chat_members_account_idx ON chat_members(account_id) WHERE left_at IS NULL;
CREATE INDEX chat_members_account_all_idx ON chat_members(account_id, left_at);

CREATE TABLE chat_messages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id       uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE RESTRICT,
  seq           bigint NOT NULL,
  sender_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  client_msg_id text NOT NULL,
  body_text     text NOT NULL,
  status        text NOT NULL DEFAULT 'VISIBLE'
                  CHECK (status IN ('VISIBLE','HIDDEN','DELETED')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  UNIQUE(room_id, seq),
  UNIQUE(room_id, sender_id, client_msg_id)
);
CREATE INDEX chat_messages_room_seq_idx ON chat_messages(room_id, seq DESC);

CREATE TABLE chat_reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id  uuid NOT NULL REFERENCES chat_messages(id) ON DELETE RESTRICT,
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason      text NOT NULL,
  status      text NOT NULL DEFAULT 'PENDING'
                CHECK (status IN ('PENDING','REVIEWED','DISMISSED')),
  reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_reports_status_idx ON chat_reports(status);

CREATE TABLE chat_blocks (
  blocker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE chat_audit (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id   uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action     text NOT NULL,
  target_id  uuid,
  reason     text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_audit_created_idx ON chat_audit(created_at DESC);
INSERT INTO schema_migrations(name) VALUES ('021_f10_chat.sql');

-- ---------------------------------------------------------------------
-- Migration: 022_fix_ai_routing_chat_rooms.sql
-- ---------------------------------------------------------------------
-- 022: Fix AI routing policy cho FREE plan + Tạo chat rooms cho các lớp học
-- Chạy: psql $DATABASE_URL < backend/src/db/migrations/022_fix_ai_routing_chat_rooms.sql

-- ── Fix 1: Thêm ai_routing_policies cho FREE plan ────────────────────────────
-- Cho phép ASSIST_TEXT (dùng trong trang /ai - AI Assistant)
INSERT INTO ai_routing_policies(plan_version_id, capability, provider, model, quota_units)
SELECT v.id, 'ASSIST_TEXT', 'OPENAI', 'gpt-5.4', 1000
FROM plan_versions v
JOIN subscription_plans p ON p.id = v.plan_id
WHERE p.code = 'FREE' AND v.status = 'ACTIVE'
ON CONFLICT (plan_version_id, capability) DO NOTHING;

-- Cho phép GRADE_TEXT (dùng cho AI chấm bài)
INSERT INTO ai_routing_policies(plan_version_id, capability, provider, model, quota_units)
SELECT v.id, 'GRADE_TEXT', 'OPENAI', 'gpt-5.4', 500
FROM plan_versions v
JOIN subscription_plans p ON p.id = v.plan_id
WHERE p.code = 'FREE' AND v.status = 'ACTIVE'
ON CONFLICT (plan_version_id, capability) DO NOTHING;

-- ── Fix 2: Tạo CLASS chat rooms cho tất cả các lớp học hiện có ────────────────
INSERT INTO chat_rooms(kind, scope_id)
SELECT 'CLASS', id FROM classes
ON CONFLICT (kind, scope_id) WHERE scope_id IS NOT NULL DO NOTHING;

-- ── Fix 3: Thêm giáo viên vào phòng chat với vai trò MODERATOR ────────────────
INSERT INTO chat_members(room_id, account_id, role, joined_seq)
SELECT cr.id, ct.user_id, 'MODERATOR', cr.next_seq
FROM chat_rooms cr
JOIN classes c ON c.id = cr.scope_id
JOIN class_teachers ct ON ct.class_id = c.id
WHERE cr.kind = 'CLASS'
ON CONFLICT (room_id, account_id) DO NOTHING;

-- ── Fix 4: Thêm học sinh (có tài khoản) vào phòng chat với vai trò MEMBER ─────
INSERT INTO chat_members(room_id, account_id, role, joined_seq)
SELECT cr.id, s.user_id, 'MEMBER', cr.next_seq
FROM chat_rooms cr
JOIN classes c ON c.id = cr.scope_id
JOIN class_enrollments ce ON ce.class_id = c.id
JOIN students s ON s.id = ce.student_id
WHERE cr.kind = 'CLASS'
  AND s.user_id IS NOT NULL
  AND ce.status = 'active'
ON CONFLICT (room_id, account_id) DO NOTHING;

-- ── Kiểm tra kết quả ──────────────────────────────────────────────────────────
SELECT 'ai_routing_policies' AS table_name, count(*) AS rows FROM ai_routing_policies
UNION ALL
SELECT 'chat_rooms (CLASS)', count(*) FROM chat_rooms WHERE kind = 'CLASS'
UNION ALL
SELECT 'chat_members', count(*) FROM chat_members;
INSERT INTO schema_migrations(name) VALUES ('022_fix_ai_routing_chat_rooms.sql');

-- ---------------------------------------------------------------------
-- Migration: 023_seed_user_guide_kb.sql
-- ---------------------------------------------------------------------
-- Kho kiến thức ban đầu cho trợ lý hướng dẫn sử dụng (F09).
-- Mỗi bài có phạm vi vai trò và được tìm bằng full-text search trước khi gọi LLM.
WITH guides(slug, role_scope, body) AS (VALUES
  ('account-workspace', 'ALL', 'Tài khoản và không gian làm việc. Sau khi đăng nhập, chọn không gian làm việc ở thanh trên cùng. Mỗi không gian tách riêng lớp, học sinh, học liệu và báo cáo. Trang Cài đặt dùng để đổi thông tin cá nhân, mật khẩu và tùy chọn thông báo.'),
  ('classes-students', 'teacher', 'Lớp học và học sinh. Vào Lớp học, chọn Tạo lớp, nhập tên lớp, môn, khối và năm học. Mở chi tiết lớp để xem mã tham gia, giáo viên, học sinh, bài tập và kết quả. Có thể thêm học sinh tại mục Học sinh hoặc mời bằng mã lớp. Không chia sẻ mã tham gia ra ngoài nhóm cần thiết.'),
  ('materials-exams', 'teacher', 'Học liệu, câu hỏi và đề kiểm tra. Mục Học liệu lưu tài liệu giảng dạy. Ngân hàng câu hỏi cho phép tạo câu hỏi để tái sử dụng. Tại Đề kiểm tra, tạo đề rồi thêm câu hỏi thủ công hoặc dùng chức năng tạo đề bằng AI; luôn xem lại nội dung AI trước khi sử dụng.'),
  ('assignments-grading', 'teacher', 'Bài tập, bài nộp và chấm điểm. Vào Bài tập, tạo bài, chọn lớp, hạn nộp và nội dung. Sau khi giao bài, mở chi tiết bài tập để theo dõi bài nộp. Mục Chấm bài hiển thị các bài cần xử lý; giáo viên có thể nhập điểm, nhận xét hoặc dùng gợi ý AI rồi xác nhận. Sổ điểm và Báo cáo tổng hợp kết quả đã được lưu.'),
  ('calendar-chat', 'ALL', 'Lịch, thông báo và tin nhắn. Lịch hiển thị hạn bài và sự kiện. Chuông Thông báo chứa cập nhật hệ thống. Trang Tin nhắn có phòng theo lớp hoặc trường; chọn phòng, chờ trạng thái Đã kết nối, nhập nội dung và gửi. Khi mạng gián đoạn, trang tự kết nối lại. Tin nhắn không gửi được khi đang mất kết nối.'),
  ('student-guide', 'student', 'Hướng dẫn học sinh. Học sinh dùng trang của mình để xem bài được giao, mở chi tiết, nộp bài và xem kết quả khi giáo viên công bố. Nếu không thấy bài, kiểm tra đúng lớp và thời gian giao bài hoặc liên hệ giáo viên.'),
  ('parent-guide', 'parent', 'Hướng dẫn phụ huynh. Phụ huynh chỉ xem dữ liệu của học sinh đã được liên kết, gồm bài tập, tiến độ và kết quả theo quyền được cấp. Nếu không thấy học sinh, cần kiểm tra lại liên kết với nhà trường.'),
  ('assistant-safety', 'ALL', 'Trợ lý hướng dẫn chỉ giải đáp cách dùng website dựa trên tài liệu đã công bố. Trợ lý không thay người dùng tạo hoặc sửa dữ liệu, không cung cấp điểm hay thông tin cá nhân, và sẽ đề nghị liên hệ hỗ trợ nếu tài liệu chưa có câu trả lời. Không nhập mật khẩu, khóa API hoặc dữ liệu nhạy cảm vào câu hỏi.')
), inserted_articles AS (
  INSERT INTO wa_articles(slug, role_scope, route_key, status)
  SELECT slug, role_scope, '', 'PUBLISHED' FROM guides
  ON CONFLICT (slug) DO UPDATE SET role_scope=EXCLUDED.role_scope, status='PUBLISHED', updated_at=now()
  RETURNING id, slug
), new_versions AS (
  INSERT INTO wa_article_versions(article_id, version, body, locale, published_at)
  SELECT a.id, COALESCE((SELECT MAX(v.version) FROM wa_article_versions v WHERE v.article_id=a.id), 0) + 1,
         g.body, 'vi', now()
  FROM inserted_articles a JOIN guides g USING (slug)
  RETURNING id, article_id
)
UPDATE wa_articles a
SET current_version_id=v.id, updated_at=now()
FROM new_versions v
WHERE a.id=v.article_id;
INSERT INTO schema_migrations(name) VALUES ('023_seed_user_guide_kb.sql');

-- ---------------------------------------------------------------------
-- Migration: 024_fix_user_guide_versions.sql
-- ---------------------------------------------------------------------
-- Sửa các bài hướng dẫn được tạo bởi 023 nhưng chưa liên kết phiên bản hiện hành.
WITH guides(slug, body) AS (VALUES
  ('account-workspace', 'Tài khoản và không gian làm việc. Sau khi đăng nhập, chọn không gian làm việc ở thanh trên cùng. Mỗi không gian tách riêng lớp, học sinh, học liệu và báo cáo. Trang Cài đặt dùng để đổi thông tin cá nhân, mật khẩu và tùy chọn thông báo.'),
  ('classes-students', 'Lớp học và học sinh. Vào Lớp học, chọn Tạo lớp, nhập tên lớp, môn, khối và năm học. Mở chi tiết lớp để xem mã tham gia, giáo viên, học sinh, bài tập và kết quả. Có thể thêm học sinh tại mục Học sinh hoặc mời bằng mã lớp. Không chia sẻ mã tham gia ra ngoài nhóm cần thiết.'),
  ('materials-exams', 'Học liệu, câu hỏi và đề kiểm tra. Mục Học liệu lưu tài liệu giảng dạy. Ngân hàng câu hỏi cho phép tạo câu hỏi để tái sử dụng. Tại Đề kiểm tra, tạo đề rồi thêm câu hỏi thủ công hoặc dùng chức năng tạo đề bằng AI; luôn xem lại nội dung AI trước khi sử dụng.'),
  ('assignments-grading', 'Bài tập, bài nộp và chấm điểm. Vào Bài tập, tạo bài, chọn lớp, hạn nộp và nội dung. Sau khi giao bài, mở chi tiết bài tập để theo dõi bài nộp. Mục Chấm bài hiển thị các bài cần xử lý; giáo viên có thể nhập điểm, nhận xét hoặc dùng gợi ý AI rồi xác nhận. Sổ điểm và Báo cáo tổng hợp kết quả đã được lưu.'),
  ('calendar-chat', 'Lịch, thông báo và tin nhắn. Lịch hiển thị hạn bài và sự kiện. Chuông Thông báo chứa cập nhật hệ thống. Trang Tin nhắn có phòng theo lớp hoặc trường; chọn phòng, chờ trạng thái Đã kết nối, nhập nội dung và gửi. Khi mạng gián đoạn, trang tự kết nối lại. Tin nhắn không gửi được khi đang mất kết nối.'),
  ('student-guide', 'Hướng dẫn học sinh. Học sinh dùng trang của mình để xem bài được giao, mở chi tiết, nộp bài và xem kết quả khi giáo viên công bố. Nếu không thấy bài, kiểm tra đúng lớp và thời gian giao bài hoặc liên hệ giáo viên.'),
  ('parent-guide', 'Hướng dẫn phụ huynh. Phụ huynh chỉ xem dữ liệu của học sinh đã được liên kết, gồm bài tập, tiến độ và kết quả theo quyền được cấp. Nếu không thấy học sinh, cần kiểm tra lại liên kết với nhà trường.'),
  ('assistant-safety', 'Trợ lý hướng dẫn chỉ giải đáp cách dùng website dựa trên tài liệu đã công bố. Trợ lý không thay người dùng tạo hoặc sửa dữ liệu, không cung cấp điểm hay thông tin cá nhân, và sẽ đề nghị liên hệ hỗ trợ nếu tài liệu chưa có câu trả lời. Không nhập mật khẩu, khóa API hoặc dữ liệu nhạy cảm vào câu hỏi.')
)
INSERT INTO wa_article_versions(article_id, version, body, locale, published_at)
SELECT a.id, COALESCE((SELECT MAX(v.version) FROM wa_article_versions v WHERE v.article_id=a.id), 0) + 1,
       g.body, 'vi', now()
FROM guides g JOIN wa_articles a ON a.slug=g.slug
WHERE a.current_version_id IS NULL;

UPDATE wa_articles a
SET current_version_id = latest.id, status='PUBLISHED', updated_at=now()
FROM (
  SELECT DISTINCT ON (v.article_id) v.article_id, v.id
  FROM wa_article_versions v
  ORDER BY v.article_id, v.version DESC
) latest
WHERE latest.article_id=a.id
  AND a.slug IN ('account-workspace','classes-students','materials-exams','assignments-grading','calendar-chat','student-guide','parent-guide','assistant-safety')
  AND a.current_version_id IS NULL;
INSERT INTO schema_migrations(name) VALUES ('024_fix_user_guide_versions.sql');

-- ---------------------------------------------------------------------
-- Migration: 025_question_cognitive_levels.sql
-- ---------------------------------------------------------------------
-- Chuẩn hóa độ khó câu hỏi theo bốn mức độ nhận thức dùng trong giáo dục Việt Nam.
ALTER TABLE questions DROP CONSTRAINT IF EXISTS questions_difficulty_check;
ALTER TABLE questions ALTER COLUMN difficulty DROP DEFAULT;
UPDATE questions SET difficulty = CASE difficulty
  WHEN 'easy' THEN 'recognition'
  WHEN 'medium' THEN 'comprehension'
  WHEN 'hard' THEN 'application_high'
  ELSE difficulty
END;
ALTER TABLE questions ADD CONSTRAINT questions_difficulty_check
  CHECK (difficulty IN ('recognition','comprehension','application_low','application_high'));
ALTER TABLE questions ALTER COLUMN difficulty SET DEFAULT 'comprehension';
INSERT INTO schema_migrations(name) VALUES ('025_question_cognitive_levels.sql');

-- ---------------------------------------------------------------------
-- Migration: 026_user_guide_rag_references.sql
-- ---------------------------------------------------------------------
-- Granular Vietnamese user-guide knowledge base with traceable document references.
ALTER TABLE wa_articles
  ADD COLUMN IF NOT EXISTS keywords text[] NOT NULL DEFAULT '{}';

ALTER TABLE wa_article_versions
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS reference_label text,
  ADD COLUMN IF NOT EXISTS source_document text,
  ADD COLUMN IF NOT EXISTS source_url text,
  ADD COLUMN IF NOT EXISTS slide_number integer;

CREATE INDEX IF NOT EXISTS wa_articles_keywords_idx ON wa_articles USING gin(keywords);

CREATE TEMP TABLE wa_guide_seed (
  slug text, role_scope text, route_key text, title text, slide_number integer,
  keywords text[], body text
) ON COMMIT DROP;

INSERT INTO wa_guide_seed VALUES
('guide-dashboard','teacher','/','Tổng quan và bắt đầu sử dụng',3,ARRAY['tổng quan','bắt đầu','trang chủ','dashboard'],
 'Sau khi đăng nhập, giáo viên sử dụng thanh điều hướng để mở Lớp học, Học sinh, Ngân hàng câu hỏi, Đề kiểm tra, Bài tập, Chấm bài, Báo cáo, Lịch và Trò chuyện. Nên bắt đầu bằng việc tạo lớp, thêm học sinh, chuẩn bị câu hỏi hoặc đề rồi mới giao bài.'),
('guide-create-class','teacher','/classes','Tạo và quản lý lớp học',4,ARRAY['tạo lớp','thêm lớp','lớp học','mã lớp'],
 'Mở Lớp học, chọn Tạo lớp, nhập tên lớp và các thông tin cần thiết rồi lưu. Chọn một lớp trong danh sách để mở trang chi tiết. Lớp rỗng vẫn mở được; tại trang chi tiết có thể thêm học sinh và sử dụng các tab Tổng quan, Học sinh, Điểm danh, Bài tập, Sổ điểm và Thống kê.'),
('guide-class-students','teacher','/classes','Thêm và đăng ký danh sách học sinh vào lớp',6,ARRAY['thêm học sinh','danh sách học sinh','đăng ký học sinh','import học sinh'],
 'Mở Lớp học, chọn lớp cần quản lý rồi mở tab Học sinh. Dùng chức năng thêm học sinh để chọn học sinh đã có hoặc tạo/nhập danh sách theo giao diện. Kiểm tra lại danh sách thành viên trước khi giao bài. Nếu lớp chưa có học sinh, hệ thống vẫn cho mở lớp để thực hiện bước này.'),
('guide-attendance','teacher','/classes','Điểm danh lớp học',7,ARRAY['điểm danh','có mặt','vắng','đi muộn'],
 'Mở lớp và chọn tab Điểm danh. Chọn buổi hoặc ngày học, đánh dấu trạng thái của từng học sinh như có mặt, vắng hoặc đi muộn, sau đó lưu. Có thể quay lại tab này để xem và cập nhật dữ liệu điểm danh.'),
('guide-question-bank','teacher','/questions','Ngân hàng câu hỏi',16,ARRAY['câu hỏi','ngân hàng câu hỏi','tạo câu hỏi','độ khó'],
 'Mở Ngân hàng câu hỏi để tạo, sửa, lọc và tái sử dụng câu hỏi. Khi tạo câu hỏi, nhập nội dung, đáp án và mức độ nhận thức phù hợp: Nhận biết, Thông hiểu, Vận dụng thấp hoặc Vận dụng cao. Câu hỏi đã lưu có thể được đưa vào đề kiểm tra.'),
('guide-exams','teacher','/exams','Tạo đề kiểm tra',17,ARRAY['đề kiểm tra','tạo đề','bài kiểm tra','exam'],
 'Mở Đề kiểm tra, chọn tạo đề mới, nhập tên và thông tin đề. Trong màn hình biên soạn, thêm câu từ ngân hàng hoặc tạo câu mới, sắp xếp câu, thiết lập điểm và lưu đề. Kiểm tra nội dung trước khi dùng đề để giao bài.'),
('guide-ai-exam','teacher','/exams/ai','Sinh câu hỏi và đề bằng AI',19,ARRAY['ai','sinh câu hỏi','tạo đề ai','nhận biết','thông hiểu','vận dụng'],
 'Mở Đề kiểm tra và chọn Sinh câu hỏi bằng AI. Nhập chủ đề/nội dung, sau đó đặt riêng số lượng câu cho bốn mức: Nhận biết (dễ), Thông hiểu, Vận dụng thấp và Vận dụng cao. Có thể chọn nhiều mức trong cùng một lần bằng cách nhập số câu lớn hơn 0 ở từng mức. Xem lại, chỉnh sửa và duyệt câu hỏi trước khi lưu vào đề.'),
('guide-assignments','teacher','/assignments','Giao bài cho lớp',20,ARRAY['giao bài','bài tập','công bố','hạn nộp'],
 'Mở Bài tập, tạo bài giao, chọn đề hoặc nội dung, chọn lớp nhận bài, đặt thời gian mở và hạn nộp rồi công bố. Trước khi giao cần bảo đảm lớp có ít nhất một học sinh; nếu lớp rỗng, hãy mở lớp và thêm học sinh trước. Trang chi tiết bài giao cho biết trạng thái và bài nộp.'),
('guide-grading','teacher','/grading','Chấm bài và duyệt kết quả AI',21,ARRAY['chấm bài','chấm điểm','ai chấm','duyệt điểm'],
 'Mở Chấm bài, chọn bài nộp cần xử lý. Xem câu trả lời, điểm và nhận xét; nếu có gợi ý chấm từ AI thì giáo viên phải kiểm tra trước khi xác nhận. Giáo viên có thể sửa điểm, bổ sung nhận xét và lưu kết quả chính thức.'),
('guide-reports','teacher','/reports','Báo cáo và xuất dữ liệu',22,ARRAY['báo cáo','thống kê','xuất dữ liệu','kết quả'],
 'Mở Báo cáo, chọn phạm vi lớp, bài hoặc khoảng thời gian theo các bộ lọc trên màn hình. Xem số liệu tổng hợp, kết quả học tập và sử dụng chức năng xuất dữ liệu nếu có. Kiểm tra bộ lọc khi số liệu không đúng phạm vi mong muốn.'),
('guide-calendar','teacher','/calendar','Lịch công việc và lịch dạy',15,ARRAY['lịch','calendar','sự kiện','lịch dạy'],
 'Mở Lịch để xem các sự kiện, hạn nộp và công việc theo ngày/tháng. Chọn ngày hoặc nút tạo sự kiện để nhập tiêu đề, thời gian và nội dung rồi lưu. Các hạn nộp liên quan có thể được hiển thị cùng lịch công việc.'),
('guide-chat','ALL','/chat','Trò chuyện trong lớp',23,ARRAY['chat','trò chuyện','tin nhắn','mất kết nối'],
 'Mở Trò chuyện, chọn phòng tương ứng với lớp rồi nhập và gửi tin nhắn. Trạng thái kết nối phải hiển thị đã kết nối; nếu báo mất kết nối, tải lại trang và kiểm tra kết nối mạng. Tin nhắn chỉ nên xuất hiện một lần và có thời gian hợp lệ.'),
('guide-notifications','ALL','/notifications','Thông báo',25,ARRAY['thông báo','email','sms','push'],
 'Mở Thông báo để xem các cập nhật của hệ thống. Tùy cấu hình quản trị, thông báo có thể được gửi trên web, email, SMS hoặc web push. Người dùng nên kiểm tra cài đặt liên hệ và trạng thái đã đọc khi không thấy thông báo mong đợi.'),
('guide-students','teacher','/students','Quản lý hồ sơ học sinh',11,ARRAY['học sinh','hồ sơ học sinh','tạo học sinh','reset mật khẩu'],
 'Mở Học sinh để tìm, tạo và quản lý hồ sơ học sinh. Sau khi tạo, thêm học sinh vào lớp tại tab Học sinh của lớp. Khi cần đặt lại mật khẩu theo quyền được cấp, dùng thao tác quản trị tương ứng và yêu cầu người dùng đổi mật khẩu sau lần đăng nhập đầu tiên.'),
('guide-schools','teacher','/schools','Quản lý trường học',12,ARRAY['trường học','school','đơn vị'],
 'Mở Trường học để xem và quản lý đơn vị trường gắn với tài khoản hoặc workspace. Chọn trường để xem thông tin và các thao tác được phân quyền. Chỉ quản trị viên hoặc người có quyền phù hợp mới thay đổi được cấu hình đơn vị.'),
('guide-workspaces','ALL','/workspaces','Chuyển workspace',26,ARRAY['workspace','không gian làm việc','chuyển trường'],
 'Mở Workspace để xem các không gian làm việc mà tài khoản được tham gia. Chọn workspace cần sử dụng; dữ liệu lớp, học sinh và quyền có thể thay đổi theo workspace hiện tại. Kiểm tra workspace đang chọn nếu không tìm thấy dữ liệu mong đợi.'),
('guide-subscription','ALL','/subscription','Gói sử dụng và hạn mức',27,ARRAY['gói','subscription','hạn mức','nâng cấp'],
 'Mở Gói sử dụng để xem trạng thái gói và các hạn mức hiện tại. Các giới hạn AI, email hoặc SMS còn phụ thuộc chính sách hệ thống do quản trị viên đặt. Liên hệ quản trị khi cần thay đổi gói hoặc khi một hạn mức đã hết.'),
('guide-settings','ALL','/settings','Cài đặt tài khoản và đổi mật khẩu',28,ARRAY['cài đặt','đổi mật khẩu','mật khẩu','tài khoản'],
 'Mở Cài đặt để cập nhật thông tin tài khoản và đổi mật khẩu. Khi nhập mật khẩu có thể dùng biểu tượng con mắt để hiện hoặc ẩn nội dung. Chọn mật khẩu mạnh, lưu thay đổi và đăng nhập lại nếu hệ thống yêu cầu.'),
('guide-ai-assistant','ALL','/ai','Trợ lý hướng dẫn sử dụng',24,ARRAY['hướng dẫn','trợ lý','rag','ai hỏi đáp'],
 'Mở Hướng dẫn sử dụng, nhập câu hỏi mô tả chức năng cần trợ giúp rồi gửi. Trợ lý tìm các mục liên quan trong tài liệu hướng dẫn và trả lời kèm phần Tham khảo. Dùng liên kết Mở tính năng để đi tới màn hình tương ứng hoặc tải tài liệu gốc để xem đúng số slide được dẫn.'),
('guide-login-reset','ALL','/login','Đăng nhập và quên mật khẩu',2,ARRAY['đăng nhập','quên mật khẩu','reset mật khẩu','xác minh email'],
 'Tại màn hình đăng nhập, nhập email và mật khẩu; dùng biểu tượng con mắt để kiểm tra mật khẩu đang nhập. Nếu quên mật khẩu, chọn luồng đặt lại mật khẩu và làm theo liên kết xác minh. Ở môi trường phát triển, liên kết xác minh/reset có thể được in ra log để thử nghiệm.'),
('guide-help-more','ALL','/more','Các chức năng khác và hỗ trợ',29,ARRAY['hỗ trợ','trợ giúp','chức năng khác','lỗi'],
 'Mở mục Thêm để truy cập các chức năng bổ sung được phân quyền. Khi gặp lỗi, ghi lại màn hình, thời điểm, thao tác vừa thực hiện và thông báo lỗi; sau đó gửi cho quản trị viên. Không gửi mật khẩu, khóa API hoặc dữ liệu nhạy cảm trong nội dung hỗ trợ.');

INSERT INTO wa_articles(slug, role_scope, route_key, status, keywords)
SELECT slug, role_scope, route_key, 'PUBLISHED', keywords FROM wa_guide_seed
ON CONFLICT (slug) DO UPDATE SET
  role_scope=EXCLUDED.role_scope, route_key=EXCLUDED.route_key,
  status='PUBLISHED', keywords=EXCLUDED.keywords, updated_at=now();

INSERT INTO wa_article_versions(
  article_id, version, body, locale, published_at, title, reference_label,
  source_document, source_url, slide_number
)
SELECT a.id, COALESCE((SELECT max(v.version) FROM wa_article_versions v WHERE v.article_id=a.id),0)+1,
       s.body, 'vi', now(), s.title, 'Slide ' || s.slide_number || ' · ' || s.title,
       'Hướng dẫn sử dụng Lớp Học Trực Tuyến',
       '/docs/Huong-dan-su-dung-LopHocTrucTuyen.pdf#page=' || s.slide_number,
       s.slide_number
FROM wa_guide_seed s JOIN wa_articles a ON a.slug=s.slug;

UPDATE wa_articles a SET current_version_id = latest.id, updated_at=now()
FROM (
  SELECT DISTINCT ON (article_id) id, article_id
  FROM wa_article_versions ORDER BY article_id, version DESC
) latest
WHERE a.id=latest.article_id AND a.slug IN (SELECT slug FROM wa_guide_seed);
INSERT INTO schema_migrations(name) VALUES ('026_user_guide_rag_references.sql');

-- ---------------------------------------------------------------------
-- Migration: 027_knowledge_library.sql
-- ---------------------------------------------------------------------
CREATE TABLE knowledge_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  category text NOT NULL CHECK (category IN ('EDUCATION','LEGAL','OTHER')),
  issuer text,
  document_number text,
  effective_date date,
  source_url text,
  original_name text NOT NULL,
  storage_path text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','ARCHIVED')),
  chunk_count integer NOT NULL DEFAULT 0,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX knowledge_documents_status_category_idx ON knowledge_documents(status, category);

CREATE TABLE knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  normalized_content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(document_id, chunk_index)
);
CREATE INDEX knowledge_chunks_search_idx ON knowledge_chunks
  USING gin(to_tsvector('simple', normalized_content));
INSERT INTO schema_migrations(name) VALUES ('027_knowledge_library.sql');

-- ---------------------------------------------------------------------
-- Migration: 028_ai_routing_matrix.sql
-- ---------------------------------------------------------------------
-- Complete AI routing matrix for every active subscription tier.
INSERT INTO plan_versions(plan_id,version,annual_price_vnd,status,effective_at)
SELECT p.id,1,NULL,'ACTIVE',now() FROM subscription_plans p
WHERE p.code IN ('VIP','SUPER_VIP')
  AND NOT EXISTS (SELECT 1 FROM plan_versions v WHERE v.plan_id=p.id AND v.status='ACTIVE');

WITH defaults(plan_code,capability,provider,model,quota_units) AS (VALUES
 ('FREE','WEB_ASSISTANT','LOCAL',NULL,1000),
 ('FREE','QUESTION_GENERATION','LOCAL',NULL,100),
 ('FREE','EXAM_GENERATION','LOCAL',NULL,30),
 ('FREE','ASSIST_TEXT','LOCAL',NULL,100),
 ('FREE','GRADE_TEXT','LOCAL',NULL,100),
 ('FREE','GRADE_VISION','DISABLED',NULL,0),
 ('VIP','WEB_ASSISTANT','LOCAL',NULL,5000),
 ('VIP','QUESTION_GENERATION','OPENAI',NULL,500),
 ('VIP','EXAM_GENERATION','OPENAI',NULL,150),
 ('VIP','ASSIST_TEXT','LOCAL',NULL,1000),
 ('VIP','GRADE_TEXT','OPENAI',NULL,1000),
 ('VIP','GRADE_VISION','OPENAI',NULL,300),
 ('SUPER_VIP','WEB_ASSISTANT','OPENAI',NULL,10000),
 ('SUPER_VIP','QUESTION_GENERATION','OPENAI',NULL,2000),
 ('SUPER_VIP','EXAM_GENERATION','OPENAI',NULL,500),
 ('SUPER_VIP','ASSIST_TEXT','OPENAI',NULL,5000),
 ('SUPER_VIP','GRADE_TEXT','OPENAI',NULL,5000),
 ('SUPER_VIP','GRADE_VISION','OPENAI',NULL,2000)
)
INSERT INTO ai_routing_policies(plan_version_id,capability,provider,model,quota_units)
SELECT v.id,d.capability,d.provider,d.model,d.quota_units
FROM defaults d JOIN subscription_plans p ON p.code=d.plan_code
JOIN plan_versions v ON v.plan_id=p.id AND v.status='ACTIVE'
ON CONFLICT(plan_version_id,capability) DO NOTHING;
INSERT INTO schema_migrations(name) VALUES ('028_ai_routing_matrix.sql');

-- ---------------------------------------------------------------------
-- Migration: 029_v2_learning_flow.sql
-- ---------------------------------------------------------------------
-- 029: Hoàn thiện luồng học tập v2 (giao bài → nộp bài → chấm → bảng điểm → thông báo).
--
-- 1) Năm học cấp HỆ THỐNG: do quản trị hệ thống tạo trong trang Quản trị, áp dụng cho
--    các lớp không gắn với trường (lớp của giáo viên tự do). Giáo viên không tự tạo năm học/học kỳ.
--    Một năm học giờ thuộc tối đa một phạm vi: trường, workspace, hoặc hệ thống (cả hai NULL).
DO $$
DECLARE n text;
BEGIN
  FOR n IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'academic_years'::regclass AND contype = 'c'
              AND pg_get_constraintdef(oid) LIKE '%school_id IS NULL) <> (workspace_id IS NULL%'
  LOOP
    EXECUTE format('ALTER TABLE academic_years DROP CONSTRAINT %I', n);
  END LOOP;
END $$;
ALTER TABLE academic_years DROP CONSTRAINT IF EXISTS academic_year_scope_at_most_one;
ALTER TABLE academic_years ADD CONSTRAINT academic_year_scope_at_most_one CHECK (school_id IS NULL OR workspace_id IS NULL);
CREATE UNIQUE INDEX IF NOT EXISTS academic_year_system_code ON academic_years(code) WHERE school_id IS NULL AND workspace_id IS NULL;

-- 2) Mỗi lớp có ít nhất một "lớp bộ môn" (subject_class) để giao bài và ghi điểm.
INSERT INTO subject_classes(physical_class_id, subject_id, group_code)
SELECT c.id,
       COALESCE(
         (SELECT s.id FROM subjects s
           WHERE s.status = 'ACTIVE' AND (lower(s.name) = lower(trim(c.subject)) OR lower(s.code) = lower(trim(c.subject)))
           LIMIT 1),
         (SELECT id FROM subjects WHERE code = 'OTHER')),
       'MAIN'
  FROM classes c
 WHERE NOT EXISTS (SELECT 1 FROM subject_classes sc WHERE sc.physical_class_id = c.id)
   AND EXISTS (SELECT 1 FROM subjects WHERE code = 'OTHER');

-- 3) Cột điểm trong bảng điểm gắn với bài giao (điểm chấm xong tự lên bảng điểm).
ALTER TABLE assessments ADD COLUMN IF NOT EXISTS assignment_id uuid REFERENCES assignments(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS assessments_assignment ON assessments(assignment_id) WHERE assignment_id IS NOT NULL;

-- 4) Quan hệ phụ huynh – học sinh: ghi nhận ai yêu cầu và từ nguồn nào (nhập file, thêm tay, vào lớp bằng mã).
ALTER TABLE student_guardians ADD COLUMN IF NOT EXISTS requested_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE student_guardians ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'MANUAL';
ALTER TABLE student_guardians DROP CONSTRAINT IF EXISTS student_guardians_source_check;
ALTER TABLE student_guardians ADD CONSTRAINT student_guardians_source_check CHECK (source IN ('MANUAL','IMPORT','JOIN_CODE'));

-- 5) Điểm từng câu của một lần nộp (tự chấm / AI đề xuất / giáo viên chấm).
CREATE TABLE IF NOT EXISTS submission_question_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_version_id uuid NOT NULL REFERENCES submission_versions(id) ON DELETE RESTRICT,
  question_id uuid NOT NULL REFERENCES assignment_questions(id) ON DELETE RESTRICT,
  source text NOT NULL CHECK (source IN ('auto','ai','teacher')),
  score numeric NOT NULL CHECK (score >= 0),
  max_score numeric,
  feedback text,
  details jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS submission_question_scores_lookup
  ON submission_question_scores(submission_version_id, question_id, source, created_at DESC);

-- 6) Yêu cầu liên kết tài khoản: ai khởi tạo (phụ huynh nhập mã mời, hay giáo viên ghép hồ sơ).
--    Bên còn lại xác nhận: giáo viên duyệt yêu cầu của phụ huynh; phụ huynh xác nhận yêu cầu của giáo viên.
ALTER TABLE account_link_requests ADD COLUMN IF NOT EXISTS initiated_by text NOT NULL DEFAULT 'ACCOUNT';
ALTER TABLE account_link_requests DROP CONSTRAINT IF EXISTS account_link_requests_initiated_by_check;
ALTER TABLE account_link_requests ADD CONSTRAINT account_link_requests_initiated_by_check CHECK (initiated_by IN ('ACCOUNT','STAFF'));
ALTER TABLE account_link_requests ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id) ON DELETE SET NULL;
INSERT INTO schema_migrations(name) VALUES ('029_v2_learning_flow.sql');

-- ---------------------------------------------------------------------
-- Migration: 030_exam_answer_key.sql
-- ---------------------------------------------------------------------
-- Đáp án / hướng dẫn chấm do AI sinh khi xuất đề ra DOCX/PDF, lưu theo TỪNG CÂU HỎI
-- để mỗi câu chỉ phải nhờ AI giải một lần (dùng lại cho mọi đề chứa câu đó).
-- Khóa theo phiên bản câu hỏi: sửa nội dung câu → phiên bản mới → AI giải lại riêng câu đó.
-- points: chỉ dùng cho câu tự luận (các bước chấm chia theo điểm của câu); trắc nghiệm để NULL.
-- Không ghi vào question_versions.correct_answer để đáp án AI không tự động dùng khi chấm bài.
CREATE TABLE IF NOT EXISTS question_answer_keys (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_version_id uuid NOT NULL REFERENCES question_versions(id) ON DELETE CASCADE,
  points              numeric(6,2),
  answer              text,
  steps               jsonb,
  model               text,
  created_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS question_answer_keys_unique ON question_answer_keys(question_version_id, (COALESCE(points, -1)));
INSERT INTO schema_migrations(name) VALUES ('030_exam_answer_key.sql');

-- ---------------------------------------------------------------------
-- Migration: 031_subject_catalog.sql
-- ---------------------------------------------------------------------
-- 031: Danh mục môn học chuẩn theo Chương trình GDPT 2018 (cấp 1 Tiểu học, cấp 2 THCS, cấp 3 THPT).
-- Lớp học, đề thi và câu hỏi chỉ được chọn môn trong danh mục này (không gõ tự do nữa).
--   levels  : các cấp học có môn này (1 = lớp 1–5, 2 = lớp 6–9, 3 = lớp 10–12)
--   aliases : các cách viết cũ/khác để ghép dữ liệu đã nhập tự do trước đây (so khớp chữ thường)

ALTER TABLE subjects ADD COLUMN IF NOT EXISTS levels smallint[] NOT NULL DEFAULT '{1,2,3}';
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 100;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS aliases text[] NOT NULL DEFAULT '{}';

INSERT INTO subjects(code, name, levels, sort_order, aliases, status) VALUES
  ('VIETNAMESE',        'Tiếng Việt',                         '{1}',     10, '{"tieng viet","tiếng việt"}', 'ACTIVE'),
  ('LITERATURE',        'Ngữ văn',                            '{2,3}',   11, '{"văn","ngữ văn","van","ngu van","văn học"}', 'ACTIVE'),
  ('MATH',              'Toán',                               '{1,2,3}', 20, '{"toán học","toan","toan hoc","math","maths","mathematics"}', 'ACTIVE'),
  ('ENGLISH',           'Tiếng Anh',                          '{1,2,3}', 30, '{"anh","anh văn","tiếng anh","tieng anh","english","ngoại ngữ","ngoại ngữ 1"}', 'ACTIVE'),
  ('FOREIGN_LANGUAGE_2','Ngoại ngữ 2',                        '{2,3}',   31, '{"ngoại ngữ 2"}', 'ACTIVE'),
  ('MORAL',             'Đạo đức',                            '{1}',     40, '{"dao duc"}', 'ACTIVE'),
  ('NATURE_SOCIETY',    'Tự nhiên và Xã hội',                 '{1}',     41, '{"tự nhiên xã hội","tự nhiên & xã hội","tnxh"}', 'ACTIVE'),
  ('SCIENCE',           'Khoa học',                           '{1}',     42, '{"khoa hoc","science"}', 'ACTIVE'),
  ('HISTORY_GEOGRAPHY', 'Lịch sử và Địa lí',                  '{1,2}',   43, '{"lịch sử và địa lý","lịch sử - địa lí","lịch sử - địa lý","lịch sử & địa lí","sử địa"}', 'ACTIVE'),
  ('NATURAL_SCIENCE',   'Khoa học tự nhiên',                  '{2}',     44, '{"khtn","khoa hoc tu nhien"}', 'ACTIVE'),
  ('PHYSICS',           'Vật lí',                             '{3}',     50, '{"vật lý","vat li","vat ly","lý","lí","physics"}', 'ACTIVE'),
  ('CHEMISTRY',         'Hóa học',                            '{3}',     51, '{"hoá học","hóa","hoá","hoa hoc","chemistry"}', 'ACTIVE'),
  ('BIOLOGY',           'Sinh học',                           '{3}',     52, '{"sinh","sinh hoc","biology"}', 'ACTIVE'),
  ('HISTORY',           'Lịch sử',                            '{3}',     53, '{"sử","lich su","history"}', 'ACTIVE'),
  ('GEOGRAPHY',         'Địa lí',                             '{3}',     54, '{"địa lý","địa","dia li","dia ly","geography"}', 'ACTIVE'),
  ('CIVIC_EDUCATION',   'Giáo dục công dân',                  '{2}',     60, '{"gdcd","giao duc cong dan"}', 'ACTIVE'),
  ('ECONOMICS_LAW',     'Giáo dục kinh tế và pháp luật',      '{3}',     61, '{"gdktpl","giáo dục kinh tế & pháp luật","kinh tế pháp luật"}', 'ACTIVE'),
  ('INFORMATICS',       'Tin học',                            '{1,2,3}', 70, '{"tin","tin hoc","informatics","tin học và công nghệ"}', 'ACTIVE'),
  ('TECHNOLOGY',        'Công nghệ',                          '{1,2,3}', 71, '{"cong nghe","technology"}', 'ACTIVE'),
  ('PHYSICAL_EDUCATION','Giáo dục thể chất',                  '{1,2,3}', 80, '{"thể dục","gdtc","the duc"}', 'ACTIVE'),
  ('DEFENSE_SECURITY',  'Giáo dục quốc phòng và an ninh',     '{3}',     81, '{"gdqp","gdqp-an","quốc phòng","giáo dục quốc phòng - an ninh"}', 'ACTIVE'),
  ('MUSIC',             'Âm nhạc',                            '{1,2,3}', 90, '{"am nhac","nhạc","music"}', 'ACTIVE'),
  ('FINE_ARTS',         'Mĩ thuật',                           '{1,2,3}', 91, '{"mỹ thuật","my thuat","mi thuat","art"}', 'ACTIVE'),
  ('EXPERIENTIAL',      'Hoạt động trải nghiệm, hướng nghiệp','{1,2,3}', 95, '{"hoạt động trải nghiệm","hđtn","hoạt động trải nghiệm hướng nghiệp"}', 'ACTIVE'),
  ('LOCAL_EDUCATION',   'Nội dung giáo dục địa phương',       '{1,2,3}', 96, '{"giáo dục địa phương","gdđp"}', 'ACTIVE'),
  ('ETHNIC_LANGUAGE',   'Tiếng dân tộc thiểu số',             '{1,2,3}', 97, '{}', 'ACTIVE')
ON CONFLICT (code) DO UPDATE
  SET name = EXCLUDED.name, levels = EXCLUDED.levels, sort_order = EXCLUDED.sort_order,
      aliases = EXCLUDED.aliases, status = 'ACTIVE';

-- "Khác" chỉ còn để giữ dữ liệu cũ không ghép được; không cho chọn mới.
UPDATE subjects SET status = 'INACTIVE', sort_order = 999 WHERE code = 'OTHER';

-- Liên kết lớp / đề / câu hỏi với danh mục môn.
ALTER TABLE classes   ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES subjects(id) ON DELETE RESTRICT;
ALTER TABLE exams     ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES subjects(id) ON DELETE RESTRICT;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES subjects(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS questions_subject ON questions(workspace_id, subject_id);

-- Ghép dữ liệu cũ (tên tự do) vào danh mục: theo tên, mã hoặc cách viết khác; chuẩn hoá lại tên.
CREATE TEMP TABLE subject_match AS
SELECT DISTINCT ON (k.key) k.key, s.id, s.name
  FROM subjects s
  CROSS JOIN LATERAL (SELECT lower(s.name) AS key UNION SELECT lower(s.code) UNION SELECT lower(a) FROM unnest(s.aliases) a) k
 WHERE s.status = 'ACTIVE'
 ORDER BY k.key, s.sort_order;

UPDATE classes c SET subject_id = m.id, subject = m.name
  FROM subject_match m WHERE c.subject_id IS NULL AND lower(trim(c.subject)) = m.key;
UPDATE exams e SET subject_id = m.id, subject = m.name
  FROM subject_match m WHERE e.subject_id IS NULL AND lower(trim(e.subject)) = m.key;
UPDATE questions q SET subject_id = m.id, subject = m.name
  FROM subject_match m WHERE q.subject_id IS NULL AND lower(trim(q.subject)) = m.key;

-- Lớp bộ môn chính đang tạm gắn "Khác" thì chuyển sang môn thật của lớp (nếu không trùng).
UPDATE subject_classes sc SET subject_id = c.subject_id, updated_at = now()
  FROM classes c
 WHERE sc.physical_class_id = c.id AND sc.group_code = 'MAIN' AND c.subject_id IS NOT NULL
   AND sc.subject_id = (SELECT id FROM subjects WHERE code = 'OTHER')
   AND NOT EXISTS (SELECT 1 FROM subject_classes x WHERE x.physical_class_id = c.id AND x.subject_id = c.subject_id AND x.group_code = 'MAIN');

DROP TABLE subject_match;
INSERT INTO schema_migrations(name) VALUES ('031_subject_catalog.sql');

-- ---------------------------------------------------------------------
-- Migration: 032_subject_with_grade.sql
-- ---------------------------------------------------------------------
-- 032: Ghép tiếp dữ liệu môn cũ dạng "Toán 8", "toán lớp 9": tách số khối ra cột grade_level
-- (nếu đang trống) và gắn môn vào danh mục.
CREATE TEMP TABLE subject_match AS
SELECT DISTINCT ON (k.key) k.key, s.id, s.name
  FROM subjects s
  CROSS JOIN LATERAL (SELECT lower(s.name) AS key UNION SELECT lower(s.code) UNION SELECT lower(a) FROM unnest(s.aliases) a) k
 WHERE s.status = 'ACTIVE'
 ORDER BY k.key, s.sort_order;

-- phần tên môn và số khối của một giá trị dạng "<môn> [lớp|khối] <số>"
CREATE TEMP TABLE subject_split AS
SELECT v, lower(trim(m[1])) AS base, m[2]::int AS grade
  FROM (SELECT DISTINCT subject AS v FROM classes WHERE subject_id IS NULL
        UNION SELECT DISTINCT subject FROM exams WHERE subject_id IS NULL
        UNION SELECT DISTINCT subject FROM questions WHERE subject_id IS NULL) x
  CROSS JOIN LATERAL regexp_match(trim(v), '^(.*?)\s*(?:lớp|khối|lop|khoi)?\s*(\d{1,2})$', 'i') AS m
 WHERE v IS NOT NULL AND m IS NOT NULL AND m[2]::int BETWEEN 1 AND 12;

UPDATE classes t SET subject_id = m.id, subject = m.name, grade_level = COALESCE(NULLIF(t.grade_level, ''), sp.grade::text)
  FROM subject_split sp JOIN subject_match m ON m.key = sp.base
 WHERE t.subject_id IS NULL AND t.subject = sp.v;
UPDATE exams t SET subject_id = m.id, subject = m.name, grade_level = COALESCE(NULLIF(t.grade_level, ''), sp.grade::text)
  FROM subject_split sp JOIN subject_match m ON m.key = sp.base
 WHERE t.subject_id IS NULL AND t.subject = sp.v;
UPDATE questions t SET subject_id = m.id, subject = m.name, grade_level = COALESCE(NULLIF(t.grade_level, ''), sp.grade::text)
  FROM subject_split sp JOIN subject_match m ON m.key = sp.base
 WHERE t.subject_id IS NULL AND t.subject = sp.v;

DROP TABLE subject_split;
DROP TABLE subject_match;
INSERT INTO schema_migrations(name) VALUES ('032_subject_with_grade.sql');

-- ---------------------------------------------------------------------
-- Migration: 033_notification_channel_policies.sql
-- ---------------------------------------------------------------------
-- 033: Quản trị hệ thống quyết định mỗi loại thông báo được gửi qua kênh nào.
-- Thông báo trên web (trong ứng dụng) luôn có. Email / SMS / thông báo đẩy trình duyệt mặc định TẮT.
-- Người dùng vẫn có thể tự tắt bớt một kênh đã được bật (notification_preferences).
CREATE TABLE IF NOT EXISTS notification_channel_policies (
  event_type  text PRIMARY KEY,
  label       text NOT NULL,
  audience    text NOT NULL DEFAULT '',
  sort_order  integer NOT NULL DEFAULT 100,
  email       boolean NOT NULL DEFAULT false,
  sms         boolean NOT NULL DEFAULT false,
  web_push    boolean NOT NULL DEFAULT false,
  updated_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO notification_channel_policies(event_type, label, audience, sort_order) VALUES
  ('assignment',        'Có bài tập / bài kiểm tra mới được giao',         'Học sinh, phụ huynh', 10),
  ('reminder',          'Nhắc hạn nộp bài',                                 'Học sinh, phụ huynh', 11),
  ('graded',            'Bài làm đã có điểm',                               'Học sinh, phụ huynh', 12),
  ('submission',        'Học sinh / phụ huynh đã nộp bài',                  'Giáo viên',           13),
  ('exam_review',       'Đề thi cần duyệt / kết quả duyệt đề',              'Giáo viên',           20),
  ('class_join',        'Học sinh vào lớp bằng mã lớp',                     'Giáo viên',           30),
  ('guardian_request',  'Phụ huynh xin liên kết với học sinh',              'Giáo viên',           31),
  ('guardian',          'Kết quả duyệt yêu cầu làm phụ huynh',              'Phụ huynh',           32),
  ('guardian_link',     'Lời mời / kết quả liên kết tài khoản phụ huynh',   'Phụ huynh, giáo viên', 33),
  ('student_link',      'Lời mời / kết quả liên kết tài khoản học sinh',    'Học sinh, giáo viên', 34),
  ('invite',            'Lời mời tham gia không gian làm việc',             'Mọi người dùng',      40),
  ('friend',            'Lời mời kết bạn / chấp nhận kết bạn',              'Mọi người dùng',      50),
  ('calendar_reminder', 'Nhắc lịch (lịch dạy, sự kiện)',                    'Người tạo lịch',      60),
  ('campaign',          'Thông báo chiến dịch do giáo viên/nhà trường gửi', 'Học sinh, phụ huynh', 70),
  ('subscription',      'Gói tài khoản (duyệt, từ chối, hết hạn)',          'Người dùng, quản trị', 80)
ON CONFLICT (event_type) DO NOTHING;
INSERT INTO schema_migrations(name) VALUES ('033_notification_channel_policies.sql');

-- ---------------------------------------------------------------------
-- Migration: 034_exam_share_code.sql
-- ---------------------------------------------------------------------
-- 034: Mỗi đề có một mã chia sẻ (bên cạnh id nội bộ), dạng DE-XXXXXX, không trùng trên toàn hệ thống.
-- Giáo viên khác nhập mã trong Kho đề thi để xem và sao chép đề đã xuất bản.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS share_code text;

CREATE OR REPLACE FUNCTION gen_exam_share_code() RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- bỏ 0/O, 1/I để dễ đọc
  code text;
BEGIN
  LOOP
    code := 'DE-';
    FOR i IN 1..6 LOOP
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM exams WHERE share_code = code);
  END LOOP;
  RETURN code;
END $$;

CREATE OR REPLACE FUNCTION exams_set_share_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.share_code IS NULL THEN NEW.share_code := gen_exam_share_code(); END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS exams_share_code ON exams;
CREATE TRIGGER exams_share_code BEFORE INSERT ON exams FOR EACH ROW EXECUTE FUNCTION exams_set_share_code();

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM exams WHERE share_code IS NULL LOOP
    UPDATE exams SET share_code = gen_exam_share_code() WHERE id = r.id;
  END LOOP;
END $$;

ALTER TABLE exams ALTER COLUMN share_code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS exams_share_code_unique ON exams(share_code);
INSERT INTO schema_migrations(name) VALUES ('034_exam_share_code.sql');

-- ---------------------------------------------------------------------
-- Migration: 035_exam_bookmarks.sql
-- ---------------------------------------------------------------------
-- 035: "Lưu đề" — đánh dấu đề đã xuất bản của người khác để hiện trong Kho đề của mình (không sao chép).
--      Thời điểm xuất bản của đề (để quản trị lọc theo thời gian xuất bản).
CREATE TABLE IF NOT EXISTS exam_bookmarks (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id    uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, exam_id)
);
CREATE INDEX IF NOT EXISTS exam_bookmarks_exam ON exam_bookmarks(exam_id);

ALTER TABLE exams ADD COLUMN IF NOT EXISTS published_at timestamptz;
UPDATE exams SET published_at = COALESCE(reviewed_at, updated_at, created_at) WHERE status = 'published' AND published_at IS NULL;
CREATE INDEX IF NOT EXISTS exams_published_at ON exams(published_at) WHERE status = 'published';
INSERT INTO schema_migrations(name) VALUES ('035_exam_bookmarks.sql');

-- ---------------------------------------------------------------------
-- Migration: 036_ai_routing_fallback.sql
-- ---------------------------------------------------------------------
-- 036: Định tuyến AI hai tầng. Tầng 1 (provider + quota) dùng trước; hết quota tầng 1 thì dùng tầng 2.
-- Ví dụ: tầng 1 = OpenAI 20 lượt/tháng (mất phí), tầng 2 = AI Local 200 lượt/tháng.
-- Lượt dùng tầng 2 đếm riêng trong ai_usage_counters với capability '<CAP>:FALLBACK'.
-- Model luôn lấy theo cấu hình máy chủ (ENV), không đặt trên web nữa.
ALTER TABLE ai_routing_policies ADD COLUMN IF NOT EXISTS fallback_provider text NOT NULL DEFAULT 'DISABLED';
ALTER TABLE ai_routing_policies ADD COLUMN IF NOT EXISTS fallback_quota_units bigint NOT NULL DEFAULT 0;
ALTER TABLE ai_routing_policies DROP CONSTRAINT IF EXISTS ai_routing_fallback_provider_check;
ALTER TABLE ai_routing_policies ADD CONSTRAINT ai_routing_fallback_provider_check CHECK (fallback_provider IN ('DISABLED','LOCAL','OPENAI'));
ALTER TABLE ai_routing_policies DROP CONSTRAINT IF EXISTS ai_routing_fallback_quota_check;
ALTER TABLE ai_routing_policies ADD CONSTRAINT ai_routing_fallback_quota_check CHECK (fallback_quota_units >= 0);
UPDATE ai_routing_policies SET model = NULL WHERE model IS NOT NULL;

-- Sổ lượt AI theo job (chấm bài nền): chọn tầng theo provider của job.
CREATE OR REPLACE FUNCTION reserve_ai_usage_from_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plan_version uuid; pol ai_routing_policies%ROWTYPE; quota bigint; counter_key text; period text; current_used bigint; current_reserved bigint;
BEGIN
  SELECT COALESCE((SELECT s.plan_version_id FROM account_subscriptions s WHERE s.account_id=NEW.account_id AND s.state='ACTIVE' AND s.starts_at<=now() AND (s.ends_at IS NULL OR s.ends_at>now()) ORDER BY s.starts_at DESC LIMIT 1),(SELECT v.id FROM plan_versions v JOIN subscription_plans p ON p.id=v.plan_id WHERE p.code='FREE' AND v.status='ACTIVE' ORDER BY v.version DESC LIMIT 1)) INTO plan_version;
  SELECT * INTO pol FROM ai_routing_policies WHERE plan_version_id=plan_version AND capability=NEW.capability;
  IF NOT FOUND THEN RAISE EXCEPTION 'FEATURE_NOT_INCLUDED' USING ERRCODE='P0001'; END IF;
  IF pol.provider=NEW.provider AND pol.provider<>'DISABLED' THEN quota:=pol.quota_units; counter_key:=NEW.capability;
  ELSIF pol.fallback_provider=NEW.provider AND pol.fallback_provider<>'DISABLED' THEN quota:=pol.fallback_quota_units; counter_key:=NEW.capability||':FALLBACK';
  ELSE RAISE EXCEPTION 'FEATURE_NOT_INCLUDED' USING ERRCODE='P0001';
  END IF;
  period:=to_char((now() AT TIME ZONE 'UTC'),'YYYY-MM');
  INSERT INTO ai_usage_counters(account_id,capability,period_key) VALUES(NEW.account_id,counter_key,period) ON CONFLICT DO NOTHING;
  SELECT used,reserved INTO current_used,current_reserved FROM ai_usage_counters WHERE account_id=NEW.account_id AND capability=counter_key AND period_key=period FOR UPDATE;
  IF current_used+current_reserved+ceil(NEW.units_reserved)::bigint>quota THEN RAISE EXCEPTION 'AI_QUOTA_EXCEEDED' USING ERRCODE='P0001'; END IF;
  UPDATE ai_usage_counters SET reserved=reserved+ceil(NEW.units_reserved)::bigint,row_version=row_version+1 WHERE account_id=NEW.account_id AND capability=counter_key AND period_key=period;
  INSERT INTO ai_usage_reservations(job_id,account_id,capability,period_key,reserved_units) VALUES(NEW.job_id,NEW.account_id,counter_key,period,ceil(NEW.units_reserved)::bigint);
  RETURN NEW;
END $$;
INSERT INTO schema_migrations(name) VALUES ('036_ai_routing_fallback.sql');

-- ---------------------------------------------------------------------
-- Migration: 037_self_grading.sql
-- ---------------------------------------------------------------------
-- 037: "Chấm bài tự do" trong trang Trợ lý: học sinh / phụ huynh (và giáo viên) chụp ảnh bài làm,
-- AI chấm, cho điểm ước lượng và phân tích điểm mạnh / lỗi sai / gợi ý ôn tập. Lưu lịch sử để xem lại.
CREATE TABLE IF NOT EXISTS self_grading_sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject      text,
  grade_level  text,
  note         text,
  images       text[] NOT NULL DEFAULT '{}',
  result       jsonb NOT NULL,
  provider     text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS self_grading_user ON self_grading_sessions(user_id, created_at DESC);
INSERT INTO schema_migrations(name) VALUES ('037_self_grading.sql');

-- ---------------------------------------------------------------------
-- Migration: 038_friends_community.sql
-- ---------------------------------------------------------------------
-- 038: Kết bạn (để tìm nhau và nhắn tin riêng) + kênh chat cộng đồng (giáo viên và phụ huynh; không có học sinh).
CREATE TABLE IF NOT EXISTS friendships (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_low   uuid NOT NULL,
  account_high  uuid NOT NULL,
  status        text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  responded_at  timestamptz,
  CHECK (requester_id <> addressee_id),
  CHECK (account_low < account_high),
  UNIQUE (account_low, account_high)
);
CREATE INDEX IF NOT EXISTS friendships_addressee ON friendships(addressee_id, status);
CREATE INDEX IF NOT EXISTS friendships_requester ON friendships(requester_id, status);

-- Kênh cộng đồng: một phòng duy nhất, kind = COMMUNITY.
ALTER TABLE chat_rooms DROP CONSTRAINT IF EXISTS chat_rooms_kind_check;
ALTER TABLE chat_rooms ADD CONSTRAINT chat_rooms_kind_check CHECK (kind IN ('SCHOOL','CLASS','DM','COMMUNITY'));
CREATE UNIQUE INDEX IF NOT EXISTS chat_rooms_single_community ON chat_rooms(kind) WHERE kind = 'COMMUNITY';
INSERT INTO chat_rooms(kind) SELECT 'COMMUNITY' WHERE NOT EXISTS (SELECT 1 FROM chat_rooms WHERE kind = 'COMMUNITY');
INSERT INTO schema_migrations(name) VALUES ('038_friends_community.sql');

-- ---------------------------------------------------------------------
-- Migration: 039_ui_screen_visibility.sql
-- ---------------------------------------------------------------------
-- Global screen visibility for non-system-admin accounts.
-- Missing rows are treated as visible, preserving the current UI by default.
CREATE TABLE ui_screen_settings (
  screen_key text PRIMARY KEY,
  visible_to_users boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO ui_screen_settings(screen_key, visible_to_users) VALUES
  ('dashboard', true), ('classes', true), ('students', true), ('schools', true),
  ('identity', true), ('teaching', true), ('calendar', true),
  ('question_bank', true), ('exam_bank', true), ('ai_exam', true),
  ('assignments', true), ('grading', true), ('reports', true),
  ('notifications', true), ('chat', true), ('ai_assistant', true),
  ('organization', true), ('workspaces', true), ('subscription', true),
  ('settings', true), ('student_home', true), ('student_classes', true),
  ('student_grades', true), ('student_assignments', true)
ON CONFLICT (screen_key) DO NOTHING;
INSERT INTO schema_migrations(name) VALUES ('039_ui_screen_visibility.sql');

-- ---------------------------------------------------------------------
-- Migration: 040_exam_library_ai_origin_illustrations.sql
-- ---------------------------------------------------------------------
-- Searchable public exam library, AI provenance and safe structured illustrations.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS content_origin text NOT NULL DEFAULT 'MANUAL'
  CHECK (content_origin IN ('MANUAL','AI'));
ALTER TABLE questions ADD COLUMN IF NOT EXISTS content_origin text NOT NULL DEFAULT 'MANUAL'
  CHECK (content_origin IN ('MANUAL','AI'));
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS content_origin text NOT NULL DEFAULT 'MANUAL'
  CHECK (content_origin IN ('MANUAL','AI'));
ALTER TABLE exams ADD COLUMN IF NOT EXISTS assessment_type text NOT NULL DEFAULT 'OTHER'
  CHECK (assessment_type IN ('PRACTICE','FIFTEEN_MINUTE','FORTY_FIVE_MINUTE','MIDTERM_1','FINAL_1','MIDTERM_2','FINAL_2','OTHER'));
ALTER TABLE question_versions ADD COLUMN IF NOT EXISTS illustration jsonb;

-- The project owner confirmed that all content existing before this release was AI-generated.
UPDATE exams SET content_origin = 'AI';
UPDATE questions SET content_origin = 'AI';
UPDATE assignments SET content_origin = 'AI';

UPDATE exams SET assessment_type = CASE
  WHEN lower(title) ~ '(15[ ]*phút|15[ ]*phut)' OR duration_minutes = 15 THEN 'FIFTEEN_MINUTE'
  WHEN lower(title) ~ '(45[ ]*phút|45[ ]*phut)' OR duration_minutes = 45 THEN 'FORTY_FIVE_MINUTE'
  WHEN lower(title) ~ '(giữa.*(kỳ|kì)[ ]*1|giua.*ki[ ]*1)' THEN 'MIDTERM_1'
  WHEN lower(title) ~ '((học|hoc).*(kỳ|kì)[ ]*1|cuối.*(kỳ|kì)[ ]*1)' THEN 'FINAL_1'
  WHEN lower(title) ~ '(giữa.*(kỳ|kì)[ ]*2|giua.*ki[ ]*2)' THEN 'MIDTERM_2'
  WHEN lower(title) ~ '((học|hoc).*(kỳ|kì)[ ]*2|cuối.*(kỳ|kì)[ ]*2)' THEN 'FINAL_2'
  WHEN kind = 'exercise' THEN 'PRACTICE'
  ELSE 'OTHER'
END;

CREATE INDEX IF NOT EXISTS exams_library_search
  ON exams(status, grade_level, subject_id, assessment_type, published_at DESC)
  WHERE status = 'published';
CREATE INDEX IF NOT EXISTS questions_source_workspace
  ON questions(workspace_id, source_question_id)
  WHERE source_question_id IS NOT NULL;
INSERT INTO schema_migrations(name) VALUES ('040_exam_library_ai_origin_illustrations.sql');

-- ---------------------------------------------------------------------
-- Migration: 041_exam_score_comment_box.sql
-- ---------------------------------------------------------------------
-- Tùy chọn hiển thị vùng giáo viên ghi điểm và lời phê trên tờ đề xuất ra file.
ALTER TABLE exams
  ADD COLUMN IF NOT EXISTS show_score_comment_box boolean NOT NULL DEFAULT false;
INSERT INTO schema_migrations(name) VALUES ('041_exam_score_comment_box.sql');

-- ---------------------------------------------------------------------
-- Migration: 042_chat_community_rooms_and_hourly_limit.sql
-- ---------------------------------------------------------------------
ALTER TABLE chat_rooms ADD COLUMN IF NOT EXISTS community_code text;
ALTER TABLE chat_rooms DROP CONSTRAINT IF EXISTS chat_rooms_community_code_check;
ALTER TABLE chat_rooms ADD CONSTRAINT chat_rooms_community_code_check
  CHECK (community_code IS NULL OR community_code IN ('GENERAL','TEACHERS','PARENTS','STUDENTS'));

DROP INDEX IF EXISTS chat_rooms_single_community;
UPDATE chat_rooms SET community_code='GENERAL' WHERE kind='COMMUNITY' AND community_code IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS chat_rooms_community_code_unique
  ON chat_rooms(community_code) WHERE kind='COMMUNITY';

INSERT INTO chat_rooms(kind, community_code) VALUES
  ('COMMUNITY','TEACHERS'), ('COMMUNITY','PARENTS'), ('COMMUNITY','STUDENTS')
ON CONFLICT (community_code) WHERE kind='COMMUNITY' DO NOTHING;

INSERT INTO chat_members(room_id, account_id, joined_seq)
SELECT r.id, u.id, GREATEST(r.next_seq - 50, 1)
FROM chat_rooms r JOIN users u ON
  (r.community_code='TEACHERS' AND u.account_type='teacher') OR
  (r.community_code='PARENTS' AND u.account_type='parent') OR
  (r.community_code='STUDENTS' AND u.account_type='student')
WHERE r.kind='COMMUNITY' AND u.status='active'
ON CONFLICT (room_id, account_id) DO UPDATE SET left_at=NULL;

CREATE INDEX IF NOT EXISTS chat_messages_sender_created_idx
  ON chat_messages(sender_id, created_at DESC);
INSERT INTO schema_migrations(name) VALUES ('042_chat_community_rooms_and_hourly_limit.sql');

-- ---------------------------------------------------------------------
-- Migration: 043_registration_terms_and_guide_refresh.sql
-- ---------------------------------------------------------------------
-- Ghi nhận sự đồng ý Điều khoản sử dụng khi người dùng tự đăng ký.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_version text,
  ADD COLUMN IF NOT EXISTS terms_accepted_ip inet;

-- Làm mới các mục RAG bị thay đổi lớn trong tài liệu hướng dẫn hiện hành.
CREATE TEMP TABLE wa_guide_refresh(slug text, title text, route_key text, keywords text[], body text, slide_number integer) ON COMMIT DROP;
INSERT INTO wa_guide_refresh VALUES
('guide-dashboard','Tổng quan và thao tác nhanh','/',ARRAY['trang chủ','ra đề','kho đề thi','chấm bài','điểm danh'],
 'Trang Tổng quan có các thao tác nhanh Ra đề, Kho đề thi, Chấm bài và Điểm danh. Ra đề mở quy trình thống nhất; Kho đề thi dùng để quản lý, tìm kiếm, lưu và tái sử dụng đề.',3),
('guide-exams','Kho đề thi và tái sử dụng đề','/exams',ARRAY['kho đề','tìm đề','lưu đề','nhân bản','giao nhiều lớp'],
 'Mở Kho đề thi để xem đề của mình và đề đã lưu. Dùng Tìm đề để lọc theo lớp, môn, loại kiểm tra và thời gian xuất bản. Đề đã xuất bản có thể giao cho nhiều lớp; nếu cần sửa nội dung, hãy nhân bản đề rồi chỉnh bản sao.',17),
('guide-ai-exam','Quy trình Ra đề thống nhất','/exams/ai',ARRAY['ra đề','tạo đề ai','tạo đề thủ công','tải đề','ma trận','docx','pdf','ảnh'],
 'Mở Ra đề và thực hiện từng bước. Bước 1 nhập thông tin hoặc tải đề DOCX, PDF, nhiều ảnh để AI phân tích. Bước 2 nhập nội dung kiến thức và chọn tạo bằng AI hay thủ công. Bước 3: với AI, nhập hoặc tải ma trận gồm chương, nội dung, dạng câu, mức độ, số câu và điểm; với thủ công, chọn hoặc tạo câu hỏi trong ngân hàng. Sau khi kiểm tra, cấu hình xáo trộn, tùy chọn ô Điểm và Nhận xét của giáo viên, rồi xuất bản hoặc tải DOCX/PDF.',19),
('guide-chat','Phòng chat và quy tắc sử dụng','/chat',ARRAY['chat','cộng đồng giáo viên','cộng đồng phụ huynh','nhóm bạn cùng tiến','100 tin'],
 'Màn hình Chat có phòng lớp, trường, chat riêng và các phòng cộng đồng theo vai trò: Cộng Đồng Giáo Viên, Cộng Đồng Phụ Huynh, Nhóm Bạn Cùng Tiến dành riêng cho học sinh. Mỗi tài khoản được gửi tối đa 100 tin trong 60 phút cộng gộp trên mọi kênh. Không chia sẻ mật khẩu, dữ liệu nhạy cảm, nội dung xúc phạm hoặc bắt nạt.',23),
('guide-registration-terms','Đăng ký và Điều khoản sử dụng','/register',ARRAY['đăng ký','điều khoản','quy định','đồng ý','nội dung cấm'],
 'Khi đăng ký, người dùng phải đọc và đồng ý Điều khoản sử dụng. Người dùng chịu trách nhiệm về nội dung đăng tải; không đăng nội dung chính trị, dung tục, trái thuần phong mỹ tục, thù ghét, quấy rối, tấn công hoặc bắt nạt; không gây hại, xâm nhập, phát tán mã độc; không khai thác thông tin cá nhân cho mục đích ngoài phạm vi được phép. Đề thi do người dùng tạo có thể được Lớp Học Trực Tuyến lưu trữ, biên tập, chia sẻ, cấp phép hoặc khai thác, kể cả cho mục đích thương mại theo Điều khoản.',32);

INSERT INTO wa_articles(slug,role_scope,route_key,status,keywords)
SELECT slug,'ALL',route_key,'PUBLISHED',keywords FROM wa_guide_refresh
ON CONFLICT(slug) DO UPDATE SET route_key=excluded.route_key,status='PUBLISHED',keywords=excluded.keywords,updated_at=now();

INSERT INTO wa_article_versions(article_id,version,body,locale,published_at,title,reference_label,source_document,source_url,slide_number)
SELECT a.id,COALESCE((SELECT max(v.version) FROM wa_article_versions v WHERE v.article_id=a.id),0)+1,
 r.body,'vi',now(),r.title,'Trang '||r.slide_number||' · '||r.title,
 'Hướng dẫn sử dụng Lớp Học Trực Tuyến','/docs/Huong-dan-su-dung-LopHocTrucTuyen.pdf#page='||r.slide_number,r.slide_number
FROM wa_guide_refresh r JOIN wa_articles a ON a.slug=r.slug;

UPDATE wa_articles a SET current_version_id=v.id,updated_at=now()
FROM (SELECT DISTINCT ON(article_id) id,article_id FROM wa_article_versions ORDER BY article_id,version DESC)v
WHERE a.id=v.article_id AND a.slug IN(SELECT slug FROM wa_guide_refresh);
INSERT INTO schema_migrations(name) VALUES ('043_registration_terms_and_guide_refresh.sql');

-- ---------------------------------------------------------------------
-- Migration: 044_class_qr_join_and_optional_phone.sql
-- ---------------------------------------------------------------------
-- users.phone is already nullable in the baseline schema.
CREATE OR REPLACE FUNCTION enforce_class_guardian_limits() RETURNS trigger AS $$
DECLARE over_limit boolean;
BEGIN
  IF NEW.status NOT IN ('PENDING', 'ACTIVE') THEN RETURN NEW; END IF;
  SELECT EXISTS (
    SELECT 1 FROM class_enrollments target_e
    JOIN class_enrollments sibling_e ON sibling_e.class_id=target_e.class_id AND sibling_e.status='active'
    JOIN student_guardians sibling_r ON sibling_r.student_id=sibling_e.student_id AND sibling_r.status IN ('PENDING','ACTIVE')
    WHERE target_e.student_id=NEW.student_id AND target_e.status='active'
      AND sibling_r.guardian_id=NEW.guardian_id AND sibling_r.id<>COALESCE(NEW.id,gen_random_uuid())
    GROUP BY target_e.class_id,sibling_r.guardian_id HAVING count(DISTINCT sibling_r.student_id)>=2
  ) INTO over_limit;
  IF over_limit THEN RAISE EXCEPTION 'GUARDIAN_CLASS_STUDENT_LIMIT' USING ERRCODE='P0001'; END IF;
  SELECT EXISTS (
    SELECT 1 FROM class_enrollments target_e
    JOIN student_guardians sibling_r ON sibling_r.student_id=target_e.student_id AND sibling_r.status IN ('PENDING','ACTIVE')
    WHERE target_e.student_id=NEW.student_id AND target_e.status='active'
      AND sibling_r.id<>COALESCE(NEW.id,gen_random_uuid())
    GROUP BY target_e.class_id,target_e.student_id HAVING count(DISTINCT sibling_r.guardian_id)>=2
  ) INTO over_limit;
  IF over_limit THEN RAISE EXCEPTION 'STUDENT_CLASS_GUARDIAN_LIMIT' USING ERRCODE='P0001'; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS student_guardians_class_limits ON student_guardians;
CREATE TRIGGER student_guardians_class_limits BEFORE INSERT OR UPDATE OF student_id,guardian_id,status ON student_guardians
FOR EACH ROW EXECUTE FUNCTION enforce_class_guardian_limits();
CREATE INDEX IF NOT EXISTS students_workspace_name_lookup ON students(workspace_id,lower(full_name));
CREATE INDEX IF NOT EXISTS persons_workspace_name_lookup ON persons(origin_workspace_id,lower(full_name));
INSERT INTO schema_migrations(name) VALUES ('044_class_qr_join_and_optional_phone.sql');

-- ---------------------------------------------------------------------
-- Migration: 045_assignment_score_analytics.sql
-- ---------------------------------------------------------------------
CREATE TABLE assignment_score_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  data_hash varchar(64) NOT NULL,
  statistics jsonb NOT NULL,
  ai_analysis jsonb NOT NULL,
  provider varchar(20) NOT NULL DEFAULT 'LOCAL' CHECK (provider = 'LOCAL'),
  model text,
  triggered_by varchar(20) NOT NULL CHECK (triggered_by IN ('AUTO','MANUAL')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assignment_id, data_hash)
);
CREATE INDEX assignment_score_analyses_latest ON assignment_score_analyses(assignment_id, created_at DESC);
INSERT INTO schema_migrations(name) VALUES ('045_assignment_score_analytics.sql');

-- ---------------------------------------------------------------------
-- Migration: 046_self_study.sql
-- ---------------------------------------------------------------------
CREATE TABLE self_study_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN('ACTIVE','AWAITING_SUBMISSION','GRADING','COMPLETED','CANCELLED')),
  mode text NOT NULL DEFAULT 'ONLINE' CHECK(mode IN('ONLINE','PAPER')),
  criteria jsonb NOT NULL,
  exam_snapshot jsonb NOT NULL,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  images text[] NOT NULL DEFAULT '{}',
  started_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  submitted_at timestamptz,
  completed_at timestamptz,
  score numeric,
  max_score numeric,
  result jsonb,
  provider text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(ends_at > started_at)
);
CREATE UNIQUE INDEX self_study_one_open ON self_study_attempts(user_id) WHERE status IN('ACTIVE','AWAITING_SUBMISSION','GRADING');
CREATE INDEX self_study_user_history ON self_study_attempts(user_id,created_at DESC);

INSERT INTO ui_screen_settings(screen_key,visible_to_users) VALUES('self_study',true) ON CONFLICT(screen_key) DO NOTHING;
INSERT INTO schema_migrations(name) VALUES ('046_self_study.sql');

-- ---------------------------------------------------------------------
-- Migration: 047_user_login_count.sql
-- ---------------------------------------------------------------------
-- Số lần xác thực thành công. Dữ liệu cũ không có lịch sử đầy đủ, nên tài khoản
-- từng đăng nhập được khởi tạo là 1; từ migration này trở đi bộ đếm là chính xác.
ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count bigint NOT NULL DEFAULT 0;
UPDATE users SET login_count = 1 WHERE last_login_at IS NOT NULL AND login_count = 0;
INSERT INTO schema_migrations(name) VALUES ('047_user_login_count.sql');

-- ---------------------------------------------------------------------
-- Migration: 048_admin_email_broadcasts.sql
-- ---------------------------------------------------------------------
CREATE TABLE admin_email_broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL,
  audience text NOT NULL CHECK (audience IN ('all','teacher','student','parent')),
  recipient_count integer NOT NULL DEFAULT 0,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_email_broadcasts_created ON admin_email_broadcasts(created_at DESC);
INSERT INTO schema_migrations(name) VALUES ('048_admin_email_broadcasts.sql');

-- ---------------------------------------------------------------------
-- Migration: 049_exam_business_origins.sql
-- ---------------------------------------------------------------------
ALTER TABLE exams DROP CONSTRAINT IF EXISTS exams_content_origin_check;
ALTER TABLE questions DROP CONSTRAINT IF EXISTS questions_content_origin_check;
ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_content_origin_check;

UPDATE exams e SET content_origin = CASE
  WHEN e.description LIKE '%[PUBLIC-MATH8-2026-V1]%' THEN 'WEB'
  WHEN EXISTS (SELECT 1 FROM users u WHERE u.id=e.created_by AND u.is_system_admin) THEN 'ADMIN'
  ELSE 'USER' END WHERE e.content_origin = 'MANUAL';
UPDATE questions q SET content_origin = CASE
  WHEN EXISTS (SELECT 1 FROM question_versions qv JOIN exam_questions eq ON eq.question_version_id=qv.id JOIN exams e ON e.id=eq.exam_id WHERE qv.question_id=q.id AND e.content_origin='WEB') THEN 'WEB'
  WHEN EXISTS (SELECT 1 FROM users u WHERE u.id=q.created_by AND u.is_system_admin) THEN 'ADMIN'
  ELSE 'USER' END WHERE q.content_origin = 'MANUAL';
UPDATE assignments a SET content_origin = COALESCE((SELECT e.content_origin FROM exams e WHERE e.id=a.exam_id), 'USER') WHERE a.content_origin = 'MANUAL';

ALTER TABLE exams ALTER COLUMN content_origin SET DEFAULT 'USER';
ALTER TABLE questions ALTER COLUMN content_origin SET DEFAULT 'USER';
ALTER TABLE assignments ALTER COLUMN content_origin SET DEFAULT 'USER';
ALTER TABLE exams ADD CONSTRAINT exams_content_origin_check CHECK (content_origin IN ('AI','USER','WEB','ADMIN'));
ALTER TABLE questions ADD CONSTRAINT questions_content_origin_check CHECK (content_origin IN ('AI','USER','WEB','ADMIN'));
ALTER TABLE assignments ADD CONSTRAINT assignments_content_origin_check CHECK (content_origin IN ('AI','USER','WEB','ADMIN'));
INSERT INTO schema_migrations(name) VALUES ('049_exam_business_origins.sql');

-- ---------------------------------------------------------------------
-- Migration: 050_exam_oral_assessment_type.sql
-- ---------------------------------------------------------------------
-- Bổ sung loại kiểm tra "Kiểm tra miệng" (ORAL) cho thư viện đề công khai.
-- Migration 040 giới hạn assessment_type; yêu cầu phủ đủ 7 dạng đề cho khối 1–5:
-- Bài tập (PRACTICE), Kiểm tra miệng (ORAL), 15 phút (FIFTEEN_MINUTE),
-- Giữa kì I (MIDTERM_1), Giữa kì II (MIDTERM_2), Kỳ I (FINAL_1), Kỳ II (FINAL_2).
ALTER TABLE exams DROP CONSTRAINT IF EXISTS exams_assessment_type_check;
ALTER TABLE exams ADD CONSTRAINT exams_assessment_type_check
  CHECK (assessment_type IN ('PRACTICE','ORAL','FIFTEEN_MINUTE','FORTY_FIVE_MINUTE','MIDTERM_1','FINAL_1','MIDTERM_2','FINAL_2','OTHER'));
INSERT INTO schema_migrations(name) VALUES ('050_exam_oral_assessment_type.sql');

-- ---------------------------------------------------------------------
-- Migration: 051_public_assignment_submissions.sql
-- ---------------------------------------------------------------------
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS public_token uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS assignments_public_token ON assignments(public_token);
ALTER TABLE students ADD COLUMN IF NOT EXISTS is_guest boolean NOT NULL DEFAULT false;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS claimed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS guest_access_hash text;
ALTER TABLE submission_versions ALTER COLUMN submitted_by DROP NOT NULL;
ALTER TABLE file_assets ADD COLUMN IF NOT EXISTS public_submission_id uuid REFERENCES submissions(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS file_assets_public_submission ON file_assets(public_submission_id) WHERE public_submission_id IS NOT NULL;
INSERT INTO schema_migrations(name) VALUES ('051_public_assignment_submissions.sql');

-- ---------------------------------------------------------------------
-- Migration: 052_user_last_seen.sql
-- ---------------------------------------------------------------------
-- Hoạt động gần nhất của tài khoản trên web. Khởi tạo từ lần đăng nhập cuối để
-- dữ liệu quản trị không bị trống ngay sau khi triển khai.
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
UPDATE users SET last_seen_at = last_login_at WHERE last_seen_at IS NULL AND last_login_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_last_seen_at ON users(last_seen_at DESC);
INSERT INTO schema_migrations(name) VALUES ('052_user_last_seen.sql');

-- ---------------------------------------------------------------------
-- Migration: 053_user_avatar.sql
-- ---------------------------------------------------------------------
-- Ảnh đại diện (avatar): users.avatar_path lưu tên file trong backend/uploads (public /uploads/*).
-- Chỉ lưu ảnh cuối: khi upload ảnh mới, ảnh cũ bị xóa khỏi đĩa ngay (POST /auth/me/avatar).
-- Chủ ý KHÔNG đưa vào file_assets => không chịu chính sách giữ ảnh theo gói (FREE 30 ngày / VIP 1 năm);
-- avatar là ảnh gần nhất do người dùng chủ động chọn, không tự hết hạn.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_path text;
INSERT INTO schema_migrations(name) VALUES ('053_user_avatar.sql');

-- ---------------------------------------------------------------------
-- Migration: 054_exam_participation_stats.sql
-- ---------------------------------------------------------------------
-- Index phục vụ thống kê làm đề ở Kho đề thi (số lượt làm, phổ điểm theo đề):
-- tra self_study_attempts theo đề, tra assignments theo đề khi đếm bài nộp bài giao.
CREATE INDEX IF NOT EXISTS self_study_exam ON self_study_attempts(exam_id);
CREATE INDEX IF NOT EXISTS assignments_exam ON assignments(exam_id);
INSERT INTO schema_migrations(name) VALUES ('054_exam_participation_stats.sql');

-- ---------------------------------------------------------------------
-- Migration: 055_exam_generation_errors.sql
-- ---------------------------------------------------------------------
-- Lịch sử lỗi khi tạo đề (AI soạn đề theo ma trận, nhập đề có sẵn) để quản trị viên theo dõi và xử lý.
-- File ma trận Excel tương ứng được lưu ngoài thư mục /uploads công khai; chỉ admin tải được qua API.
CREATE TABLE IF NOT EXISTS exam_generation_errors (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  user_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  workspace_id     uuid REFERENCES workspaces(id) ON DELETE SET NULL,
  action           text NOT NULL CHECK (action IN ('GENERATE_EXAM', 'IMPORT_EXAM')),
  grade_level      text,
  subject          text,
  exam_kind        text,
  assessment_type  text,
  title            text,
  question_count   integer,
  http_status      integer,
  error_code       text,
  error_message    text NOT NULL,
  error_detail     text,
  request_summary  jsonb NOT NULL DEFAULT '{}'::jsonb,
  matrix_file_path text,
  matrix_file_name text,
  status           text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'IN_PROGRESS', 'RESOLVED', 'IGNORED')),
  admin_note       text,
  updated_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS exam_generation_errors_created ON exam_generation_errors(created_at DESC);
CREATE INDEX IF NOT EXISTS exam_generation_errors_status ON exam_generation_errors(status, created_at DESC);
INSERT INTO schema_migrations(name) VALUES ('055_exam_generation_errors.sql');

-- ---------------------------------------------------------------------
-- Migration: 056_exam_source_url.sql
-- ---------------------------------------------------------------------
-- Thêm cột source_url cho exams: lưu link nguồn đề khi import từ web công khai.
-- Dùng để (1) chống tạo trùng khi chạy import lại (idempotency theo URL nguồn),
-- (2) ghi công nguồn / dẫn học sinh-giáo viên về đề gốc, (3) crawl lại & cập nhật về sau.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS source_url text;
CREATE INDEX IF NOT EXISTS exams_source_url ON exams(source_url) WHERE source_url IS NOT NULL;
INSERT INTO schema_migrations(name) VALUES ('056_exam_source_url.sql');

-- ---------------------------------------------------------------------
-- Migration: 057_chat_media_mentions.sql
-- ---------------------------------------------------------------------
-- Chat: tin nhắn ảnh / video, gắn thẻ @ và tự xóa tin cũ theo cấu hình quản trị.
--   kind        TEXT | IMAGE | VIDEO
--   attachment  {path, url, mime, size, width, height, name} — file nằm ở uploads/chat/ (không thuộc file_assets,
--               nên chính sách dọn ảnh theo gói không đụng tới; chat tự dọn theo chat.settings.retentionDays)
--   mentions    [{id, name}] người được @ trong tin
-- Cấu hình (bật ảnh/video, dung lượng tối đa, số ngày giữ tin) lưu ở system_config_versions,
-- config_key = 'chat.settings' (xem backend/src/lib/chatSettings.js).
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'TEXT';
ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_kind_check;
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_kind_check CHECK (kind IN ('TEXT','IMAGE','VIDEO'));
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment jsonb;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS mentions jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Job tự xóa quét theo thời gian tạo
CREATE INDEX IF NOT EXISTS chat_messages_created_idx ON chat_messages(created_at);

-- Số tin chưa đọc trước đây sai (chỉ cập nhật "đã đọc" khi người dùng gửi tin). Từ bản này giao diện tự đánh dấu
-- đã xem khi mở phòng; coi mọi tin hiện có là đã xem để không hiện số cũ không chính xác.
UPDATE chat_members cm SET last_read_seq = GREATEST(cm.last_read_seq, cr.next_seq - 1)
  FROM chat_rooms cr WHERE cr.id = cm.room_id;
INSERT INTO schema_migrations(name) VALUES ('057_chat_media_mentions.sql');

-- ---------------------------------------------------------------------
-- Migration: 058_welcome_pro_gift.sql
-- ---------------------------------------------------------------------
-- Tài khoản mới khi chuyển sang active được tặng 1 tháng gói Pro (SUPER_VIP) — worker xử lý (lib/planChange.js).
--   welcome_gift_state NULL      = chưa xét (tài khoản mới)
--                      'GRANTED' = đã tặng
--                      'SKIPPED' = không tặng (tài khoản có từ trước khi có chính sách, quản trị hệ thống,
--                                  hoặc lúc kích hoạt đã có gói trả phí)
ALTER TABLE users ADD COLUMN IF NOT EXISTS welcome_gift_state text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS welcome_gift_at timestamptz;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_welcome_gift_state_check;
ALTER TABLE users ADD CONSTRAINT users_welcome_gift_state_check CHECK (welcome_gift_state IS NULL OR welcome_gift_state IN ('GRANTED','SKIPPED'));

-- Tài khoản đã hoạt động / đã khóa từ trước: không áp dụng. Tài khoản đang chờ xác minh (pending) vẫn được tặng khi kích hoạt.
UPDATE users SET welcome_gift_state = 'SKIPPED' WHERE welcome_gift_state IS NULL AND status <> 'pending';

CREATE INDEX IF NOT EXISTS users_welcome_gift_pending ON users(created_at) WHERE welcome_gift_state IS NULL;
INSERT INTO schema_migrations(name) VALUES ('058_welcome_pro_gift.sql');

-- ---------------------------------------------------------------------
-- Quyền & vai trò hệ thống (RBAC)
-- ---------------------------------------------------------------------
INSERT INTO permissions(key, description) VALUES ('workspace.manage', 'Cấu hình không gian / tổ chức') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('member.manage', 'Mời thành viên, phân quyền') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('class.create', 'Tạo lớp học') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('class.view_all', 'Xem tất cả lớp trong không gian') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('class.manage_all', 'Quản lý mọi lớp, phân công giáo viên') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('student.manage', 'Quản lý hồ sơ học sinh') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('student.export', 'Xuất dữ liệu học sinh') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('attendance.manage', 'Điểm danh') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('material.manage', 'Quản lý học liệu, giáo án') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('question.manage', 'Quản lý ngân hàng câu hỏi') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('exam.manage', 'Tạo và sửa đề') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('exam.approve', 'Duyệt đề thi') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('assignment.manage', 'Giao bài') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('grade.update', 'Chấm bài, nhập điểm') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('grade.lock', 'Khóa / mở khóa điểm') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('report.view', 'Xem báo cáo lớp') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('report.view_org', 'Xem báo cáo toàn tổ chức') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('notification.manage', 'Tạo và gửi chiến dịch thông báo lớp') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('ai.use', 'Sử dụng trợ lý AI') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('content.share', 'Sao chép học liệu vào không gian khác') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('portal.student', 'Cổng học sinh') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO permissions(key, description) VALUES ('portal.parent', 'Cổng phụ huynh') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO roles(workspace_id, key, name, is_system) VALUES (NULL, 'owner', 'Chủ sở hữu', true) ON CONFLICT (key) WHERE workspace_id IS NULL DO UPDATE SET name = EXCLUDED.name;
INSERT INTO role_permissions(role_id, permission_key) SELECT r.id, p.key FROM roles r, permissions p WHERE r.key = 'owner' AND r.workspace_id IS NULL AND p.key IN ('workspace.manage', 'member.manage', 'class.create', 'class.view_all', 'class.manage_all', 'student.manage', 'student.export', 'attendance.manage', 'material.manage', 'question.manage', 'exam.manage', 'exam.approve', 'assignment.manage', 'grade.update', 'grade.lock', 'report.view', 'report.view_org', 'notification.manage', 'ai.use', 'content.share') ON CONFLICT DO NOTHING;
INSERT INTO roles(workspace_id, key, name, is_system) VALUES (NULL, 'org_admin', 'Quản trị tổ chức', true) ON CONFLICT (key) WHERE workspace_id IS NULL DO UPDATE SET name = EXCLUDED.name;
INSERT INTO role_permissions(role_id, permission_key) SELECT r.id, p.key FROM roles r, permissions p WHERE r.key = 'org_admin' AND r.workspace_id IS NULL AND p.key IN ('workspace.manage', 'member.manage', 'class.create', 'class.view_all', 'class.manage_all', 'student.manage', 'student.export', 'attendance.manage', 'material.manage', 'question.manage', 'exam.manage', 'exam.approve', 'assignment.manage', 'grade.update', 'grade.lock', 'report.view', 'report.view_org', 'notification.manage', 'ai.use', 'content.share') ON CONFLICT DO NOTHING;
INSERT INTO roles(workspace_id, key, name, is_system) VALUES (NULL, 'academic_manager', 'Quản lý học vụ / Tổ trưởng', true) ON CONFLICT (key) WHERE workspace_id IS NULL DO UPDATE SET name = EXCLUDED.name;
INSERT INTO role_permissions(role_id, permission_key) SELECT r.id, p.key FROM roles r, permissions p WHERE r.key = 'academic_manager' AND r.workspace_id IS NULL AND p.key IN ('class.create', 'class.view_all', 'class.manage_all', 'student.manage', 'student.export', 'attendance.manage', 'material.manage', 'question.manage', 'exam.manage', 'exam.approve', 'assignment.manage', 'grade.update', 'grade.lock', 'report.view', 'report.view_org', 'notification.manage', 'ai.use', 'content.share') ON CONFLICT DO NOTHING;
INSERT INTO roles(workspace_id, key, name, is_system) VALUES (NULL, 'teacher', 'Giáo viên', true) ON CONFLICT (key) WHERE workspace_id IS NULL DO UPDATE SET name = EXCLUDED.name;
INSERT INTO role_permissions(role_id, permission_key) SELECT r.id, p.key FROM roles r, permissions p WHERE r.key = 'teacher' AND r.workspace_id IS NULL AND p.key IN ('student.manage', 'attendance.manage', 'material.manage', 'question.manage', 'exam.manage', 'assignment.manage', 'grade.update', 'report.view', 'notification.manage', 'ai.use', 'content.share') ON CONFLICT DO NOTHING;
INSERT INTO roles(workspace_id, key, name, is_system) VALUES (NULL, 'assistant', 'Trợ giảng', true) ON CONFLICT (key) WHERE workspace_id IS NULL DO UPDATE SET name = EXCLUDED.name;
INSERT INTO role_permissions(role_id, permission_key) SELECT r.id, p.key FROM roles r, permissions p WHERE r.key = 'assistant' AND r.workspace_id IS NULL AND p.key IN ('attendance.manage', 'grade.update', 'report.view') ON CONFLICT DO NOTHING;
INSERT INTO roles(workspace_id, key, name, is_system) VALUES (NULL, 'parent_author', 'Phụ huynh soạn đề', true) ON CONFLICT (key) WHERE workspace_id IS NULL DO UPDATE SET name = EXCLUDED.name;
INSERT INTO role_permissions(role_id, permission_key) SELECT r.id, p.key FROM roles r, permissions p WHERE r.key = 'parent_author' AND r.workspace_id IS NULL AND p.key IN ('question.manage', 'exam.manage', 'ai.use') ON CONFLICT DO NOTHING;
INSERT INTO roles(workspace_id, key, name, is_system) VALUES (NULL, 'student', 'Học sinh', true) ON CONFLICT (key) WHERE workspace_id IS NULL DO UPDATE SET name = EXCLUDED.name;
INSERT INTO role_permissions(role_id, permission_key) SELECT r.id, p.key FROM roles r, permissions p WHERE r.key = 'student' AND r.workspace_id IS NULL AND p.key IN ('portal.student') ON CONFLICT DO NOTHING;
INSERT INTO roles(workspace_id, key, name, is_system) VALUES (NULL, 'parent', 'Phụ huynh', true) ON CONFLICT (key) WHERE workspace_id IS NULL DO UPDATE SET name = EXCLUDED.name;
INSERT INTO role_permissions(role_id, permission_key) SELECT r.id, p.key FROM roles r, permissions p WHERE r.key = 'parent' AND r.workspace_id IS NULL AND p.key IN ('portal.parent') ON CONFLICT DO NOTHING;

COMMIT;
