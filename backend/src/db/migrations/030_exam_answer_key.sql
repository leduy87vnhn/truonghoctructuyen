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
