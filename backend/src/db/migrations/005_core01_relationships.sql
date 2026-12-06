-- CORE-01 role profiles, verified relationships, account linking and Person merge.
-- Working migration; folded into the clean baseline before first deployment.

CREATE TABLE teacher_profiles (
  person_id uuid PRIMARY KEY REFERENCES persons(id) ON DELETE RESTRICT,
  professional_title text,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE guardian_profiles (
  person_id uuid PRIMARY KEY REFERENCES persons(id) ON DELETE RESTRICT,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE student_guardians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  guardian_id uuid NOT NULL REFERENCES guardian_profiles(person_id) ON DELETE RESTRICT,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  relationship varchar(30) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','REVOKED')),
  can_view_grades boolean NOT NULL DEFAULT true,
  can_submit boolean NOT NULL DEFAULT true,
  can_notify boolean NOT NULL DEFAULT true,
  approved_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  revoked_at timestamptz,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX student_guardian_open ON student_guardians(student_id,guardian_id,workspace_id)
  WHERE status IN ('PENDING','ACTIVE');
CREATE INDEX student_guardians_guardian ON student_guardians(guardian_id,status);
CREATE INDEX student_guardians_student ON student_guardians(student_id,status);

CREATE TABLE account_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_person_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  contact_hash text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  purpose varchar(24) NOT NULL CHECK (purpose IN ('ACCOUNT_LINK','GUARDIAN_LINK','WORKSPACE_MEMBER')),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);

CREATE TABLE account_link_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  target_person_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  invitation_id uuid REFERENCES account_invitations(id) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED','EXPIRED')),
  reason text,
  decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  decided_at timestamptz,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX account_link_pending ON account_link_requests(requester_id,target_person_id,workspace_id)
  WHERE status='PENDING';
CREATE INDEX account_link_queue ON account_link_requests(workspace_id,status,created_at);

CREATE TABLE guardian_link_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  relation_id uuid NOT NULL REFERENCES student_guardians(id) ON DELETE RESTRICT,
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED','EXPIRED')),
  decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  decided_at timestamptz,
  reason text,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX guardian_link_pending ON guardian_link_requests(relation_id,requester_id) WHERE status='PENDING';

CREATE TABLE person_merge_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  target_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','EXECUTED','FAILED')),
  conflict_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  reason text,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (source_id<>target_id)
);
CREATE UNIQUE INDEX person_merge_pending ON person_merge_requests(source_id,target_id) WHERE status='PENDING';

CREATE TABLE person_merge_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE REFERENCES person_merge_requests(id) ON DELETE RESTRICT,
  source_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  target_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  affected_refs jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

