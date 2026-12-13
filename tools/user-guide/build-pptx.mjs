import PptxGenJS from 'pptxgenjs';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('artifacts', 'user-guide');
const screenshots = path.join(root, 'screenshots');
const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
const output = path.join(root, 'Huong-dan-su-dung-LopHocTrucTuyen.pptx');

const pptx = new PptxGenJS();
pptx.layout = 'LAYOUT_WIDE';
pptx.author = 'Lớp Học Trực Tuyến';
pptx.subject = 'Hướng dẫn sử dụng website dành cho giáo viên';
pptx.title = 'Hướng dẫn sử dụng Lớp Học Trực Tuyến';
pptx.company = 'lophoctructuyen.com.vn';
pptx.lang = 'vi-VN';
pptx.theme = {
  headFontFace: 'Aptos Display', bodyFontFace: 'Aptos', lang: 'vi-VN',
};
pptx.defineSlideMaster({
  title: 'GUIDE',
  background: { color: 'F5F7FC' },
  objects: [
    { rect: { x: 0, y: 0, w: 13.333, h: 0.09, fill: { color: '635BFF' }, line: { color: '635BFF' } } },
    { text: { text: 'LOPHOCTRUCTUYEN.COM.VN', options: { x: 0.45, y: 7.12, w: 4.5, h: 0.18, fontFace: 'Aptos', fontSize: 7.5, color: '7C8499', margin: 0 } } },
    { text: { text: 'Hướng dẫn sử dụng · Cập nhật 13/12/2026', options: { x: 8.1, y: 7.12, w: 4.75, h: 0.18, fontFace: 'Aptos', fontSize: 7.5, color: '7C8499', align: 'right', margin: 0 } } },
  ],
  slideNumber: { x: 12.88, y: 7.12, w: 0.2, h: 0.18, fontSize: 7.5, color: '7C8499', align: 'right', margin: 0 },
});

const C = { navy: '202438', purple: '635BFF', blue: '39A7E8', muted: '687086', white: 'FFFFFF', pale: 'ECEBFF', green: '14B88A', red: 'E55252' };

function addTitle(slide, title, eyebrow) {
  slide.addText(eyebrow, { x: 0.55, y: 0.32, w: 5.5, h: 0.22, fontSize: 9, bold: true, color: C.purple, charSpacing: 1.4, margin: 0 });
  slide.addText(title, { x: 0.55, y: 0.58, w: 11.9, h: 0.48, fontSize: 24, bold: true, color: C.navy, margin: 0, breakLine: false, fit: 'shrink' });
}

function addBulletList(slide, items, x, y, w, h, fontSize = 13) {
  const runs = [];
  items.forEach((item, index) => {
    runs.push({ text: item, options: { bullet: { indent: fontSize * 1.1 }, hanging: fontSize * 0.35, breakLine: index < items.length - 1 } });
  });
  slide.addText(runs, { x, y, w, h, fontSize, color: C.navy, breakLine: false, valign: 'top', margin: 0.08, paraSpaceAfterPt: 10, fit: 'shrink' });
}

function pngSize(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function addContainedImage(slide, imagePath, box, { shadow = true } = {}) {
  const buffer = await fs.readFile(imagePath);
  const size = pngSize(buffer);
  const scale = Math.min(box.w / size.width, box.h / size.height);
  const w = size.width * scale;
  const h = size.height * scale;
  const x = box.x + (box.w - w) / 2;
  const y = box.y + (box.h - h) / 2;
  slide.addShape(pptx.ShapeType.roundRect, { x: x - 0.03, y: y - 0.03, w: w + 0.06, h: h + 0.06, rectRadius: 0.06, fill: { color: 'FFFFFF' }, line: { color: 'DDE1EC', width: 0.7 }, shadow: shadow ? { type: 'outer', color: '8D95AA', opacity: 0.16, blur: 2, angle: 45, distance: 1 } : undefined });
  slide.addImage({ path: imagePath, x, y, w, h });
}

const howTo = {
  '/': ['Kiểm tra các chỉ số lớp, học sinh và bài chờ xử lý.', 'Dùng “Thao tác nhanh” để tạo đề, tạo đề AI, chấm bài hoặc điểm danh.', 'Chọn một lớp trong “Lớp học của tôi” để mở trang quản lý chi tiết.'],
  '/classes': ['Nhấn “Tạo lớp” và nhập tên lớp, môn học, khối lớp và năm học.', 'Chọn một thẻ lớp để xem học sinh, điểm danh, bài tập và sổ điểm.', 'Dùng ô tìm kiếm khi danh sách có nhiều lớp.'],
  students: ['Thêm từng học sinh hoặc nhập danh sách bằng tệp Excel.', 'Mã học sinh dùng để liên kết đúng hồ sơ khi học sinh đăng ký tài khoản.', 'Có thể chỉnh thông tin, chuyển lớp hoặc cho học sinh rời lớp.'],
  attendance: ['Chọn ngày cần điểm danh.', 'Đánh dấu Có mặt, Vắng hoặc Đi muộn cho từng học sinh.', 'Lưu kết quả sau khi kiểm tra toàn bộ danh sách.'],
  assignmentsClass: ['Theo dõi các bài đã giao riêng cho lớp.', 'Mở bài để xem hạn nộp và số học sinh đã hoàn thành.', 'Chỉ giao bài sau khi lớp đã có học sinh.'],
  gradebook: ['Tạo cột điểm theo loại đánh giá và hệ số.', 'Nhập điểm, nhận xét và kiểm tra điểm tối đa.', 'Khóa cột điểm khi đã hoàn tất để tránh sửa ngoài ý muốn.'],
  stats: ['Xem tỷ lệ hoàn thành và phân bố kết quả.', 'Dùng số liệu để nhận diện học sinh cần hỗ trợ.', 'Kết quả chỉ có ý nghĩa sau khi đã phát sinh bài giao và điểm.'],
  '/students': ['Tìm học sinh theo họ tên hoặc mã học sinh.', 'Xem nhanh các lớp mà học sinh đang tham gia.', 'Mở lớp tương ứng để chỉnh hồ sơ hoặc trạng thái ghi danh.'],
  '/schools': ['Tạo hoặc liên kết thông tin trường học khi vận hành theo tổ chức.', 'Quản lý năm học, học kỳ và cấu trúc môn học.', 'Không gian cá nhân có thể dùng lớp độc lập mà không cần khai báo trường.'],
  '/identity': ['Tạo hồ sơ giáo viên, học sinh hoặc người giám hộ.', 'Thiết lập quan hệ phụ huynh–học sinh và quyền xem/nộp bài.', 'Duyệt yêu cầu liên kết trước khi cấp quyền truy cập dữ liệu.'],
  '/teaching': ['Nhấn thêm học liệu và chọn ghi chú, liên kết, tệp hoặc giáo án.', 'Có thể gắn học liệu với một lớp cụ thể.', 'Dùng chức năng sao chép để tái sử dụng nội dung ở không gian khác.'],
  '/calendar': ['Tab Lịch quản lý sự kiện và xuất tệp ICS.', 'Tab Giáo án lưu kế hoạch theo tuần, lớp bộ môn và học kỳ.', 'Sự kiện/giáo án được lưu nháp trước khi công bố.'],
  '/questions': ['Tạo câu hỏi thủ công hoặc dùng “Sinh câu hỏi bằng AI”.', 'Khai báo loại câu, đáp án, môn, khối, chủ đề và mức độ nhận thức.', 'Duyệt kỹ nội dung AI trước khi lưu vào ngân hàng.'],
  '/exams': ['Mở Kho đề thi để xem đề của mình và các đề đã lưu.', 'Dùng Tìm đề để lọc theo lớp, môn, loại kiểm tra và thời gian xuất bản.', 'Đề đã xuất bản có thể giao cho nhiều lớp; nhân bản nếu cần chỉnh nội dung.'],
  examDetail: ['Chỉnh tên đề, mô tả, thời gian và cách trộn câu.', 'Kiểm tra đáp án và tổng điểm của toàn bộ câu hỏi.', 'Khi đã có bài nộp, nên nhân bản đề thay vì sửa trực tiếp.'],
  '/exams/ai': ['Bước 1 nhập thông tin hoặc tải DOCX, PDF, nhiều ảnh để AI đọc đề có sẵn.', 'Bước 2 nhập kiến thức và chọn tạo bằng AI hay thủ công; bước 3 nhập/tải ma trận hoặc chọn câu hỏi.', 'Kiểm tra đề, cấu hình xáo trộn, ô Điểm và Nhận xét rồi xuất bản/tải file.'],
  '/assignments': ['Tạo bản nháp bài giao cho lớp bộ môn và học kỳ.', 'Chọn đúng phiên bản, người nhận, hạn nộp và chính sách nộp muộn.', 'Theo dõi số người đã nộp ngay trên danh sách.'],
  '/grading': ['Chọn một bài nộp đang chờ chấm.', 'Nhập điểm, nhận xét hoặc xem gợi ý chấm AI nếu được bật.', 'Giáo viên luôn là người xác nhận điểm chính thức.'],
  '/reports': ['Chọn phạm vi lớp hoặc bài tập cần phân tích.', 'Theo dõi tỷ lệ hoàn thành, điểm trung bình và phân bố kết quả.', 'Chỉ sử dụng dữ liệu đã công bố khi lập báo cáo chính thức.'],
  '/chat': ['Chọn phòng lớp, chat riêng hoặc phòng cộng đồng đúng vai trò.', 'Giáo viên, phụ huynh và học sinh có phòng cộng đồng riêng; giới hạn 100 tin/60 phút trên mọi kênh.', 'Không chia sẻ mật khẩu, dữ liệu nhạy cảm, nội dung xúc phạm hoặc bắt nạt.'],
  '/ai': ['Hỏi cách sử dụng website để nhận hướng dẫn kèm tài liệu tham khảo.', 'Có thể tra cứu tài liệu giáo dục, văn bản pháp luật do quản trị viên công bố.', 'Trợ lý cũng trả lời chào hỏi và câu hỏi tổng quát; luôn kiểm tra lại nội dung quan trọng.'],
  '/notifications': ['Tab hộp thư hiển thị thông báo cá nhân.', 'Người có quyền có thể tạo chiến dịch cho một lớp và xem trước người nhận.', 'Giới hạn email/SMS hằng ngày được quản trị viên cấu hình để kiểm soát chi phí.'],
  '/workspaces': ['Chọn không gian cá nhân hoặc tổ chức cần làm việc.', 'Dữ liệu giữa các không gian được tách biệt.', 'Giáo viên có thể tạo tổ chức mới hoặc nhận lời mời tham gia.'],
  '/subscription': ['Xem gói hiện tại, quyền lợi và hạn mức sử dụng.', 'So sánh các gói trước khi gửi yêu cầu nâng cấp.', 'Hạn mức hệ thống và AI có thể phụ thuộc cấu hình quản trị.'],
  '/settings': ['Cập nhật thông tin cá nhân và ngôn ngữ giao diện.', 'Đổi mật khẩu bằng mật khẩu hiện tại và mật khẩu mới.', 'Bật thông báo trình duyệt khi thiết bị hỗ trợ.'],
  '/more': ['Dùng trang này để truy cập nhanh các mục phụ trên màn hình nhỏ.', 'Các quyền hiển thị phụ thuộc vai trò và không gian đang chọn.', 'Quay lại Tổng quan để tiếp tục quy trình chính.'],
};

function stepsFor(item) {
  if (item.route.endsWith('/students') && item.route.startsWith('/classes/')) return howTo.students;
  if (item.route.endsWith('/attendance')) return howTo.attendance;
  if (item.route.endsWith('/assignments') && item.route.startsWith('/classes/')) return howTo.assignmentsClass;
  if (item.route.endsWith('/gradebook')) return howTo.gradebook;
  if (item.route.endsWith('/stats')) return howTo.stats;
  if (/^\/classes\/[^/]+$/.test(item.route)) return ['Xem thông tin, mã tham gia và số học sinh của lớp.', 'Dùng các tab để chuyển giữa học sinh, điểm danh, bài tập, sổ điểm và thống kê.', 'Kiểm tra giáo viên được phân công trước khi bắt đầu giảng dạy.'];
  if (/^\/exams\/[^/]+$/.test(item.route)) return howTo.examDetail;
  return howTo[item.route] || [item.note];
}

// Trang bìa
{
  const slide = pptx.addSlide();
  slide.background = { color: '202438' };
  slide.addShape(pptx.ShapeType.arc, { x: 8.8, y: -1.5, w: 6.3, h: 6.3, adjustPoint: 0.22, rotate: 18, fill: { color: '635BFF', transparency: 5 }, line: { color: '635BFF', transparency: 100 } });
  slide.addShape(pptx.ShapeType.ellipse, { x: 10.2, y: 3.6, w: 4.2, h: 4.2, fill: { color: '39A7E8', transparency: 10 }, line: { color: '39A7E8', transparency: 100 } });
  slide.addText('TEACHERWS', { x: 0.72, y: 0.6, w: 3, h: 0.3, fontSize: 11, bold: true, color: '9F9AFF', charSpacing: 2, margin: 0 });
  slide.addText('Hướng dẫn sử dụng\nLớp Học Trực Tuyến', { x: 0.72, y: 1.55, w: 7.8, h: 1.65, fontSize: 37, bold: true, color: C.white, margin: 0, breakLine: false, fit: 'shrink' });
  slide.addText('Tài liệu dành cho giáo viên · Giao diện tiếng Việt', { x: 0.75, y: 3.5, w: 6.6, h: 0.35, fontSize: 17, color: 'C7CCDD', margin: 0 });
  slide.addShape(pptx.ShapeType.roundRect, { x: 0.75, y: 4.3, w: 3.95, h: 0.58, rectRadius: 0.08, fill: { color: 'FFFFFF', transparency: 90 }, line: { color: 'FFFFFF', transparency: 100 } });
  slide.addText('https://lophoctructuyen.com.vn', { x: 0.95, y: 4.49, w: 3.55, h: 0.2, fontSize: 11, color: C.white, margin: 0, align: 'center' });
  slide.addText('Cập nhật ngày 13/12/2026', { x: 0.75, y: 6.55, w: 4, h: 0.25, fontSize: 10, color: '979FB7', margin: 0 });
}

// Bắt đầu nhanh
{
  const slide = pptx.addSlide('GUIDE');
  addTitle(slide, 'Bắt đầu nhanh', 'TRƯỚC KHI SỬ DỤNG');
  const cards = [
    ['1', 'Đăng nhập', 'Mở website, nhập email hoặc số điện thoại và mật khẩu.'],
    ['2', 'Chọn không gian', 'Chọn Cá nhân hoặc tổ chức để làm việc đúng phạm vi dữ liệu.'],
    ['3', 'Tạo lớp', 'Khai báo lớp, thêm danh sách học sinh và kiểm tra phân công giáo viên.'],
    ['4', 'Chuẩn bị nội dung', 'Tạo học liệu, câu hỏi và đề; sau đó xuất bản và giao bài.'],
  ];
  cards.forEach(([n, title, text], index) => {
    const x = 0.65 + (index % 2) * 6.15;
    const y = 1.38 + Math.floor(index / 2) * 2.4;
    slide.addShape(pptx.ShapeType.roundRect, { x, y, w: 5.7, h: 1.85, rectRadius: 0.08, fill: { color: C.white }, line: { color: 'E1E4EE' }, shadow: { type: 'outer', color: 'AEB5C7', opacity: 0.13, blur: 1, angle: 45, distance: 1 } });
    slide.addShape(pptx.ShapeType.ellipse, { x: x + 0.3, y: y + 0.32, w: 0.62, h: 0.62, fill: { color: C.pale }, line: { color: C.pale } });
    slide.addText(n, { x: x + 0.3, y: y + 0.47, w: 0.62, h: 0.18, fontSize: 12, bold: true, color: C.purple, align: 'center', margin: 0 });
    slide.addText(title, { x: x + 1.12, y: y + 0.33, w: 4.1, h: 0.3, fontSize: 17, bold: true, color: C.navy, margin: 0 });
    slide.addText(text, { x: x + 1.12, y: y + 0.77, w: 4.05, h: 0.68, fontSize: 12.5, color: C.muted, margin: 0, valign: 'mid', fit: 'shrink' });
  });
  slide.addShape(pptx.ShapeType.roundRect, { x: 0.65, y: 6.18, w: 11.85, h: 0.54, rectRadius: 0.04, fill: { color: 'FFF3DC' }, line: { color: 'FFD995' } });
  slide.addText('Lưu ý: dữ liệu trong tài liệu là dữ liệu minh họa; không sử dụng thông tin cá nhân thật khi thử nghiệm.', { x: 0.9, y: 6.36, w: 11.3, h: 0.18, fontSize: 10.5, color: '8B5A00', margin: 0, align: 'center' });
}

for (let index = 0; index < manifest.slides.length; index += 1) {
  const item = manifest.slides[index];
  const slide = pptx.addSlide('GUIDE');
  addTitle(slide, item.title, `CHỨC NĂNG ${String(index + 1).padStart(2, '0')}`);
  slide.addText(item.note, { x: 0.57, y: 1.04, w: 8.9, h: 0.32, fontSize: 11.5, color: C.muted, margin: 0, fit: 'shrink' });
  slide.addShape(pptx.ShapeType.roundRect, { x: 9.72, y: 1.25, w: 3.0, h: 5.45, rectRadius: 0.07, fill: { color: C.white }, line: { color: 'E1E4EE' } });
  slide.addText('Cách thực hiện', { x: 10.0, y: 1.58, w: 2.45, h: 0.28, fontSize: 16, bold: true, color: C.navy, margin: 0 });
  addBulletList(slide, stepsFor(item), 9.98, 2.0, 2.45, 3.5, 12.3);
  slide.addShape(pptx.ShapeType.roundRect, { x: 10.0, y: 5.75, w: 2.43, h: 0.56, rectRadius: 0.04, fill: { color: C.pale }, line: { color: C.pale } });
  slide.addText(item.route, { x: 10.13, y: 5.94, w: 2.17, h: 0.17, fontSize: 8.5, bold: true, color: C.purple, margin: 0, align: 'center', fit: 'shrink' });
  await addContainedImage(slide, path.join(screenshots, item.file), { x: 0.58, y: 1.48, w: 8.82, h: 5.25 });
}

// Lưu ý vận hành
{
  const slide = pptx.addSlide('GUIDE');
  addTitle(slide, 'Lưu ý vận hành và hỗ trợ', 'AN TOÀN & XỬ LÝ SỰ CỐ');
  const sections = [
    ['Bảo mật tài khoản', ['Không chia sẻ mật khẩu hoặc mã xác minh.', 'Đăng xuất khi sử dụng máy tính dùng chung.', 'Đổi mật khẩu ngay khi nghi ngờ bị lộ.']],
    ['Dữ liệu học sinh', ['Chỉ nhập dữ liệu cần thiết cho hoạt động dạy học.', 'Kiểm tra đúng không gian làm việc trước khi tạo lớp hoặc sao chép nội dung.', 'Không dùng dữ liệu thật trong môi trường thử nghiệm.']],
    ['Khi gặp lỗi', ['Tải lại trang bằng Ctrl+F5 và thử lại thao tác.', 'Ghi lại thời điểm, đường dẫn màn hình và ảnh lỗi.', 'Gửi thông tin cho quản trị viên; không lặp thao tác tạo dữ liệu nhiều lần.']],
  ];
  sections.forEach(([title, bullets], index) => {
    const y = 1.35 + index * 1.72;
    slide.addShape(pptx.ShapeType.roundRect, { x: 0.7, y, w: 11.9, h: 1.38, rectRadius: 0.06, fill: { color: index === 2 ? 'FFF2F2' : C.white }, line: { color: index === 2 ? 'F3C7C7' : 'E0E4EE' } });
    slide.addText(title, { x: 1.0, y: y + 0.28, w: 2.4, h: 0.28, fontSize: 16, bold: true, color: index === 2 ? C.red : C.navy, margin: 0 });
    addBulletList(slide, bullets, 3.65, y + 0.18, 8.35, 0.98, 11.5);
  });
  slide.addText('Tuân thủ Điều khoản sử dụng, bảo vệ dữ liệu cá nhân và báo cho quản trị viên khi phát hiện nội dung hoặc hành vi không phù hợp.', { x: 0.9, y: 6.65, w: 11.5, h: 0.28, fontSize: 9.5, color: C.red, italic: true, align: 'center', margin: 0, fit: 'shrink' });
}

await pptx.writeFile({ fileName: output });
console.log(output);
