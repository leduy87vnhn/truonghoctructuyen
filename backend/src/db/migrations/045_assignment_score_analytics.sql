CREATE TABLE assignment_score_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  data_hash varchar(64) NOT NULL,
  statistics jsonb NOT NULL,
  ai_analysis jsonb NOT NULL,
  provider varchar(20) NOT NULL DEFAULT 'LOCAL' CHECK (provider = 'LOCAL'),
  model text,
  triggered_by varchar(20) NOT NULL CHECK (triggered_by IN ('AUTO','MANUAL')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assignment_id, data_hash)
);
CREATE INDEX assignment_score_analyses_latest ON assignment_score_analyses(assignment_id, created_at DESC);
