// Dựng nội dung "tờ đề" (đề + hướng dẫn chấm và đáp án) theo mẫu
// templates/Đề ôn tập cuối học kì I - Quyên.docx. Mô hình này dùng chung cho xuất DOCX và PDF.
import { query } from '../db/pool.js';
import { loadExamQuestions } from './grading.js';
import { scaleSteps } from './ai.js';
import { splitMath } from './mathtex.js';

const OBJECTIVE = ['single_choice', 'multiple_choice', 'true_false', 'short_answer'];

/** Điểm kiểu Việt Nam: 3 → "3,0"; 1.25 → "1,25"; 0.5 → "0,5". */
export function fmtPoints(n) {
  const v = Math.round(Number(n || 0) * 100) / 100;
  const s = Number.isInteger(v) ? v.toFixed(1) : String(v);
  return s.replace('.', ',');
}

const upper = (s) => String(s || '').toLocaleUpperCase('vi-VN');

const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻', '+': '⁺', n: 'ⁿ' };
const toSup = (s) => ([...s].every((c) => SUP[c]) ? [...s].map((c) => SUP[c]).join('') : null);
/** Viết toán dạng in ấn: x^2 → x², x^{10} → x¹⁰ (giữ nguyên nếu không có chữ số mũ tương ứng). */
export function mathText(s) {
  // Chỉ đổi phần chữ thường; công thức LaTeX ($...$) giữ nguyên để dựng đúng ở PDF/DOCX
  return splitMath(s).map((p) => (p.type === 'math' ? (p.display ? `$$${p.value}$$` : `$${p.value}$`) : p.value
    .replace(/\^\{([^{}]{1,6})\}/g, (m, e) => toSup(e.replace(/\s+/g, '')) ?? m)
    .replace(/\^(-?\d{1,3}|n)/g, (m, e) => toSup(e) ?? m))).join('');
}

/** Bỏ số thứ tự có sẵn ở đầu nội dung ("Câu 5.", "Bài 2:", "Question 3)") vì tờ đề tự đánh số lại. */
const stripNumber = (s) => String(s || '').replace(/^\s*(câu|bài|question)\s*\d+\s*[.:)]?\s*/i, '');

const lines = (s) => mathText(stripNumber(s)).replace(/\r\n?/g, '\n').split('\n');

function gradeNumber(gradeLevel) {
  const m = String(gradeLevel || '').match(/\d+/);
  return m ? m[0] : String(gradeLevel || '').trim();
}

function schoolYearLabel(year) {
  if (year?.start_date && year?.end_date) {
    return `${new Date(year.start_date).getFullYear()} – ${new Date(year.end_date).getFullYear()}`;
  }
  const now = new Date();
  const start = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1; // năm học bắt đầu tháng 8
  return `${start} – ${start + 1}`;
}

/** Tên trường của lớp đang được giao đề (lớp giao gần nhất có trường). */
async function examContext(examId) {
  const { rows } = await query(
    `SELECT s.name AS school_name, y.start_date, y.end_date
       FROM assignments a
       JOIN classes c ON c.id = a.class_id
       LEFT JOIN schools s ON s.id = c.school_id
       LEFT JOIN academic_years y ON y.id = c.academic_year_id
      WHERE a.exam_id = $1
      ORDER BY (s.name IS NOT NULL) DESC, a.created_at DESC
      LIMIT 1`,
    [examId],
  );
  return rows[0] || null;
}

function schoolLine(name) {
  const bare = String(name || '').trim().replace(/^trường\s+/i, '');
  return bare ? `TRƯỜNG ${upper(bare)}` : 'TRƯỜNG';
}

function correctText(q) {
  const c = q.correct_answer;
  if (c === null || c === undefined || c === '') return null;
  if (q.type === 'true_false') return c === true || String(c).toLowerCase() === 'true' ? 'Đúng' : 'Sai';
  if (Array.isArray(c)) return c.length ? mathText(c.map(String).join(q.type === 'short_answer' ? ' hoặc ' : ', ')) : null;
  return mathText(String(c));
}

// ---------- Đáp án: lấy từ dữ liệu đã lưu (question_answer_keys) — AI sinh sẵn lúc tạo câu hỏi / đề ----------
// Câu tự luận: lời giải từng bước theo phiên bản câu hỏi; câu khách quan: đáp án đúng của câu hỏi.

const needsAi = (q) => q.type === 'essay' || correctText(q) === null;

/** Hướng dẫn chấm không dùng AI: lấy hướng dẫn chấm / lời giải giáo viên đã nhập. */
const manualSteps = (q) => [{ content: String(q.rubric || q.explanation || '').trim(), points: Number(q.points) }];

/**
 * Đáp án cho tờ đề — CHỈ dùng dữ liệu có sẵn, không gọi AI khi xuất file:
 *  - câu khách quan: đáp án đúng của câu hỏi (AI đã tính khi sinh đề) hoặc đáp án đã lưu;
 *  - câu tự luận: lời giải từng bước đã lưu (AI sinh lúc tạo câu/đề), chia lại điểm nếu điểm câu trong đề khác;
 *    chưa có thì dùng hướng dẫn chấm / lời giải giáo viên đã nhập.
 */
async function answerKey({ questions }) {
  const answers = {};
  const essays = {};
  const pending = questions.filter(needsAi);
  if (!pending.length) return { answers, essays };
  const ids = [...new Set(pending.map((q) => q.question_version_id))];
  const { rows } = await query(`SELECT * FROM question_answer_keys WHERE question_version_id = ANY($1::uuid[]) ORDER BY created_at DESC`, [ids]);
  for (const q of pending) {
    const mine = rows.filter((r) => r.question_version_id === q.question_version_id);
    if (q.type === 'essay') {
      const exact = mine.find((r) => r.points != null && Number(r.points) === Number(q.points) && Array.isArray(r.steps) && r.steps.length);
      const any = exact || mine.find((r) => Array.isArray(r.steps) && r.steps.length);
      essays[q.id] = any ? (exact ? any.steps : scaleSteps(any.steps, Number(q.points))) : manualSteps(q);
    } else {
      const hit = mine.find((r) => r.answer);
      if (hit) answers[q.id] = hit.answer;
    }
  }
  return { answers, essays };
}

/** AI đôi khi ghi điểm ở cuối bước ("… 0,5 điểm", "(0,25đ)") — đã có cột Điểm nên bỏ đi. */
const stripStepPoints = (s) => String(s || '').replace(/\s*[-–:(\[]?\s*\d+(?:[.,]\d+)?\s*(?:điểm|đ)\s*[)\]]?\s*\.?$/i, '').trim();

// ---------- Mô hình tờ đề ----------

const SECTION_DEFS = [
  { key: 'choice', types: ['single_choice', 'multiple_choice'], title: 'Trắc nghiệm nhiều lựa chọn', answerTitle: 'Trắc nghiệm nhiều lựa chọn', rowLabel: 'Câu' },
  { key: 'tf', types: ['true_false'], title: 'Câu hỏi trắc nghiệm Đúng – Sai', answerTitle: 'Trắc nghiệm Đúng – Sai', rowLabel: 'Câu' },
  { key: 'short', types: ['short_answer'], title: 'Câu hỏi trắc nghiệm trả lời ngắn', answerTitle: 'Trắc nghiệm trả lời ngắn', rowLabel: 'Câu' },
];

function sum(list) {
  return list.reduce((s, q) => s + Number(q.points || 0), 0);
}

function eachPoint(list) {
  const pts = [...new Set(list.map((q) => Number(q.points)))];
  return pts.length === 1 ? ` – mỗi câu đúng được ${fmtPoints(pts[0])} điểm` : '';
}

/**
 * Dựng toàn bộ nội dung tờ đề.
 * @returns {Promise<object>} { header, parts, answers, fileBase }
 */
export async function buildExamPaper({ exam }) {
  const questions = await loadExamQuestions({ query }, exam.id);
  const ctx = await examContext(exam.id);
  const key = await answerKey({ questions });

  const grade = gradeNumber(exam.grade_level);
  const subject = String(exam.subject || '').trim();
  const titleUpper = upper(exam.title || 'Đề kiểm tra');
  const header = {
    authority: 'UBND PHƯỜNG',
    school: schoolLine(ctx?.school_name),
    title: `${titleUpper} - NĂM HỌC ${schoolYearLabel(ctx)}`,
    subject: subject || grade ? `MÔN: ${[upper(subject), grade].filter(Boolean).join(' ')}` : '',
    duration: exam.duration_minutes ? `Thời gian làm bài: ${exam.duration_minutes} phút ` : '',
    durationNote: exam.duration_minutes ? '(không kể thời gian giao đề)' : '',
    showScoreCommentBox: !!exam.show_score_comment_box,
  };

  // Phần I — trắc nghiệm, đánh số "Câu" liên tục; Phần II — tự luận, đánh số "Bài".
  const objective = questions.filter((q) => OBJECTIVE.includes(q.type));
  const essays = questions.filter((q) => q.type === 'essay');
  const parts = [];
  const answerSections = [];
  let no = 0;
  if (objective.length) {
    const sections = [];
    for (const def of SECTION_DEFS) {
      const list = objective.filter((q) => def.types.includes(q.type));
      if (!list.length) continue;
      const idx = sections.length + 1;
      const multi = list.some((q) => q.type === 'multiple_choice');
      const items = list.map((q) => {
        no += 1;
        return {
          label: `Câu ${no}.`,
          answerLabel: `Câu ${no}`,
          type: q.type,
          lines: lines(q.content),
          note: q.type === 'multiple_choice' ? '(Có thể chọn nhiều phương án)' : '',
          options: def.key === 'choice' ? (Array.isArray(q.options) ? q.options : []).map((o) => ({ id: String(o.id), text: mathText(o.text) })) : [],
          illustration: q.illustration || null,
          answer: correctText(q) ?? mathText(key.answers?.[q.id] ?? ''),
        };
      });
      sections.push({
        title: `${idx}. ${def.title} (${fmtPoints(sum(list))} điểm)`,
        instruction: def.key === 'choice'
          ? (multi ? 'Chọn chữ cái đứng trước phương án đúng. Câu có ghi “có thể chọn nhiều phương án” có thể có nhiều phương án đúng.' : 'Mỗi câu sau chỉ có một phương án đúng. Hãy chọn chữ cái đứng trước phương án đúng.')
          : def.key === 'tf' ? 'Trong mỗi câu sau, hãy cho biết khẳng định là Đúng hay Sai.' : '',
        items,
      });
      answerSections.push({
        title: `${idx}. ${def.answerTitle} (${fmtPoints(sum(list))} điểm${eachPoint(list)})`,
        rowLabel: def.rowLabel,
        cells: items.map((it) => ({ label: it.answerLabel, answer: it.answer })),
      });
    }
    parts.push({ title: `PHẦN I. TRẮC NGHIỆM KHÁCH QUAN (${fmtPoints(sum(objective))} điểm)`, sections });
  }
  const essayItems = essays.map((q, i) => ({
    label: `Bài ${i + 1} (${fmtPoints(q.points)} điểm).`,
    answerLabel: `Bài ${i + 1}`,
    answerPoints: `(${fmtPoints(q.points)} đ)`,
    lines: lines(q.content),
    illustration: q.illustration || null,
    steps: (key.essays?.[q.id] || []).map((s) => ({ content: mathText(stripStepPoints(s.content)), points: fmtPoints(s.points) })),
  }));
  if (essays.length) {
    parts.push({ title: `PHẦN ${parts.length ? 'II' : 'I'}. TỰ LUẬN (${fmtPoints(sum(essays))} điểm)`, essays: essayItems });
  }

  const answers = {
    title: `HƯỚNG DẪN CHẤM VÀ ĐÁP ÁN ${titleUpper}`,
    subtitle: subject || grade ? `Môn: ${[upper(subject), grade && `Lớp ${grade}`].filter(Boolean).join(' – ')}` : '',
    objective: objective.length ? { title: parts[0].title, sections: answerSections } : null,
    essay: essays.length ? { title: parts[parts.length - 1].title, rows: essayItems } : null,
    note: 'Lưu ý: Học sinh giải cách khác đúng vẫn cho điểm tối đa tương ứng với từng phần.',
  };

  const fileBase = String(exam.title || 'de-thi').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'de-thi';
  return { header, parts, answers, fileBase, answerKeyError: null };
}

/** Dòng mở đầu một ý nhỏ: a) b) c)… → nhãn "Bài n" đứng riêng một dòng như mẫu. */
export const PART_START = /^\s*[a-h]\)/i;

/**
 * Tách dòng nội dung thành các khối: đoạn văn và bảng Markdown (| a | b |).
 * @returns {Array<{type:'p', text:string}|{type:'table', rows:string[][]}>}
 */
export function contentBlocks(textLines) {
  const blocks = [];
  for (const raw of textLines) {
    const line = raw.trimEnd();
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line.trim().slice(1, -1).split('|').map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // dòng kẻ |---|---|
      const last = blocks[blocks.length - 1];
      if (last?.type === 'table') last.rows.push(cells);
      else blocks.push({ type: 'table', rows: [cells] });
    } else {
      blocks.push({ type: 'p', text: line });
    }
  }
  // Bỏ dòng trống ở đầu/cuối
  while (blocks[0]?.type === 'p' && !blocks[0].text.trim()) blocks.shift();
  while (blocks.length && blocks[blocks.length - 1].type === 'p' && !blocks[blocks.length - 1].text.trim()) blocks.pop();
  return blocks;
}
