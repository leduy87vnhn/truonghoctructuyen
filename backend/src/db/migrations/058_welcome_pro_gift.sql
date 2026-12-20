-- Tài khoản mới khi chuyển sang active được tặng 1 tháng gói Pro (SUPER_VIP) — worker xử lý (lib/planChange.js).
--   welcome_gift_state NULL      = chưa xét (tài khoản mới)
--                      'GRANTED' = đã tặng
--                      'SKIPPED' = không tặng (tài khoản có từ trước khi có chính sách, quản trị hệ thống,
--                                  hoặc lúc kích hoạt đã có gói trả phí)
ALTER TABLE users ADD COLUMN IF NOT EXISTS welcome_gift_state text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS welcome_gift_at timestamptz;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_welcome_gift_state_check;
ALTER TABLE users ADD CONSTRAINT users_welcome_gift_state_check CHECK (welcome_gift_state IS NULL OR welcome_gift_state IN ('GRANTED','SKIPPED'));

-- Tài khoản đã hoạt động / đã khóa từ trước: không áp dụng. Tài khoản đang chờ xác minh (pending) vẫn được tặng khi kích hoạt.
UPDATE users SET welcome_gift_state = 'SKIPPED' WHERE welcome_gift_state IS NULL AND status <> 'pending';

CREATE INDEX IF NOT EXISTS users_welcome_gift_pending ON users(created_at) WHERE welcome_gift_state IS NULL;
