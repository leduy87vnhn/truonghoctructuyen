import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';

const base = 'http://lophoctructuyen.com.vn:8602';
const root = path.resolve('artifacts', 'user-guide');
const shots = path.join(root, 'screenshots');
await fs.mkdir(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true });
const context = await browser.newContext({ storageState: path.join(root, 'storage-state.json'), viewport: { width: 1440, height: 900 }, locale: 'vi-VN' });
const page = await context.newPage();
page.on('pageerror', (error) => console.log('[pageerror]', error.message));
page.on('console', (msg) => { if (msg.type() === 'error') console.log('[console]', msg.text()); });

await page.goto(base, { waitUntil: 'networkidle', timeout: 30000 });

async function api(apiPath, { method = 'GET', body, form } = {}) {
  return page.evaluate(async ({ apiPath, method, body, form }) => {
    const token = localStorage.getItem('tw.token');
    const workspace = localStorage.getItem('tw.workspace');
    let payload;
    const headers = { Authorization: `Bearer ${token}`, 'X-Workspace-Id': workspace };
    if (form) {
      payload = new FormData();
      for (const [key, value] of Object.entries(form)) payload.append(key, value);
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const response = await fetch(`/api${apiPath}`, { method, headers, body: payload });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (!response.ok) throw new Error(`${method} ${apiPath}: ${response.status} ${data?.code || text}`);
    return data;
  }, { apiPath, method, body, form });
}

const classes = await api('/classes');
let demoClass = classes.find((item) => item.name === 'Lớp Toán 8A · Hướng dẫn');
if (!demoClass) {
  demoClass = await api('/classes', { method: 'POST', body: {
    name: 'Lớp Toán 8A · Hướng dẫn', subject: 'Toán học', gradeLevel: 'Lớp 8', schoolYear: '2026–2027',
    description: 'Lớp dữ liệu mẫu dùng trong tài liệu hướng dẫn sử dụng.', color: '#635BFF', schoolMode: 'INDEPENDENT',
  } });
}

const classStudents = await api(`/classes/${demoClass.id}/students`);
const demoStudents = [
  { fullName: 'Nguyễn Minh Anh', studentCode: 'HD001', dob: '2012-03-15', gender: 'female', guardianName: 'Nguyễn Văn An', guardianPhone: '0901000001' },
  { fullName: 'Trần Gia Bảo', studentCode: 'HD002', dob: '2012-06-21', gender: 'male', guardianName: 'Trần Thị Bình', guardianPhone: '0901000002' },
  { fullName: 'Lê Khánh Linh', studentCode: 'HD003', dob: '2012-09-08', gender: 'female', guardianName: 'Lê Minh Đức', guardianPhone: '0901000003' },
];
for (const student of demoStudents) {
  if (!classStudents.some((item) => item.student_code === student.studentCode)) {
    await api(`/classes/${demoClass.id}/students`, { method: 'POST', body: student });
  }
}

const materials = await api('/materials');
if (!materials.some((item) => item.title === 'Giáo án mẫu · Phương trình bậc nhất')) {
  await api('/materials', { method: 'POST', form: {
    title: 'Giáo án mẫu · Phương trình bậc nhất', type: 'lesson_plan', classId: demoClass.id,
    content: 'Mục tiêu: học sinh nhận biết, giải và vận dụng phương trình bậc nhất một ẩn.\nHoạt động: khởi động, hình thành kiến thức, luyện tập và vận dụng.',
  } });
}

const questionTemplates = [
  { content: 'Phương trình 2x + 3 = 11 có nghiệm là bao nhiêu?', correctAnswer: 'B', difficulty: 'recognition', options: [{ id: 'A', text: 'x = 3' }, { id: 'B', text: 'x = 4' }, { id: 'C', text: 'x = 5' }, { id: 'D', text: 'x = 7' }] },
  { content: 'Vì sao khi chuyển một số hạng sang vế kia của phương trình phải đổi dấu?', correctAnswer: 'C', difficulty: 'comprehension', options: [{ id: 'A', text: 'Vì quy ước' }, { id: 'B', text: 'Để phương trình đẹp hơn' }, { id: 'C', text: 'Do thực hiện cùng một phép toán trên hai vế' }, { id: 'D', text: 'Để nghiệm là số dương' }] },
  { content: 'Một hình chữ nhật có chu vi 30 cm, chiều dài hơn chiều rộng 3 cm. Chiều rộng bằng bao nhiêu?', correctAnswer: 'A', difficulty: 'application_low', options: [{ id: 'A', text: '6 cm' }, { id: 'B', text: '7 cm' }, { id: 'C', text: '8 cm' }, { id: 'D', text: '9 cm' }] },
  { content: 'Một cửa hàng giảm giá 20%, sau đó tăng 10% trên giá đã giảm. Giá cuối cùng thay đổi thế nào so với ban đầu?', correctAnswer: 'D', difficulty: 'application_high', options: [{ id: 'A', text: 'Giảm 10%' }, { id: 'B', text: 'Không đổi' }, { id: 'C', text: 'Tăng 8%' }, { id: 'D', text: 'Giảm 12%' }] },
].map((q) => ({ type: 'single_choice', subject: 'Toán học', gradeLevel: 'Lớp 8', topic: 'Phương trình và ứng dụng', explanation: 'Xem lại quy tắc biến đổi phương trình và lập phương trình từ bài toán.', rubric: '', points: 2.5, tags: ['hướng dẫn', 'toán 8'], ...q }));

let exams = await api('/exams');
let demoExam = exams.find((item) => item.title === 'Đề luyện tập Toán 8 · Hướng dẫn');
if (!demoExam) {
  demoExam = await api('/exams/from-questions', { method: 'POST', body: {
    exam: { title: 'Đề luyện tập Toán 8 · Hướng dẫn', subject: 'Toán học', gradeLevel: 'Lớp 8', kind: 'exercise', description: 'Đề mẫu minh họa bốn mức độ nhận thức.', durationMinutes: 30, shuffleQuestions: true },
    questions: questionTemplates,
  } });
  await api(`/exams/${demoExam.id}/publish`, { method: 'POST', body: {} });
}

try {
  const assigned = await api(`/assignments?classId=${demoClass.id}`);
  if (!assigned.some((item) => item.title === 'Bài luyện tập phương trình · Hướng dẫn')) {
    await api('/assignments', { method: 'POST', body: {
      examId: demoExam.id, classIds: [demoClass.id], title: 'Bài luyện tập phương trình · Hướng dẫn',
      instructions: 'Hoàn thành trong 30 phút. Đọc kỹ câu hỏi trước khi trả lời.', mode: 'online',
      dueAt: '2026-12-20T15:00:00.000Z', allowLate: true, showResult: 'after_grading', addToGradebook: true,
      gradeCategory: 'assignment', gradeWeight: 1,
    } });
  }
} catch (error) {
  console.log('[setup assignment]', error.message);
}

const manifest = [];
async function capture(name, title, route, note) {
  await page.goto(`${base}${route}`, { waitUntil: 'networkidle', timeout: 30000 }).catch(async () => page.waitForTimeout(3000));
  await page.waitForTimeout(700);
  const file = `${String(manifest.length + 1).padStart(2, '0')}-${name}.png`;
  await page.screenshot({ path: path.join(shots, file), fullPage: true });
  manifest.push({ file, title, route, note });
  console.log('captured', title, page.url());
}

await capture('tong-quan', 'Tổng quan', '/', 'Theo dõi nhanh lớp học, học sinh, bài cần chấm và các thao tác thường dùng.');
await capture('danh-sach-lop', 'Danh sách lớp', '/classes', 'Tạo lớp, tìm lớp và mở không gian quản lý của từng lớp.');
await capture('lop-tong-quan', 'Lớp học · Tổng quan', `/classes/${demoClass.id}`, 'Xem thông tin lớp, mã tham gia và hoạt động sắp tới.');
await capture('lop-hoc-sinh', 'Lớp học · Học sinh', `/classes/${demoClass.id}/students`, 'Thêm, nhập danh sách, chỉnh sửa và quản lý học sinh trong lớp.');
await capture('lop-diem-danh', 'Lớp học · Điểm danh', `/classes/${demoClass.id}/attendance`, 'Ghi nhận trạng thái có mặt, vắng hoặc đi muộn theo ngày.');
await capture('lop-bai-tap', 'Lớp học · Bài tập', `/classes/${demoClass.id}/assignments`, 'Xem các bài đã giao riêng cho lớp.');
await capture('lop-so-diem', 'Lớp học · Sổ điểm', `/classes/${demoClass.id}/gradebook`, 'Quản lý cột điểm và kết quả học tập.');
await capture('lop-thong-ke', 'Lớp học · Thống kê', `/classes/${demoClass.id}/stats`, 'Xem tiến độ, phân bố kết quả và tình hình lớp.');
await capture('hoc-sinh', 'Danh sách học sinh', '/students', 'Tìm kiếm học sinh trên toàn không gian làm việc.');
await capture('truong-hoc', 'Trường học', '/schools', 'Quản lý cấu trúc trường và liên kết lớp học.');
await capture('danh-tinh', 'Danh tính và quan hệ', '/identity', 'Quản lý hồ sơ người dùng và quan hệ phụ huynh–học sinh.');
await capture('giang-day', 'Học liệu và giáo án', '/teaching', 'Lưu ghi chú, liên kết, tệp và giáo án dùng trong giảng dạy.');
await capture('lich-day', 'Lịch dạy', '/calendar', 'Theo dõi lịch dạy, sự kiện và hạn nộp bài.');
await capture('ngan-hang-cau-hoi', 'Ngân hàng câu hỏi', '/questions', 'Tạo và tái sử dụng câu hỏi theo môn, khối, chủ đề và mức độ.');
await capture('kho-de-thi', 'Kho đề thi', '/exams', 'Tạo, xuất bản và giao đề cho lớp học.');
await capture('chi-tiet-de', 'Biên soạn đề thi', `/exams/${demoExam.id}`, 'Chỉnh cấu hình và danh sách câu hỏi của đề.');
await capture('tao-de-ai', 'Tạo đề bằng AI', '/exams/ai', 'Chọn số câu ở bốn mức độ nhận thức và tạo bản nháp để duyệt.');
await capture('bai-da-giao', 'Bài tập đã giao', '/assignments', 'Theo dõi phiên bản bài giao và tiến độ nộp bài.');
await capture('bai-can-cham', 'Bài cần chấm', '/grading', 'Mở bài nộp, nhập điểm và phản hồi cho học sinh.');
await capture('bao-cao', 'Đánh giá và báo cáo', '/reports', 'Theo dõi kết quả học tập và tỷ lệ hoàn thành.');
await capture('tin-nhan', 'Tin nhắn lớp học', '/chat', 'Trao đổi trực tiếp trong các phòng chat của lớp.');
await capture('huong-dan-ai', 'Hướng dẫn sử dụng', '/ai', 'Đặt câu hỏi về cách sử dụng website dựa trên kho hướng dẫn nội bộ.');
await capture('thong-bao', 'Thông báo', '/notifications', 'Xem thông báo trong ứng dụng và quản lý chiến dịch thông báo.');
await capture('khong-gian', 'Không gian làm việc', '/workspaces', 'Chuyển giữa không gian cá nhân và tổ chức.');
await capture('goi-tai-khoan', 'Gói tài khoản', '/subscription', 'Xem quyền lợi và hạn mức của gói dịch vụ.');
await capture('cai-dat', 'Cài đặt', '/settings', 'Đổi thông tin cá nhân, mật khẩu, ngôn ngữ và thông báo.');
await capture('them', 'Các chức năng khác', '/more', 'Truy cập nhanh các khu vực ít dùng hơn trên màn hình nhỏ.');

await fs.writeFile(path.join(root, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), classId: demoClass.id, examId: demoExam.id, slides: manifest }, null, 2));
await context.storageState({ path: path.join(root, 'storage-state.json') });
await browser.close();
