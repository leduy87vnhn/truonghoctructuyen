-- Số lần xác thực thành công. Dữ liệu cũ không có lịch sử đầy đủ, nên tài khoản
-- từng đăng nhập được khởi tạo là 1; từ migration này trở đi bộ đếm là chính xác.
ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count bigint NOT NULL DEFAULT 0;
UPDATE users SET login_count = 1 WHERE last_login_at IS NOT NULL AND login_count = 0;
