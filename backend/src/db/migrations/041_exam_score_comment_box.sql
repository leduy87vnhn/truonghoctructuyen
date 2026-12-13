-- Tùy chọn hiển thị vùng giáo viên ghi điểm và lời phê trên tờ đề xuất ra file.
ALTER TABLE exams
  ADD COLUMN IF NOT EXISTS show_score_comment_box boolean NOT NULL DEFAULT false;
