-- Chuẩn hóa độ khó câu hỏi theo bốn mức độ nhận thức dùng trong giáo dục Việt Nam.
ALTER TABLE questions DROP CONSTRAINT IF EXISTS questions_difficulty_check;
ALTER TABLE questions ALTER COLUMN difficulty DROP DEFAULT;
UPDATE questions SET difficulty = CASE difficulty
  WHEN 'easy' THEN 'recognition'
  WHEN 'medium' THEN 'comprehension'
  WHEN 'hard' THEN 'application_high'
  ELSE difficulty
END;
ALTER TABLE questions ADD CONSTRAINT questions_difficulty_check
  CHECK (difficulty IN ('recognition','comprehension','application_low','application_high'));
ALTER TABLE questions ALTER COLUMN difficulty SET DEFAULT 'comprehension';
