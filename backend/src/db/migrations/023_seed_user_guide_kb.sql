-- Kho kiến thức ban đầu cho trợ lý hướng dẫn sử dụng (F09).
-- Mỗi bài có phạm vi vai trò và được tìm bằng full-text search trước khi gọi LLM.
WITH guides(slug, role_scope, body) AS (VALUES
  ('account-workspace', 'ALL', 'Tài khoản và không gian làm việc. Sau khi đăng nhập, chọn không gian làm việc ở thanh trên cùng. Mỗi không gian tách riêng lớp, học sinh, học liệu và báo cáo. Trang Cài đặt dùng để đổi thông tin cá nhân, mật khẩu và tùy chọn thông báo.'),
  ('classes-students', 'teacher', 'Lớp học và học sinh. Vào Lớp học, chọn Tạo lớp, nhập tên lớp, môn, khối và năm học. Mở chi tiết lớp để xem mã tham gia, giáo viên, học sinh, bài tập và kết quả. Có thể thêm học sinh tại mục Học sinh hoặc mời bằng mã lớp. Không chia sẻ mã tham gia ra ngoài nhóm cần thiết.'),
  ('materials-exams', 'teacher', 'Học liệu, câu hỏi và đề kiểm tra. Mục Học liệu lưu tài liệu giảng dạy. Ngân hàng câu hỏi cho phép tạo câu hỏi để tái sử dụng. Tại Đề kiểm tra, tạo đề rồi thêm câu hỏi thủ công hoặc dùng chức năng tạo đề bằng AI; luôn xem lại nội dung AI trước khi sử dụng.'),
  ('assignments-grading', 'teacher', 'Bài tập, bài nộp và chấm điểm. Vào Bài tập, tạo bài, chọn lớp, hạn nộp và nội dung. Sau khi giao bài, mở chi tiết bài tập để theo dõi bài nộp. Mục Chấm bài hiển thị các bài cần xử lý; giáo viên có thể nhập điểm, nhận xét hoặc dùng gợi ý AI rồi xác nhận. Sổ điểm và Báo cáo tổng hợp kết quả đã được lưu.'),
  ('calendar-chat', 'ALL', 'Lịch, thông báo và tin nhắn. Lịch hiển thị hạn bài và sự kiện. Chuông Thông báo chứa cập nhật hệ thống. Trang Tin nhắn có phòng theo lớp hoặc trường; chọn phòng, chờ trạng thái Đã kết nối, nhập nội dung và gửi. Khi mạng gián đoạn, trang tự kết nối lại. Tin nhắn không gửi được khi đang mất kết nối.'),
  ('student-guide', 'student', 'Hướng dẫn học sinh. Học sinh dùng trang của mình để xem bài được giao, mở chi tiết, nộp bài và xem kết quả khi giáo viên công bố. Nếu không thấy bài, kiểm tra đúng lớp và thời gian giao bài hoặc liên hệ giáo viên.'),
  ('parent-guide', 'parent', 'Hướng dẫn phụ huynh. Phụ huynh chỉ xem dữ liệu của học sinh đã được liên kết, gồm bài tập, tiến độ và kết quả theo quyền được cấp. Nếu không thấy học sinh, cần kiểm tra lại liên kết với nhà trường.'),
  ('assistant-safety', 'ALL', 'Trợ lý hướng dẫn chỉ giải đáp cách dùng website dựa trên tài liệu đã công bố. Trợ lý không thay người dùng tạo hoặc sửa dữ liệu, không cung cấp điểm hay thông tin cá nhân, và sẽ đề nghị liên hệ hỗ trợ nếu tài liệu chưa có câu trả lời. Không nhập mật khẩu, khóa API hoặc dữ liệu nhạy cảm vào câu hỏi.')
), inserted_articles AS (
  INSERT INTO wa_articles(slug, role_scope, route_key, status)
  SELECT slug, role_scope, '', 'PUBLISHED' FROM guides
  ON CONFLICT (slug) DO UPDATE SET role_scope=EXCLUDED.role_scope, status='PUBLISHED', updated_at=now()
  RETURNING id, slug
), new_versions AS (
  INSERT INTO wa_article_versions(article_id, version, body, locale, published_at)
  SELECT a.id, COALESCE((SELECT MAX(v.version) FROM wa_article_versions v WHERE v.article_id=a.id), 0) + 1,
         g.body, 'vi', now()
  FROM inserted_articles a JOIN guides g USING (slug)
  RETURNING id, article_id
)
UPDATE wa_articles a
SET current_version_id=v.id, updated_at=now()
FROM new_versions v
WHERE a.id=v.article_id;
