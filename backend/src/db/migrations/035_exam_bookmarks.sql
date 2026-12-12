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
