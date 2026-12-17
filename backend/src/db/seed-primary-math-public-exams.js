// Seed 100 đề luyện tập Toán nguyên bản cho khối 1–5 (20 đề/khối) vào thư viện đề công khai.
// Mỗi khối phủ đủ 7 dạng: Bài tập, Kiểm tra miệng, 15 phút, Giữa kì I, Giữa kì II, Kỳ I, Kỳ II.
// Chạy: npm run seed:primary   (thêm --validate để kiểm tra sinh câu hỏi mà không đụng DB)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, tx } from './pool.js';
import { createQuestion } from '../modules/questions.js';

const MARKER = '[PUBLIC-PRIMARY-MATH-2026-V1]';
const LIBRARY_NAME = 'Thư viện đề công khai';
const SOURCES = {
  1: 'https://phongthi.edu.vn/de-thi/toan/1',
  2: 'https://phongthi.edu.vn/de-thi/toan/2',
  3: 'https://phongthi.edu.vn/de-thi/toan/3',
  4: 'https://phongthi.edu.vn/de-thi/toan/4',
  5: 'https://phongthi.edu.vn/de-thi/toan/5',
};
const GRADES = [1, 2, 3, 4, 5];

// 20 đề/khối: 4+2+4+3+3+2+2 = 20. Mỗi đề tròn 10 điểm.
const TYPE_PLAN = [
  { code: 'PRACTICE', label: 'Bài tập', count: 4, kind: 'exercise', duration: null, points: 1.25, questions: 8 },
  { code: 'ORAL', label: 'Kiểm tra miệng', count: 2, kind: 'test', duration: 10, points: 2, questions: 5 },
  { code: 'FIFTEEN_MINUTE', label: 'Kiểm tra 15 phút', count: 4, kind: 'test', duration: 15, points: 1.25, questions: 8 },
  { code: 'MIDTERM_1', label: 'Giữa kì I', count: 3, kind: 'test', duration: 40, points: 1, questions: 10 },
  { code: 'MIDTERM_2', label: 'Giữa kì II', count: 3, kind: 'test', duration: 40, points: 1, questions: 10 },
  { code: 'FINAL_1', label: 'Kỳ I', count: 2, kind: 'test', duration: 45, points: 1, questions: 10 },
  { code: 'FINAL_2', label: 'Kỳ II', count: 2, kind: 'test', duration: 45, points: 1, questions: 10 },
];
const TIER_OF_TYPE = { ORAL: 0, FIFTEEN_MINUTE: 0, PRACTICE: 1, MIDTERM_1: 1, MIDTERM_2: 1, FINAL_1: 2, FINAL_2: 2 };
// Kịch bản loại câu theo từng dạng đề (mc: tính toán/số học, word: bài toán có lời văn, pool: kiến thức/đo lường/hình học, sa: tính nhẩm, tf: đúng/sai).
const COMPOSITION = {
  PRACTICE: ['mc', 'mc', 'word', 'mc', 'pool', 'mc', 'word', 'pool'],
  ORAL: ['sa', 'sa', 'sa', 'tf', 'pool'],
  FIFTEEN_MINUTE: ['mc', 'mc', 'tf', 'mc', 'pool', 'mc', 'word', 'pool'],
  MIDTERM_1: ['mc', 'mc', 'word', 'mc', 'pool', 'mc', 'word', 'mc', 'pool', 'tf'],
  MIDTERM_2: ['mc', 'word', 'mc', 'pool', 'mc', 'word', 'mc', 'pool', 'mc', 'tf'],
  FINAL_1: ['mc', 'word', 'mc', 'pool', 'mc', 'word', 'mc', 'tf', 'word', 'pool'],
  FINAL_2: ['mc', 'word', 'mc', 'pool', 'mc', 'word', 'mc', 'pool', 'word', 'tf'],
};

// ---- RNG tất định (cùng seed cho ra cùng đề) ----
function makeRng(...seeds) {
  let h = 2166136261;
  for (const s of seeds) for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  h >>>= 0;
  if (!h) h = 0x9e3779b9;
  return function rng() {
    h ^= h << 13; h >>>= 0;
    h ^= h >>> 17;
    h ^= h << 5; h >>>= 0;
    return h / 4294967296;
  };
}
const rint = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
function shuffled(rng, arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function hashStr(s) { let h = 5381; for (const ch of String(s)) h = (Math.imul(h, 33) ^ ch.charCodeAt(0)) >>> 0; return h; }

// ---- Xây câu hỏi ----
const fmt = (n) => (typeof n === 'number' ? String(Math.round(n * 100) / 100).replace('.', ',') : String(n));
const diff = (tier) => ['recognition', 'comprehension', 'application_low'][tier] || 'application_low';
const TAGS = (grade) => [`toán-${grade}`, 'đề-công-khai'];

function mc(grade, content, correct, distractors, topic, difficulty, explanation) {
  const values = [correct, ...distractors].map(fmt);
  const unique = [...new Set(values)];
  if (unique.length !== 4) throw new Error(`Phương án trùng ở câu [Toán ${grade}]: ${content}`);
  const shift = hashStr(content) % 4;
  const arranged = [...unique.slice(shift), ...unique.slice(0, shift)];
  const ids = ['A', 'B', 'C', 'D'];
  return {
    type: 'single_choice', content,
    options: arranged.map((text, index) => ({ id: ids[index], text })),
    correctAnswer: ids[arranged.indexOf(fmt(correct))],
    explanation, topic, difficulty,
    subject: 'Toán', gradeLevel: String(grade), tags: TAGS(grade),
  };
}

function tf(grade, content, correct, topic, difficulty, explanation) {
  return { type: 'true_false', content, correctAnswer: Boolean(correct), explanation, topic, difficulty, subject: 'Toán', gradeLevel: String(grade), tags: TAGS(grade) };
}

function sa(grade, content, answers, topic, difficulty, explanation) {
  return { type: 'short_answer', content, correctAnswer: answers.map(String), explanation, topic, difficulty, subject: 'Toán', gradeLevel: String(grade), tags: TAGS(grade) };
}

// Phương án gây nhầm lẫn gần đáp án đúng (bỏ giá trị âm), dùng khi không truyền候选.
function nearValues(n) {
  const out = [];
  for (const d of [1, -1, 2, -2, 3, -3, 10, -10, 5, 20]) {
    const v = Math.round((n + d) * 100) / 100;
    if (v >= 0 && !out.includes(v)) out.push(v);
    if (out.length >= 3) break;
  }
  return out;
}

// Câu hỏi số học: oral=true thì thành câu trả lời ngắn (kiểm tra miệng), ngược lại trắc nghiệm 4 phương án.
function numQ(grade, content, correct, candidates, topic, difficulty, explanation, oral) {
  if (oral) return sa(grade, content, [fmt(correct)], topic, difficulty, explanation);
  const cands = [];
  for (const v of candidates || []) {
    if (typeof v === 'number' && v < 0) continue;
    if (fmt(v) === fmt(correct)) continue;
    if (!cands.some((u) => fmt(u) === fmt(v))) cands.push(v);
    if (cands.length === 3) break;
  }
  if (typeof correct === 'number' && cands.length < 3) {
    for (const v of nearValues(correct)) {
      if (cands.length >= 3) break;
      if (!cands.some((u) => fmt(u) === fmt(v))) cands.push(v);
    }
  }
  return mc(grade, content, correct, cands, topic, difficulty, explanation);
}

// ---- Các "họ" câu hỏi: (rng, tier, oral) => câu hỏi ----
// oral=true tự động chuyển sang câu trả lời ngắn (dùng cho kiểm tra miệng).
function famAdd(grade, max) {
  return (rng, tier, oral) => {
    const a = rint(rng, 2, max - 2);
    const b = rint(rng, 2, max - a);
    const s = a + b;
    return numQ(grade, `Tính: ${a} + ${b} = ?`, s, [s + 1, s - 1, s + 2], 'Phép cộng', diff(tier), `Ta có: ${a} + ${b} = ${s}.`, oral);
  };
}
function famSub(grade, max) {
  return (rng, tier, oral) => {
    const a = rint(rng, 3, max);
    const b = rint(rng, 2, a - 2);
    const d = a - b;
    return numQ(grade, `Tính: ${a} − ${b} = ?`, d, [d + 1, d + 2, d + 10], 'Phép trừ', diff(tier), `Ta có: ${a} − ${b} = ${d}.`, oral);
  };
}
function famMul(grade, aMin, aMax, bMin, bMax) {
  return (rng, tier, oral) => {
    const a = rint(rng, aMin, aMax);
    const b = rint(rng, bMin, bMax);
    const p = a * b;
    return numQ(grade, `Tính: ${a} × ${b} = ?`, p, [p + a, p - a, p + b], 'Phép nhân', diff(tier), `Ta có: ${a} × ${b} = ${p}.`, oral);
  };
}
function famDiv(grade, bMin, bMax, qMin, qMax) {
  return (rng, tier, oral) => {
    const b = rint(rng, bMin, bMax);
    const q = rint(rng, qMin, qMax);
    const p = b * q;
    return numQ(grade, `Tính: ${p} : ${b} = ?`, q, [q + 1, q - 1, q + 2].filter((v) => v >= 1), 'Phép chia', diff(tier), `Vì ${q} × ${b} = ${p} nên ${p} : ${b} = ${q}.`, oral);
  };
}
function famFindAddend(grade, max) {
  return (rng, tier, oral) => {
    const x = rint(rng, 2, Math.floor(max / 2));
    const a = rint(rng, 2, max - x);
    return numQ(grade, `Tìm x, biết: x + ${a} = ${x + a}`, x, [x + 1, x - 1, x + 2].filter((v) => v >= 1), 'Tìm x', diff(tier), `x = ${x + a} − ${a} = ${x}.`, oral);
  };
}
function famNext(grade, min, max) {
  return (rng, tier, oral) => {
    const n = rint(rng, min, max);
    const sau = rng() < 0.5;
    const ans = sau ? n + 1 : n - 1;
    return numQ(grade, `Số ${sau ? 'liền sau' : 'liền trước'} của ${n} là:`, ans, [n, sau ? n + 2 : n - 2, sau ? n + 10 : n - 10].filter((v) => v >= 1), 'Số tự nhiên', diff(tier), `Số ${sau ? 'liền sau' : 'liền trước'} của ${n} là ${ans}.`, oral);
  };
}
function famMaxMin(grade, min, max, count = 4) {
  return (rng, tier, oral) => {
    const vals = new Set();
    while (vals.size < count) vals.add(rint(rng, min, max));
    const arr = [...vals];
    const askMax = rng() < 0.5;
    const ans = askMax ? Math.max(...arr) : Math.min(...arr);
    const sorted = [...arr].sort((x, y) => x - y).join(', ');
    return numQ(grade, `Số ${askMax ? 'lớn nhất' : 'bé nhất'} trong các số ${arr.join(', ')} là:`, ans, arr.filter((v) => v !== ans), 'Số tự nhiên', diff(tier), `Sắp xếp các số theo thứ tự tăng dần: ${sorted}. Số ${askMax ? 'lớn nhất' : 'bé nhất'} là ${ans}.`, oral);
  };
}
function famPlaceValue(grade, digits, unitNames) {
  return (rng, tier, oral) => {
    const ds = digits.map((d, i) => (i === 0 ? rint(rng, 1, 9) : rint(rng, 0, 9)));
    const n = ds.reduce((acc, d, i) => acc + d * 10 ** (ds.length - 1 - i), 0);
    const parts = ds.map((d, i) => `${d} ${unitNames[i]}`).join(', ');
    const swapped = [ds[1], ds[0], ...ds.slice(2)];
    const swap = swapped.reduce((acc, d, i) => acc + d * 10 ** (ds.length - 1 - i), 0);
    return numQ(grade, `Số gồm ${parts} là:`, n, [swap, n + 10, Math.max(1, n - 10)].filter((v) => v !== n), 'Số tự nhiên', diff(tier), `Viết lần lượt các chữ số theo hàng từ trái sang phải được số ${n}.`, oral);
  };
}
// Bài toán có lời văn: mỗi mẫu là (rng, tier) => {content, correct, explanation}
function wordFamily(templates) {
  return { list: templates };
}
// Kiến thức/đo lường/hình học: mỗi mẫu là (rng, tier, oral, grade) => câu hỏi
function poolFamily(items) {
  return { list: items };
}
function tfMake(topic, make) {
  return { topic, make };
}

// ---- Ngân hàng câu hỏi theo từng khối (biên soạn nguyên bản theo phạm vi chương trình Tiểu học) ----
const GRADE_BANK = {
  1: {
    calc: [
      famAdd(1, 20),
      famSub(1, 20),
      famFindAddend(1, 20),
      famNext(1, 2, 19),
      famMaxMin(1, 1, 20),
      (rng, tier, oral, grade) => (tier >= 2 ? famAdd(1, 100) : famAdd(1, 20))(rng, tier, oral),
      (rng, tier, oral, grade) => (tier >= 2 ? famSub(1, 100) : famSub(1, 20))(rng, tier, oral),
    ],
    oralCalc: [famAdd(1, 20), famSub(1, 20), famFindAddend(1, 20), famNext(1, 2, 19)],
    word: wordFamily([
      (rng) => { const a = rint(rng, 3, 10), b = rint(rng, 2, 8); return { content: `An có ${a} cái kẹo, mẹ cho thêm ${b} cái. Hỏi An có bao nhiêu cái kẹo?`, correct: a + b, explanation: `Số kẹo An có là: ${a} + ${b} = ${a + b} (cái).` }; },
      (rng) => { const a = rint(rng, 10, 20), b = rint(rng, 2, 8); return { content: `Tuấn có ${a} viên bi, cho bạn ${b} viên. Hỏi Tuấn còn bao nhiêu viên bi?`, correct: a - b, explanation: `Số viên bi Tuấn còn là: ${a} − ${b} = ${a - b} (viên).` }; },
      (rng) => { const a = rint(rng, 4, 10), b = rint(rng, 3, 9); return { content: `Lớp 1A có ${a} bạn nam và ${b} bạn nữ. Hỏi lớp 1A có tất cả bao nhiêu học sinh?`, correct: a + b, explanation: `Lớp 1A có tất cả số học sinh là: ${a} + ${b} = ${a + b} (học sinh).` }; },
      (rng) => { const a = rint(rng, 5, 12), b = rint(rng, 2, 7); return { content: `Nhà Nam nuôi ${a} con gà, số con vịt nhiều hơn số con gà là ${b} con. Nhà Nam nuôi bao nhiêu con vịt?`, correct: a + b, explanation: `Số con vịt Nam nuôi là: ${a} + ${b} = ${a + b} (con).` }; },
      (rng) => { const a = rint(rng, 10, 20), b = rint(rng, 2, 8); return { content: `Trên cây có ${a} con chim, bay đi ${b} con. Hỏi trên cây còn bao nhiêu con chim?`, correct: a - b, explanation: `Số con chim còn lại là: ${a} − ${b} = ${a - b} (con).` }; },
    ]),
    pool: poolFamily([
      (rng, tier, oral, grade) => mc(grade, 'Hình tam giác có mấy cạnh?', 3, [2, 4, 5], 'Hình học', 'recognition', 'Hình tam giác có 3 cạnh và 3 đỉnh.'),
      (rng, tier, oral, grade) => mc(grade, 'Hình vuông có mấy đỉnh?', 4, [3, 5, 6], 'Hình học', 'recognition', 'Hình vuông có 4 đỉnh và 4 cạnh bằng nhau.'),
      (rng, tier, oral, grade) => mc(grade, 'Hình tứ giác có mấy cạnh?', 4, [3, 5, 6], 'Hình học', 'recognition', 'Hình tứ giác có 4 cạnh và 4 đỉnh.'),
      (rng, tier, oral, grade) => mc(grade, 'Số lớn nhất có một chữ số là:', 9, [7, 8, 10], 'Số tự nhiên', 'recognition', 'Các số có một chữ số từ 0 đến 9, số lớn nhất là 9.'),
      (rng, tier, oral, grade) => mc(grade, 'Số bé nhất có hai chữ số là:', 10, [9, 11, 12], 'Số tự nhiên', 'recognition', 'Số có hai chữ số từ 10 đến 99, số bé nhất là 10.'),
      (rng, tier, oral, grade) => mc(grade, '1 chục bằng bao nhiêu đơn vị?', 10, [5, 15, 20], 'Số tự nhiên', 'recognition', '1 chục = 10 đơn vị.'),
    ]),
    tf: tfMake('Số học', (rng, tier, grade) => {
      const a = rint(rng, 2, 9), b = rint(rng, 2, 9);
      const s = a + b;
      const right = rng() < 0.5;
      const stated = right ? s : s + pick(rng, [1, 2]);
      return { content: `Phép tính sau đúng hay sai: ${a} + ${b} = ${stated}`, correct: right, explanation: `Vì ${a} + ${b} = ${s} nên nhận định trên là ${right ? 'đúng' : 'sai'}.` };
    }),
  },
  2: {
    calc: [
      famAdd(2, 100),
      famSub(2, 100),
      famMul(2, 2, 5, 2, 9),
      famDiv(2, 2, 5, 2, 9),
      famFindAddend(2, 100),
      famNext(2, 10, 98),
      famMaxMin(2, 10, 99),
    ],
    oralCalc: [famAdd(2, 100), famSub(2, 100), famMul(2, 2, 5, 2, 9), famDiv(2, 2, 5, 2, 9), famNext(2, 10, 98)],
    word: wordFamily([
      (rng) => { const a = rint(rng, 15, 40), b = rint(rng, 5, 20); return { content: `Lớp 2A trồng được ${a} cây, lớp 2B trồng được nhiều hơn lớp 2A là ${b} cây. Hỏi lớp 2B trồng được bao nhiêu cây?`, correct: a + b, explanation: `Lớp 2B trồng được số cây là: ${a} + ${b} = ${a + b} (cây).` }; },
      (rng) => { const a = rint(rng, 20, 50), b = rint(rng, 5, 15); return { content: `Tổ 1 có ${a} bạn, tổ 2 ít hơn tổ 1 ${b} bạn. Hỏi tổ 2 có bao nhiêu bạn?`, correct: a - b, explanation: `Tổ 2 có số bạn là: ${a} − ${b} = ${a - b} (bạn).` }; },
      (rng) => { const a = rint(rng, 2, 5), b = rint(rng, 2, 5); return { content: `Mỗi hộp có ${a} cái bánh. Hỏi ${b} hộp như vậy có bao nhiêu cái bánh?`, correct: a * b, explanation: `Số cái bánh tất cả là: ${a} × ${b} = ${a * b} (cái).` }; },
      (rng) => { const b = rint(rng, 2, 5), q = rint(rng, 2, 8); const p = b * q; return { content: `Có ${p} cái bánh chia đều vào ${b} hộp. Hỏi mỗi hộp có bao nhiêu cái bánh?`, correct: q, explanation: `Số cái bánh mỗi hộp là: ${p} : ${b} = ${q} (cái).` }; },
      (rng) => { const a = rint(rng, 25, 40), b = rint(rng, 10, 20); return { content: `Lớp 2A có ${a} học sinh, trong đó có ${b} bạn là con gái. Hỏi lớp có bao nhiêu bạn nam?`, correct: a - b, explanation: `Số bạn nam là: ${a} − ${b} = ${a - b} (bạn).` }; },
    ]),
    pool: poolFamily([
      (rng, tier, oral, grade) => numQ(grade, '1 m = ? dm', 10, [100, 20, 5], 'Đo độ dài', 'recognition', '1 m = 10 dm.', oral),
      (rng, tier, oral, grade) => numQ(grade, '1 dm = ? cm', 10, [100, 20, 5], 'Đo độ dài', 'recognition', '1 dm = 10 cm.', oral),
      (rng, tier, oral, grade) => numQ(grade, '1 m = ? cm', 100, [10, 20, 50], 'Đo độ dài', 'recognition', '1 m = 100 cm.', oral),
      (rng, tier, oral, grade) => { const k = rint(rng, 2, 5); return numQ(grade, `${k} m = ? dm`, 10 * k, [10 * k + 10, 10 * k - 10, 100 * k], 'Đo độ dài', 'recognition', `1 m = 10 dm nên ${k} m = ${k} × 10 = ${10 * k} dm.`, oral); },
      (rng, tier, oral, grade) => mc(grade, 'Hình tam giác có mấy đỉnh?', 3, [4, 2, 5], 'Hình học', 'recognition', 'Hình tam giác có 3 đỉnh và 3 cạnh.'),
      (rng, tier, oral, grade) => mc(grade, 'Một tuần lễ có mấy ngày?', 7, [5, 6, 8], 'Số tự nhiên', 'recognition', 'Một tuần lễ có 7 ngày: thứ Hai, thứ Ba, thứ Tư, thứ Năm, thứ Sáu, thứ Bảy và Chủ nhật.'),
      (rng, tier, oral, grade) => mc(grade, 'Số lớn nhất có hai chữ số là:', 99, [90, 100, 98], 'Số tự nhiên', 'recognition', 'Số có hai chữ số từ 10 đến 99, số lớn nhất là 99.'),
      (rng, tier, oral, grade) => mc(grade, 'Số bé nhất có hai chữ số là:', 10, [11, 1, 99], 'Số tự nhiên', 'recognition', 'Số có hai chữ số từ 10 đến 99, số bé nhất là 10.'),
    ]),
    tf: tfMake('Phép nhân', (rng, tier, grade) => {
      const a = rint(rng, 2, 5), b = rint(rng, 2, 9);
      const c = a * b;
      const right = rng() < 0.5;
      const stated = right ? c : c + pick(rng, [1, 2, 3]);
      return { content: `Phép tính sau đúng hay sai: ${a} × ${b} = ${stated}`, correct: right, explanation: `Vì ${a} × ${b} = ${c} nên nhận định trên là ${right ? 'đúng' : 'sai'}.` };
    }),
  },
  3: {
    calc: [
      (rng, tier, oral, grade) => (tier >= 2 ? famAdd(3, 10000) : famAdd(3, 1000))(rng, tier, oral),
      (rng, tier, oral, grade) => (tier >= 2 ? famSub(3, 10000) : famSub(3, 1000))(rng, tier, oral),
      (rng, tier, oral, grade) => (tier >= 2 ? famMul(3, 105, 999, 2, 9) : famMul(3, 12, 99, 2, 9))(rng, tier, oral),
      (rng, tier, oral, grade) => (tier >= 2 ? famDiv(3, 2, 9, 102, 499) : famDiv(3, 2, 9, 12, 99))(rng, tier, oral),
      (rng, tier, oral, grade) => {
        const d = pick(rng, [2, 3, 4, 5]);
        const k = rint(rng, 2, 8);
        const a = d * k;
        return numQ(grade, `Lấy 1/${d} của ${a} là:`, k, [k + 1, k - 1, a - k].filter((v) => v >= 1 && v !== k), 'Phân số', diff(tier), `1/${d} của ${a} là: ${a} : ${d} = ${k}.`, oral);
      },
      famNext(3, 100, 9998),
      famMaxMin(3, 100, 9999),
      famPlaceValue(3, [0, 0, 0, 0], ['nghìn', 'trăm', 'chục', 'đơn vị']),
    ],
    oralCalc: [famAdd(3, 1000), famSub(3, 1000), famMul(3, 12, 99, 2, 9), famDiv(3, 2, 9, 12, 99), famNext(3, 100, 999)],
    word: wordFamily([
      (rng) => { const a = rint(rng, 200, 900), b = rint(rng, 50, 190); return { content: `Cửa hàng có ${a} kg gạo, bán đi ${b} kg. Hỏi cửa hàng còn bao nhiêu kg gạo?`, correct: a - b, explanation: `Số kg gạo cửa hàng còn là: ${a} − ${b} = ${a - b} (kg).` }; },
      (rng) => { const a = rint(rng, 12, 25), b = rint(rng, 2, 4); return { content: `Mỗi tuýp màu có ${a} bút chì. Hỏi ${b} tuýp như vậy có bao nhiêu bút chì?`, correct: a * b, explanation: `Số bút chì tất cả là: ${a} × ${b} = ${a * b} (bút chì).` }; },
      (rng) => { const a = rint(rng, 100, 300), b = rint(rng, 30, 90); return { content: `Lớp 3A quyên góp được ${a} quyển vở, lớp 3B quyên góp được nhiều hơn lớp 3A là ${b} quyển. Hỏi lớp 3B quyên góp bao nhiêu quyển vở?`, correct: a + b, explanation: `Lớp 3B quyên góp được số quyển vở là: ${a} + ${b} = ${a + b} (quyển).` }; },
      (rng) => { const a = rint(rng, 10, 30), b = rint(rng, 5, 15); return { content: `Một khu vườn hình chữ nhật có chiều dài ${a} m, chiều rộng ${b} m. Hỏi chu vi khu vườn là bao nhiêu mét?`, correct: 2 * (a + b), explanation: `Chu vi khu vườn là: (${a} + ${b}) × 2 = ${2 * (a + b)} (m).` }; },
      (rng) => { const b = rint(rng, 2, 4), q = rint(rng, 11, 25); const a = b * q; return { content: `Có ${a} cái kẹo chia đều cho ${b} bạn. Hỏi mỗi bạn nhận được bao nhiêu cái kẹo?`, correct: q, explanation: `Mỗi bạn nhận được số cái kẹo là: ${a} : ${b} = ${q} (cái).` }; },
    ]),
    pool: poolFamily([
      (rng, tier, oral, grade) => numQ(grade, '1 km = ? m', 1000, [100, 10, 10000], 'Đo độ dài', 'recognition', '1 km = 1000 m.', oral),
      (rng, tier, oral, grade) => numQ(grade, '1 kg = ? g', 1000, [100, 10, 10000], 'Đo khối lượng', 'recognition', '1 kg = 1000 g.', oral),
      (rng, tier, oral, grade) => { const a = rint(rng, 3, 9); return numQ(grade, `Hình vuông có cạnh ${a} cm. Chu vi hình vuông đó là:`, 4 * a, [3 * a, 2 * a, a + 4], 'Hình học', 'recognition', `Chu vi hình vuông = cạnh × 4 = ${a} × 4 = ${4 * a} (cm).`, oral); },
      (rng, tier, oral, grade) => { const a = rint(rng, 5, 15), b = rint(rng, 2, a - 1); return numQ(grade, `Hình chữ nhật có chiều dài ${a} cm, chiều rộng ${b} cm. Chu vi hình chữ nhật đó là:`, 2 * (a + b), [a + b, a * b, 2 * a + b], 'Hình học', 'recognition', `Chu vi hình chữ nhật = (${a} + ${b}) × 2 = ${2 * (a + b)} (cm).`, oral); },
      (rng, tier, oral, grade) => mc(grade, 'Số bé nhất có bốn chữ số là:', 1000, [999, 9999, 100], 'Số tự nhiên', 'recognition', 'Số có bốn chữ số từ 1000 đến 9999, số bé nhất là 1000.'),
      (rng, tier, oral, grade) => numQ(grade, '1 m = ? cm', 100, [10, 1000, 50], 'Đo độ dài', 'recognition', '1 m = 100 cm.', oral),
    ]),
    tf: tfMake('Phép nhân', (rng, tier, grade) => {
      const a = rint(rng, 12, 40), b = rint(rng, 2, 9);
      const c = a * b;
      const right = rng() < 0.5;
      const stated = right ? c : c + pick(rng, [1, 2, 3]);
      return { content: `Phép tính sau đúng hay sai: ${a} × ${b} = ${stated}`, correct: right, explanation: `Vì ${a} × ${b} = ${c} nên nhận định trên là ${right ? 'đúng' : 'sai'}.` };
    }),
  },
  4: {
    calc: [
      (rng, tier, oral, grade) => (tier >= 2 ? famAdd(4, 100000) : famAdd(4, 10000))(rng, tier, oral),
      (rng, tier, oral, grade) => (tier >= 2 ? famSub(4, 100000) : famSub(4, 10000))(rng, tier, oral),
      (rng, tier, oral, grade) => (tier >= 2 ? famMul(4, 11, 99, 11, 99) : famMul(4, 105, 999, 2, 9))(rng, tier, oral),
      (rng, tier, oral, grade) => (tier >= 2 ? famDiv(4, 11, 99, 11, 99) : famDiv(4, 2, 9, 101, 999))(rng, tier, oral),
      (rng, tier, oral, grade) => {
        const kind = pick(rng, ['mul25', 'mul99', 'add99']);
        if (kind === 'mul25') {
          const b = rint(rng, 11, 89);
          return numQ(grade, `Tính nhanh: 25 × ${b} × 4 = ?`, 100 * b, null, 'Tính nhanh', diff(tier), `25 × 4 = 100 nên 25 × ${b} × 4 = ${b} × 100 = ${100 * b}.`, oral);
        }
        if (kind === 'mul99') {
          const a = rint(rng, 12, 89);
          return numQ(grade, `Tính nhanh: ${a} × 99 + ${a} = ?`, 100 * a, null, 'Tính nhanh', diff(tier), `${a} × 99 + ${a} = ${a} × (99 + 1) = ${a} × 100 = ${100 * a}.`, oral);
        }
        const a = rint(rng, 101, 899);
        return numQ(grade, `Tính nhanh: ${a} + 99 = ?`, a + 99, null, 'Tính nhanh', diff(tier), `${a} + 99 = ${a} + 100 − 1 = ${a + 99}.`, oral);
      },
      famPlaceValue(4, [0, 0, 0, 0, 0], ['chục nghìn', 'nghìn', 'trăm', 'chục', 'đơn vị']),
      famNext(4, 1000, 99998),
      famMaxMin(4, 1000, 99999),
    ],
    oralCalc: [famAdd(4, 10000), famSub(4, 10000), famMul(4, 12, 99, 2, 9), famDiv(4, 2, 9, 12, 99), famNext(4, 1000, 9999)],
    word: wordFamily([
      (rng) => { const a = rint(rng, 300, 900), b = rint(rng, 100, 290); return { content: `Cửa hàng có ${a} kg gạo, bán đi ${b} kg. Hỏi cửa hàng còn bao nhiêu kg gạo?`, correct: a - b, explanation: `Số kg gạo cửa hàng còn là: ${a} − ${b} = ${a - b} (kg).` }; },
      (rng) => { const a = rint(rng, 5, 15), b = rint(rng, 10, 30); return { content: `Mỗi bao gạo nặng ${a} kg. Hỏi ${b} bao gạo như vậy nặng bao nhiêu ki-lô-gam?`, correct: a * b, explanation: `Số ki-lô-gam gạo tất cả là: ${a} × ${b} = ${a * b} (kg).` }; },
      (rng) => { const a = rint(rng, 20, 60), b = rint(rng, 10, 30); return { content: `Một mảnh đất hình chữ nhật có chiều dài ${a} m, chiều rộng ${b} m. Hỏi diện tích mảnh đất là bao nhiêu mét vuông?`, correct: a * b, explanation: `Diện tích mảnh đất là: ${a} × ${b} = ${a * b} (m²).` }; },
      (rng) => { const a = rint(rng, 8, 12), b = rint(rng, 25, 35); return { content: `Năm nay An ${a} tuổi, tuổi bố nhiều hơn An là ${b} tuổi. Hỏi năm nay bố bao nhiêu tuổi?`, correct: a + b, explanation: `Tuổi bố năm nay là: ${a} + ${b} = ${a + b} (tuổi).` }; },
    ]),
    pool: poolFamily([
      (rng, tier, oral, grade) => mc(grade, 'Góc vuông có số đo là:', 90, [45, 60, 180], 'Góc', 'recognition', 'Góc vuông có số đo bằng 90°.'),
      (rng, tier, oral, grade) => mc(grade, 'Góc nhọn có số đo như thế nào?', 'nhỏ hơn 90°', ['bằng 90°', 'lớn hơn 90° và nhỏ hơn 180°', 'bằng 180°'], 'Góc', 'recognition', 'Góc nhọn có số đo nhỏ hơn 90°.'),
      (rng, tier, oral, grade) => mc(grade, 'Tổng ba góc trong một tam giác bằng:', 180, [90, 360, 120], 'Hình học', 'recognition', 'Tổng ba góc trong một tam giác luôn bằng 180°.'),
      (rng, tier, oral, grade) => { const a = rint(rng, 6, 15), b = rint(rng, 3, 9); return numQ(grade, `Hình chữ nhật có chiều dài ${a} cm, chiều rộng ${b} cm. Diện tích hình chữ nhật đó là:`, a * b, [2 * (a + b), a + b, a * b + a], 'Hình học', 'recognition', `Diện tích hình chữ nhật = dài × rộng = ${a} × ${b} = ${a * b} (cm²).`, oral); },
      (rng, tier, oral, grade) => { const a = rint(rng, 4, 12); return numQ(grade, `Hình vuông có cạnh ${a} cm. Diện tích hình vuông đó là:`, a * a, [4 * a, 2 * a, a * a + a], 'Hình học', 'recognition', `Diện tích hình vuông = cạnh × cạnh = ${a} × ${a} = ${a * a} (cm²).`, oral); },
      (rng, tier, oral, grade) => mc(grade, 'Số lớn nhất có năm chữ số là:', 99999, [9999, 100000, 999999], 'Số tự nhiên', 'recognition', 'Số có năm chữ số từ 10000 đến 99999, số lớn nhất là 99999.'),
    ]),
    tf: tfMake('Phép nhân', (rng, tier, grade) => {
      const a = rint(rng, 12, 48), b = rint(rng, 2, 9);
      const c = a * b;
      const right = rng() < 0.5;
      const stated = right ? c : c + pick(rng, [1, 2, 3]);
      return { content: `Phép tính sau đúng hay sai: ${a} × ${b} = ${stated}`, correct: right, explanation: `Vì ${a} × ${b} = ${c} nên nhận định trên là ${right ? 'đúng' : 'sai'}.` };
    }),
  },
  5: {
    calc: [
      (rng, tier, oral, grade) => {
        const a1 = rint(rng, 10, 50), a2 = rint(rng, 1, 9);
        const b1 = rint(rng, 10, 98 - a1), b2 = rint(rng, 1, 9);
        const a = Math.round((a1 + a2 / 10) * 10) / 10;
        const b = Math.round((b1 + b2 / 10) * 10) / 10;
        const s = Math.round((a + b) * 10) / 10;
        return numQ(grade, `Tính: ${fmt(a)} + ${fmt(b)} = ?`, s, [Math.round((s + 1) * 10) / 10, Math.round((s - 1) * 10) / 10, Math.round((s + 0.5) * 10) / 10], 'Số thập phân', diff(tier), `Đặt tính rồi tính: ${fmt(a)} + ${fmt(b)} = ${fmt(s)}.`, oral);
      },
      (rng, tier, oral, grade) => {
        const a1 = rint(rng, 30, 90), a2 = rint(rng, 1, 9);
        const b1 = rint(rng, 10, a1 - 2), b2 = rint(rng, 0, 9);
        const a = Math.round((a1 + a2 / 10) * 10) / 10;
        const b = Math.round((b1 + b2 / 10) * 10) / 10;
        const s = Math.round((a - b) * 10) / 10;
        return numQ(grade, `Tính: ${fmt(a)} − ${fmt(b)} = ?`, s, [Math.round((s + 1) * 10) / 10, Math.round((s - 1) * 10) / 10, Math.round((s + 0.5) * 10) / 10], 'Số thập phân', diff(tier), `Đặt tính rồi tính: ${fmt(a)} − ${fmt(b)} = ${fmt(s)}.`, oral);
      },
      (rng, tier, oral, grade) => {
        const a1 = rint(rng, 2, 20), a2 = rint(rng, 1, 9);
        const a = Math.round((a1 + a2 / 10) * 10) / 10;
        const b = rint(rng, 2, 9);
        const s = Math.round(a * b * 10) / 10;
        return numQ(grade, `Tính: ${fmt(a)} × ${b} = ?`, s, [Math.round((s + 1) * 10) / 10, Math.round((s - 1) * 10) / 10, Math.round(a * (b + 1) * 10) / 10], 'Số thập phân', diff(tier), `Ta có: ${fmt(a)} × ${b} = ${fmt(s)}.`, oral);
      },
      (rng, tier, oral, grade) => {
        const d = pick(rng, [5, 7, 11, 13]);
        let a, b;
        do { a = rint(rng, 1, d - 2); b = rint(rng, 1, d - 1 - a); } while (a === b);
        const num = a + b;
        return numQ(grade, `Tính: ${a}/${d} + ${b}/${d} = ?`, `${num}/${d}`, [`${num + 1}/${d}`, `${a}/${d}`, `${b}/${d}`], 'Phân số', diff(tier), `Hai phân số cùng mẫu số ${d}: ${a}/${d} + ${b}/${d} = ${num}/${d}.`, oral);
      },
      (rng, tier, oral, grade) => {
        const d = pick(rng, [5, 7, 11, 13]);
        let a, b;
        do { a = rint(rng, 2, d - 1); b = rint(rng, 1, a - 1); } while (a - b === b);
        const num = a - b;
        return numQ(grade, `Tính: ${a}/${d} − ${b}/${d} = ?`, `${num}/${d}`, [`${a + b}/${d}`, `${a}/${d}`, `${b}/${d}`], 'Phân số', diff(tier), `Hai phân số cùng mẫu số ${d}: ${a}/${d} − ${b}/${d} = ${num}/${d}.`, oral);
      },
      (rng, tier, oral, grade) => {
        const p = pick(rng, [10, 20, 25, 50]);
        const q = rint(rng, 2, 9);
        const a = (q * 100) / p;
        return numQ(grade, `${p}% của ${a} là:`, q, [q + 1, q - 1, q + 2].filter((v) => v >= 1), 'Phần trăm', diff(tier), `${p}% của ${a} là: ${a} : 100 × ${p} = ${q}.`, oral);
      },
      (rng, tier, oral, grade) => {
        const m = rint(rng, 6, 20);
        const [a, b, c] = shuffled(rng, pick(rng, [[-1, 0, 1], [-3, 1, 2], [3, -1, -2], [-2, 3, -1], [1, 2, -3], [2, -3, 1]])).map((d) => m + d);
        return numQ(grade, `Trung bình cộng của ${a}, ${b}, ${c} là:`, m, [a + b + c, m + 1, m - 1], 'Trung bình cộng', diff(tier), `Tổng ba số là: ${a} + ${b} + ${c} = ${a + b + c}; chia cho 3 được ${m}.`, oral);
      },
      (rng, tier, oral, grade) => {
        const r = pick(rng, [5, 10, 15, 20]);
        const s = Math.round(3.14 * r * r * 100) / 100;
        const c = Math.round(2 * 3.14 * r * 100) / 100;
        return numQ(grade, `Hình tròn có bán kính ${r} cm. Diện tích hình tròn đó là? (Biết: diện tích hình tròn = bán kính × bán kính × 3,14)`, s, [c, r * r], 'Hình học', diff(tier), `Diện tích hình tròn là: ${r} × ${r} × 3,14 = ${fmt(s)} (cm²).`, oral);
      },
      (rng, tier, oral, grade) => {
        const a = rint(rng, 2, 9), b = rint(rng, 2, 9), c = rint(rng, 2, 9);
        return numQ(grade, `Hình hộp chữ nhật có chiều dài ${a} dm, chiều rộng ${b} dm, chiều cao ${c} dm. Thể tích hình hộp chữ nhật đó là:`, a * b * c, [a * b, a + b + c, 2 * (a + b + c)], 'Hình học', diff(tier), `Thể tích = ${a} × ${b} × ${c} = ${a * b * c} (dm³).`, oral);
      },
      (rng, tier, oral, grade) => {
        const a = rint(rng, 9, 24);
        let b = rint(rng, 3, Math.min(8, a - 2));
        if (a % 2 !== b % 2) b = b + 1 <= a - 2 ? b + 1 : b - 1;
        const h = rint(rng, 3, 10);
        const s = ((a + b) * h) / 2;
        return numQ(grade, `Hình thang có đáy lớn ${a} cm, đáy nhỏ ${b} cm, chiều cao ${h} cm. Diện tích hình thang đó là:`, s, [(a + b) * h, a + b, (a - b) * h], 'Hình học', diff(tier), `Diện tích hình thang = (${a} + ${b}) × ${h} : 2 = ${s} (cm²).`, oral);
      },
    ],
    oralCalc: [(rng, tier, oral, grade) => GRADE_BANK[5].calc[0](rng, tier, oral, grade), (rng, tier, oral, grade) => GRADE_BANK[5].calc[1](rng, tier, oral, grade), famMul(5, 11, 40, 2, 9), famDiv(5, 2, 9, 11, 40), famNext(5, 100, 9999)],
    word: wordFamily([
      (rng) => { const a1 = rint(rng, 3, 8), a2 = rint(rng, 1, 9), b1 = rint(rng, 1, a1 - 1), b2 = rint(rng, 0, 9); const a = Math.round((a1 + a2 / 10) * 10) / 10, b = Math.round((b1 + b2 / 10) * 10) / 10, s = Math.round((a - b) * 10) / 10; return { content: `Một cuộn dây dài ${fmt(a)} m, dùng hết ${fmt(b)} m. Hỏi còn lại bao nhiêu mét dây?`, correct: s, explanation: `Số mét dây còn lại là: ${fmt(a)} − ${fmt(b)} = ${fmt(s)} (m).` }; },
      (rng) => { const a1 = rint(rng, 1, 3), a2 = rint(rng, 1, 9), b = rint(rng, 2, 4); const a = Math.round((a1 + a2 / 10) * 10) / 10, s = Math.round(a * b * 10) / 10; return { content: `May một chiếc áo hết ${fmt(a)} m vải. Hỏi may ${b} chiếc áo như vậy hết bao nhiêu mét vải?`, correct: s, explanation: `Số mét vải cần là: ${fmt(a)} × ${b} = ${fmt(s)} (m).` }; },
      (rng) => { const m = rint(rng, 6, 9); const [a, b, c] = shuffled(rng, [-1, 0, 1]).map((d) => m + d); return { content: `Lan thi 3 bài kiểm tra, lần lượt được ${a} điểm, ${b} điểm và ${c} điểm. Hỏi số điểm trung bình mỗi bài của Lan là bao nhiêu?`, correct: m, explanation: `Tổng ba bài là: ${a} + ${b} + ${c} = ${a + b + c}; điểm trung bình là: ${a + b + c} : 3 = ${m}.` }; },
      (rng) => { const a = rint(rng, 400, 900), b = rint(rng, 150, 380); return { content: `Toàn trường có ${a} học sinh, trong đó có ${b} học sinh nam. Hỏi toàn trường có bao nhiêu học sinh nữ?`, correct: a - b, explanation: `Số học sinh nữ là: ${a} − ${b} = ${a - b} (học sinh).` }; },
      (rng) => { const p = pick(rng, [10, 20, 25, 50]); const q = rint(rng, 4, 8); const a = (q * 100) / p; return { content: `Lớp 5A có ${a} học sinh, số bạn đạt loại giỏi chiếm ${p}% số học sinh của lớp. Hỏi lớp có bao nhiêu bạn đạt loại giỏi?`, correct: q, explanation: `Số bạn đạt loại giỏi là: ${a} : 100 × ${p} = ${q} (bạn).` }; },
    ]),
    pool: poolFamily([
      (rng, tier, oral, grade) => numQ(grade, '1 m³ bằng bao nhiêu dm³?', 1000, [100, 10, 10000], 'Thể tích', 'recognition', '1 m³ = 1000 dm³.', oral),
      (rng, tier, oral, grade) => numQ(grade, '1 dm³ bằng bao nhiêu cm³?', 1000, [100, 10000, 10], 'Thể tích', 'recognition', '1 dm³ = 1000 cm³.', oral),
      (rng, tier, oral, grade) => mc(grade, 'Số "mười lăm phẩy hai" viết là:', 15.2, [152, 1.52, 51.2], 'Số thập phân', 'recognition', 'Mười lăm phẩy hai viết là 15,2.'),
      (rng, tier, oral, grade) => mc(grade, 'Số "ba mươi hai phẩy bảy" viết là:', 32.7, [327, 3.27, 23.7], 'Số thập phân', 'recognition', 'Ba mươi hai phẩy bảy viết là 32,7.'),
      (rng, tier, oral, grade) => mc(grade, 'Số "năm phẩy chín" viết là:', 5.9, [59, 0.59, 9.5], 'Số thập phân', 'recognition', 'Năm phẩy chín viết là 5,9.'),
      (rng, tier, oral, grade) => mc(grade, 'Trong một hình tròn, đường kính gấp bán kính mấy lần?', 2, [1, 3, 4], 'Hình học', 'recognition', 'Đường kính hình tròn gấp bán kính 2 lần.'),
      (rng, tier, oral, grade) => numQ(grade, 'Phân số 3/4 viết ra số thập phân là:', 0.75, [0.25, 0.34, 0.43], 'Phân số', 'recognition', '3/4 = 3 : 4 = 0,75.', oral),
    ]),
    tf: tfMake('Số thập phân', (rng, tier, grade) => {
      const a1 = rint(rng, 10, 40), a2 = rint(rng, 1, 9);
      const b1 = rint(rng, 10, 40), b2 = rint(rng, 1, 9);
      const a = Math.round((a1 + a2 / 10) * 10) / 10;
      const b = Math.round((b1 + b2 / 10) * 10) / 10;
      const s = Math.round((a + b) * 10) / 10;
      const right = rng() < 0.5;
      const stated = right ? s : Math.round((s + 0.5) * 10) / 10;
      return { content: `Phép tính sau đúng hay sai: ${fmt(a)} + ${fmt(b)} = ${fmt(stated)}`, correct: right, explanation: `Ta có: ${fmt(a)} + ${fmt(b)} = ${fmt(s)}, nên nhận định trên là ${right ? 'đúng' : 'sai'}.` };
    }),
  },
};

// ---- Lắp câu hỏi cho một đề: kịch bản COMPOSITION + ngân hàng theo khối, tất định theo (khối, dạng, mã) ----
function buildQuestions(grade, typeCode, variant) {
  const cfg = GRADE_BANK[grade];
  const rng = makeRng('primary-math-2026', grade, typeCode, variant);
  const tier = TIER_OF_TYPE[typeCode];
  const comp = COMPOSITION[typeCode];
  const mcQ = shuffled(rng, cfg.calc);
  const oralQ = shuffled(rng, cfg.oralCalc || cfg.calc);
  const wordQ = shuffled(rng, cfg.word.list);
  const poolQ = shuffled(rng, cfg.pool.list);
  let mi = 0, oi = 0, wi = 0, pi = 0;
  return comp.map((slot) => {
    if (slot === 'mc') return mcQ[mi++ % mcQ.length](rng, tier, false, grade);
    if (slot === 'sa') return oralQ[oi++ % oralQ.length](rng, tier, true, grade);
    if (slot === 'word') {
      const t = wordQ[wi++ % wordQ.length](rng, tier);
      return numQ(grade, t.content, t.correct, null, 'Bài toán có lời văn', 'application_low', t.explanation, false);
    }
    if (slot === 'pool') return poolQ[pi++ % poolQ.length](rng, tier, false, grade);
    if (slot === 'tf') {
      const t = cfg.tf.make(rng, tier, grade);
      return tf(grade, t.content, t.correct, cfg.tf.topic, 'recognition', t.explanation);
    }
    throw new Error(`Kịch bản không hợp lệ: ${slot}`);
  });
}

async function seed() {
  const expected = GRADES.length * TYPE_PLAN.reduce((sum, t) => sum + t.count, 0);
  const result = await tx(async (db) => {
    const existing = await db.query(`SELECT count(*)::int AS n FROM exams WHERE description LIKE $1`, [`%${MARKER}%`]);
    if (existing.rows[0].n === expected) return { skipped: true, exams: expected };
    if (existing.rows[0].n > 0) throw new Error(`Có ${existing.rows[0].n}/${expected} đề seed dở dang; cần kiểm tra thủ công trước khi chạy lại.`);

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

    for (const grade of GRADES) {
      for (const type of TYPE_PLAN) {
        for (let variant = 1; variant <= type.count; variant += 1) {
          const description = `${MARKER}\nĐề luyện tập nguyên bản do Lớp Học Trực Tuyến biên soạn theo cấu trúc chương trình Toán ${grade} (Chương trình GDPT 2018); không sao chép nguyên văn đề nguồn. Nguồn công khai dùng để tham khảo phạm vi và cấu trúc: ${SOURCES[grade]}`;
          const exam = await db.query(
            `INSERT INTO exams(workspace_id,title,subject,subject_id,grade_level,kind,description,duration_minutes,shuffle_questions,status,published_at,assessment_type,content_origin,created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,'published',now(),$9,'WEB',$10) RETURNING id`,
            [workspaceId, `Đề Toán ${grade} - ${type.label} - Mã ${String(variant).padStart(2, '0')}`, subject.rows[0].name, subjectId, String(grade), type.kind, description, type.duration, type.code, userId],
          );
          const questions = buildQuestions(grade, type.code, variant);
          if (questions.length !== type.questions) throw new Error(`Số câu không khớp: Toán ${grade} - ${type.code} - mã ${variant}`);
          for (let index = 0; index < questions.length; index += 1) {
            const created = await createQuestion(db, workspaceId, userId, { ...questions[index], points: type.points, subjectId }, null, 'WEB');
            await db.query(`INSERT INTO exam_questions(exam_id,question_version_id,position,points) VALUES ($1,$2,$3,$4)`, [exam.rows[0].id, created.version.id, index + 1, type.points]);
            questionCount += 1;
          }
          examCount += 1;
        }
      }
    }
    return { skipped: false, exams: examCount, questions: questionCount, workspaceId };
  });
  console.log(result.skipped ? `Đã có đủ ${result.exams} đề, không tạo lại.` : `Đã tạo ${result.exams} đề và ${result.questions} câu hỏi trong workspace ${result.workspaceId}.`);
}

// ---- Chế độ kiểm tra: sinh toàn bộ đề trong bộ nhớ, không đụng DB ----
function validateAll() {
  const difficulties = new Set(['recognition', 'comprehension', 'application_low', 'application_high']);
  const types = new Set(['single_choice', 'multiple_choice', 'true_false', 'short_answer', 'essay']);
  let exams = 0;
  let questions = 0;
  const perGrade = {};
  for (const grade of GRADES) {
    perGrade[grade] = 0;
    for (const type of TYPE_PLAN) {
      for (let variant = 1; variant <= type.count; variant += 1) {
        const qs = buildQuestions(grade, type.code, variant);
        const label = `Toán ${grade} - ${type.code} - mã ${variant}`;
        if (qs.length !== type.questions) throw new Error(`${label}: ${qs.length}/${type.questions} câu`);
        const total = Math.round(qs.length * type.points * 100) / 100;
        if (total !== 10) throw new Error(`${label}: tổng điểm ${total} ≠ 10`);
        const seen = new Set();
        for (const q of qs) {
          if (!types.has(q.type)) throw new Error(`${label}: loại câu hỏi lạ ${q.type}`);
          if (!q.content || q.content.length > 10000) throw new Error(`${label}: nội dung câu hỏi không hợp lệ`);
          if (seen.has(q.content)) throw new Error(`${label}: câu trùng trong đề: ${q.content}`);
          seen.add(q.content);
          if (!difficulties.has(q.difficulty)) throw new Error(`${label}: difficulty lạ ${q.difficulty}`);
          if (!q.topic || !q.explanation) throw new Error(`${label}: thiếu topic/explanation: ${q.content}`);
          if (q.type === 'single_choice') {
            if (q.options.length !== 4) throw new Error(`${label}: thiếu phương án: ${q.content}`);
            if (new Set(q.options.map((o) => o.text)).size !== 4) throw new Error(`${label}: phương án trùng: ${q.content}`);
            if (!q.options.some((o) => o.id === q.correctAnswer)) throw new Error(`${label}: đáp án không nằm trong phương án: ${q.content}`);
          }
          if (q.type === 'true_false' && typeof q.correctAnswer !== 'boolean') throw new Error(`${label}: đáp án đúng/sai không hợp lệ: ${q.content}`);
          if (q.type === 'short_answer' && (!Array.isArray(q.correctAnswer) || !q.correctAnswer.length)) throw new Error(`${label}: thiếu đáp án: ${q.content}`);
          questions += 1;
        }
        exams += 1;
        perGrade[grade] += 1;
      }
    }
  }
  console.log(`✔ Hợp lệ: ${exams} đề / ${questions} câu hỏi. Theo khối: ${GRADES.map((g) => `lớp ${g}: ${perGrade[g]} đề`).join(', ')}.`);
}

export { buildQuestions };

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectRun && process.argv.includes('--validate')) {
  validateAll();
  pool.end();
} else if (isDirectRun) {
  seed().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
} else {
  pool.end();
}
