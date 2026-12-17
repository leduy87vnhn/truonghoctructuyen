import { pool, tx } from './pool.js';
import { createQuestion } from '../modules/questions.js';

const MARKER = '[PUBLIC-MATH8-2026-V1]';
const LIBRARY_NAME = 'Thư viện đề công khai';
const SOURCES = {
  FIFTEEN_MINUTE: 'https://phongthi.edu.vn/de-thi/toan/8',
  MIDTERM_1: 'https://thtranquoctoan.thuviennhatruong.edu.vn/thuviendientu_moi/sach-365058-de-kiem-tra-giua-hoc-ky-1-toan-lop-8-de-so-1-co-dap-an-lam-bai-online-nam-hoc',
  FINAL_1: 'https://thpttrungvuonghungyen.thuviennhatruong.edu.vn/thuviendientu_moi/sach-369219-de-kiem-tra-cuoi-hoc-ky-1-toan-lop-8-de-so-1-co-dap-an-lam-bai-online-nam-hoc',
  MIDTERM_2: 'https://phongthi.edu.vn/de-thi/toan/8',
  FINAL_2: 'https://thcsvanlam1.thuviennhatruong.edu.vn/de-online/lop-8/toan',
};

const TYPES = [
  { code: 'FIFTEEN_MINUTE', label: '15 phút', duration: 15 },
  { code: 'MIDTERM_1', label: 'Giữa học kỳ I', duration: 60 },
  { code: 'FINAL_1', label: 'Cuối học kỳ I', duration: 90 },
  { code: 'MIDTERM_2', label: 'Giữa học kỳ II', duration: 60 },
  { code: 'FINAL_2', label: 'Cuối học kỳ II', duration: 90 },
];

function display(value) {
  return Number.isFinite(value) ? String(Math.round(value * 100) / 100).replace('.', ',') : String(value);
}

function mc(content, correct, distractors, topic, difficulty, explanation, seed) {
  const values = [correct, ...distractors].map(display);
  const unique = [...new Set(values)];
  if (unique.length !== 4) throw new Error(`Phương án trùng ở câu: ${content}`);
  const shift = seed % 4;
  const arranged = [...unique.slice(shift), ...unique.slice(0, shift)];
  const ids = ['A', 'B', 'C', 'D'];
  return {
    type: 'single_choice', content,
    options: arranged.map((text, index) => ({ id: ids[index], text })),
    correctAnswer: ids[arranged.indexOf(display(correct))],
    explanation, points: 1.25, subject: 'Toán', gradeLevel: '8', topic, difficulty,
    tags: ['toán-8', 'đề-công-khai'],
  };
}

function questionsFor(type, v) {
  const s = v * 7;
  if (type === 'FIFTEEN_MINUTE') return [
    mc(`Thu gọn 3x + ${v + 2}x - 2x được:`, v + 3 + 'x', [v + 2 + 'x', v + 4 + 'x', v + 3], 'Đa thức', 'recognition', `Cộng các hệ số: 3 + ${v + 2} - 2 = ${v + 3}.`, s),
    mc(`Tính (${v + 2})² - (${v})².`, 4 * v + 4, [4 * v + 2, 4 * v + 6, 2 * v + 2], 'Hằng đẳng thức', 'recognition', 'Dùng a² - b² = (a-b)(a+b).', s + 1),
    mc(`Phân tích x² - ${v + 3}² thành nhân tử.`, `(x-${v + 3})(x+${v + 3})`, [`(x-${v + 3})²`, `(x+${v + 3})²`, `x(x-${v + 3})`], 'Phân tích đa thức', 'comprehension', 'Áp dụng hiệu hai bình phương.', s + 2),
    mc(`Giá trị của 2x + ${v} tại x = ${v + 1} là:`, 3 * v + 2, [3 * v + 1, 3 * v + 3, 3 * v + 4], 'Giá trị biểu thức', 'recognition', `Thay x = ${v + 1} vào biểu thức.`, s + 3),
    mc(`Một tứ giác có ba góc ${80 + v}°, 90° và ${100 - v}°. Góc còn lại bằng:`, 90, [80, 100, 110], 'Tứ giác', 'comprehension', 'Tổng bốn góc của tứ giác bằng 360°.', s + 4),
    mc(`Hình chữ nhật dài ${v + 6} cm, rộng ${v + 2} cm. Diện tích là:`, (v + 6) * (v + 2) + ' cm²', [(v + 6) * (v + 2) - 4 + ' cm²', (v + 6) * (v + 2) + 4 + ' cm²', (v + 6) * 2 + (v + 2) * 2 + ' cm²'], 'Tứ giác', 'application_low', 'Diện tích hình chữ nhật bằng chiều dài nhân chiều rộng.', s + 5),
    mc(`Khai triển (x + ${v})², hệ số của x là:`, 2 * v, [v, 2 * v + 1, 2 * v + 2], 'Hằng đẳng thức', 'comprehension', '(x+a)² = x² + 2ax + a².', s + 6),
    mc(`Trung bình cộng của ${v + 4}, ${v + 6}, ${v + 8} là:`, v + 6, [v + 5, v + 7, v + 8], 'Thống kê', 'application_low', 'Cộng ba số rồi chia cho 3.', s + 7),
  ];

  if (type === 'MIDTERM_1' || type === 'FINAL_1') {
    const final = type === 'FINAL_1';
    return [
      mc(`Kết quả của (x + ${v})(x - ${v}) là:`, `x²-${v * v}`, [`x²+${v * v}`, `x²-${2 * v + 1}`, `x-${v}`], 'Hằng đẳng thức', 'recognition', 'Áp dụng (a+b)(a-b)=a²-b².', s),
      mc(`Phân tích ${v + 2}x² + ${2 * (v + 2)}x thành nhân tử.`, `${v + 2}x(x+2)`, [`${v + 2}x(x+1)`, `${v + 2}(x²+2)`, `x(${v + 2}x+2)`], 'Phân tích đa thức', 'comprehension', 'Đặt nhân tử chung.', s + 1),
      mc(`Giá trị của x² - 2x + 1 tại x = ${v + 2} là:`, (v + 1) ** 2, [v ** 2, (v + 2) ** 2, (v + 1) ** 2 + 1], 'Đa thức', 'application_low', 'Biểu thức bằng (x-1)².', s + 2),
      mc(`Một hình thang có hai đáy ${v + 5} cm và ${v + 9} cm. Đường trung bình dài:`, v + 7 + ' cm', [v + 6 + ' cm', v + 8 + ' cm', 2 * v + 14 + ' cm'], 'Hình thang', 'comprehension', 'Đường trung bình bằng nửa tổng hai đáy.', s + 3),
      mc(`Tứ giác có hai đường chéo cắt nhau tại trung điểm mỗi đường là:`, 'Hình bình hành', ['Hình thang', 'Hình diều', 'Tam giác'], 'Tứ giác', 'recognition', 'Đây là dấu hiệu nhận biết hình bình hành.', s + 4),
      mc(`Tam giác vuông có hai cạnh góc vuông ${3 * v + 3} cm và ${4 * v + 4} cm. Cạnh huyền là:`, 5 * v + 5 + ' cm', [5 * v + 4 + ' cm', 5 * v + 6 + ' cm', 5 * v + 7 + ' cm'], 'Định lý Pythagore', 'application_low', 'Bộ ba cạnh tỉ lệ 3-4-5.', s + 5),
      mc(`Phương trình ${v + 2}x = ${(v + 2) * (v + 3)} có nghiệm:`, v + 3, [v + 2, v + 4, (v + 2) * (v + 3)], 'Phương trình', final ? 'comprehension' : 'recognition', 'Chia hai vế cho hệ số của x.', s + 6),
      mc(`Một túi có ${v + 2} bi đỏ và ${v + 3} bi xanh. Xác suất lấy được bi đỏ là:`, `${v + 2}/${2 * v + 5}`, [`${v + 3}/${2 * v + 5}`, `${v + 2}/${v + 3}`, `1/${2 * v + 5}`], 'Xác suất', final ? 'application_low' : 'comprehension', 'Số kết quả thuận lợi chia tổng số viên bi.', s + 7),
    ];
  }

  return [
    mc(`Điều kiện xác định của phân thức 1/(x-${v + 1}) là:`, `x≠${v + 1}`, [`x=${v + 1}`, `x≠${v}`, `x>${v + 1}`], 'Phân thức đại số', 'recognition', 'Mẫu thức phải khác 0.', s),
    mc(`Rút gọn ${(v + 2)}x/${(v + 2)} (với ${v + 2}≠0) được:`, 'x', [`${v + 2}x`, `1/x`, `${v + 2}`], 'Phân thức đại số', 'recognition', 'Chia cả tử và mẫu cho cùng nhân tử khác 0.', s + 1),
    mc(`Giải phương trình x/${v + 2} = ${v + 1}.`, (v + 2) * (v + 1), [(v + 2) + (v + 1), v + 1, (v + 2) * (v + 1) + 1], 'Phương trình', 'comprehension', `Nhân hai vế với ${v + 2}.`, s + 2),
    mc(`Đường thẳng y = ${v + 1}x + 2 có hệ số góc là:`, v + 1, [v + 2, -v - 1, 0], 'Hàm số bậc nhất', 'recognition', 'Trong y=ax+b, hệ số góc là a.', s + 3),
    mc(`Hai tam giác đồng dạng có tỉ số đồng dạng ${v + 1}/${v + 2}. Nếu cạnh tam giác lớn dài ${2 * (v + 2)} cm thì cạnh tương ứng của tam giác nhỏ dài:`, 2 * (v + 1) + ' cm', [2 * (v + 2) + ' cm', v + 1 + ' cm', v + 2 + ' cm'], 'Tam giác đồng dạng', 'application_low', 'Nhân cạnh lớn với tỉ số đồng dạng.', s + 4),
    mc(`Một hình chóp tứ giác đều có diện tích đáy ${10 + 2 * v} cm² và chiều cao ${v + 3} cm. Thể tích là:`, `${((10 + 2 * v) * (v + 3) / 3).toFixed(2).replace('.00', '').replace('.', ',')} cm³`, [`${(10 + 2 * v) * (v + 3)} cm³`, `${((10 + 2 * v) * (v + 3) / 2).toFixed(1).replace('.0', '').replace('.', ',')} cm³`, `${10 + 2 * v + v + 4} cm³`], 'Hình khối', 'application_low', 'Thể tích hình chóp bằng một phần ba diện tích đáy nhân chiều cao.', s + 5),
    mc(`Nghiệm của phương trình ${v + 1}(x-1) = ${(v + 1) * (v + 2)} là:`, v + 3, [v + 2, v + 1, v + 4], 'Phương trình', 'application_low', `Chia cho ${v + 1}, được x-1=${v + 2}.`, s + 6),
    mc(`Gieo một xúc xắc cân đối. Xác suất xuất hiện số chẵn là:`, '1/2', ['1/3', '2/3', '1/6'], 'Xác suất', type === 'FINAL_2' ? 'comprehension' : 'recognition', 'Có 3 kết quả chẵn trong 6 kết quả đồng khả năng.', s + 7),
  ];
}

async function seed() {
  const result = await tx(async (db) => {
    const existing = await db.query(`SELECT count(*)::int AS n FROM exams WHERE description LIKE $1`, [`%${MARKER}%`]);
    if (existing.rows[0].n === 20) return { skipped: true, exams: 20 };
    if (existing.rows[0].n > 0) throw new Error(`Có ${existing.rows[0].n}/20 đề seed dở dang; cần kiểm tra thủ công trước khi chạy lại.`);

    const user = await db.query(`SELECT id FROM users ORDER BY is_system_admin DESC, created_at LIMIT 1`);
    if (!user.rows[0]) throw new Error('Chưa có tài khoản nào để sở hữu thư viện đề.');
    const userId = user.rows[0].id;
    const subject = await db.query(`SELECT id, name FROM subjects WHERE code='MATH' AND status='ACTIVE' LIMIT 1`);
    if (!subject.rows[0]) throw new Error('Không tìm thấy môn Toán trong danh mục môn học.');
    const subjectId = subject.rows[0].id;

    let workspace = await db.query(`SELECT id FROM workspaces WHERE name=$1 AND type='organization' ORDER BY created_at LIMIT 1`, [LIBRARY_NAME]);
    if (!workspace.rows[0]) workspace = await db.query(
      `INSERT INTO workspaces(type,name,org_kind,owner_user_id,settings) VALUES ('organization',$1,'center',$2,$3) RETURNING id`,
      [LIBRARY_NAME, userId, JSON.stringify({ publicExamLibrary: true })],
    );
    const workspaceId = workspace.rows[0].id;
    let examCount = 0;
    let questionCount = 0;

    for (const type of TYPES) {
      for (let variant = 1; variant <= 4; variant += 1) {
        const description = `${MARKER}\nĐề luyện tập nguyên bản do Lớp Học Trực Tuyến biên soạn theo cấu trúc chương trình Toán 8; không sao chép nguyên văn đề nguồn. Nguồn công khai dùng để tham khảo phạm vi và cấu trúc: ${SOURCES[type.code]}`;
        const exam = await db.query(
          `INSERT INTO exams(workspace_id,title,subject,subject_id,grade_level,kind,description,duration_minutes,shuffle_questions,status,published_at,assessment_type,content_origin,created_by)
           VALUES ($1,$2,$3,$4,'8','test',$5,$6,true,'published',now(),$7,'MANUAL',$8) RETURNING id`,
          [workspaceId, `Đề tự ôn Toán 8 - ${type.label} - Mã ${String(variant).padStart(2, '0')}`, subject.rows[0].name, subjectId, description, type.duration, type.code, userId],
        );
        const questions = questionsFor(type.code, variant);
        for (let index = 0; index < questions.length; index += 1) {
          const created = await createQuestion(db, workspaceId, userId, { ...questions[index], subjectId }, null, 'MANUAL');
          await db.query(`INSERT INTO exam_questions(exam_id,question_version_id,position,points) VALUES ($1,$2,$3,$4)`, [exam.rows[0].id, created.version.id, index + 1, questions[index].points]);
          questionCount += 1;
        }
        examCount += 1;
      }
    }
    return { skipped: false, exams: examCount, questions: questionCount, workspaceId };
  });
  console.log(result.skipped ? `Đã có đủ ${result.exams} đề, không tạo lại.` : `Đã tạo ${result.exams} đề và ${result.questions} câu hỏi trong workspace ${result.workspaceId}.`);
}

if (process.argv.includes('--validate')) {
  const count = TYPES.reduce((sum, type) => sum + [1, 2, 3, 4].reduce((n, variant) => n + questionsFor(type.code, variant).length, 0), 0);
  console.log(`Đã kiểm tra ${count} câu hỏi trong 20 đề.`);
  pool.end();
} else {
  seed().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
}
