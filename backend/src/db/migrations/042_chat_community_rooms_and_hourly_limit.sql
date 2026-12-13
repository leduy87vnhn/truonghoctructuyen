ALTER TABLE chat_rooms ADD COLUMN IF NOT EXISTS community_code text;
ALTER TABLE chat_rooms DROP CONSTRAINT IF EXISTS chat_rooms_community_code_check;
ALTER TABLE chat_rooms ADD CONSTRAINT chat_rooms_community_code_check
  CHECK (community_code IS NULL OR community_code IN ('GENERAL','TEACHERS','PARENTS','STUDENTS'));

DROP INDEX IF EXISTS chat_rooms_single_community;
UPDATE chat_rooms SET community_code='GENERAL' WHERE kind='COMMUNITY' AND community_code IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS chat_rooms_community_code_unique
  ON chat_rooms(community_code) WHERE kind='COMMUNITY';

INSERT INTO chat_rooms(kind, community_code) VALUES
  ('COMMUNITY','TEACHERS'), ('COMMUNITY','PARENTS'), ('COMMUNITY','STUDENTS')
ON CONFLICT (community_code) WHERE kind='COMMUNITY' DO NOTHING;

INSERT INTO chat_members(room_id, account_id, joined_seq)
SELECT r.id, u.id, GREATEST(r.next_seq - 50, 1)
FROM chat_rooms r JOIN users u ON
  (r.community_code='TEACHERS' AND u.account_type='teacher') OR
  (r.community_code='PARENTS' AND u.account_type='parent') OR
  (r.community_code='STUDENTS' AND u.account_type='student')
WHERE r.kind='COMMUNITY' AND u.status='active'
ON CONFLICT (room_id, account_id) DO UPDATE SET left_at=NULL;

CREATE INDEX IF NOT EXISTS chat_messages_sender_created_idx
  ON chat_messages(sender_id, created_at DESC);
