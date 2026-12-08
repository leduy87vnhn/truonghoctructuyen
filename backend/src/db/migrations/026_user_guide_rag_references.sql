-- Granular Vietnamese user-guide knowledge base with traceable document references.
ALTER TABLE wa_articles
  ADD COLUMN IF NOT EXISTS keywords text[] NOT NULL DEFAULT '{}';

ALTER TABLE wa_article_versions
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS reference_label text,
  ADD COLUMN IF NOT EXISTS source_document text,
  ADD COLUMN IF NOT EXISTS source_url text,
  ADD COLUMN IF NOT EXISTS slide_number integer;

CREATE INDEX IF NOT EXISTS wa_articles_keywords_idx ON wa_articles USING gin(keywords);

CREATE TEMP TABLE wa_guide_seed (
  slug text, role_scope text, route_key text, title text, slide_number integer,
  keywords text[], body text
) ON COMMIT DROP;

INSERT INTO wa_guide_seed VALUES
('guide-dashboard','teacher','/','Tổng quan và bắt đầu sử dụng',3,ARRAY['tổng quan','bắt đầu','trang chủ','dashboard'],
 'Sau khi đăng nhập, giáo viên sử dụng thanh điều hướng để mở Lớp học, Học sinh, Ngân hàng câu hỏi, Đề kiểm tra, Bài tập, Chấm bài, Báo cáo, Lịch và Trò chuyện. Nên bắt đầu bằng việc tạo lớp, thêm học sinh, chuẩn bị câu hỏi hoặc đề rồi mới giao bài.'),
('guide-create-class','teacher','/classes','Tạo và quản lý lớp học',4,ARRAY['tạo lớp','thêm lớp','lớp học','mã lớp'],
 'Mở Lớp học, chọn Tạo lớp, nhập tên lớp và các thông tin cần thiết rồi lưu. Chọn một lớp trong danh sách để mở trang chi tiết. Lớp rỗng vẫn mở được; tại trang chi tiết có thể thêm học sinh và sử dụng các tab Tổng quan, Học sinh, Điểm danh, Bài tập, Sổ điểm và Thống kê.'),
('guide-class-students','teacher','/classes','Thêm và đăng ký danh sách học sinh vào lớp',6,ARRAY['thêm học sinh','danh sách học sinh','đăng ký học sinh','import học sinh'],
 'Mở Lớp học, chọn lớp cần quản lý rồi mở tab Học sinh. Dùng chức năng thêm học sinh để chọn học sinh đã có hoặc tạo/nhập danh sách theo giao diện. Kiểm tra lại danh sách thành viên trước khi giao bài. Nếu lớp chưa có học sinh, hệ thống vẫn cho mở lớp để thực hiện bước này.'),
('guide-attendance','teacher','/classes','Điểm danh lớp học',7,ARRAY['điểm danh','có mặt','vắng','đi muộn'],
 'Mở lớp và chọn tab Điểm danh. Chọn buổi hoặc ngày học, đánh dấu trạng thái của từng học sinh như có mặt, vắng hoặc đi muộn, sau đó lưu. Có thể quay lại tab này để xem và cập nhật dữ liệu điểm danh.'),
('guide-question-bank','teacher','/questions','Ngân hàng câu hỏi',16,ARRAY['câu hỏi','ngân hàng câu hỏi','tạo câu hỏi','độ khó'],
 'Mở Ngân hàng câu hỏi để tạo, sửa, lọc và tái sử dụng câu hỏi. Khi tạo câu hỏi, nhập nội dung, đáp án và mức độ nhận thức phù hợp: Nhận biết, Thông hiểu, Vận dụng thấp hoặc Vận dụng cao. Câu hỏi đã lưu có thể được đưa vào đề kiểm tra.'),
('guide-exams','teacher','/exams','Tạo đề kiểm tra',17,ARRAY['đề kiểm tra','tạo đề','bài kiểm tra','exam'],
 'Mở Đề kiểm tra, chọn tạo đề mới, nhập tên và thông tin đề. Trong màn hình biên soạn, thêm câu từ ngân hàng hoặc tạo câu mới, sắp xếp câu, thiết lập điểm và lưu đề. Kiểm tra nội dung trước khi dùng đề để giao bài.'),
('guide-ai-exam','teacher','/exams/ai','Sinh câu hỏi và đề bằng AI',19,ARRAY['ai','sinh câu hỏi','tạo đề ai','nhận biết','thông hiểu','vận dụng'],
 'Mở Đề kiểm tra và chọn Sinh câu hỏi bằng AI. Nhập chủ đề/nội dung, sau đó đặt riêng số lượng câu cho bốn mức: Nhận biết (dễ), Thông hiểu, Vận dụng thấp và Vận dụng cao. Có thể chọn nhiều mức trong cùng một lần bằng cách nhập số câu lớn hơn 0 ở từng mức. Xem lại, chỉnh sửa và duyệt câu hỏi trước khi lưu vào đề.'),
('guide-assignments','teacher','/assignments','Giao bài cho lớp',20,ARRAY['giao bài','bài tập','công bố','hạn nộp'],
 'Mở Bài tập, tạo bài giao, chọn đề hoặc nội dung, chọn lớp nhận bài, đặt thời gian mở và hạn nộp rồi công bố. Trước khi giao cần bảo đảm lớp có ít nhất một học sinh; nếu lớp rỗng, hãy mở lớp và thêm học sinh trước. Trang chi tiết bài giao cho biết trạng thái và bài nộp.'),
('guide-grading','teacher','/grading','Chấm bài và duyệt kết quả AI',21,ARRAY['chấm bài','chấm điểm','ai chấm','duyệt điểm'],
 'Mở Chấm bài, chọn bài nộp cần xử lý. Xem câu trả lời, điểm và nhận xét; nếu có gợi ý chấm từ AI thì giáo viên phải kiểm tra trước khi xác nhận. Giáo viên có thể sửa điểm, bổ sung nhận xét và lưu kết quả chính thức.'),
('guide-reports','teacher','/reports','Báo cáo và xuất dữ liệu',22,ARRAY['báo cáo','thống kê','xuất dữ liệu','kết quả'],
 'Mở Báo cáo, chọn phạm vi lớp, bài hoặc khoảng thời gian theo các bộ lọc trên màn hình. Xem số liệu tổng hợp, kết quả học tập và sử dụng chức năng xuất dữ liệu nếu có. Kiểm tra bộ lọc khi số liệu không đúng phạm vi mong muốn.'),
('guide-calendar','teacher','/calendar','Lịch công việc và lịch dạy',15,ARRAY['lịch','calendar','sự kiện','lịch dạy'],
 'Mở Lịch để xem các sự kiện, hạn nộp và công việc theo ngày/tháng. Chọn ngày hoặc nút tạo sự kiện để nhập tiêu đề, thời gian và nội dung rồi lưu. Các hạn nộp liên quan có thể được hiển thị cùng lịch công việc.'),
('guide-chat','ALL','/chat','Trò chuyện trong lớp',23,ARRAY['chat','trò chuyện','tin nhắn','mất kết nối'],
 'Mở Trò chuyện, chọn phòng tương ứng với lớp rồi nhập và gửi tin nhắn. Trạng thái kết nối phải hiển thị đã kết nối; nếu báo mất kết nối, tải lại trang và kiểm tra kết nối mạng. Tin nhắn chỉ nên xuất hiện một lần và có thời gian hợp lệ.'),
('guide-notifications','ALL','/notifications','Thông báo',25,ARRAY['thông báo','email','sms','push'],
 'Mở Thông báo để xem các cập nhật của hệ thống. Tùy cấu hình quản trị, thông báo có thể được gửi trên web, email, SMS hoặc web push. Người dùng nên kiểm tra cài đặt liên hệ và trạng thái đã đọc khi không thấy thông báo mong đợi.'),
('guide-students','teacher','/students','Quản lý hồ sơ học sinh',11,ARRAY['học sinh','hồ sơ học sinh','tạo học sinh','reset mật khẩu'],
 'Mở Học sinh để tìm, tạo và quản lý hồ sơ học sinh. Sau khi tạo, thêm học sinh vào lớp tại tab Học sinh của lớp. Khi cần đặt lại mật khẩu theo quyền được cấp, dùng thao tác quản trị tương ứng và yêu cầu người dùng đổi mật khẩu sau lần đăng nhập đầu tiên.'),
('guide-schools','teacher','/schools','Quản lý trường học',12,ARRAY['trường học','school','đơn vị'],
 'Mở Trường học để xem và quản lý đơn vị trường gắn với tài khoản hoặc workspace. Chọn trường để xem thông tin và các thao tác được phân quyền. Chỉ quản trị viên hoặc người có quyền phù hợp mới thay đổi được cấu hình đơn vị.'),
('guide-workspaces','ALL','/workspaces','Chuyển workspace',26,ARRAY['workspace','không gian làm việc','chuyển trường'],
 'Mở Workspace để xem các không gian làm việc mà tài khoản được tham gia. Chọn workspace cần sử dụng; dữ liệu lớp, học sinh và quyền có thể thay đổi theo workspace hiện tại. Kiểm tra workspace đang chọn nếu không tìm thấy dữ liệu mong đợi.'),
('guide-subscription','ALL','/subscription','Gói sử dụng và hạn mức',27,ARRAY['gói','subscription','hạn mức','nâng cấp'],
 'Mở Gói sử dụng để xem trạng thái gói và các hạn mức hiện tại. Các giới hạn AI, email hoặc SMS còn phụ thuộc chính sách hệ thống do quản trị viên đặt. Liên hệ quản trị khi cần thay đổi gói hoặc khi một hạn mức đã hết.'),
('guide-settings','ALL','/settings','Cài đặt tài khoản và đổi mật khẩu',28,ARRAY['cài đặt','đổi mật khẩu','mật khẩu','tài khoản'],
 'Mở Cài đặt để cập nhật thông tin tài khoản và đổi mật khẩu. Khi nhập mật khẩu có thể dùng biểu tượng con mắt để hiện hoặc ẩn nội dung. Chọn mật khẩu mạnh, lưu thay đổi và đăng nhập lại nếu hệ thống yêu cầu.'),
('guide-ai-assistant','ALL','/ai','Trợ lý hướng dẫn sử dụng',24,ARRAY['hướng dẫn','trợ lý','rag','ai hỏi đáp'],
 'Mở Hướng dẫn sử dụng, nhập câu hỏi mô tả chức năng cần trợ giúp rồi gửi. Trợ lý tìm các mục liên quan trong tài liệu hướng dẫn và trả lời kèm phần Tham khảo. Dùng liên kết Mở tính năng để đi tới màn hình tương ứng hoặc tải tài liệu gốc để xem đúng số slide được dẫn.'),
('guide-login-reset','ALL','/login','Đăng nhập và quên mật khẩu',2,ARRAY['đăng nhập','quên mật khẩu','reset mật khẩu','xác minh email'],
 'Tại màn hình đăng nhập, nhập email và mật khẩu; dùng biểu tượng con mắt để kiểm tra mật khẩu đang nhập. Nếu quên mật khẩu, chọn luồng đặt lại mật khẩu và làm theo liên kết xác minh. Ở môi trường phát triển, liên kết xác minh/reset có thể được in ra log để thử nghiệm.'),
('guide-help-more','ALL','/more','Các chức năng khác và hỗ trợ',29,ARRAY['hỗ trợ','trợ giúp','chức năng khác','lỗi'],
 'Mở mục Thêm để truy cập các chức năng bổ sung được phân quyền. Khi gặp lỗi, ghi lại màn hình, thời điểm, thao tác vừa thực hiện và thông báo lỗi; sau đó gửi cho quản trị viên. Không gửi mật khẩu, khóa API hoặc dữ liệu nhạy cảm trong nội dung hỗ trợ.');

INSERT INTO wa_articles(slug, role_scope, route_key, status, keywords)
SELECT slug, role_scope, route_key, 'PUBLISHED', keywords FROM wa_guide_seed
ON CONFLICT (slug) DO UPDATE SET
  role_scope=EXCLUDED.role_scope, route_key=EXCLUDED.route_key,
  status='PUBLISHED', keywords=EXCLUDED.keywords, updated_at=now();

INSERT INTO wa_article_versions(
  article_id, version, body, locale, published_at, title, reference_label,
  source_document, source_url, slide_number
)
SELECT a.id, COALESCE((SELECT max(v.version) FROM wa_article_versions v WHERE v.article_id=a.id),0)+1,
       s.body, 'vi', now(), s.title, 'Slide ' || s.slide_number || ' · ' || s.title,
       'Hướng dẫn sử dụng Lớp Học Trực Tuyến',
       '/docs/Huong-dan-su-dung-LopHocTrucTuyen.pdf#page=' || s.slide_number,
       s.slide_number
FROM wa_guide_seed s JOIN wa_articles a ON a.slug=s.slug;

UPDATE wa_articles a SET current_version_id = latest.id, updated_at=now()
FROM (
  SELECT DISTINCT ON (article_id) id, article_id
  FROM wa_article_versions ORDER BY article_id, version DESC
) latest
WHERE a.id=latest.article_id AND a.slug IN (SELECT slug FROM wa_guide_seed);
