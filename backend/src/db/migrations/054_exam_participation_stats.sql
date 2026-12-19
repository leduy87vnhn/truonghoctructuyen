-- Index phục vụ thống kê làm đề ở Kho đề thi (số lượt làm, phổ điểm theo đề):
-- tra self_study_attempts theo đề, tra assignments theo đề khi đếm bài nộp bài giao.
CREATE INDEX IF NOT EXISTS self_study_exam ON self_study_attempts(exam_id);
CREATE INDEX IF NOT EXISTS assignments_exam ON assignments(exam_id);