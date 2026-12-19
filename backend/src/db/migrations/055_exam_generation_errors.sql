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
