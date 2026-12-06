-- F10 Chat & Communication: rooms, DM pairs, members, messages, reports, blocks, audit
CREATE TABLE chat_rooms (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       text NOT NULL CHECK (kind IN ('SCHOOL','CLASS','DM')),
  scope_id   uuid,            -- school_id for SCHOOL, class_id for CLASS, NULL for DM
  status     text NOT NULL DEFAULT 'ACTIVE'
               CHECK (status IN ('ACTIVE','LOCKED','ARCHIVED')),
  next_seq   bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Idempotent provision: each school or class has exactly one room
CREATE UNIQUE INDEX chat_rooms_scope_unique
  ON chat_rooms(kind, scope_id) WHERE scope_id IS NOT NULL;

-- DM room uniqueness enforced via chat_dm_pairs
CREATE TABLE chat_dm_pairs (
  room_id      uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  account_low  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_high uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (room_id),
  UNIQUE (account_low, account_high),
  CHECK (account_low < account_high)
);

CREATE TABLE chat_members (
  room_id      uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  account_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         text NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('MEMBER','MODERATOR')),
  joined_seq   bigint NOT NULL DEFAULT 0,
  left_at      timestamptz,
  muted_until  timestamptz,
  last_read_seq bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (room_id, account_id)
);
CREATE INDEX chat_members_account_idx ON chat_members(account_id) WHERE left_at IS NULL;
CREATE INDEX chat_members_account_all_idx ON chat_members(account_id, left_at);

CREATE TABLE chat_messages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id       uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE RESTRICT,
  seq           bigint NOT NULL,
  sender_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  client_msg_id text NOT NULL,
  body_text     text NOT NULL,
  status        text NOT NULL DEFAULT 'VISIBLE'
                  CHECK (status IN ('VISIBLE','HIDDEN','DELETED')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  UNIQUE(room_id, seq),
  UNIQUE(room_id, sender_id, client_msg_id)
);
CREATE INDEX chat_messages_room_seq_idx ON chat_messages(room_id, seq DESC);

CREATE TABLE chat_reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id  uuid NOT NULL REFERENCES chat_messages(id) ON DELETE RESTRICT,
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason      text NOT NULL,
  status      text NOT NULL DEFAULT 'PENDING'
                CHECK (status IN ('PENDING','REVIEWED','DISMISSED')),
  reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_reports_status_idx ON chat_reports(status);

CREATE TABLE chat_blocks (
  blocker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE chat_audit (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id   uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action     text NOT NULL,
  target_id  uuid,
  reason     text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_audit_created_idx ON chat_audit(created_at DESC);
