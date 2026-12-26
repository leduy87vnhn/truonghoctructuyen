import { Router } from 'express';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import multer from 'multer';
import { query } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { badRequest, validate } from '../lib/http.js';
import { aiEnabled, generateAnswerKey, generateExam, generateQuestions, importExamDocument, teacherAssistant } from '../lib/ai.js';
import { getAccessibleAssignment } from '../lib/access.js';
import { attachFigures, prepareExamSources } from '../lib/examImport.js';
import { config } from '../config.js';
import { withAiQuota } from '../lib/subscriptionPolicy.js';
import { normalizeGrade, resolveSubject } from '../lib/subjects.js';
import { logExamGenError, saveMatrixUpload } from './examGenErrors.js';
import { readableAssignmentQuestion } from '../lib/assignmentMath.js';

const router = Router();
const localeOf = (req) => (req.headers['accept-language']?.startsWith('en') ? 'en' : 'vi');
const matrixUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, /\.xlsx$/i.test(file.originalname)),
});
const examDocumentUpload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => cb(null, ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)),
});

const cellText = (cell) => String(cell?.text ?? cell?.value ?? '').trim();
const plainText = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const firstNumber = (value) => {
  const match = String(value ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/);
  if (match) return Number(match[0]);
  const words = { mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10 };
  const normalized = plainText(value);
  const word = Object.keys(words).find((key) => new RegExp(`(^|\\s)${key}(\\s|$)`).test(normalized));
  return word ? words[word] : 0;
};
const allocationValue = (value) => {
  const text = String(value ?? '').trim();
  const countPart = text.split('(')[0].split(/\d+(?:[.,]\d+)?\s*điểm/iu)[0];
  const count = firstNumber(countPart);
  const parenthesized = text.match(/\((\d+(?:[.,]\d+)?)\s*(?:điểm)?\)/iu);
  const labelled = text.match(/(\d+(?:[.,]\d+)?)\s*điểm/iu);
  const totalPoints = Number(String(parenthesized?.[1] || labelled?.[1] || 0).replace(',', '.')) || 0;
  return { count, totalPoints };
};
const matrixType = (label) => {
  const value = plainText(label);
  if (value.includes('nhieu lua chon')) return 'single_choice';
  if (value.includes('dung') && value.includes('sai')) return 'true_false';
  if (value.includes('tra loi ngan')) return 'short_answer';
  if (value.includes('tu luan')) return 'essay';
  return null;
};
const matrixLevel = (label) => {
  const value = plainText(label);
  if (value.includes('biet')) return 'recognition';
  if (value.includes('hieu')) return 'comprehension';
  if (value.includes('cao')) return 'application_high';
  if (value === 'vd' || value.includes('van dung')) return 'application_low';
  return null;
};

export function parseMatrixWorkbook(workbook) {
  const sheet = workbook.worksheets[0];
  if (!sheet) throw badRequest('MATRIX_EMPTY', 'File ma trận không có worksheet');
  let groupRow;
  let levelRow;
  let countRow;
  let pointsRow;
  sheet.eachRow((row) => {
    const values = plainText(row.values.slice(1).map(String).join(' '));
    if (!groupRow && values.includes('chuong / chu de') && values.includes('nhieu lua chon')) groupRow = row;
    else if (groupRow && !levelRow && values.includes('biet') && values.includes('hieu')) levelRow = row;
    if (values.includes('tong so cau')) countRow = row;
    if (values.includes('tong so diem')) pointsRow = row;
  });
  if (!groupRow || !levelRow || !countRow) throw badRequest('MATRIX_FORMAT_INVALID', 'Không nhận diện được cấu trúc file ma trận');

  const findColumn = (needle) => [...Array(sheet.columnCount)].map((_, index) => index + 1)
    .find((column) => plainText(cellText(groupRow.getCell(column))).includes(needle));
  const chapterColumn = findColumn('chuong / chu de');
  const contentColumn = findColumn('noi dung / don vi kien thuc');
  if (!chapterColumn || !contentColumn) throw badRequest('MATRIX_FORMAT_INVALID', 'Thiếu cột Chương / Chủ đề hoặc Nội dung / đơn vị kiến thức');

  const columns = [];
  for (let column = 1; column <= sheet.columnCount; column += 1) {
    const type = matrixType(cellText(groupRow.getCell(column)));
    const difficulty = matrixLevel(cellText(levelRow.getCell(column)));
    if (type && difficulty) columns.push({ column, type, difficulty });
  }

  const requirements = [];
  let lastChapter = '';
  for (let rowNumber = levelRow.number + 1; rowNumber < countRow.number; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const chapter = cellText(row.getCell(chapterColumn)) || lastChapter;
    const content = cellText(row.getCell(contentColumn));
    if (chapter) lastChapter = chapter;
    if (!chapter && !content) continue;
    for (const column of columns) {
      const { count, totalPoints } = allocationValue(cellText(row.getCell(column.column)));
      if (!count) continue;
      requirements.push({ id: `M${requirements.length + 1}`, chapter, content, type: column.type, difficulty: column.difficulty, count, totalPoints, sourceCell: row.getCell(column.column).address });
    }
  }
  if (!requirements.length) throw badRequest('MATRIX_FORMAT_INVALID', 'Không tìm thấy phân bổ câu hỏi trong các dòng nội dung');

  const grouped = new Map();
  const difficultyCounts = { recognition: 0, comprehension: 0, application_low: 0, application_high: 0 };
  for (const requirement of requirements) {
    const current = grouped.get(requirement.type) || { type: requirement.type, count: 0, totalPoints: 0 };
    current.count += requirement.count;
    current.totalPoints += requirement.totalPoints;
    grouped.set(requirement.type, current);
    difficultyCounts[requirement.difficulty] += requirement.count;
  }
  const sections = [...grouped.values()].map(({ type, count, totalPoints }) => ({ type, count, points: totalPoints > 0 ? Math.round((totalPoints / count) * 100) / 100 : 1 }));
  const totalScore = Math.round(requirements.reduce((sum, item) => sum + item.totalPoints, 0) * 100) / 100;
  const reportedQuestionCount = columns.reduce((sum, item) => sum + firstNumber(cellText(countRow.getCell(item.column))), 0);
  const reportedTotalScore = pointsRow ? firstNumber(cellText(pointsRow.getCell(sheet.columnCount))) : 0;
  const parsedQuestionCount = requirements.reduce((sum, item) => sum + item.count, 0);
  const warnings = [];
  if (reportedQuestionCount && reportedQuestionCount !== parsedQuestionCount) warnings.push(`Tổng số câu từ các ô (${parsedQuestionCount}) không khớp hàng tổng (${reportedQuestionCount}).`);
  if (reportedTotalScore && Math.abs(reportedTotalScore - totalScore) > 0.01) warnings.push(`Tổng điểm từ các ô (${totalScore}) không khớp hàng tổng (${reportedTotalScore}).`);
  if (totalScore > 10) warnings.push(`Tổng điểm ma trận là ${totalScore}, lớn hơn 10 điểm.`);

  const lines = [];
  for (const currentSheet of workbook.worksheets) {
    lines.push(`[${currentSheet.name}]`);
    currentSheet.eachRow((row) => {
      const unique = [...new Set(row.values.slice(1).map((value) => String(value?.text ?? value ?? '').trim()).filter(Boolean))];
      if (unique.length) lines.push(unique.join(' | '));
    });
  }
  return { sections, difficultyCounts, requirements, totalScore, warnings, sourceText: lines.join('\n').slice(0, 15000) };
}

const PREVIEW_MAX_ROWS = 200;
const PREVIEW_MAX_COLUMNS = 40;
const argbToHex = (color) => (typeof color?.argb === 'string' && color.argb.length === 8 ? `#${color.argb.slice(2)}` : null);
const columnIndex = (letters) => [...letters.toUpperCase()].reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0);
const parseAddress = (address) => {
  const match = /^([A-Z]+)(\d+)$/i.exec(address);
  return match ? { column: columnIndex(match[1]), row: Number(match[2]) } : null;
};

// Dựng bản xem trước dạng lưới (giữ ô gộp, chữ đậm, màu nền, căn lề, độ rộng cột)
// để giao diện hiển thị giống trang Excel thay vì một khối chữ thô.
export function buildWorkbookPreview(workbook) {
  return workbook.worksheets.map((sheet) => {
    const rowCount = Math.min(sheet.actualRowCount ? sheet.rowCount : 0, PREVIEW_MAX_ROWS);
    const columnCount = Math.min(sheet.columnCount, PREVIEW_MAX_COLUMNS);
    const spans = new Map();
    const covered = new Set();
    for (const range of sheet.model?.merges || []) {
      const [from, to] = String(range).split(':').map(parseAddress);
      if (!from || !to) continue;
      spans.set(`${from.row}:${from.column}`, { rowSpan: to.row - from.row + 1, colSpan: to.column - from.column + 1 });
      for (let r = from.row; r <= to.row; r += 1) {
        for (let c = from.column; c <= to.column; c += 1) if (r !== from.row || c !== from.column) covered.add(`${r}:${c}`);
      }
    }
    const columns = [];
    for (let c = 1; c <= columnCount; c += 1) columns.push(Math.round(Math.min(Math.max(Number(sheet.getColumn(c).width) || 10, 4), 80) * 7.5));
    const rows = [];
    for (let r = 1; r <= rowCount; r += 1) {
      const row = sheet.getRow(r);
      const cells = [];
      for (let c = 1; c <= columnCount; c += 1) {
        const key = `${r}:${c}`;
        if (covered.has(key)) continue;
        const cell = row.getCell(c);
        const span = spans.get(key);
        const style = {};
        if (cell.font?.bold) style.b = 1;
        if (cell.font?.italic) style.i = 1;
        const color = argbToHex(cell.font?.color);
        if (color && color !== '#000000') style.color = color;
        const bg = cell.fill?.type === 'pattern' && cell.fill.pattern === 'solid' ? argbToHex(cell.fill.fgColor) : null;
        if (bg && bg !== '#FFFFFF') style.bg = bg;
        if (['center', 'right', 'centerContinuous'].includes(cell.alignment?.horizontal)) style.align = cell.alignment.horizontal === 'right' ? 'right' : 'center';
        if (cell.font?.size && cell.font.size >= 13) style.big = 1;
        cells.push({
          c,
          v: cellText(cell),
          ...(span && span.rowSpan > 1 ? { rs: Math.min(span.rowSpan, rowCount - r + 1) } : {}),
          ...(span && span.colSpan > 1 ? { cs: Math.min(span.colSpan, columnCount - c + 1) } : {}),
          ...(Object.keys(style).length ? { s: style } : {}),
        });
      }
      rows.push({ r, h: row.height ? Math.round(row.height * 1.33) : null, cells });
    }
    return { name: sheet.name, columns, rows, truncated: sheet.rowCount > PREVIEW_MAX_ROWS || sheet.columnCount > PREVIEW_MAX_COLUMNS };
  });
}

export async function loadMatrixWorkbook(buffer) {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
    return workbook;
  } catch (originalError) {
    // Some spreadsheet generators incorrectly declare workbook.xml as the
    // default content type for every XML part. Excel repairs this silently,
    // while ExcelJS cannot discover the workbook. Normalize that metadata in
    // memory and retry without changing the user's uploaded file.
    try {
      const zip = await JSZip.loadAsync(buffer);
      const contentTypesFile = zip.file('[Content_Types].xml');
      if (!contentTypesFile || !zip.file('xl/workbook.xml')) throw originalError;
      let contentTypes = await contentTypesFile.async('string');
      if (/PartName=["']\/xl\/workbook\.xml["']/i.test(contentTypes)) throw originalError;
      const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
      const invalidDefault = new RegExp(`<Default\\s+Extension=["']xml["']\\s+ContentType=["']${workbookType.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']\\s*\\/>`, 'i');
      if (!invalidDefault.test(contentTypes)) throw originalError;
      contentTypes = contentTypes.replace(invalidDefault, '<Default Extension="xml" ContentType="application/xml" />');
      contentTypes = contentTypes.replace(/<\/Types>\s*$/i, `<Override PartName="/xl/workbook.xml" ContentType="${workbookType}" /></Types>`);
      zip.file('[Content_Types].xml', contentTypes);
      const rootRelationshipsFile = zip.file('_rels/.rels');
      if (rootRelationshipsFile) {
        const rootRelationships = (await rootRelationshipsFile.async('string')).replace(/Target=["']\/xl\/workbook\.xml["']/i, 'Target="xl/workbook.xml"');
        zip.file('_rels/.rels', rootRelationships);
      }
      const workbookRelationshipsFile = zip.file('xl/_rels/workbook.xml.rels');
      if (workbookRelationshipsFile) {
        const workbookRelationships = (await workbookRelationshipsFile.async('string')).replace(/Target=["']\/xl\//gi, 'Target="');
        zip.file('xl/_rels/workbook.xml.rels', workbookRelationships);
      }
      for (const [name, entry] of Object.entries(zip.files)) {
        if (entry.dir || !/^xl\/.*\.xml$/i.test(name)) continue;
        const xml = await entry.async('string');
        if (!/xmlns:x=["']http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main["']/i.test(xml)) continue;
        const normalized = xml
          .replace(/xmlns:x=/i, 'xmlns=')
          .replace(/<(\/?)x:/g, '<$1');
        zip.file(name, normalized);
      }
      const repaired = await zip.generateAsync({ type: 'nodebuffer' });
      const retry = new ExcelJS.Workbook();
      await retry.xlsx.load(repaired);
      return retry;
    } catch (repairError) {
      if (repairError === originalError) throw originalError;
      throw repairError;
    }
  }
}

router.get('/status', (_req, res) => {
  res.json({ enabled: aiEnabled(), model: aiEnabled() ? config.openai.model : null });
});

router.post('/parse-matrix', requirePerm('ai.use', 'exam.manage'), matrixUpload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('MATRIX_FILE_REQUIRED', 'Vui lòng chọn file Excel .xlsx');
  let workbook;
  try {
    workbook = await loadMatrixWorkbook(req.file.buffer);
  } catch {
    throw badRequest('MATRIX_FILE_INVALID', 'Không đọc được file Excel');
  }
  const parsed = parseMatrixWorkbook(workbook);
  let preview = [];
  try {
    preview = buildWorkbookPreview(workbook);
  } catch (err) {
    console.warn('[matrix] preview failed:', err?.message); // bản xem trước chỉ để hiển thị, không chặn việc áp dụng ma trận
  }
  // Giữ lại file gốc: nếu bước tạo đề lỗi, admin tải được đúng file ma trận này
  res.json({ ...parsed, preview, matrixFileId: saveMatrixUpload(req.file, req.user.id) });
});

router.post('/import-exam', requirePerm('ai.use', 'exam.manage'), examDocumentUpload.array('files', 10), async (req, res) => {
  try {
    await importExamHandler(req, res);
  } catch (err) {
    await logExamGenError(req, { action: 'IMPORT_EXAM', input: req.body || {}, err, files: (req.files || []).map((f) => ({ name: f.originalname, size: f.size, type: f.mimetype })) });
    throw err;
  }
});

router.post('/import-assignment', requirePerm('ai.use', 'assignment.manage'), examDocumentUpload.array('files', 10), async (req, res) => {
  await importExamHandler(req, res, { completeAnswers: true });
});

async function importExamHandler(req, res, { completeAnswers = false } = {}) {
  if (!req.files?.length) throw badRequest('EXAM_FILE_REQUIRED', 'Vui lòng chọn DOCX, PDF hoặc ảnh đề thi');
  // Ảnh: cắt hình vẽ trên CPU (PP-DocLayout); DOCX: lấy ảnh nhúng. AI chỉ ghép hình với câu hỏi.
  const { texts, images, figures } = await prepareExamSources(req.files);
  if (!texts.some((value) => value.trim()) && !images.length) {
    await attachFigures({ questions: [] }, figures);
    throw badRequest('EXAM_FILE_EMPTY', 'Không đọc được nội dung đề; PDF scan vui lòng tải các trang dưới dạng ảnh');
  }
  let result;
  try {
    result = await withAiQuota({ query }, { accountId: req.user.id, capability: 'EXAM_GENERATION' },
      (route) => importExamDocument({ text: texts.join('\n\n'), images, figureIds: [...figures.keys()], locale: localeOf(req), route }));
  } catch (e) {
    await attachFigures({ questions: [] }, figures); // dọn ảnh cắt khi AI lỗi
    throw e;
  }
  await attachFigures(result, figures);
  if (!result.questions.length) throw badRequest('EXAM_IMPORT_NO_QUESTIONS', 'AI không nhận diện được câu hỏi trong đề');
  if (completeAnswers) {
    const missing = result.questions.map((q, i) => ({ ...q, id: `q${i + 1}` })).filter((q) => (q.type === 'essay' && !q.rubric) || (q.type !== 'essay' && q.correct_answer == null));
    if (missing.length) {
      const keys = await withAiQuota({ query }, { accountId: req.user.id, capability: 'EXAM_GENERATION' },
        (route) => generateAnswerKey({ items: missing, subject: result.subject, gradeLevel: result.gradeLevel, route }));
      for (const [index, question] of result.questions.entries()) {
        const id = `q${index + 1}`;
        if (question.type === 'essay' && !question.rubric && keys.essays[id]?.length) question.rubric = keys.essays[id].map((step) => `${step.content} (${step.points} điểm)`).join('\n');
        if (question.type !== 'essay' && question.correct_answer == null && keys.answers[id]) question.correct_answer = keys.answers[id];
      }
    }
  }
  if (completeAnswers) result.questions = result.questions.map(readableAssignmentQuestion);
  res.json(result);
}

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
  plainText: z.boolean().default(false),
});

// Sinh câu hỏi nháp — giáo viên xem, sửa rồi mới lưu vào ngân hàng
router.post('/generate-questions', requirePerm('ai.use'), async (req, res) => {
  const d = validate(genSchema, req.body);
  // Môn phải thuộc danh mục và hợp khối lớp — kiểm tra trước khi tốn lượt AI
  d.gradeLevel = normalizeGrade(d.gradeLevel);
  d.subject = (await resolveSubject({ query }, { subject: d.subject, gradeLevel: d.gradeLevel }))?.name ?? null;
  const questions = await withAiQuota({ query }, { accountId: req.user.id, capability: 'QUESTION_GENERATION' },
    (route) => generateQuestions({ ...d, locale: localeOf(req), route }));
  res.json({
    questions: questions.map((q) => ({ ...(d.plainText ? readableAssignmentQuestion(q) : q), subject: d.subject, gradeLevel: d.gradeLevel, topic: d.topic })),
    requested: Object.values(d.difficultyCounts).reduce((sum, count) => sum + count, 0),
  });
});

const QTYPES = ['single_choice', 'multiple_choice', 'true_false', 'short_answer', 'essay'];
const matrixRequirementSchema = z.object({
  id: z.string().trim().min(1).max(20),
  chapter: z.string().trim().max(500).default(''),
  content: z.string().trim().max(2000).default(''),
  type: z.enum(QTYPES),
  difficulty: z.enum(['recognition', 'comprehension', 'application_low', 'application_high']),
  count: z.number().int().min(1).max(30),
  totalPoints: z.number().nonnegative().max(100),
  sourceCell: z.string().trim().max(20).optional(),
});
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
  matrixRequirements: z.array(matrixRequirementSchema).max(100).default([]),
  // Chỉ để ghi lịch sử lỗi: mã file ma trận (từ /parse-matrix), loại đề
  matrixFileId: z.string().uuid().nullish(),
  kind: z.string().max(30).nullish(),
  assessmentType: z.string().max(50).nullish(),
  sections: z
    .array(z.object({ type: z.enum(QTYPES), count: z.number().int().min(1).max(30), points: z.number().positive().max(20) }))
    .min(1)
    .max(5)
    .refine((s) => s.reduce((n, x) => n + x.count, 0) <= 40, { message: 'Max 40 questions' }),
}).superRefine((data, ctx) => {
  const questionTotal = data.sections.reduce((sum, section) => sum + section.count, 0);
  const difficultyTotal = Object.values(data.difficultyCounts).reduce((sum, count) => sum + count, 0);
  if (difficultyTotal !== questionTotal) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['difficultyCounts'], message: 'Difficulty counts must equal question count' });
  if (data.matrixRequirements.length) {
    const matrixTotal = data.matrixRequirements.reduce((sum, item) => sum + item.count, 0);
    if (matrixTotal !== questionTotal) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['matrixRequirements'], message: 'Matrix requirements must equal question count' });
  }
});

// Tạo nguyên đề bằng AI (bản nháp để giáo viên xem/sửa, chưa lưu)
router.post('/generate-exam', requirePerm('ai.use', 'exam.manage'), async (req, res) => {
  try {
    await generateExamHandler(req, res);
  } catch (err) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    await logExamGenError(req, { action: 'GENERATE_EXAM', input: body, err, matrixFileId: typeof body.matrixFileId === 'string' ? body.matrixFileId : null });
    throw err;
  }
});

async function generateExamHandler(req, res) {
  const d = validate(genExamSchema, req.body);
  d.gradeLevel = normalizeGrade(d.gradeLevel);
  d.subject = (await resolveSubject({ query }, { subject: d.subject, gradeLevel: d.gradeLevel, required: true })).name;
  const questions = await withAiQuota({ query }, { accountId: req.user.id, capability: 'EXAM_GENERATION' },
    (route) => generateExam({ ...d, locale: localeOf(req), route }));
  res.json({
    questions: questions.map((q) => ({ ...q, subject: d.subject, gradeLevel: d.gradeLevel, topic: d.topic.slice(0, 200) })),
    requested: d.sections.reduce((n, s) => n + s.count, 0),
  });
}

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
  const answer = await withAiQuota({ query }, { accountId: req.user.id, capability: 'ASSIST_TEXT' },
    (route) => teacherAssistant({ mode: d.mode, prompt: d.prompt, context, locale: localeOf(req), route }));
  res.json({ answer });
});

export default router;
