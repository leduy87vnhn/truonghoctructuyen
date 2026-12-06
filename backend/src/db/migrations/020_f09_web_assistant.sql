-- F09 Web Assistant: config versions, KB articles, sessions, turns, runs, feedback
CREATE TABLE wa_config_versions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode            text NOT NULL DEFAULT 'LOCAL_FIRST'
                    CHECK (mode IN ('LOCAL_FIRST','LOCAL_ONLY','OPENAI_ONLY')),
  local_url       text NOT NULL DEFAULT '',
  local_model     text NOT NULL DEFAULT '',
  cloud_model     text NOT NULL DEFAULT '',
  timeout_ms      integer NOT NULL DEFAULT 15000,
  fallback_enabled boolean NOT NULL DEFAULT true,
  limits_json     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_config_created_idx ON wa_config_versions(created_at DESC);

CREATE TABLE wa_articles (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug               text NOT NULL UNIQUE,
  role_scope         text NOT NULL DEFAULT 'ALL'
                       CHECK (role_scope IN ('ALL','teacher','student','parent')),
  route_key          text NOT NULL DEFAULT '',
  status             text NOT NULL DEFAULT 'DRAFT'
                       CHECK (status IN ('DRAFT','PUBLISHED','ARCHIVED')),
  current_version_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_articles_status_role_idx ON wa_articles(status, role_scope);
CREATE INDEX wa_articles_route_idx ON wa_articles(route_key) WHERE status = 'PUBLISHED';

CREATE TABLE wa_article_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id  uuid NOT NULL REFERENCES wa_articles(id) ON DELETE CASCADE,
  version     integer NOT NULL,
  body        text NOT NULL,
  locale      text NOT NULL DEFAULT 'vi',
  published_at timestamptz,
  author_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE(article_id, version)
);

ALTER TABLE wa_articles ADD CONSTRAINT wa_articles_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES wa_article_versions(id) ON DELETE SET NULL;

CREATE TABLE wa_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_scope  text NOT NULL DEFAULT 'ALL',
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL DEFAULT (now() + INTERVAL '24 hours')
);
CREATE INDEX wa_sessions_account_idx ON wa_sessions(account_id, created_at DESC);
CREATE INDEX wa_sessions_expires_idx ON wa_sessions(expires_at);

CREATE TABLE wa_turns (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id          uuid NOT NULL REFERENCES wa_sessions(id) ON DELETE CASCADE,
  request_id          text NOT NULL,
  sanitized_question  text NOT NULL,
  answer              text NOT NULL DEFAULT '',
  article_version_ids uuid[] NOT NULL DEFAULT '{}',
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE(session_id, request_id)
);
CREATE INDEX wa_turns_session_idx ON wa_turns(session_id, created_at DESC);

CREATE TABLE wa_runs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turn_id           uuid NOT NULL REFERENCES wa_turns(id) ON DELETE CASCADE,
  provider          text NOT NULL CHECK (provider IN ('LOCAL','OPENAI')),
  status            text NOT NULL
                      CHECK (status IN ('OK','FALLBACK','ERROR','TIMEOUT','CIRCUIT_OPEN')),
  error_code        text,
  latency_ms        integer,
  token_count       integer,
  config_version_id uuid REFERENCES wa_config_versions(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_runs_turn_idx ON wa_runs(turn_id);

CREATE TABLE wa_feedback (
  turn_id    uuid NOT NULL REFERENCES wa_turns(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  helpful    boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (turn_id, account_id)
);
