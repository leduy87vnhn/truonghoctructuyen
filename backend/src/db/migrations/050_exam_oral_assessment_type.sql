-- Bổ sung loại kiểm tra "Kiểm tra miệng" (ORAL) cho thư viện đề công khai.
-- Migration 040 giới hạn assessment_type; yêu cầu phủ đủ 7 dạng đề cho khối 1–5:
-- Bài tập (PRACTICE), Kiểm tra miệng (ORAL), 15 phút (FIFTEEN_MINUTE),
-- Giữa kì I (MIDTERM_1), Giữa kì II (MIDTERM_2), Kỳ I (FINAL_1), Kỳ II (FINAL_2).
ALTER TABLE exams DROP CONSTRAINT IF EXISTS exams_assessment_type_check;
ALTER TABLE exams ADD CONSTRAINT exams_assessment_type_check
  CHECK (assessment_type IN ('PRACTICE','ORAL','FIFTEEN_MINUTE','FORTY_FIVE_MINUTE','MIDTERM_1','FINAL_1','MIDTERM_2','FINAL_2','OTHER'));