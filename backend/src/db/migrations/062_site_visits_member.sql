-- Phân loại lượt truy cập: khách vãng lai (guest) và người dùng đã đăng nhập (member).
-- member_id NULL = khách vãng lai; NOT NULL = thành viên đã đăng nhập (fk users.id).
ALTER TABLE site_visits ADD COLUMN IF NOT EXISTS member_id uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS site_visits_member_bucket ON site_visits(member_id, bucket DESC);