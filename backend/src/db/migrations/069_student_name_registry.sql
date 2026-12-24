-- 069: Chặn tạo học sinh trùng tên trong cùng phạm vi lớp.
-- Nguyên nhân: phụ huynh vào lớp bằng mã QR/nhập tay có thể gõ "Nguyễn Văn A" và
-- "nguyễn văn a" thành 2 hồ sơ khác nhau. Bảng mới lưu tên đã chuẩn hóa
-- (bỏ dấu, khoảng trắng, chữ thường — tính bằng normalizeName() phía ứng dụng)
-- để đối chiếu trước khi cho tạo hồ sơ mới. Dữ liệu ban đầu được backfill bởi
-- script src/db/backfill-student-names.js (chạy sau migration).

CREATE TABLE IF NOT EXISTS student_name_registry (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  scope_id     uuid NOT NULL,               -- lớp vật lý (classes) hoặc lớp bộ môn (subject_classes)
  scope_kind   text NOT NULL CHECK (scope_kind IN ('CLASS','SUBJECT_CLASS')),
  name_key     text NOT NULL,               -- normalizeName(students.full_name)
  student_id   uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, scope_id, scope_kind, name_key)
);
CREATE INDEX IF NOT EXISTS student_name_registry_student ON student_name_registry(student_id);
CREATE INDEX IF NOT EXISTS student_name_registry_scope ON student_name_registry(scope_id, scope_kind);