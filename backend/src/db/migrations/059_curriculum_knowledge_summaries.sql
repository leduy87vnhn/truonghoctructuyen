CREATE TABLE curriculum_knowledge_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grade_level integer NOT NULL CHECK (grade_level BETWEEN 1 AND 12),
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  content jsonb NOT NULL,
  provider text,
  model text,
  generated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (grade_level, subject_id)
);

INSERT INTO ui_screen_settings(screen_key,visible_to_users)
VALUES('knowledge_summary',true) ON CONFLICT(screen_key) DO NOTHING;
