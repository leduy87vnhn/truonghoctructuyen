-- P1: CORE01 identity foundation + CORE03 versioned configuration.
-- Additive migration: `users` remains the account compatibility table while
-- every account is linked 1:1 to a durable Person.

CREATE TABLE persons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name varchar(200) NOT NULL,
  birth_date date,
  status varchar(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active','merged','archived')),
  origin_workspace_id uuid REFERENCES workspaces(id) ON DELETE RESTRICT,
  merged_into_id uuid REFERENCES persons(id) ON DELETE RESTRICT,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (merged_into_id IS NULL OR merged_into_id <> id)
);
CREATE INDEX persons_origin_status ON persons(origin_workspace_id, status);

CREATE TABLE person_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  kind varchar(10) NOT NULL CHECK (kind IN ('email','phone')),
  normalized_value text NOT NULL,
  display_value text NOT NULL,
  verified_at timestamptz,
  revoked_at timestamptz,
  source varchar(20) NOT NULL DEFAULT 'account' CHECK (source IN ('account','import','manual','invitation')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX person_contacts_lookup ON person_contacts(kind, normalized_value) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX person_contacts_account_active ON person_contacts(person_id, kind)
  WHERE source = 'account' AND revoked_at IS NULL;

ALTER TABLE users
  ADD COLUMN person_id uuid REFERENCES persons(id) ON DELETE RESTRICT,
  ADD COLUMN phone_verified_at timestamptz,
  ADD COLUMN auth_version bigint NOT NULL DEFAULT 1,
  ADD COLUMN row_version bigint NOT NULL DEFAULT 1;

INSERT INTO persons(id, full_name, status, created_at, updated_at)
SELECT id, full_name, CASE WHEN status = 'disabled' THEN 'archived' ELSE 'active' END, created_at, created_at
FROM users
ON CONFLICT (id) DO NOTHING;
UPDATE users SET person_id = id WHERE person_id IS NULL;
ALTER TABLE users ALTER COLUMN person_id SET NOT NULL;
CREATE UNIQUE INDEX users_person_unique ON users(person_id);

INSERT INTO person_contacts(person_id, kind, normalized_value, display_value, verified_at, source)
SELECT person_id, 'email', lower(trim(email)), email, email_verified_at, 'account' FROM users
ON CONFLICT DO NOTHING;
INSERT INTO person_contacts(person_id, kind, normalized_value, display_value, verified_at, source)
SELECT person_id, 'phone', regexp_replace(phone, '[^0-9+]', '', 'g'), phone, phone_verified_at, 'account'
FROM users WHERE phone IS NOT NULL AND trim(phone) <> ''
ON CONFLICT DO NOTHING;

CREATE UNIQUE INDEX users_login_phone_unique ON users(phone) WHERE phone IS NOT NULL;

CREATE TABLE auth_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  purpose varchar(24) NOT NULL CHECK (purpose IN ('verify_email','verify_phone','admin_mfa','contact_change')),
  channel varchar(24) NOT NULL CHECK (channel IN ('email','phone')),
  destination_hash text NOT NULL,
  secret_hash text NOT NULL,
  payload jsonb,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX auth_challenges_rate ON auth_challenges(destination_hash, purpose, created_at DESC);

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  family_id uuid NOT NULL,
  refresh_hash text NOT NULL UNIQUE,
  user_agent text,
  ip_hash text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX auth_sessions_account ON auth_sessions(account_id, created_at DESC);

CREATE TABLE user_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_code varchar(40) NOT NULL,
  scope_type varchar(24) NOT NULL CHECK (scope_type IN ('system','workspace','school','class','student')),
  scope_id uuid,
  granted_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope_type = 'system' AND scope_id IS NULL) OR (scope_type <> 'system' AND scope_id IS NOT NULL)),
  CHECK (valid_until IS NULL OR valid_until > valid_from)
);
CREATE INDEX role_assignments_lookup ON user_role_assignments(user_id, scope_type, scope_id);
CREATE UNIQUE INDEX role_assignments_active_system ON user_role_assignments(user_id, role_code)
  WHERE scope_type = 'system' AND revoked_at IS NULL;
CREATE UNIQUE INDEX role_assignments_active_scope ON user_role_assignments(user_id, role_code, scope_type, scope_id)
  WHERE scope_type <> 'system' AND revoked_at IS NULL;

INSERT INTO user_role_assignments(user_id, role_code, scope_type, granted_by)
SELECT id, 'system_admin', 'system', id FROM users WHERE is_system_admin
ON CONFLICT DO NOTHING;

CREATE TABLE system_config_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_key text NOT NULL,
  version integer NOT NULL,
  value jsonb NOT NULL,
  status varchar(20) NOT NULL CHECK (status IN ('draft','validated','active','superseded')),
  created_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  activated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  activated_at timestamptz,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(config_key, version)
);
CREATE UNIQUE INDEX system_config_one_active ON system_config_versions(config_key) WHERE status = 'active';

INSERT INTO system_config_versions(config_key, version, value, status, reason, activated_at)
VALUES ('auth.verification', 1, '{"mode":"EMAIL_ONLY"}'::jsonb, 'active', 'P1 default policy', now());

ALTER TABLE audit_logs
  ADD COLUMN outcome varchar(20) NOT NULL DEFAULT 'success',
  ADD COLUMN correlation_id uuid,
  ADD COLUMN ip_hash text;
CREATE INDEX audit_actor_created ON audit_logs(user_id, created_at DESC);

