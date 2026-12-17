-- users.phone is already nullable in the baseline schema.
CREATE OR REPLACE FUNCTION enforce_class_guardian_limits() RETURNS trigger AS $$
DECLARE over_limit boolean;
BEGIN
  IF NEW.status NOT IN ('PENDING', 'ACTIVE') THEN RETURN NEW; END IF;
  SELECT EXISTS (
    SELECT 1 FROM class_enrollments target_e
    JOIN class_enrollments sibling_e ON sibling_e.class_id=target_e.class_id AND sibling_e.status='active'
    JOIN student_guardians sibling_r ON sibling_r.student_id=sibling_e.student_id AND sibling_r.status IN ('PENDING','ACTIVE')
    WHERE target_e.student_id=NEW.student_id AND target_e.status='active'
      AND sibling_r.guardian_id=NEW.guardian_id AND sibling_r.id<>COALESCE(NEW.id,gen_random_uuid())
    GROUP BY target_e.class_id,sibling_r.guardian_id HAVING count(DISTINCT sibling_r.student_id)>=2
  ) INTO over_limit;
  IF over_limit THEN RAISE EXCEPTION 'GUARDIAN_CLASS_STUDENT_LIMIT' USING ERRCODE='P0001'; END IF;
  SELECT EXISTS (
    SELECT 1 FROM class_enrollments target_e
    JOIN student_guardians sibling_r ON sibling_r.student_id=target_e.student_id AND sibling_r.status IN ('PENDING','ACTIVE')
    WHERE target_e.student_id=NEW.student_id AND target_e.status='active'
      AND sibling_r.id<>COALESCE(NEW.id,gen_random_uuid())
    GROUP BY target_e.class_id,target_e.student_id HAVING count(DISTINCT sibling_r.guardian_id)>=2
  ) INTO over_limit;
  IF over_limit THEN RAISE EXCEPTION 'STUDENT_CLASS_GUARDIAN_LIMIT' USING ERRCODE='P0001'; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS student_guardians_class_limits ON student_guardians;
CREATE TRIGGER student_guardians_class_limits BEFORE INSERT OR UPDATE OF student_id,guardian_id,status ON student_guardians
FOR EACH ROW EXECUTE FUNCTION enforce_class_guardian_limits();
CREATE INDEX IF NOT EXISTS students_workspace_name_lookup ON students(workspace_id,lower(full_name));
CREATE INDEX IF NOT EXISTS persons_workspace_name_lookup ON persons(origin_workspace_id,lower(full_name));
