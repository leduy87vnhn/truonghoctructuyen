-- Danh mục chính xác theo khối thay vì chỉ theo cấp học.
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS grade_levels smallint[] NOT NULL DEFAULT '{}';

UPDATE subjects SET grade_levels = CASE code
  WHEN 'VIETNAMESE' THEN '{1,2,3,4,5}'
  WHEN 'LITERATURE' THEN '{6,7,8,9,10,11,12}'
  WHEN 'MATH' THEN '{1,2,3,4,5,6,7,8,9,10,11,12}'
  WHEN 'ENGLISH' THEN '{3,4,5,6,7,8,9,10,11,12}'
  WHEN 'FOREIGN_LANGUAGE_2' THEN '{}'
  WHEN 'MORAL' THEN '{1,2,3,4,5}'
  WHEN 'NATURE_SOCIETY' THEN '{1,2,3}'
  WHEN 'SCIENCE' THEN '{4,5}'
  WHEN 'HISTORY_GEOGRAPHY' THEN '{4,5,6,7,8,9}'
  WHEN 'NATURAL_SCIENCE' THEN '{6,7,8,9}'
  WHEN 'PHYSICS' THEN '{10,11,12}'
  WHEN 'CHEMISTRY' THEN '{10,11,12}'
  WHEN 'BIOLOGY' THEN '{10,11,12}'
  WHEN 'HISTORY' THEN '{10,11,12}'
  WHEN 'GEOGRAPHY' THEN '{10,11,12}'
  WHEN 'CIVIC_EDUCATION' THEN '{6,7,8,9}'
  WHEN 'ECONOMICS_LAW' THEN '{10,11,12}'
  WHEN 'INFORMATICS' THEN '{3,4,5,6,7,8,9,10,11,12}'
  WHEN 'TECHNOLOGY' THEN '{3,4,5,6,7,8,9,10,11,12}'
  WHEN 'PHYSICAL_EDUCATION' THEN '{1,2,3,4,5,6,7,8,9,10,11,12}'
  WHEN 'DEFENSE_SECURITY' THEN '{10,11,12}'
  WHEN 'MUSIC' THEN '{1,2,3,4,5,6,7,8,9}'
  WHEN 'FINE_ARTS' THEN '{1,2,3,4,5,6,7,8,9}'
  WHEN 'EXPERIENTIAL' THEN '{1,2,3,4,5,6,7,8,9,10,11,12}'
  -- Nội dung hai môn này khác theo địa phương/dân tộc, không có một đề cương toàn quốc để sinh sẵn.
  WHEN 'LOCAL_EDUCATION' THEN '{}'
  WHEN 'ETHNIC_LANGUAGE' THEN '{}'
  ELSE grade_levels
END;

CREATE INDEX IF NOT EXISTS subjects_grade_levels_gin ON subjects USING gin(grade_levels);
