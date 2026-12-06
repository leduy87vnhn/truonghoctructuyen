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

