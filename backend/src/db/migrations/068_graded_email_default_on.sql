-- 068: Khi giáo viên chấm (hoặc hệ thống tự chấm) và có điểm chính thức,
-- mặc định gửi email kết quả + nhận xét về cho học sinh / phụ huynh đã xác thực email.
-- Người dùng vẫn có thể tự tắt kênh email trong phần thông báo của tài khoản.
-- Nội dung riêng cho kênh đẩy đi (email/SMS): thông báo web giữ nội dung gọn,
-- email gửi nội dung đầy đủ (điểm + nhận xét từng câu). NULL = dùng nội dung gốc của thông báo.
ALTER TABLE notification_deliveries ADD COLUMN IF NOT EXISTS body_override text;

UPDATE notification_channel_policies SET email = true WHERE event_type = 'graded';