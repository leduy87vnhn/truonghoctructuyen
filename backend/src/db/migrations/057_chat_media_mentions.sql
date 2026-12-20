-- Chat: tin nhắn ảnh / video, gắn thẻ @ và tự xóa tin cũ theo cấu hình quản trị.
--   kind        TEXT | IMAGE | VIDEO
--   attachment  {path, url, mime, size, width, height, name} — file nằm ở uploads/chat/ (không thuộc file_assets,
--               nên chính sách dọn ảnh theo gói không đụng tới; chat tự dọn theo chat.settings.retentionDays)
--   mentions    [{id, name}] người được @ trong tin
-- Cấu hình (bật ảnh/video, dung lượng tối đa, số ngày giữ tin) lưu ở system_config_versions,
-- config_key = 'chat.settings' (xem backend/src/lib/chatSettings.js).
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'TEXT';
ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_kind_check;
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_kind_check CHECK (kind IN ('TEXT','IMAGE','VIDEO'));
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment jsonb;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS mentions jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Job tự xóa quét theo thời gian tạo
CREATE INDEX IF NOT EXISTS chat_messages_created_idx ON chat_messages(created_at);

-- Số tin chưa đọc trước đây sai (chỉ cập nhật "đã đọc" khi người dùng gửi tin). Từ bản này giao diện tự đánh dấu
-- đã xem khi mở phòng; coi mọi tin hiện có là đã xem để không hiện số cũ không chính xác.
UPDATE chat_members cm SET last_read_seq = GREATEST(cm.last_read_seq, cr.next_seq - 1)
  FROM chat_rooms cr WHERE cr.id = cm.room_id;
