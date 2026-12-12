-- 033: Quản trị hệ thống quyết định mỗi loại thông báo được gửi qua kênh nào.
-- Thông báo trên web (trong ứng dụng) luôn có. Email / SMS / thông báo đẩy trình duyệt mặc định TẮT.
-- Người dùng vẫn có thể tự tắt bớt một kênh đã được bật (notification_preferences).
CREATE TABLE IF NOT EXISTS notification_channel_policies (
  event_type  text PRIMARY KEY,
  label       text NOT NULL,
  audience    text NOT NULL DEFAULT '',
  sort_order  integer NOT NULL DEFAULT 100,
  email       boolean NOT NULL DEFAULT false,
  sms         boolean NOT NULL DEFAULT false,
  web_push    boolean NOT NULL DEFAULT false,
  updated_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO notification_channel_policies(event_type, label, audience, sort_order) VALUES
  ('assignment',        'Có bài tập / bài kiểm tra mới được giao',         'Học sinh, phụ huynh', 10),
  ('reminder',          'Nhắc hạn nộp bài',                                 'Học sinh, phụ huynh', 11),
  ('graded',            'Bài làm đã có điểm',                               'Học sinh, phụ huynh', 12),
  ('submission',        'Học sinh / phụ huynh đã nộp bài',                  'Giáo viên',           13),
  ('exam_review',       'Đề thi cần duyệt / kết quả duyệt đề',              'Giáo viên',           20),
  ('class_join',        'Học sinh vào lớp bằng mã lớp',                     'Giáo viên',           30),
  ('guardian_request',  'Phụ huynh xin liên kết với học sinh',              'Giáo viên',           31),
  ('guardian',          'Kết quả duyệt yêu cầu làm phụ huynh',              'Phụ huynh',           32),
  ('guardian_link',     'Lời mời / kết quả liên kết tài khoản phụ huynh',   'Phụ huynh, giáo viên', 33),
  ('student_link',      'Lời mời / kết quả liên kết tài khoản học sinh',    'Học sinh, giáo viên', 34),
  ('invite',            'Lời mời tham gia không gian làm việc',             'Mọi người dùng',      40),
  ('friend',            'Lời mời kết bạn / chấp nhận kết bạn',              'Mọi người dùng',      50),
  ('calendar_reminder', 'Nhắc lịch (lịch dạy, sự kiện)',                    'Người tạo lịch',      60),
  ('campaign',          'Thông báo chiến dịch do giáo viên/nhà trường gửi', 'Học sinh, phụ huynh', 70),
  ('subscription',      'Gói tài khoản (duyệt, từ chối, hết hạn)',          'Người dùng, quản trị', 80)
ON CONFLICT (event_type) DO NOTHING;
