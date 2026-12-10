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
