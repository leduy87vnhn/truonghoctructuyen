CREATE TABLE analytics_report_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT, report_type text NOT NULL CHECK (report_type IN ('CLASS','ASSIGNMENT','STUDENT')),
  parameters jsonb NOT NULL DEFAULT '{}'::jsonb, status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED','CANCELLED')),
  result_uri text, error_code text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE INDEX analytics_report_jobs_owner_idx ON analytics_report_jobs(workspace_id,requested_by,created_at DESC);

CREATE TABLE analytics_metric_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  subject_type text NOT NULL CHECK (subject_type IN ('CLASS','ASSIGNMENT','STUDENT')), subject_id uuid NOT NULL,
  as_of timestamptz NOT NULL, metrics jsonb NOT NULL, source_publication_id uuid REFERENCES grade_publications(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(subject_type,subject_id,as_of)
);

CREATE TABLE analytics_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  subject_type text NOT NULL CHECK (subject_type IN ('CLASS','ASSIGNMENT','STUDENT')), subject_id uuid NOT NULL,
  kind text NOT NULL, severity text NOT NULL CHECK (severity IN ('INFO','WARNING','CRITICAL')), message text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACKNOWLEDGED','RESOLVED')), reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analytics_alerts_scope_idx ON analytics_alerts(workspace_id,status,created_at DESC);
