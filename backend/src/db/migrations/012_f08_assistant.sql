CREATE TABLE assistant_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, title text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assistant_threads_owner_idx ON assistant_threads(workspace_id,owner_id,updated_at DESC);

CREATE TABLE assistant_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), thread_id uuid NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('USER','ASSISTANT','SYSTEM')), content text NOT NULL, task text CHECK (task IN ('DRAFT_ASSIGNMENT','DRAFT_TEACHING_PLAN','SUMMARIZE_CLASS','EXPLAIN_GRADEBOOK')),
  job_id uuid REFERENCES ai_processing_jobs(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assistant_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), thread_id uuid NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  source_message_id uuid REFERENCES assistant_messages(id) ON DELETE SET NULL, kind text NOT NULL CHECK (kind IN ('ASSIGNMENT_DRAFT','TEACHING_PLAN_DRAFT','TEXT')),
  payload jsonb NOT NULL, payload_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assistant_action_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), artifact_id uuid NOT NULL REFERENCES assistant_artifacts(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, action text NOT NULL CHECK (action IN ('CREATE_ASSIGNMENT_DRAFT','CREATE_TEACHING_PLAN_DRAFT')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CONFIRMED','EXECUTED','REJECTED','FAILED')),
  target_id uuid, error_code text, created_at timestamptz NOT NULL DEFAULT now(), confirmed_at timestamptz, executed_at timestamptz
);
