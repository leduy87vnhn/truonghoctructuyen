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
