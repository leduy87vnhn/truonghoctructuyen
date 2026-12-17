ALTER TABLE exams DROP CONSTRAINT IF EXISTS exams_content_origin_check;
ALTER TABLE questions DROP CONSTRAINT IF EXISTS questions_content_origin_check;
ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_content_origin_check;

UPDATE exams e SET content_origin = CASE
  WHEN e.description LIKE '%[PUBLIC-MATH8-2026-V1]%' THEN 'WEB'
  WHEN EXISTS (SELECT 1 FROM users u WHERE u.id=e.created_by AND u.is_system_admin) THEN 'ADMIN'
  ELSE 'USER' END WHERE e.content_origin = 'MANUAL';
UPDATE questions q SET content_origin = CASE
  WHEN EXISTS (SELECT 1 FROM question_versions qv JOIN exam_questions eq ON eq.question_version_id=qv.id JOIN exams e ON e.id=eq.exam_id WHERE qv.question_id=q.id AND e.content_origin='WEB') THEN 'WEB'
  WHEN EXISTS (SELECT 1 FROM users u WHERE u.id=q.created_by AND u.is_system_admin) THEN 'ADMIN'
  ELSE 'USER' END WHERE q.content_origin = 'MANUAL';
UPDATE assignments a SET content_origin = COALESCE((SELECT e.content_origin FROM exams e WHERE e.id=a.exam_id), 'USER') WHERE a.content_origin = 'MANUAL';

ALTER TABLE exams ALTER COLUMN content_origin SET DEFAULT 'USER';
ALTER TABLE questions ALTER COLUMN content_origin SET DEFAULT 'USER';
ALTER TABLE assignments ALTER COLUMN content_origin SET DEFAULT 'USER';
ALTER TABLE exams ADD CONSTRAINT exams_content_origin_check CHECK (content_origin IN ('AI','USER','WEB','ADMIN'));
ALTER TABLE questions ADD CONSTRAINT questions_content_origin_check CHECK (content_origin IN ('AI','USER','WEB','ADMIN'));
ALTER TABLE assignments ADD CONSTRAINT assignments_content_origin_check CHECK (content_origin IN ('AI','USER','WEB','ADMIN'));
