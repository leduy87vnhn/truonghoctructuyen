-- Ảnh đại diện (avatar): users.avatar_path lưu tên file trong backend/uploads (public /uploads/*).
-- Chỉ lưu ảnh cuối: khi upload ảnh mới, ảnh cũ bị xóa khỏi đĩa ngay (POST /auth/me/avatar).
-- Chủ ý KHÔNG đưa vào file_assets => không chịu chính sách giữ ảnh theo gói (FREE 30 ngày / VIP 1 năm);
-- avatar là ảnh gần nhất do người dùng chủ động chọn, không tự hết hạn.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_path text;