-- Ghi nhận sự đồng ý Điều khoản sử dụng khi người dùng tự đăng ký.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_version text,
  ADD COLUMN IF NOT EXISTS terms_accepted_ip inet;

-- Làm mới các mục RAG bị thay đổi lớn trong tài liệu hướng dẫn hiện hành.
CREATE TEMP TABLE wa_guide_refresh(slug text, title text, route_key text, keywords text[], body text, slide_number integer) ON COMMIT DROP;
INSERT INTO wa_guide_refresh VALUES
('guide-dashboard','Tổng quan và thao tác nhanh','/',ARRAY['trang chủ','ra đề','kho đề thi','chấm bài','điểm danh'],
 'Trang Tổng quan có các thao tác nhanh Ra đề, Kho đề thi, Chấm bài và Điểm danh. Ra đề mở quy trình thống nhất; Kho đề thi dùng để quản lý, tìm kiếm, lưu và tái sử dụng đề.',3),
('guide-exams','Kho đề thi và tái sử dụng đề','/exams',ARRAY['kho đề','tìm đề','lưu đề','nhân bản','giao nhiều lớp'],
 'Mở Kho đề thi để xem đề của mình và đề đã lưu. Dùng Tìm đề để lọc theo lớp, môn, loại kiểm tra và thời gian xuất bản. Đề đã xuất bản có thể giao cho nhiều lớp; nếu cần sửa nội dung, hãy nhân bản đề rồi chỉnh bản sao.',17),
('guide-ai-exam','Quy trình Ra đề thống nhất','/exams/ai',ARRAY['ra đề','tạo đề ai','tạo đề thủ công','tải đề','ma trận','docx','pdf','ảnh'],
 'Mở Ra đề và thực hiện từng bước. Bước 1 nhập thông tin hoặc tải đề DOCX, PDF, nhiều ảnh để AI phân tích. Bước 2 nhập nội dung kiến thức và chọn tạo bằng AI hay thủ công. Bước 3: với AI, nhập hoặc tải ma trận gồm chương, nội dung, dạng câu, mức độ, số câu và điểm; với thủ công, chọn hoặc tạo câu hỏi trong ngân hàng. Sau khi kiểm tra, cấu hình xáo trộn, tùy chọn ô Điểm và Nhận xét của giáo viên, rồi xuất bản hoặc tải DOCX/PDF.',19),
('guide-chat','Phòng chat và quy tắc sử dụng','/chat',ARRAY['chat','cộng đồng giáo viên','cộng đồng phụ huynh','nhóm bạn cùng tiến','100 tin'],
 'Màn hình Chat có phòng lớp, trường, chat riêng và các phòng cộng đồng theo vai trò: Cộng Đồng Giáo Viên, Cộng Đồng Phụ Huynh, Nhóm Bạn Cùng Tiến dành riêng cho học sinh. Mỗi tài khoản được gửi tối đa 100 tin trong 60 phút cộng gộp trên mọi kênh. Không chia sẻ mật khẩu, dữ liệu nhạy cảm, nội dung xúc phạm hoặc bắt nạt.',23),
('guide-registration-terms','Đăng ký và Điều khoản sử dụng','/register',ARRAY['đăng ký','điều khoản','quy định','đồng ý','nội dung cấm'],
 'Khi đăng ký, người dùng phải đọc và đồng ý Điều khoản sử dụng. Người dùng chịu trách nhiệm về nội dung đăng tải; không đăng nội dung chính trị, dung tục, trái thuần phong mỹ tục, thù ghét, quấy rối, tấn công hoặc bắt nạt; không gây hại, xâm nhập, phát tán mã độc; không khai thác thông tin cá nhân cho mục đích ngoài phạm vi được phép. Đề thi do người dùng tạo có thể được Lớp Học Trực Tuyến lưu trữ, biên tập, chia sẻ, cấp phép hoặc khai thác, kể cả cho mục đích thương mại theo Điều khoản.',32);

INSERT INTO wa_articles(slug,role_scope,route_key,status,keywords)
SELECT slug,'ALL',route_key,'PUBLISHED',keywords FROM wa_guide_refresh
ON CONFLICT(slug) DO UPDATE SET route_key=excluded.route_key,status='PUBLISHED',keywords=excluded.keywords,updated_at=now();

INSERT INTO wa_article_versions(article_id,version,body,locale,published_at,title,reference_label,source_document,source_url,slide_number)
SELECT a.id,COALESCE((SELECT max(v.version) FROM wa_article_versions v WHERE v.article_id=a.id),0)+1,
 r.body,'vi',now(),r.title,'Trang '||r.slide_number||' · '||r.title,
 'Hướng dẫn sử dụng Lớp Học Trực Tuyến','/docs/Huong-dan-su-dung-LopHocTrucTuyen.pdf#page='||r.slide_number,r.slide_number
FROM wa_guide_refresh r JOIN wa_articles a ON a.slug=r.slug;

UPDATE wa_articles a SET current_version_id=v.id,updated_at=now()
FROM (SELECT DISTINCT ON(article_id) id,article_id FROM wa_article_versions ORDER BY article_id,version DESC)v
WHERE a.id=v.article_id AND a.slug IN(SELECT slug FROM wa_guide_refresh);
