// Nội dung tài liệu hướng dẫn — NGUỒN DUY NHẤT cho:
//   - file PDF/PPTX (build-guide.mjs),
//   - kho tri thức của AI Trợ lý / Hướng dẫn & tra cứu (backend/scripts/sync-user-guide.mjs).
// Mỗi mục = 1 trang trong PDF; AI trích dẫn "Trang N" và mở đúng trang.

export const GUIDE_VERSION = '2026-12-19';
export const GUIDE_TITLE = 'Hướng dẫn sử dụng Lớp Học Trực Tuyến';
export const GUIDE_PDF = '/docs/Huong-dan-su-dung-LopHocTrucTuyen.pdf';

/** Ảnh chụp: role = tài khoản demo dùng để chụp; route có thể chứa {classId}, {assignmentId}... */
export const SHOTS = [
  { file: 'login', role: 'anon', route: '/login' },
  { file: 'register', role: 'anon', route: '/register' },
  { file: 'dashboard', role: 'teacher', route: '/' },
  { file: 'classes', role: 'teacher', route: '/classes' },
  { file: 'class-overview', role: 'teacher', route: '/classes/{classId}' },
  { file: 'class-students', role: 'teacher', route: '/classes/{classId}/students' },
  { file: 'class-guardians', role: 'teacher', route: '/classes/{classId}/guardians' },
  { file: 'class-attendance', role: 'teacher', route: '/classes/{classId}/attendance' },
  { file: 'class-assignments', role: 'teacher', route: '/classes/{classId}/assignments' },
  { file: 'class-gradebook', role: 'teacher', route: '/classes/{classId}/gradebook' },
  { file: 'class-stats', role: 'teacher', route: '/classes/{classId}/stats' },
  { file: 'students', role: 'teacher', route: '/students' },
  { file: 'schools', role: 'teacher', route: '/schools' },
  { file: 'identity', role: 'teacher', route: '/identity' },
  { file: 'teaching', role: 'teacher', route: '/teaching' },
  { file: 'calendar', role: 'teacher', route: '/calendar' },
  { file: 'questions', role: 'teacher', route: '/questions' },
  { file: 'question-editor', role: 'teacher', route: '/questions', steps: [{ role: ['button', /Thêm câu hỏi|Tạo câu hỏi/], wait: 1000 }] },
  { file: 'question-figure', role: 'teacher', route: '/questions', steps: [{ role: ['button', /Tạo câu hỏi/] }, { click: 'Vẽ bằng mô tả' }, { click: 'Chóp có SA ⊥ đáy', wait: 1500 }] },
  { file: 'exam-ai-1', role: 'teacher', route: '/exams/ai' },
  { file: 'exams', role: 'teacher', route: '/exams' },
  { file: 'exam-builder', role: 'teacher', route: '/exams/{aiExamId}' },
  { file: 'assignments', role: 'teacher', route: '/assignments' },
  { file: 'assignment-detail', role: 'teacher', route: '/assignments/{assignmentId}' },
  { file: 'grading', role: 'teacher', route: '/grading' },
  { file: 'grade-submission', role: 'teacher', route: '/grading/submissions/{submissionId}' },
  { file: 'self-study', role: 'teacher', route: '/self-study' },
  { file: 'reports', role: 'teacher', route: '/reports' },
  { file: 'notifications', role: 'teacher', route: '/notifications' },
  { file: 'chat', role: 'teacher', route: '/chat' },
  { file: 'ai-grade', role: 'teacher', route: '/ai' },
  { file: 'ai-guide', role: 'teacher', route: '/ai', steps: [{ role: ['button', /Hướng dẫn/] }] },
  { file: 'settings', role: 'teacher', route: '/settings' },
  { file: 'subscription', role: 'teacher', route: '/subscription' },
  { file: 'workspaces', role: 'teacher', route: '/workspaces' },
  { file: 'student-home', role: 'student', route: '/s' },
  { file: 'student-assignment', role: 'student', route: '/s/assignments/{assignmentId}' },
  { file: 'student-grades', role: 'student', route: '/s/grades' },
  { file: 'student-classes', role: 'student', route: '/s/classes' },
  { file: 'student-mobile', role: 'student-mobile', route: '/s' },
  { file: 'parent-home', role: 'parent', route: '/s' },
  { file: 'parent-grades', role: 'parent', route: '/s/grades' },
  { file: 'parent-classes', role: 'parent', route: '/s/classes' },
  { file: 'admin-users', role: 'admin', route: '/admin/users' },
  { file: 'admin-system', role: 'admin', route: '/admin/system' },
  { file: 'admin-video', role: 'admin', route: '/admin/system', steps: [{ role: ['tab', 'Video giới thiệu'] }] },
  { file: 'admin-exams', role: 'admin', route: '/admin/exams' },
];

/**
 * Các trang hướng dẫn. role: ALL | teacher | student | parent (AI chỉ dùng mục hợp với vai trò người hỏi).
 * Trang 1 là bìa, trang 2 là mục lục; mục đầu tiên dưới đây là trang 3.
 */
export const SECTIONS = [
  // ---------- Bắt đầu ----------
  { slug: 'guide-intro-video', role: 'ALL', route: '/', group: 'Bắt đầu', title: 'Video giới thiệu 2 phút', shot: 'dashboard',
    keywords: ['video', 'video giới thiệu', 'xem video', 'giới thiệu website', 'làm quen'],
    bullets: [
      'Video giới thiệu khoảng 2 phút tóm tắt các tính năng chính: quản lý lớp, ra đề bằng AI, chấm bài từ ảnh, sổ điểm và kết nối phụ huynh.',
      'Nút "Xem video giới thiệu" (biểu tượng nút phát ▶) có ở đầu trang Tổng quan cạnh lời chào, ở trang Đăng nhập, Đăng ký, tab Hướng dẫn & tra cứu của Trợ lý và trang chủ của học sinh, phụ huynh.',
      'Bấm nút để mở video ngay trên trang; bấm ra ngoài khung hoặc phím Esc để đóng.',
    ] },
  { slug: 'guide-register', role: 'ALL', route: '/register', group: 'Bắt đầu', title: 'Đăng ký tài khoản', shot: 'register',
    keywords: ['đăng ký', 'tạo tài khoản', 'giáo viên', 'học sinh', 'phụ huynh', 'điều khoản', 'xác minh email'],
    bullets: [
      'Mở lophoctructuyen.com.vn, chọn "Đăng ký ngay", rồi chọn loại tài khoản: Giáo viên, Học sinh hoặc Phụ huynh. Loại tài khoản quyết định các màn hình bạn thấy.',
      'Nhập họ tên, email và mật khẩu tối thiểu 12 ký tự. Số điện thoại không bắt buộc.',
      'Đọc và tick đồng ý Điều khoản sử dụng và Quy tắc cộng đồng, rồi bấm "Tạo tài khoản". Mở email để bấm liên kết xác minh trước khi đăng nhập.',
      'Học sinh và phụ huynh chỉ được liên kết với hồ sơ học sinh/phụ huynh của lớp sau khi chính chủ tài khoản xác nhận.',
    ] },
  { slug: 'guide-login', role: 'ALL', route: '/login', group: 'Bắt đầu', title: 'Đăng nhập, quên mật khẩu, ngôn ngữ', shot: 'login',
    keywords: ['đăng nhập', 'quên mật khẩu', 'đặt lại mật khẩu', 'ngôn ngữ', 'tiếng anh', 'english'],
    bullets: [
      'Đăng nhập bằng email hoặc số điện thoại đã xác minh và mật khẩu.',
      'Quên mật khẩu: bấm "Quên mật khẩu?", nhập email, rồi làm theo liên kết đặt lại mật khẩu được gửi tới email.',
      'Chọn Tiếng Việt hoặc English ở cuối trang đăng nhập, hoặc trong Cài đặt sau khi đăng nhập.',
      'Trên điện thoại, website hiển thị thanh điều hướng ở cuối màn hình; có thể "Thêm vào màn hình chính" để dùng như ứng dụng.',
    ] },
  { slug: 'guide-dashboard', role: 'teacher', route: '/', group: 'Bắt đầu', title: 'Trang Tổng quan của giáo viên', shot: 'dashboard',
    keywords: ['tổng quan', 'trang chủ', 'dashboard', 'thao tác nhanh', 'cần xử lý', 'không gian làm việc'],
    bullets: [
      'Đầu trang là lời chào kèm nút xem video giới thiệu. Bên dưới là số lớp đang dạy, số học sinh, bài chờ chấm và bài đang giao; bấm vào từng ô để mở màn hình tương ứng.',
      'Thao tác nhanh: Ra đề, Kho đề thi, Chấm bài, Điểm danh. Mục "Cần xử lý" nhắc các việc tồn đọng; "Lớp học của tôi" mở nhanh từng lớp.',
      'Ô chọn ở góc trên bên trái để chuyển không gian làm việc (Cá nhân hoặc trường/trung tâm). Dữ liệu lớp, học sinh, điểm của mỗi không gian tách biệt.',
      'Chuông ở góc trên bên phải hiện thông báo mới; ảnh đại diện mở Cài đặt và Đăng xuất.',
    ] },

  // ---------- Lớp học ----------
  { slug: 'guide-create-class', role: 'teacher', route: '/classes', group: 'Lớp học', title: 'Tạo và quản lý lớp học', shot: 'classes',
    keywords: ['tạo lớp', 'lớp học', 'danh sách lớp', 'lưu trữ lớp', 'sửa lớp'],
    bullets: [
      'Mở Lớp học → Danh sách lớp, bấm "Tạo lớp", nhập tên lớp, môn, khối và năm học rồi lưu. Môn học chọn theo danh mục Chương trình GDPT 2018.',
      'Mỗi thẻ lớp hiển thị môn, năm học, số học sinh và giáo viên. Bấm vào thẻ để mở trang chi tiết lớp.',
      'Nút "Lưu trữ" xem các lớp đã cất đi; trong trang lớp, nút "Sửa" đổi thông tin lớp.',
      'Năm học và học kỳ do quản trị hệ thống tạo; giáo viên không tự tạo năm học.',
    ] },
  { slug: 'guide-class-join', role: 'teacher', route: '/classes', group: 'Lớp học', title: 'Mã lớp, QR tham gia và tab Tổng quan', shot: 'class-overview',
    keywords: ['mã lớp', 'qr', 'mã tham gia', 'link tham gia', 'mời học sinh', 'vào lớp'],
    bullets: [
      'Đầu trang lớp có Mã tham gia lớp, nút "QR tham gia" và đường link vào lớp. Bấm biểu tượng sao chép để gửi cho học sinh, phụ huynh; biểu tượng làm mới để đổi mã khi cần.',
      'Học sinh vào lớp bằng mã lớp kèm mã học sinh giáo viên cấp; phụ huynh gửi yêu cầu bằng mã lớp, mã học sinh của con và quan hệ. Giáo viên nhận thông báo để duyệt.',
      'Tab Tổng quan hiển thị số học sinh, bài đã giao, bài chờ chấm, tỷ lệ chuyên cần và các bài tập đang mở.',
      'Các tab khác của lớp: Học sinh, Phụ huynh, Điểm danh, Bài tập, Sổ điểm, Thống kê.',
    ] },
  { slug: 'guide-class-students', role: 'teacher', route: '/classes', group: 'Lớp học', title: 'Thêm học sinh, nhập từ Excel', shot: 'class-students',
    keywords: ['thêm học sinh', 'nhập excel', 'danh sách học sinh', 'mã học sinh', 'liên kết tài khoản học sinh'],
    bullets: [
      'Tab Học sinh: bấm "Thêm học sinh" để nhập từng em, hoặc "Nhập từ Excel" để thêm cả danh sách theo file mẫu.',
      'Mỗi dòng hiển thị mã học sinh, phụ huynh, trạng thái tài khoản và điểm trung bình (TB) hiện tại của học kỳ.',
      'Menu ⋮ ở cuối dòng để sửa, chuyển hoặc liên kết tài khoản học sinh. Liên kết chỉ có hiệu lực khi chủ tài khoản xác nhận.',
      'Màn hình Lớp học → Học sinh liệt kê tất cả học sinh trong các lớp bạn phụ trách, có ô tìm theo tên hoặc mã.',
    ] },
  { slug: 'guide-class-guardians', role: 'teacher', route: '/classes', group: 'Lớp học', title: 'Phụ huynh của lớp', shot: 'class-guardians',
    keywords: ['phụ huynh', 'thêm phụ huynh', 'liên kết phụ huynh', 'giám hộ', 'quyền nộp bài thay'],
    bullets: [
      'Tab Phụ huynh: "Thêm phụ huynh" hoặc "Nhập từ Excel" để ghi nhận bố/mẹ/người giám hộ cho từng học sinh.',
      'Bấm "Liên kết tài khoản" để gắn hồ sơ phụ huynh với tài khoản Phụ huynh thật (tìm theo email/số điện thoại); phụ huynh phải xác nhận.',
      'Giáo viên duyệt yêu cầu làm phụ huynh gửi từ mã lớp, và cấp quyền xem điểm, nộp bài thay con, nhận thông báo.',
    ] },
  { slug: 'guide-attendance', role: 'teacher', route: '/classes', group: 'Lớp học', title: 'Điểm danh', shot: 'class-attendance',
    keywords: ['điểm danh', 'có mặt', 'vắng', 'muộn', 'có phép', 'chuyên cần'],
    bullets: [
      'Mở lớp → tab Điểm danh (hoặc nút Điểm danh ở trang Tổng quan), chọn ngày.',
      'Với mỗi học sinh bấm C (có mặt), V (vắng), M (muộn) hoặc P (có phép). Nút "Tất cả có mặt" đánh dấu nhanh cả lớp.',
      'Bấm "Lưu" ở thanh dưới cùng. Số có mặt/vắng/muộn/có phép hiện ngay phía trên danh sách và được tính vào tỷ lệ chuyên cần.',
    ] },
  { slug: 'guide-gradebook', role: 'teacher', route: '/classes', group: 'Lớp học', title: 'Sổ điểm và công bố điểm', shot: 'class-gradebook',
    keywords: ['sổ điểm', 'bảng điểm', 'cột điểm', 'công bố điểm', 'điểm trung bình', 'học kỳ'],
    bullets: [
      'Tab Sổ điểm: chọn môn và học kỳ. Mỗi cột là một bài kiểm tra (miệng, 15 phút, giữa kỳ...) hoặc một bài giao.',
      'Điểm bài giao được ghi tự động khi giáo viên chấm điểm; có thể nhập hoặc sửa trực tiếp trong ô.',
      'Bấm "Cột điểm" để thêm cột; bấm "Công bố" để học sinh, phụ huynh thấy bảng điểm kỳ và điểm trung bình.',
      'Tab Thống kê hiển thị điểm trung bình lớp, tỷ lệ chuyên cần, phân bố học lực và kết quả từng bài tập.',
    ] },

  // ---------- Câu hỏi & đề thi ----------
  { slug: 'guide-question-bank', role: 'teacher', route: '/questions', group: 'Câu hỏi & đề thi', title: 'Ngân hàng câu hỏi', shot: 'questions',
    keywords: ['ngân hàng câu hỏi', 'câu hỏi', 'tab môn', 'sinh câu hỏi bằng ai', 'lọc câu hỏi'],
    bullets: [
      'Câu hỏi được chia theo tab môn học (Toán, Ngữ văn, Tiếng Anh, Vật lí, Hóa học, Sinh học, Lịch sử, Địa lí lên đầu). Hàng tab cuộn ngang; trên máy tính có thể lăn chuột, giữ chuột kéo hoặc bấm mũi tên.',
      'Lọc theo loại: Trắc nghiệm 1 đáp án, Nhiều đáp án, Đúng/Sai, Trả lời ngắn, Tự luận; ô tìm kiếm theo nội dung, chủ đề.',
      '"Sinh câu hỏi bằng AI" tạo câu hỏi theo chủ đề, mức độ; "Tạo câu hỏi" soạn tay. Câu do AI tạo có nhãn "Tạo bởi AI".',
      'Menu ⋮ của từng câu để sửa, nhân bản hoặc xóa; câu đã dùng trong đề vẫn giữ phiên bản cũ trong đề đó.',
    ] },
  { slug: 'guide-question-editor', role: 'teacher', route: '/questions', group: 'Câu hỏi & đề thi', title: 'Soạn câu hỏi và công thức toán', shot: 'question-editor',
    keywords: ['tạo câu hỏi', 'công thức', 'công thức toán', 'latex', 'phân số', 'căn', 'đáp án', 'barem'],
    bullets: [
      'Chọn loại câu, nhập nội dung, phương án (bấm vào chữ cái để đánh dấu đáp án đúng), điểm, độ khó, khối lớp và môn.',
      'Công thức toán viết trong cặp dấu $...$, ví dụ $x^2-5x+6=0$, $\\frac{3}{4}$, $\\sqrt{2}$, $\\widehat{ABC}$. Công thức hiển thị chuẩn trên web, trong file PDF và trong file Word (Word sửa tiếp được).',
      'Câu tự luận có hướng dẫn chấm/barem từng bước để AI và giáo viên chấm thống nhất.',
      'Phần "Hình minh họa": Không có hình, Vẽ bằng mô tả, hoặc Tải ảnh lên (PNG/JPG).',
    ] },
  { slug: 'guide-figures', role: 'teacher', route: '/questions', group: 'Câu hỏi & đề thi', title: 'Vẽ hình học, đồ thị, bảng biến thiên', shot: 'question-figure',
    keywords: ['hình học', 'vẽ hình', 'hình vẽ', 'hình chóp', 'tam giác', 'đồ thị', 'bảng biến thiên', 'hình không gian', 'oxy'],
    bullets: [
      'Chọn "Vẽ bằng mô tả" rồi bấm một mẫu: tam giác vuông + đường cao, tam giác nội tiếp, tiếp tuyến, hình thang, hệ trục Oxy, hình chóp, lăng trụ/lập phương, nón/trụ/cầu, đồ thị hàm số, bảng biến thiên.',
      'Sửa mô tả theo đề, ví dụ "triangle ABC right=A AB=3 AC=4", "foot H A BC". Hệ thống tự tính tọa độ nên hình luôn đúng số liệu; hình không gian tự vẽ nét đứt cho cạnh khuất.',
      'Hình xem trước cập nhật ngay khi gõ; dòng mô tả sai sẽ báo "Dòng N: ..." để sửa. Bấm "Cú pháp" để xem đầy đủ các lệnh vẽ.',
      'Khi AI ra đề, AI cũng viết mô tả hình theo cú pháp này, nên đề hình học có hình chính xác.',
    ] },
  { slug: 'guide-ai-exam', role: 'teacher', route: '/exams/ai', group: 'Câu hỏi & đề thi', title: 'Ra đề: quy trình 4 bước', shot: 'exam-ai-1',
    keywords: ['ra đề', 'tạo đề', 'tạo đề ai', 'ma trận', 'barem', 'bài tập', 'kiểm tra', 'đề thi'],
    bullets: [
      'Bước 1 – Thông tin đề: tên đề, chọn Bài tập hoặc Kiểm tra, khối lớp, môn, thời gian làm bài, loại kiểm tra; hoặc tải đề có sẵn (DOCX, PDF, nhiều ảnh) để AI đọc.',
      'Bước 2 – Nội dung kiến thức: nhập chương/bài cần kiểm tra, chọn tạo bằng AI hay thủ công.',
      'Bước 3 – Ma trận & barem: nhập hoặc tải file Excel ma trận (chương, nội dung, dạng câu, mức độ, số câu, điểm). Hệ thống tự đọc ma trận.',
      'Bước 4 – Kiểm tra đề: AI soạn từng câu đúng ma trận, tự giải để xác định đáp án và chia barem. Trong lúc chờ có tiến trình và đồng hồ; xong thì xem lại, sửa rồi xuất bản.',
    ] },
  { slug: 'guide-import-exam', role: 'teacher', route: '/exams/ai', group: 'Câu hỏi & đề thi', title: 'Nhập đề có sẵn (kể cả đề có hình)', shot: 'exam-ai-1',
    keywords: ['tải đề', 'nhập đề', 'đọc đề', 'scan đề', 'ảnh đề', 'đề có hình', 'docx', 'pdf'],
    bullets: [
      'Ở Bước 1 của Ra đề, tải ảnh chụp đề (nhiều trang), file Word hoặc PDF. AI đọc đề, tách câu hỏi, phương án và đáp án nếu có.',
      'Với ảnh đề có hình vẽ, hệ thống tự tìm và cắt từng hình rồi gắn đúng vào câu hỏi dùng hình đó; câu dùng nhiều hình được ghép thành một hình. Ảnh nhúng trong file Word cũng được giữ lại.',
      'Kiểm tra lại từng câu sau khi nhập: chỉnh nội dung, công thức, hình minh họa nếu cần, rồi lưu thành đề.',
      'PDF chỉ có chữ (không phải ảnh chụp) thì chưa lấy được hình; nên chụp ảnh trang có hình để tải lên.',
    ] },
  { slug: 'guide-exams', role: 'teacher', route: '/exams', group: 'Câu hỏi & đề thi', title: 'Kho đề thi và chia sẻ đề bằng mã', shot: 'exams',
    keywords: ['kho đề', 'kho đề thi', 'tìm đề', 'mã đề', 'lưu đề', 'lượt làm', 'nhân bản đề', 'chia sẻ đề'],
    bullets: [
      'Kho đề thi chia tab theo môn, có ô tìm theo tên hoặc mã đề (DE-XXXXXX), lọc khối lớp, loại kiểm tra và trạng thái (Nháp, Chờ duyệt, Đã xuất bản).',
      'Mỗi thẻ đề cho biết số câu, tổng điểm, số lần đã giao, số lượt làm; bấm "Giao bài" để giao cho lớp.',
      'Mỗi đề có mã riêng. Gửi mã cho đồng nghiệp: họ bấm "Tìm đề", nhập mã để xem và "Lưu" đề vào kho của mình.',
      'Menu ⋮ để nhân bản, xuất file hoặc xóa đề. Đề đã giao muốn sửa thì nhân bản rồi sửa bản sao.',
    ] },
  { slug: 'guide-exam-builder', role: 'teacher', route: '/exams', group: 'Câu hỏi & đề thi', title: 'Chi tiết đề, xuất PDF/Word', shot: 'exam-builder',
    keywords: ['chi tiết đề', 'sửa đề', 'xuất pdf', 'xuất word', 'in đề', 'xáo trộn', 'ô điểm', 'lời phê', 'xuất bản'],
    bullets: [
      'Đề đi qua 5 bước: Thông tin, Nguồn câu hỏi, Nội dung đề, Cấu hình, Xuất bản. Ở Nội dung đề có thể đổi điểm, sắp xếp hoặc xóa câu.',
      'Cấu hình: xáo trộn câu/phương án khi học sinh làm trực tuyến (file in vẫn giữ thứ tự gốc); bật "Hiển thị ô điểm và lời phê" để thêm khung Điểm/Nhận xét.',
      'Nút "In đề" tải đề dạng PDF hoặc Word (có công thức và hình vẽ), kèm bản đáp án/hướng dẫn chấm cho giáo viên.',
      'Bấm Xuất bản để đề vào Kho đề và có thể giao cho lớp.',
    ] },

  // ---------- Giao bài & chấm bài ----------
  { slug: 'guide-assignments', role: 'teacher', route: '/assignments', group: 'Giao bài & chấm bài', title: 'Giao bài cho lớp', shot: 'assignments',
    keywords: ['giao bài', 'bài tập đã giao', 'hạn nộp', 'nộp muộn', 'qr nộp bài', 'bài giao'],
    bullets: [
      'Từ Kho đề bấm "Giao bài" (hoặc lớp → tab Bài tập → Giao bài): chọn lớp, hạn nộp, có cho nộp muộn không và loại cột điểm. Học sinh, phụ huynh nhận thông báo.',
      'Bài tập đã giao liệt kê các bài theo trạng thái Tất cả, Bản nháp, Đã công bố, Đã đóng; mỗi dòng có hạn nộp và số bài đã nộp.',
      'Biểu tượng QR cạnh bài giao tạo mã QR để học sinh chưa có tài khoản quét và nộp bài, chọn tên mình trong danh sách lớp.',
    ] },
  { slug: 'guide-assignment-detail', role: 'teacher', route: '/assignments', group: 'Giao bài & chấm bài', title: 'Theo dõi bài nộp, chấm hàng loạt', shot: 'assignment-detail',
    keywords: ['bài nộp', 'chấm điểm', 'ai chấm tất cả', 'nạp bài', 'nộp thay', 'phổ điểm', 'chấm hàng loạt'],
    bullets: [
      'Trang bài giao hiển thị: Đã nộp, Chờ chấm, AI đề xuất, Đã chấm; phổ điểm toàn bài và phổ điểm từng câu.',
      '"AI chấm tất cả" để AI đọc câu trả lời và ảnh bài làm của mọi bài chờ chấm, đề xuất điểm kèm nhận xét. Điểm chỉ chính thức khi giáo viên duyệt.',
      'Tick chọn học sinh rồi bấm "Chấm điểm" để ghi điểm hàng loạt: điểm lấy theo thứ tự điểm giáo viên nhập → điểm AI đề xuất → điểm trắc nghiệm tính sẵn. Điểm lên sổ điểm và báo cho học sinh, phụ huynh.',
      'Học sinh làm bài trên giấy: bấm "Nạp bài" để chụp bài làm nộp thay em đó.',
    ] },
  { slug: 'guide-grade-lock', role: 'ALL', route: '/assignments', group: 'Giao bài & chấm bài', title: 'Chốt điểm bài giao (khóa nộp bài)', shot: 'assignment-detail',
    keywords: ['chốt điểm', 'khóa nộp bài', 'mở chốt', 'không nộp được', 'đã chốt điểm', 'đóng bài'],
    bullets: [
      'Trong trang bài giao, khung "Đang nhận bài nộp" có nút "Chốt điểm". Bấm chốt để khóa ngay việc nộp bài, kể cả khi chưa đến hạn nộp.',
      'Sau khi chốt, học sinh và phụ huynh không thể nộp hoặc nộp lại bài; màn hình của họ báo "Giáo viên đã chốt điểm bài này nên không thể nộp bài nữa".',
      'Giáo viên của lớp hoặc chính người ra đề/giao bài vẫn chấm, sửa điểm, nạp bài thay học sinh như bình thường.',
      'Bấm "Mở chốt" để cho nộp bài trở lại (vẫn theo hạn nộp).',
    ] },
  { slug: 'guide-grading', role: 'teacher', route: '/grading', group: 'Giao bài & chấm bài', title: 'Chấm từng bài, AI chấm ảnh bài làm', shot: 'grade-submission',
    keywords: ['chấm bài', 'bài cần chấm', 'ai chấm', 'chấm ảnh', 'chữ viết tay', 'nhận xét', 'chấm từng câu'],
    bullets: [
      'Bài cần chấm gom các bài giao còn bài nộp chưa chấm. Mở một bài để xem ảnh bài làm (bấm để phóng to), câu trả lời và đáp án/hướng dẫn chấm từng câu.',
      '"AI chấm lại" để AI đọc chữ viết tay, đề xuất điểm từng câu và nhận xét; giáo viên sửa điểm nếu cần.',
      'Bấm "Chốt điểm x/10 và sang bài tiếp" để ghi điểm chính thức cho bài này và chuyển sang bài kế tiếp; mũi tên ‹ › để chuyển bài.',
      'Mọi điểm đều do giáo viên duyệt: hệ thống không tự chốt điểm khi học sinh nộp.',
    ] },
  { slug: 'guide-reports', role: 'teacher', route: '/reports', group: 'Giao bài & chấm bài', title: 'Báo cáo học tập', shot: 'reports',
    keywords: ['báo cáo', 'thống kê', 'so sánh học kỳ', 'cảnh báo', 'điểm trung bình lớp'],
    bullets: [
      'Đánh giá & Báo cáo tổng hợp điểm đã công bố theo từng lớp: số học sinh, số có điểm công bố, điểm trung bình, so sánh học kỳ.',
      '"Quy tắc hỗ trợ học sinh" đặt ngưỡng cảnh báo (ví dụ điểm công bố dưới 5); danh sách "Cảnh báo cần xử lý" hiện các em cần quan tâm.',
      '"Tạo báo cáo" xuất báo cáo để lưu hoặc gửi nhà trường. Báo cáo không xếp hạng học sinh.',
    ] },

  // ---------- Công cụ khác ----------
  { slug: 'guide-calendar', role: 'teacher', route: '/calendar', group: 'Công cụ khác', title: 'Lịch dạy và giáo án', shot: 'calendar',
    keywords: ['lịch', 'lịch dạy', 'sự kiện', 'giáo án', 'ics', 'nhắc lịch', 'hạn bài tập'],
    bullets: [
      'Lịch dạy có tab Lịch và Giáo án. Chọn khoảng ngày để xem sự kiện đã công bố và hạn nộp các bài tập.',
      'Bấm "Sự kiện" để thêm buổi dạy, họp, lịch lặp; sự kiện lưu nháp trước khi công bố.',
      'Nút "ICS" tải lịch về để nhập vào Google Calendar, Outlook hoặc điện thoại.',
    ] },
  { slug: 'guide-teaching', role: 'teacher', route: '/teaching', group: 'Công cụ khác', title: 'Giảng dạy: học liệu', shot: 'teaching',
    keywords: ['giảng dạy', 'học liệu', 'giáo án', 'tài liệu', 'đường dẫn', 'file bài giảng'],
    bullets: [
      'Giảng dạy lưu giáo án, ghi chú, đường dẫn và file bài giảng để dùng lại cho nhiều lớp.',
      'Bấm "Thêm học liệu", chọn loại, nhập tiêu đề và nội dung hoặc tải file; lọc nhanh bằng các nút Giáo án, Ghi chú, Đường dẫn, File.',
    ] },
  { slug: 'guide-schools', role: 'teacher', route: '/schools', group: 'Công cụ khác', title: 'Trường học, danh tính, không gian làm việc', shot: 'workspaces',
    keywords: ['trường học', 'danh mục trường', 'tạo trường', 'danh tính', 'person', 'không gian làm việc', 'trung tâm', 'tổ chức'],
    bullets: [
      'Trường học: tra cứu trường dùng chung hoặc tạo hồ sơ trường; quản trị hệ thống duyệt xác thực trường.',
      'Danh tính: quản lý hồ sơ người (Person), quan hệ giám hộ và liên kết tài khoản; "Mời liên kết" gửi lời mời để chủ tài khoản xác nhận.',
      'Không gian làm việc: mỗi tài khoản có không gian Cá nhân; bấm "Tạo trường / trung tâm" để làm việc chung với đồng nghiệp. Dữ liệu các không gian tách biệt.',
    ] },
  { slug: 'guide-self-study', role: 'ALL', route: '/self-study', group: 'Công cụ khác', title: 'Tự Ôn Tập', shot: 'self-study',
    keywords: ['tự ôn tập', 'ôn tập', 'luyện đề', 'đề ngẫu nhiên', 'làm thử'],
    bullets: [
      'Tự Ôn Tập chọn ngẫu nhiên một đề phù hợp theo khối lớp, môn và loại đề (15 phút, 45 phút...).',
      'Bấm "Chọn đề ngẫu nhiên và bắt đầu", làm bài có tính giờ, nộp để nhận điểm và nhận xét ngay.',
      '"Lịch sử làm bài" lưu các lượt đã làm để xem lại tiến bộ.',
    ] },
  { slug: 'guide-chat', role: 'ALL', route: '/chat', group: 'Công cụ khác', title: 'Tin nhắn và cộng đồng', shot: 'chat',
    keywords: ['chat', 'tin nhắn', 'cộng đồng giáo viên', 'cộng đồng phụ huynh', 'nhóm bạn cùng tiến', 'nhắn tin', 'kết bạn', '100 tin'],
    bullets: [
      'Tin nhắn có phòng theo lớp, chat riêng với bạn bè và các phòng cộng đồng: Cộng Đồng Giáo Viên, Cộng Đồng Phụ Huynh (giáo viên và phụ huynh), Nhóm Bạn Cùng Tiến (dành riêng học sinh).',
      'Kết bạn bằng email hoặc số điện thoại. Mỗi tài khoản gửi tối đa 100 tin trong 60 phút trên mọi kênh.',
      'Không đăng nội dung chính trị, dung tục, thù ghét, quấy rối, bắt nạt; không chia sẻ mật khẩu hay dữ liệu cá nhân của người khác.',
    ] },
  { slug: 'guide-notifications', role: 'ALL', route: '/notifications', group: 'Công cụ khác', title: 'Thông báo', shot: 'notifications',
    keywords: ['thông báo', 'chuông', 'hộp thư', 'chiến dịch', 'email thông báo', 'đọc tất cả'],
    bullets: [
      'Chuông ở góc trên hiện số thông báo mới. Trang Thông báo có Hộp thư (bài nộp mới, điểm, lời mời, nhắc hạn...) và Chiến dịch (thông báo gửi tới cả lớp).',
      'Bấm "Đọc tất cả" để đánh dấu đã đọc. Mọi thông báo luôn hiện trên web; gửi kèm email/SMS hay không do quản trị hệ thống cấu hình.',
      'Bật "Thông báo trình duyệt" trong Cài đặt để nhận nhắc ngay cả khi không mở trang.',
    ] },
  { slug: 'guide-assistant', role: 'ALL', route: '/ai', group: 'Công cụ khác', title: 'Trợ lý: chấm bài tự do và hỏi đáp', shot: 'ai-grade',
    keywords: ['trợ lý', 'ai', 'chấm bài tự do', 'hướng dẫn sử dụng', 'tra cứu', 'hỏi đáp', 'chụp bài làm'],
    bullets: [
      'Tab "Chấm bài tự do": chụp hoặc chọn tối đa 6 ảnh gồm đề và bài làm, chọn khối, môn, ghi chú cho AI rồi bấm "Chấm bài". AI chấm từng câu, chỉ lỗi sai và gợi ý nội dung cần ôn.',
      'Tab "Hướng dẫn & tra cứu": hỏi cách dùng website hoặc tra cứu tài liệu giáo dục đã công bố; câu trả lời kèm trang tham khảo trong tài liệu hướng dẫn này.',
      'Nút "?" nổi ở góc màn hình mở nhanh trợ lý từ mọi trang. Tab Hướng dẫn & tra cứu cũng có nút xem video giới thiệu.',
    ] },
  { slug: 'guide-settings', role: 'ALL', route: '/settings', group: 'Công cụ khác', title: 'Cài đặt tài khoản và gói dịch vụ', shot: 'settings',
    keywords: ['cài đặt', 'ảnh đại diện', 'đổi mật khẩu', 'đổi email', 'gói tài khoản', 'standard', 'plus', 'pro', 'vip', 'nâng cấp', 'đăng xuất'],
    bullets: [
      'Cài đặt: đổi ảnh đại diện, họ tên, số điện thoại, email đăng nhập (có mã xác nhận), ngôn ngữ, bật thông báo trình duyệt, đổi mật khẩu và Đăng xuất.',
      'Gói tài khoản: Standard (miễn phí), Plus và Pro (trước đây gọi là VIP và Super VIP) với số lượt AI mỗi tháng khác nhau cho sinh câu hỏi, sinh đề, trợ lý soạn bài, AI chấm bài trên web và chấm từ ảnh chụp. Mỗi khi gói tài khoản thay đổi (nâng cấp, quản trị viên đổi gói hoặc gói hết hạn), bạn nhận được thông báo trên web và email.',
      'Bảng "So sánh lợi ích các gói" cho biết quyền lợi từng gói; số lượt được làm mới đầu mỗi tháng. Liên hệ quản trị viên để nâng gói.',
    ] },

  // ---------- Học sinh ----------
  { slug: 'guide-student-home', role: 'student', route: '/s', group: 'Học sinh', title: 'Học sinh: bài tập của tôi', shot: 'student-home',
    keywords: ['học sinh', 'bài tập của tôi', 'làm bài', 'nộp bài', 'hạn nộp'],
    bullets: [
      'Trang Bài tập liệt kê bài chưa nộp ở trên, bài đã nộp/đã chấm ở dưới, kèm hạn nộp và điểm.',
      'Mở bài để làm: chọn đáp án trắc nghiệm, gõ câu trả lời, hoặc chụp ảnh bài làm trên giấy (nhiều ảnh). Bấm "Nộp bài"; được nộp lại trước hạn nếu giáo viên chưa chấm và chưa chốt điểm.',
      'Nếu giáo viên đã chốt điểm, bài không nhận thêm bài nộp dù chưa hết hạn.',
      'Trên điện thoại, thanh dưới cùng có Bài tập, Lớp học, Điểm số, Trợ lý, Tin nhắn.',
    ] },
  { slug: 'guide-student-result', role: 'student', route: '/s', group: 'Học sinh', title: 'Học sinh: kết quả, xếp hạng, tư vấn', shot: 'student-assignment',
    keywords: ['kết quả', 'điểm', 'xếp hạng', 'tư vấn học tập', 'điểm mạnh', 'điểm yếu', 'điểm tạm tính'],
    bullets: [
      'Sau khi nộp, câu trắc nghiệm có điểm tạm tính ngay; AI có thể đề xuất điểm câu tự luận. Điểm chỉ "chính thức" khi giáo viên chấm/duyệt.',
      'Phần kết quả cho biết xếp hạng trong lớp, top 3 điểm cao nhất và tư vấn học tập: điểm mạnh, điểm yếu theo từng câu kèm nhận xét.',
      'Điểm số: xem điểm từng bài và bảng điểm kỳ giáo viên đã công bố. Lớp học: vào lớp bằng mã lớp và mã học sinh giáo viên cấp.',
    ] },

  // ---------- Phụ huynh ----------
  { slug: 'guide-parent', role: 'parent', route: '/s', group: 'Phụ huynh', title: 'Phụ huynh: theo dõi và nộp bài thay con', shot: 'parent-home',
    keywords: ['phụ huynh', 'con', 'nộp bài thay', 'điểm của con', 'theo dõi con'],
    bullets: [
      'Cổng phụ huynh: chọn con ở ô đầu trang để xem bài tập, hạn nộp và điểm của con.',
      'Nếu giáo viên cấp quyền, phụ huynh nộp bài thay con (chụp ảnh bài làm). Khi giáo viên đã chốt điểm, không nộp thêm được.',
      'Điểm số: điểm từng bài và bảng điểm kỳ đã công bố. Thông báo báo ngay khi con có bài mới hoặc có điểm.',
      'Phụ huynh có thể tự soạn đề, câu hỏi cho con ôn tập (mục Soạn đề cho con) nhưng không giao bài vào lớp.',
    ] },
  { slug: 'guide-parent-link', role: 'parent', route: '/s/classes', group: 'Phụ huynh', title: 'Phụ huynh: liên kết với con', shot: 'parent-classes',
    keywords: ['liên kết con', 'mã lớp', 'mã học sinh', 'mã mời', 'vào lớp của con', 'quan hệ'],
    bullets: [
      'Lớp học → "Vào lớp của con bằng mã lớp": nhập mã lớp, mã học sinh của con và quan hệ (bố, mẹ...), bấm "Gửi yêu cầu" rồi chờ giáo viên duyệt.',
      'Nếu giáo viên gửi mã mời liên kết, bấm "Tôi có mã mời liên kết từ giáo viên" và nhập mã.',
      'Một phụ huynh có thể liên kết nhiều con; chọn con ở ô đầu mỗi trang.',
    ] },

  // ---------- Quản trị ----------
  { slug: 'guide-admin', role: 'ALL', route: '/admin/system', group: 'Quản trị hệ thống', title: 'Dành cho quản trị hệ thống', shot: 'admin-system',
    keywords: ['quản trị', 'admin', 'hệ thống', 'người dùng', 'kênh thông báo', 'định tuyến ai', 'năm học', 'cấu hình video', 'lỗi tạo đề'],
    bullets: [
      'Người dùng: tìm, lọc theo loại tài khoản/gói, khóa/mở khóa, đặt gói Standard / Plus / Pro (người dùng tự nhận email báo đổi gói). Kho đề hệ thống: xem mọi đề của giáo viên và phụ huynh. Lỗi tạo đề: xem từng lần tạo đề bị lỗi (người tạo, khối, môn, loại đề, lỗi máy chủ), tải file ma trận Excel và chuyển trạng thái Mới / Đang xử lý / Đã xử lý / Bỏ qua.',
      'Hệ thống có các tab Email, SMS, Kênh thông báo, Màn hình, Video giới thiệu, Hạn mức, Xác thực, Duyệt trường, Tài liệu AI, Định tuyến AI, Năm học, Tổ chức, Nhật ký. Hàng tab cuộn ngang bằng lăn chuột, giữ chuột kéo hoặc nút mũi tên.',
      'Tab Video giới thiệu: chọn video đặt trên server, dán link ngoài (YouTube, Google Drive, Vimeo, file .mp4) hoặc tắt hiển thị.',
      'Năm học và học kỳ chỉ quản trị viên tạo. Kênh gửi từng loại thông báo (web, email, SMS, đẩy trình duyệt) do quản trị viên chọn, mặc định chỉ trên web.',
    ] },
];

