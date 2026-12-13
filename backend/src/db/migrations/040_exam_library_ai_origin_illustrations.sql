-- Searchable public exam library, AI provenance and safe structured illustrations.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS content_origin text NOT NULL DEFAULT 'MANUAL'
  CHECK (content_origin IN ('MANUAL','AI'));
ALTER TABLE questions ADD COLUMN IF NOT EXISTS content_origin text NOT NULL DEFAULT 'MANUAL'
  CHECK (content_origin IN ('MANUAL','AI'));
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS content_origin text NOT NULL DEFAULT 'MANUAL'
  CHECK (content_origin IN ('MANUAL','AI'));
ALTER TABLE exams ADD COLUMN IF NOT EXISTS assessment_type text NOT NULL DEFAULT 'OTHER'
  CHECK (assessment_type IN ('PRACTICE','FIFTEEN_MINUTE','FORTY_FIVE_MINUTE','MIDTERM_1','FINAL_1','MIDTERM_2','FINAL_2','OTHER'));
ALTER TABLE question_versions ADD COLUMN IF NOT EXISTS illustration jsonb;

-- The project owner confirmed that all content existing before this release was AI-generated.
UPDATE exams SET content_origin = 'AI';
UPDATE questions SET content_origin = 'AI';
UPDATE assignments SET content_origin = 'AI';

UPDATE exams SET assessment_type = CASE
  WHEN lower(title) ~ '(15[ ]*phút|15[ ]*phut)' OR duration_minutes = 15 THEN 'FIFTEEN_MINUTE'
  WHEN lower(title) ~ '(45[ ]*phút|45[ ]*phut)' OR duration_minutes = 45 THEN 'FORTY_FIVE_MINUTE'
  WHEN lower(title) ~ '(giữa.*(kỳ|kì)[ ]*1|giua.*ki[ ]*1)' THEN 'MIDTERM_1'
  WHEN lower(title) ~ '((học|hoc).*(kỳ|kì)[ ]*1|cuối.*(kỳ|kì)[ ]*1)' THEN 'FINAL_1'
  WHEN lower(title) ~ '(giữa.*(kỳ|kì)[ ]*2|giua.*ki[ ]*2)' THEN 'MIDTERM_2'
  WHEN lower(title) ~ '((học|hoc).*(kỳ|kì)[ ]*2|cuối.*(kỳ|kì)[ ]*2)' THEN 'FINAL_2'
  WHEN kind = 'exercise' THEN 'PRACTICE'
  ELSE 'OTHER'
END;

CREATE INDEX IF NOT EXISTS exams_library_search
  ON exams(status, grade_level, subject_id, assessment_type, published_at DESC)
  WHERE status = 'published';
CREATE INDEX IF NOT EXISTS questions_source_workspace
  ON questions(workspace_id, source_question_id)
  WHERE source_question_id IS NOT NULL;
