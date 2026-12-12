-- 032: Ghép tiếp dữ liệu môn cũ dạng "Toán 8", "toán lớp 9": tách số khối ra cột grade_level
-- (nếu đang trống) và gắn môn vào danh mục.
CREATE TEMP TABLE subject_match AS
SELECT DISTINCT ON (k.key) k.key, s.id, s.name
  FROM subjects s
  CROSS JOIN LATERAL (SELECT lower(s.name) AS key UNION SELECT lower(s.code) UNION SELECT lower(a) FROM unnest(s.aliases) a) k
 WHERE s.status = 'ACTIVE'
 ORDER BY k.key, s.sort_order;

-- phần tên môn và số khối của một giá trị dạng "<môn> [lớp|khối] <số>"
CREATE TEMP TABLE subject_split AS
SELECT v, lower(trim(m[1])) AS base, m[2]::int AS grade
  FROM (SELECT DISTINCT subject AS v FROM classes WHERE subject_id IS NULL
        UNION SELECT DISTINCT subject FROM exams WHERE subject_id IS NULL
        UNION SELECT DISTINCT subject FROM questions WHERE subject_id IS NULL) x
  CROSS JOIN LATERAL regexp_match(trim(v), '^(.*?)\s*(?:lớp|khối|lop|khoi)?\s*(\d{1,2})$', 'i') AS m
 WHERE v IS NOT NULL AND m IS NOT NULL AND m[2]::int BETWEEN 1 AND 12;

UPDATE classes t SET subject_id = m.id, subject = m.name, grade_level = COALESCE(NULLIF(t.grade_level, ''), sp.grade::text)
  FROM subject_split sp JOIN subject_match m ON m.key = sp.base
 WHERE t.subject_id IS NULL AND t.subject = sp.v;
UPDATE exams t SET subject_id = m.id, subject = m.name, grade_level = COALESCE(NULLIF(t.grade_level, ''), sp.grade::text)
  FROM subject_split sp JOIN subject_match m ON m.key = sp.base
 WHERE t.subject_id IS NULL AND t.subject = sp.v;
UPDATE questions t SET subject_id = m.id, subject = m.name, grade_level = COALESCE(NULLIF(t.grade_level, ''), sp.grade::text)
  FROM subject_split sp JOIN subject_match m ON m.key = sp.base
 WHERE t.subject_id IS NULL AND t.subject = sp.v;

DROP TABLE subject_split;
DROP TABLE subject_match;
