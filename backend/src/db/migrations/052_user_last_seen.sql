-- Hoạt động gần nhất của tài khoản trên web. Khởi tạo từ lần đăng nhập cuối để
-- dữ liệu quản trị không bị trống ngay sau khi triển khai.
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
UPDATE users SET last_seen_at = last_login_at WHERE last_seen_at IS NULL AND last_login_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_last_seen_at ON users(last_seen_at DESC);
