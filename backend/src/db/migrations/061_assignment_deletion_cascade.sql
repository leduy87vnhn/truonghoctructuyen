-- A deleted assignment owns its versions, recipients and submissions.
-- The delete endpoint removes gradebook rows tied to the assignment before deleting it.
-- Uploaded file records remain under the file retention policy.
DO $$
DECLARE fk record;
BEGIN
  FOR fk IN
    SELECT con.conname, con.conrelid::regclass AS child_table,
           pg_get_constraintdef(con.oid) AS definition
      FROM pg_constraint con
     WHERE con.contype = 'f'
       AND con.confrelid IN (
         'assignments'::regclass, 'assignment_versions'::regclass,
         'assignment_questions'::regclass, 'assignment_recipients'::regclass,
         'submissions'::regclass, 'submission_versions'::regclass,
         'grading_rubric_versions'::regclass, 'ai_grading_runs'::regclass,
         'grading_reviews'::regclass, 'ocr_results'::regclass
       )
       AND con.conrelid::regclass::text NOT IN ('assignments','grade_items','assessments','file_assets')
       AND con.confdeltype = 'r'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.child_table, fk.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', fk.child_table, fk.conname,
      replace(fk.definition, 'ON DELETE RESTRICT', 'ON DELETE CASCADE'));
  END LOOP;
END $$;
