CREATE TABLE self_study_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN('ACTIVE','AWAITING_SUBMISSION','GRADING','COMPLETED','CANCELLED')),
  mode text NOT NULL DEFAULT 'ONLINE' CHECK(mode IN('ONLINE','PAPER')),
  criteria jsonb NOT NULL,
  exam_snapshot jsonb NOT NULL,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  images text[] NOT NULL DEFAULT '{}',
  started_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  submitted_at timestamptz,
  completed_at timestamptz,
  score numeric,
  max_score numeric,
  result jsonb,
  provider text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(ends_at > started_at)
);
CREATE UNIQUE INDEX self_study_one_open ON self_study_attempts(user_id) WHERE status IN('ACTIVE','AWAITING_SUBMISSION','GRADING');
CREATE INDEX self_study_user_history ON self_study_attempts(user_id,created_at DESC);

INSERT INTO ui_screen_settings(screen_key,visible_to_users) VALUES('self_study',true) ON CONFLICT(screen_key) DO NOTHING;
