-- 038: Kết bạn (để tìm nhau và nhắn tin riêng) + kênh chat cộng đồng (giáo viên và phụ huynh; không có học sinh).
CREATE TABLE IF NOT EXISTS friendships (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_low   uuid NOT NULL,
  account_high  uuid NOT NULL,
  status        text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  responded_at  timestamptz,
  CHECK (requester_id <> addressee_id),
  CHECK (account_low < account_high),
  UNIQUE (account_low, account_high)
);
CREATE INDEX IF NOT EXISTS friendships_addressee ON friendships(addressee_id, status);
CREATE INDEX IF NOT EXISTS friendships_requester ON friendships(requester_id, status);

-- Kênh cộng đồng: một phòng duy nhất, kind = COMMUNITY.
ALTER TABLE chat_rooms DROP CONSTRAINT IF EXISTS chat_rooms_kind_check;
ALTER TABLE chat_rooms ADD CONSTRAINT chat_rooms_kind_check CHECK (kind IN ('SCHOOL','CLASS','DM','COMMUNITY'));
CREATE UNIQUE INDEX IF NOT EXISTS chat_rooms_single_community ON chat_rooms(kind) WHERE kind = 'COMMUNITY';
INSERT INTO chat_rooms(kind) SELECT 'COMMUNITY' WHERE NOT EXISTS (SELECT 1 FROM chat_rooms WHERE kind = 'COMMUNITY');
