-- =====================================================================
-- Teacher Workspace - FULL DATABASE SCHEMA (tự sinh, KHÔNG sửa tay)
-- Sinh bởi: npm run db:export-sql   |   Migrations: 001_init.sql, 002_admin_email.sql, 003_core01_core03_foundation.sql, 004_core02_f01_foundation.sql, 005_core01_relationships.sql, 006_f02_gradebook.sql, 007_f03_assignments.sql, 008_f04_notifications.sql, 009_f05_ai_grading.sql, 010_f06_calendar.sql, 011_f07_analytics.sql, 012_f08_assistant.sql, 013_core04_subscriptions.sql, 014_core02_workflows.sql, 015_f02_policy_lifecycle.sql, 016_f07_report_alert_rules.sql, 017_core04_f05_quota_trigger.sql, 018_admin_email_compatibility.sql, 019_enable_pgcrypto.sql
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
INSERT INTO roles(workspace_id, key, name, is_system) VALUES (NULL, 'student', 'Học sinh', true) ON CONFLICT (key) WHERE workspace_id IS NULL DO UPDATE SET name = EXCLUDED.name;
INSERT INTO role_permissions(role_id, permission_key) SELECT r.id, p.key FROM roles r, permissions p WHERE r.key = 'student' AND r.workspace_id IS NULL AND p.key IN ('portal.student') ON CONFLICT DO NOTHING;
INSERT INTO roles(workspace_id, key, name, is_system) VALUES (NULL, 'parent', 'Phụ huynh', true) ON CONFLICT (key) WHERE workspace_id IS NULL DO UPDATE SET name = EXCLUDED.name;
INSERT INTO role_permissions(role_id, permission_key) SELECT r.id, p.key FROM roles r, permissions p WHERE r.key = 'parent' AND r.workspace_id IS NULL AND p.key IN ('portal.parent') ON CONFLICT DO NOTHING;

COMMIT;
