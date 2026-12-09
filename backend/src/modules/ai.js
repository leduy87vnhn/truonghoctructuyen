import { Router } from 'express';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import multer from 'multer';
import { query } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { badRequest, validate } from '../lib/http.js';
import { aiEnabled, generateExam, generateQuestions, teacherAssistant } from '../lib/ai.js';
import { getAccessibleAssignment } from '../lib/access.js';
import { config } from '../config.js';
import { consumeAiQuota } from '../lib/subscriptionPolicy.js';

const router = Router();
const localeOf = (req) => (req.headers['accept-language']?.startsWith('en') ? 'en' : 'vi');
const matrixUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, /\.xlsx$/i.test(file.originalname)),
});

const cellText = (cell) => String(cell?.text ?? cell?.value ?? '').trim();
const firstNumber = (value) => {
  const match = String(value ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : 0;
};
const matrixType = (label) => {
  const value = label.toLocaleLowerCase('vi');
  if (value.includes('nhiều lựa chọn')) return 'single_choice';
  if (value.includes('đúng') && value.includes('sai')) return 'true_false';
  if (value.includes('trả lời ngắn')) return 'short_answer';
  if (value.includes('tự luận')) return 'essay';
  return null;
};
const matrixLevel = (label) => {
  const value = label.toLocaleLowerCase('vi');
  if (value.includes('biết') || value.includes('nhận biết')) return 'recognition';
  if (value.includes('hiểu') || value.includes('thông hiểu')) return 'comprehension';
  if (value.includes('cao')) return 'application_high';
  if (value.includes('vd') || value.includes('vận dụng')) return 'application_low';
  return null;
};

function parseMatrixWorkbook(workbook) {
  const sheet = workbook.worksheets[0];
  if (!sheet) throw badRequest('MATRIX_EMPTY', 'File ma trận không có worksheet');
  let groupRow;
  let levelRow;
  let countRow;
  let pointsRow;
  sheet.eachRow((row) => {
    const values = row.values.slice(1).map(String).join(' ').toLocaleLowerCase('vi');
    if (!groupRow && values.includes('chương / chủ đề') && values.includes('nhiều lựa chọn')) groupRow = row;
    else if (groupRow && !levelRow && values.includes('biết') && values.includes('hiểu')) levelRow = row;
    if (values.includes('tổng số câu')) countRow = row;
    if (values.includes('tổng số điểm')) pointsRow = row;
  });
  if (!groupRow || !levelRow || !countRow) throw badRequest('MATRIX_FORMAT_INVALID', 'Không nhận diện được cấu trúc file ma trận');

  const grouped = new Map();
  const difficultyCounts = { recognition: 0, comprehension: 0, application_low: 0, application_high: 0 };
  for (let column = 1; column <= sheet.columnCount; column += 1) {
    const type = matrixType(cellText(groupRow.getCell(column)));
    const level = matrixLevel(cellText(levelRow.getCell(column)));
    if (!type || !level) continue;
    const count = firstNumber(cellText(countRow.getCell(column)));
    const points = pointsRow ? firstNumber(cellText(pointsRow.getCell(column))) : 0;
    if (!count) continue;
    const current = grouped.get(type) || { type, count: 0, totalPoints: 0 };
    current.count += count;
    current.totalPoints += points;
    grouped.set(type, current);
    difficultyCounts[level] += count;
  }
  const sections = [...grouped.values()].map(({ type, count, totalPoints }) => ({
    type,
    count,
    points: totalPoints > 0 ? Math.round((totalPoints / count) * 100) / 100 : 1,
  }));
  if (!sections.length) throw badRequest('MATRIX_FORMAT_INVALID', 'Ma trận không có số lượng câu hỏi hợp lệ');

  const lines = [];
  for (const currentSheet of workbook.worksheets) {
    lines.push(`[${currentSheet.name}]`);
    currentSheet.eachRow((row) => {
      const unique = [...new Set(row.values.slice(1).map((value) => String(value?.text ?? value ?? '').trim()).filter(Boolean))];
      if (unique.length) lines.push(unique.join(' | '));
    });
  }
  return { sections, difficultyCounts, sourceText: lines.join('\n').slice(0, 15000) };
}

router.get('/status', (_req, res) => {
  res.json({ enabled: aiEnabled(), model: aiEnabled() ? config.openai.model : null });
});

router.post('/parse-matrix', requirePerm('ai.use', 'exam.manage'), matrixUpload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('MATRIX_FILE_REQUIRED', 'Vui lòng chọn file Excel .xlsx');
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(req.file.buffer);
  } catch {
    throw badRequest('MATRIX_FILE_INVALID', 'Không đọc được file Excel');
  }
  res.json(parseMatrixWorkbook(workbook));
});

const genSchema = z.object({
  subject: z.string().trim().max(100).nullish(),
  gradeLevel: z.string().trim().max(50).nullish(),
  topic: z.string().trim().min(2).max(500),
  type: z.enum(['single_choice', 'multiple_choice', 'true_false', 'short_answer', 'essay']).default('single_choice'),
  difficultyCounts: z.object({
    recognition: z.number().int().min(0).max(20),
    comprehension: z.number().int().min(0).max(20),
    application_low: z.number().int().min(0).max(20),
    application_high: z.number().int().min(0).max(20),
  }).refine((counts) => {
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    return total >= 1 && total <= 20;
  }, { message: 'Total question count must be between 1 and 20' }),
  notes: z.string().max(2000).nullish(),
});

// Sinh câu hỏi nháp — giáo viên xem, sửa rồi mới lưu vào ngân hàng
router.post('/generate-questions', requirePerm('ai.use'), async (req, res) => {
  const d = validate(genSchema, req.body);
  const route = await consumeAiQuota({ query }, { accountId: req.user.id, capability: 'QUESTION_GENERATION' });
  const questions = await generateQuestions({ ...d, locale: localeOf(req), route });
  res.json({
    questions: questions.map((q) => ({ ...q, subject: d.subject, gradeLevel: d.gradeLevel, topic: d.topic })),
    requested: Object.values(d.difficultyCounts).reduce((sum, count) => sum + count, 0),
  });
});

const QTYPES = ['single_choice', 'multiple_choice', 'true_false', 'short_answer', 'essay'];
const genExamSchema = z.object({
  title: z.string().trim().max(200).nullish(),
  subject: z.string().trim().max(100).nullish(),
  gradeLevel: z.string().trim().max(50).nullish(),
  topic: z.string().trim().min(2).max(1000),
  difficultyCounts: z.object({
    recognition: z.number().int().min(0).max(40),
    comprehension: z.number().int().min(0).max(40),
    application_low: z.number().int().min(0).max(40),
    application_high: z.number().int().min(0).max(40),
  }),
  notes: z.string().max(2000).nullish(),
  sourceText: z.string().max(15000).nullish(),
  sections: z
    .array(z.object({ type: z.enum(QTYPES), count: z.number().int().min(1).max(30), points: z.number().positive().max(20) }))
    .min(1)
    .max(5)
    .refine((s) => s.reduce((n, x) => n + x.count, 0) <= 40, { message: 'Max 40 questions' }),
}).superRefine((data, ctx) => {
  const questionTotal = data.sections.reduce((sum, section) => sum + section.count, 0);
  const difficultyTotal = Object.values(data.difficultyCounts).reduce((sum, count) => sum + count, 0);
  if (difficultyTotal !== questionTotal) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['difficultyCounts'], message: 'Difficulty counts must equal question count' });
});

// Tạo nguyên đề bằng AI (bản nháp để giáo viên xem/sửa, chưa lưu)
router.post('/generate-exam', requirePerm('ai.use', 'exam.manage'), async (req, res) => {
  const d = validate(genExamSchema, req.body);
  const route = await consumeAiQuota({ query }, { accountId: req.user.id, capability: 'EXAM_GENERATION' });
  const questions = await generateExam({ ...d, locale: localeOf(req), route });
  res.json({
    questions: questions.map((q) => ({ ...q, subject: d.subject, gradeLevel: d.gradeLevel, topic: d.topic.slice(0, 200) })),
    requested: d.sections.reduce((n, s) => n + s.count, 0),
  });
});

const assistantSchema = z.object({
  mode: z.enum(['lesson_plan', 'remedial', 'feedback', 'free']).default('free'),
  prompt: z.string().trim().min(1).max(5000),
  assignmentId: z.string().uuid().nullish(),
});

router.post('/assistant', requirePerm('ai.use'), async (req, res) => {
  const d = validate(assistantSchema, req.body);
  let context = null;
  // Chế độ củng cố: gửi kèm thống kê tỷ lệ đúng từng câu (không gửi tên học sinh)
  if (d.mode === 'remedial' && d.assignmentId) {
    const { assignment } = await getAccessibleAssignment(req, d.assignmentId);
    const { rows } = await query(
      `WITH latest AS (
         SELECT DISTINCT ON (gr.submission_id, gr.exam_question_id) gr.*
           FROM grading_results gr JOIN submissions s ON s.id = gr.submission_id
          WHERE s.assignment_id = $1 AND gr.source IN ('teacher','auto')
          ORDER BY gr.submission_id, gr.exam_question_id, (gr.source = 'teacher') DESC, gr.created_at DESC)
       SELECT eq.position, qv.content, q.topic, q.type, round(avg(l.score / NULLIF(l.max_score,0)) * 100, 1) AS correct_rate,
              count(l.id) AS answered
         FROM exam_questions eq JOIN question_versions qv ON qv.id = eq.question_version_id JOIN questions q ON q.id = qv.question_id
         LEFT JOIN latest l ON l.exam_question_id = eq.id
        WHERE eq.exam_id = $2 GROUP BY eq.id, qv.id, q.id ORDER BY eq.position`,
      [assignment.id, assignment.exam_id],
    );
    context = `Assignment: ${assignment.title}\n` + rows.map((r) => `Q${r.position} [${r.type}${r.topic ? `, topic: ${r.topic}` : ''}] correct rate ${r.correct_rate ?? 'n/a'}% (${r.answered} answers): ${r.content.slice(0, 300)}`).join('\n');
  }
  const route = await consumeAiQuota({ query }, { accountId: req.user.id, capability: 'ASSIST_TEXT' });
  const answer = await teacherAssistant({ mode: d.mode, prompt: d.prompt, context, locale: localeOf(req), route });
  res.json({ answer });
});

export default router;
