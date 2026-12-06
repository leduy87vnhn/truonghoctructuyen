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

