-- 031: Danh mục môn học chuẩn theo Chương trình GDPT 2018 (cấp 1 Tiểu học, cấp 2 THCS, cấp 3 THPT).
-- Lớp học, đề thi và câu hỏi chỉ được chọn môn trong danh mục này (không gõ tự do nữa).
--   levels  : các cấp học có môn này (1 = lớp 1–5, 2 = lớp 6–9, 3 = lớp 10–12)
--   aliases : các cách viết cũ/khác để ghép dữ liệu đã nhập tự do trước đây (so khớp chữ thường)

ALTER TABLE subjects ADD COLUMN IF NOT EXISTS levels smallint[] NOT NULL DEFAULT '{1,2,3}';
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 100;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS aliases text[] NOT NULL DEFAULT '{}';

INSERT INTO subjects(code, name, levels, sort_order, aliases, status) VALUES
  ('VIETNAMESE',        'Tiếng Việt',                         '{1}',     10, '{"tieng viet","tiếng việt"}', 'ACTIVE'),
  ('LITERATURE',        'Ngữ văn',                            '{2,3}',   11, '{"văn","ngữ văn","van","ngu van","văn học"}', 'ACTIVE'),
  ('MATH',              'Toán',                               '{1,2,3}', 20, '{"toán học","toan","toan hoc","math","maths","mathematics"}', 'ACTIVE'),
  ('ENGLISH',           'Tiếng Anh',                          '{1,2,3}', 30, '{"anh","anh văn","tiếng anh","tieng anh","english","ngoại ngữ","ngoại ngữ 1"}', 'ACTIVE'),
  ('FOREIGN_LANGUAGE_2','Ngoại ngữ 2',                        '{2,3}',   31, '{"ngoại ngữ 2"}', 'ACTIVE'),
  ('MORAL',             'Đạo đức',                            '{1}',     40, '{"dao duc"}', 'ACTIVE'),
  ('NATURE_SOCIETY',    'Tự nhiên và Xã hội',                 '{1}',     41, '{"tự nhiên xã hội","tự nhiên & xã hội","tnxh"}', 'ACTIVE'),
  ('SCIENCE',           'Khoa học',                           '{1}',     42, '{"khoa hoc","science"}', 'ACTIVE'),
  ('HISTORY_GEOGRAPHY', 'Lịch sử và Địa lí',                  '{1,2}',   43, '{"lịch sử và địa lý","lịch sử - địa lí","lịch sử - địa lý","lịch sử & địa lí","sử địa"}', 'ACTIVE'),
  ('NATURAL_SCIENCE',   'Khoa học tự nhiên',                  '{2}',     44, '{"khtn","khoa hoc tu nhien"}', 'ACTIVE'),
  ('PHYSICS',           'Vật lí',                             '{3}',     50, '{"vật lý","vat li","vat ly","lý","lí","physics"}', 'ACTIVE'),
  ('CHEMISTRY',         'Hóa học',                            '{3}',     51, '{"hoá học","hóa","hoá","hoa hoc","chemistry"}', 'ACTIVE'),
  ('BIOLOGY',           'Sinh học',                           '{3}',     52, '{"sinh","sinh hoc","biology"}', 'ACTIVE'),
  ('HISTORY',           'Lịch sử',                            '{3}',     53, '{"sử","lich su","history"}', 'ACTIVE'),
  ('GEOGRAPHY',         'Địa lí',                             '{3}',     54, '{"địa lý","địa","dia li","dia ly","geography"}', 'ACTIVE'),
  ('CIVIC_EDUCATION',   'Giáo dục công dân',                  '{2}',     60, '{"gdcd","giao duc cong dan"}', 'ACTIVE'),
  ('ECONOMICS_LAW',     'Giáo dục kinh tế và pháp luật',      '{3}',     61, '{"gdktpl","giáo dục kinh tế & pháp luật","kinh tế pháp luật"}', 'ACTIVE'),
  ('INFORMATICS',       'Tin học',                            '{1,2,3}', 70, '{"tin","tin hoc","informatics","tin học và công nghệ"}', 'ACTIVE'),
  ('TECHNOLOGY',        'Công nghệ',                          '{1,2,3}', 71, '{"cong nghe","technology"}', 'ACTIVE'),
  ('PHYSICAL_EDUCATION','Giáo dục thể chất',                  '{1,2,3}', 80, '{"thể dục","gdtc","the duc"}', 'ACTIVE'),
  ('DEFENSE_SECURITY',  'Giáo dục quốc phòng và an ninh',     '{3}',     81, '{"gdqp","gdqp-an","quốc phòng","giáo dục quốc phòng - an ninh"}', 'ACTIVE'),
  ('MUSIC',             'Âm nhạc',                            '{1,2,3}', 90, '{"am nhac","nhạc","music"}', 'ACTIVE'),
  ('FINE_ARTS',         'Mĩ thuật',                           '{1,2,3}', 91, '{"mỹ thuật","my thuat","mi thuat","art"}', 'ACTIVE'),
  ('EXPERIENTIAL',      'Hoạt động trải nghiệm, hướng nghiệp','{1,2,3}', 95, '{"hoạt động trải nghiệm","hđtn","hoạt động trải nghiệm hướng nghiệp"}', 'ACTIVE'),
  ('LOCAL_EDUCATION',   'Nội dung giáo dục địa phương',       '{1,2,3}', 96, '{"giáo dục địa phương","gdđp"}', 'ACTIVE'),
  ('ETHNIC_LANGUAGE',   'Tiếng dân tộc thiểu số',             '{1,2,3}', 97, '{}', 'ACTIVE')
ON CONFLICT (code) DO UPDATE
  SET name = EXCLUDED.name, levels = EXCLUDED.levels, sort_order = EXCLUDED.sort_order,
      aliases = EXCLUDED.aliases, status = 'ACTIVE';

-- "Khác" chỉ còn để giữ dữ liệu cũ không ghép được; không cho chọn mới.
UPDATE subjects SET status = 'INACTIVE', sort_order = 999 WHERE code = 'OTHER';

-- Liên kết lớp / đề / câu hỏi với danh mục môn.
ALTER TABLE classes   ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES subjects(id) ON DELETE RESTRICT;
ALTER TABLE exams     ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES subjects(id) ON DELETE RESTRICT;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES subjects(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS questions_subject ON questions(workspace_id, subject_id);

-- Ghép dữ liệu cũ (tên tự do) vào danh mục: theo tên, mã hoặc cách viết khác; chuẩn hoá lại tên.
CREATE TEMP TABLE subject_match AS
SELECT DISTINCT ON (k.key) k.key, s.id, s.name
  FROM subjects s
  CROSS JOIN LATERAL (SELECT lower(s.name) AS key UNION SELECT lower(s.code) UNION SELECT lower(a) FROM unnest(s.aliases) a) k
 WHERE s.status = 'ACTIVE'
 ORDER BY k.key, s.sort_order;

UPDATE classes c SET subject_id = m.id, subject = m.name
  FROM subject_match m WHERE c.subject_id IS NULL AND lower(trim(c.subject)) = m.key;
UPDATE exams e SET subject_id = m.id, subject = m.name
  FROM subject_match m WHERE e.subject_id IS NULL AND lower(trim(e.subject)) = m.key;
UPDATE questions q SET subject_id = m.id, subject = m.name
  FROM subject_match m WHERE q.subject_id IS NULL AND lower(trim(q.subject)) = m.key;

-- Lớp bộ môn chính đang tạm gắn "Khác" thì chuyển sang môn thật của lớp (nếu không trùng).
UPDATE subject_classes sc SET subject_id = c.subject_id, updated_at = now()
  FROM classes c
 WHERE sc.physical_class_id = c.id AND sc.group_code = 'MAIN' AND c.subject_id IS NOT NULL
   AND sc.subject_id = (SELECT id FROM subjects WHERE code = 'OTHER')
   AND NOT EXISTS (SELECT 1 FROM subject_classes x WHERE x.physical_class_id = c.id AND x.subject_id = c.subject_id AND x.group_code = 'MAIN');

DROP TABLE subject_match;
