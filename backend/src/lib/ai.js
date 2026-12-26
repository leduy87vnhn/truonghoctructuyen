// Tầng AI độc lập: các module nghiệp vụ chỉ gọi các hàm ở đây,
// nên có thể đổi nhà cung cấp (OpenAI -> khác) mà không sửa nghiệp vụ.
// AI chỉ ĐỀ XUẤT; giáo viên luôn là người duyệt điểm chính thức.
import OpenAI from 'openai';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { config } from '../config.js';
import { HttpError } from './http.js';
import { round2 } from './util.js';
import { reserveDailyUsage, releaseDailyUsage } from './dailyLimits.js';
import { normalizeIllustrationValue } from './figures/index.js';
import { tidyMath } from './mathtex.js';

const clients = new Map();
function getClient(route = { provider: 'OPENAI' }) {
  const local = route.provider === 'LOCAL';
  const apiKey = local ? (config.localAi.token || 'ollama') : config.openai.apiKey;
  const baseURL = local ? config.localAi.baseURL : config.openai.baseURL;
  if (!apiKey || (local && !baseURL)) throw new HttpError(503, 'AI_DISABLED', `${route.provider} is not configured`);
  const key = `${route.provider}:${baseURL || 'default'}`;
  if (!clients.has(key)) {
    const proxy = local ? '' : config.openai.proxy;
    clients.set(key, new OpenAI({ apiKey, baseURL, ...(proxy ? { httpAgent: new HttpsProxyAgent(proxy) } : {}) }));
  }
  return clients.get(key);
}

export const aiEnabled = () => Boolean(config.openai.apiKey);

const langName = (locale) => (locale === 'en' ? 'English' : 'Vietnamese (tiếng Việt)');

const AI_TIMEOUT_MS = 240_000;

// Chuyển lỗi của nhà cung cấp AI thành mã lỗi cụ thể để giáo viên/quản trị biết phải làm gì,
// thay vì một thông báo chung "AI xử lý thất bại".
function classifyAiError(err, route) {
  const status = err?.status;
  const providerCode = err?.code || err?.error?.code || err?.cause?.code || '';
  const cause = err?.cause ? [err.cause.code, err.cause.message].filter(Boolean).join(': ') : '';
  const reason = String([err?.message, cause && `(${cause})`].filter(Boolean).join(' ') || providerCode || 'AI request failed').slice(0, 300);
  const details = { reason, provider: route.provider, status: status ?? null, providerCode: providerCode || null };
  if (status === 401 || status === 403) return new HttpError(502, 'AI_AUTH_FAILED', reason, details);
  if (status === 429 && providerCode === 'insufficient_quota') return new HttpError(502, 'AI_PROVIDER_QUOTA', reason, details);
  if (status === 429) return new HttpError(503, 'AI_RATE_LIMITED', reason, details);
  if (status === 404 || providerCode === 'model_not_found') return new HttpError(502, 'AI_MODEL_NOT_FOUND', reason, details);
  if (status === 400) return new HttpError(502, 'AI_BAD_REQUEST', reason, details);
  if (err instanceof OpenAI.APIConnectionTimeoutError || /timed? ?out/i.test(reason)) return new HttpError(504, 'AI_TIMEOUT', reason, details);
  if (err instanceof OpenAI.APIConnectionError || /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|fetch failed|connection error/i.test(`${providerCode} ${reason}`)) {
    return new HttpError(502, route.provider === 'LOCAL' ? 'AI_LOCAL_UNREACHABLE' : 'AI_UNREACHABLE', reason, details);
  }
  return new HttpError(502, 'AI_FAILED', reason, details);
}

class AiBadResponse extends Error {}

/** Cách viết công thức toán: LaTeX trong $...$ (web dựng bằng KaTeX, PDF/Word dựng thành công thức thật). */
export const MATH_GUIDE = `MATH: write every formula, expression, variable, unit with exponents, angle and geometric object in LaTeX between single dollar signs, e.g. $x^2-5x+6=0$, $\\frac{3}{4}$, $\\sqrt{2}$, $\\widehat{ABC}=60^\\circ$, $\\triangle ABC \\sim \\triangle DEF$, $AB \\perp CD$, $\\overrightarrow{AB}$, $x \\in \\mathbb{R}$. Use $$...$$ only for a standalone display formula (e.g. a system \\begin{cases}...\\end{cases}). Ordinary words stay outside the dollar signs. In the JSON output every backslash must be escaped (write "\\\\frac" in JSON). No Markdown.`;

/** Quy tắc ngắn cho nhận xét / lời giải (không phải đề): công thức trong $...$, chữ thường để ngoài. */
export const FEEDBACK_MATH = `When the text contains math (formulas, numbers with units in a formula, angles such as $60^\\circ$, geometric objects such as $ABCD$ or $AB = 5$ cm), write each formula in LaTeX between a PAIR of single dollar signs and keep ordinary words and units outside, e.g. "hình bình hành $ABCD$ có $AB = 5$ cm, $\\widehat{A} = 60^\\circ$". Never leave a lone $ and never write LaTeX commands outside the dollar signs. In JSON escape every backslash ("\\\\circ"). No Markdown.`;

/** Mô tả hình bằng lệnh dựng hình; server tự tính tọa độ chính xác và vẽ (không bao giờ dùng tọa độ pixel). */
export const FIGURE_GUIDE = `FIGURES: when a question needs a figure (plane or solid geometry, graph of a function, variation/sign table, coordinate plane), set "figure" to a figure script (one string, commands separated by \\n); otherwise "figure": null. Do not add a figure when the student is asked to draw it. NEVER give pixel coordinates: the app computes exact positions from the script, so the figure always matches the given data. Lengths/angles in the script must match the question. Point names: capital letters with optional digit or prime (A, B1, A').
1) Plane geometry, first line "geometry". Build commands:
triangle ABC [right=A | isosceles=A | equilateral] [AB=3 AC=4 BC=5] [A=60]   (A=60 = angle A is 60°)
square ABCD side=4 | rectangle ABCD AB=6 AD=4 | parallelogram ABCD AB=5 AD=3 A=60 | rhombus ABCD side=4 A=60 | trapezoid ABCD AB=8 CD=4 h=3 [right=A | isosceles] | regular ABCDEF side=2
circle O r=3 | circle O through A | circle O circum ABC | circle I in ABC | circle O diameter AB
midpoint M AB | foot H A BC (foot of the perpendicular from A to line BC) | intersect I AB CD | intersect E AB (O) ne=A | intersect P (O) (I)
on D BC 0.3 (point on segment BC with BD = 0.3·BC) | on E (O) 40 (point on circle at 40°) | extend E AB 1.5 | bisector D A BC
centroid G ABC | orthocenter H ABC | circumcenter O ABC | incenter I ABC | reflect K A M | reflect K A BC | rotate T A O 60
parallel E D AB BC (line through D parallel to AB meets BC at E) | perpendicular E D AB BC | tangent T A (O) [side=2]
point A 2 3 (coordinate problems only, with "axes") | point D = A + C - B
Draw commands: segment AH BM [dashed] | line AB | ray AB | polygon ABCD [fill] | rightangle AHB (vertex in the middle) | angle ABC [arcs=2] [label="60°"] | ticks AB AC | label AB "3 cm" | axes [grid]
Shapes and circles are drawn automatically; every other segment must be listed with "segment".
2) Solid geometry, first line "space":
pyramid S.ABCD base=square side=4 h=5 [apex=center | apex=A] | pyramid S.ABC side=4 h=5 [apex=A] (equilateral base) | base=rectangle a=5 b=3 | base=right right=B a=3 b=4
cube ABCD.A'B'C'D' side=4 | box ABCD.A'B'C'D' a=5 b=3 c=3 | prism ABC.A'B'C' side=4 h=5 | cone S O r=3 h=5 | cylinder O O' r=2 h=4 | sphere O r=3
midpoint M SC | on M SA 0.3 | center O ABCD | foot H S ABC | intersect O AC BD | segment AM SO | section MNPQ | rightangle SOA
Hidden edges become dashed automatically.
3) Graph of functions, first line "plot": window x=-3..4 y=-2..5 (optional) | graph y=x^3-3x+1 label="(C)" | graph y=2x-1 dashed | point A 1 -1 | asymptote x=1 | asymptote y=2
4) Variation table or sign table, first line "vartable", then rows:
x: -inf, -1, 1, +inf
y': +, 0, -, 0, +
y: -inf, 3, -1, +inf
(undefined point: "||" in the sign row and "a||b" in the value row; a sign table has only the x row and one sign row)
Example: "geometry\\ntriangle ABC right=A AB=6 AC=8\\nfoot H A BC\\nmidpoint M BC\\nsegment AH dashed\\nsegment AM\\nrightangle AHB"`;

async function chatJson(messages, { temperature = 0.2, category = 'CHAT', route = { provider: 'OPENAI' } } = {}) {
  // Đếm hạn mức trong DB nằm NGOÀI khối bắt lỗi AI: lỗi DB phải hiện đúng là lỗi DB,
  // không được gộp thành "AI xử lý thất bại".
  const daily = { channel: 'OPENAI', category, environmentMaximum: config.openai.dailyRequestLimit };
  if (route.provider === 'OPENAI') await reserveDailyUsage(daily);
  try {
    return await callChatJson(messages, { temperature, category, route });
  } catch (err) {
    // AI thất bại thì không tính vào giới hạn OpenAI trong ngày.
    if (route.provider === 'OPENAI') await releaseDailyUsage(daily);
    throw err;
  }
}

// Lỗi cho biết Local AI đang tắt/không tới được (máy GPU đang dùng việc khác): được phép chuyển sang OpenAI.
const LOCAL_DOWN = new Set(['AI_LOCAL_UNREACHABLE', 'AI_TIMEOUT', 'AI_DISABLED']);

/** Ưu tiên Local AI; nếu Local AI tắt hoặc không kết nối được thì tự chuyển sang OpenAI (khi có cấu hình). */
async function chatJsonLocalFirst(messages, opts) {
  try {
    return await chatJson(messages, { ...opts, route: { provider: 'LOCAL', model: config.localAi.model } });
  } catch (err) {
    if (!LOCAL_DOWN.has(err?.code) || !config.openai.apiKey) throw err;
    console.warn(`[AI] ${opts.category}: Local AI unavailable (${err.code}), falling back to OpenAI`);
    return chatJson(messages, { ...opts, route: { provider: 'OPENAI' } });
  }
}

/** Phân tích phổ điểm lớp: ưu tiên Local AI, Local tắt thì dùng OpenAI. Dữ liệu đầu vào đã là thống kê, không gửi bài làm gốc. */
export async function analyzeClassPerformance({ assignment, statistics }) {
  const system = `Bạn là chuyên gia phân tích đánh giá giáo dục. Hãy phân tích dữ liệu điểm của một lớp bằng tiếng Việt, khách quan và có tính hành động.
Không bịa thêm dữ liệu, không chẩn đoán tâm lý, không gắn nhãn tiêu cực cho học sinh. Chỉ nêu tên học sinh có trong dữ liệu điển hình.
Nhận xét chung cần chỉ ra mức độ phân hóa, phần kiến thức/câu hỏi mạnh và yếu, cùng 3-5 đề xuất dạy học tiếp theo.
Nhận xét học sinh điển hình phải ngắn gọn, mang tính hỗ trợ, nêu căn cứ từ điểm tổng và điểm từng câu.
${FEEDBACK_MATH}
Trả JSON đúng dạng: {"classSummary":"...","strengths":["..."],"weaknesses":["..."],"recommendations":["..."],"typicalStudents":[{"studentId":"...","studentName":"...","category":"Nổi bật|Cần hỗ trợ|Điển hình gần trung bình","comment":"..."}]}`;
  const data = await chatJsonLocalFirst([
    { role: 'system', content: system },
    { role: 'user', content: JSON.stringify({ assignment, statistics }) },
  ], { temperature: 0.2, category: 'CLASS_SCORE_ANALYSIS' });
  const list = (x, max = 6) => (Array.isArray(x) ? x.map((v) => tidyMath(String(v || '').trim())).filter(Boolean).slice(0, max) : []);
  const known = new Map((statistics.typicalCandidates || []).map((x) => [String(x.studentId), x.studentName]));
  return {
    classSummary: tidyMath(String(data.classSummary || '').slice(0, 4000)),
    strengths: list(data.strengths), weaknesses: list(data.weaknesses), recommendations: list(data.recommendations),
    typicalStudents: (Array.isArray(data.typicalStudents) ? data.typicalStudents : []).filter((x) => known.has(String(x.studentId))).slice(0, 8).map((x) => ({
      studentId: String(x.studentId), studentName: known.get(String(x.studentId)),
      category: ['Nổi bật','Cần hỗ trợ','Điển hình gần trung bình'].includes(x.category) ? x.category : 'Điển hình gần trung bình',
      comment: tidyMath(String(x.comment || '').slice(0, 1500)),
    })),
  };
}

// Lệnh LaTeX bắt đầu bằng ký tự trùng mã thoát JSON (\b \f \n \r \t \u): nếu AI quên nhân đôi dấu \ thì
// JSON.parse sẽ biến "\frac" thành ký tự điều khiển. Chỉ sửa đúng các lệnh LaTeX đã biết.
const LATEX_JSON_ESCAPES = ['frac', 'dfrac', 'tfrac', 'forall', 'flat', 'neq', 'ne', 'nabla', 'not', 'notin', 'neg', 'nparallel', 'theta', 'tau', 'times', 'tan', 'text', 'textbf', 'textit', 'textrm', 'triangle', 'to', 'top', 'tfrac', 'tilde', 'beta', 'bar', 'begin', 'binom', 'big', 'bigg', 'bot', 'boxed', 'bmod', 'right', 'rho', 'rightarrow', 'rangle', 'rceil', 'rfloor', 'underline', 'uparrow', 'cup', 'cap'];
const ESC_RE = new RegExp(String.raw`(?<!\\)\\(${LATEX_JSON_ESCAPES.sort((a, b) => b.length - a.length).join('|')})(?![a-zA-Z])`, 'g');
export function parseAiJson(raw) {
  const text = String(raw || '{}');
  // Đổi \frac → \\frac; còn \alpha, \sqrt... (không phải mã thoát JSON hợp lệ) cũng nhân đôi
  const fixed = text.replace(ESC_RE, '\\\\$1').replace(/(?<!\\)\\(?![\\"/bfnrtu])(?=[a-zA-Z])/g, '\\\\');
  try {
    return JSON.parse(fixed);
  } catch {
    return JSON.parse(text);
  }
}

async function callChatJson(messages, { temperature, category, route }) {
  const client = getClient(route);
  const model = route.model || (route.provider === 'LOCAL' ? config.localAi.model : config.openai.model);
  let lastError;
  // Thử lại 1 lần khi mô hình trả JSON hỏng hoặc bị cắt cụt (đề dài nhiều câu).
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const res = await client.chat.completions.create(
        {
          model, messages, temperature, response_format: { type: 'json_object' },
          ...(route.provider === 'LOCAL' && category === 'CURRICULUM_SUMMARY_V2'
            ? { reasoning_effort: 'none', max_tokens: 12000 }
            : {}),
        },
        { timeout: AI_TIMEOUT_MS },
      );
      const choice = res.choices[0];
      if (choice?.finish_reason === 'length') throw new AiBadResponse('AI response was truncated (output too long)');
      try {
        return parseAiJson(choice?.message?.content || '{}');
      } catch {
        throw new AiBadResponse('AI returned invalid JSON');
      }
    } catch (err) {
      lastError = err;
      console.error(`[AI] ${category} attempt ${attempt} failed (${route.provider}/${model}):`, err?.status || '', err?.code || '', err?.message, err?.cause ? `cause=${err.cause.code || ''} ${err.cause.message || ''}` : '');
      if (!(err instanceof AiBadResponse)) break;
    }
  }
  if (lastError instanceof AiBadResponse) {
    throw new HttpError(502, 'AI_BAD_RESPONSE', lastError.message, { reason: lastError.message, provider: route.provider });
  }
  throw classifyAiError(lastError, route);
}

function describeQuestion(q, idx) {
  const lines = [`### Question ${idx + 1} (id: ${q.id}, type: ${q.type}, max points: ${q.points})`, q.content];
  if (Array.isArray(q.options) && q.options.length) {
    lines.push('Options:', ...q.options.map((o) => `${o.id}. ${o.text}`));
  }
  if (q.correct_answer !== null && q.correct_answer !== undefined) {
    lines.push(`Answer key: ${JSON.stringify(q.correct_answer)}`);
  }
  if (q.rubric) lines.push(`Grading rubric: ${q.rubric}`);
  if (q.answerText !== undefined) {
    lines.push(`Student typed answer: ${q.answerText === '' || q.answerText == null ? '(empty)' : JSON.stringify(q.answerText)}`);
  }
  return lines.join('\n');
}

/**
 * Chấm/gợi ý điểm cho các câu hỏi. Có thể kèm ảnh bài làm (bài giấy / ảnh chụp lời giải).
 * @param {{items: Array, images?: string[], locale?: string, subject?: string}} p
 * @returns {Promise<Array<{id, score, feedback, extracted_answer, confidence}>>}
 */
export async function gradeAnswers({ items, images = [], locale = 'vi', subject, route }) {
  const system = `You are an experienced, fair teacher's grading assistant${subject ? ` for the subject "${subject}"` : ''}.
Grade each question strictly according to the answer key and rubric. Award partial credit when appropriate (multiples of 0.25).
If images of handwritten or printed student work are attached, first read (OCR) the student's answer for each question from the images, including math notation.
Never exceed the max points of a question. If an answer cannot be found or read, give 0 and say so.
Write feedback for the student in ${langName(locale)}: short, encouraging, pointing out the specific mistake and the correct result. Every feedback must be complete: finish your sentences and never stop in the middle of a calculation.
${FEEDBACK_MATH}
Return JSON: {"results":[{"id":"<question id>","extracted_answer":"<what the student answered, as read>","score":<number>,"feedback":"<text>","confidence":<0..1>}]}`;

  const text = items.map(describeQuestion).join('\n\n');
  const content = [{ type: 'text', text: `Grade the following questions:\n\n${text}` }];
  for (const url of images) content.push({ type: 'image_url', image_url: { url, detail: 'high' } });

  const data = await chatJson([
    { role: 'system', content: system },
    { role: 'user', content },
  ], { category: images.length ? 'GRADING_VISION' : 'GRADING_TEXT', route });
  const byId = new Map(items.map((q) => [q.id, q]));
  return (data.results || [])
    .filter((r) => byId.has(r.id))
    .map((r) => {
      const max = Number(byId.get(r.id).points);
      const score = Math.min(max, Math.max(0, round2(Number(r.score) || 0)));
      return {
        id: r.id,
        score,
        feedback: tidyMath(r.feedback || ''),
        extracted_answer: r.extracted_answer == null ? null : tidyMath(r.extracted_answer),
        confidence: typeof r.confidence === 'number' ? r.confidence : null,
      };
    });
}

const TYPE_SPEC = {
  single_choice: 'single correct choice; 4 options with ids A-D; correct_answer is one id string, e.g. "B"',
  multiple_choice: 'multiple correct choices; 4-5 options with ids A-E; correct_answer is an array of ids, e.g. ["A","C"]',
  true_false: 'true/false statement; options empty; correct_answer is boolean true or false',
  short_answer: 'short answer (a number or a few words); options empty; correct_answer is an array of accepted answers',
  essay: 'open-ended / essay / step-by-step problem; options empty; correct_answer null; include a detailed rubric with point breakdown',
};

/** Sinh câu hỏi bằng AI (trả về bản nháp, giáo viên duyệt trước khi lưu). */
export async function generateQuestions({ subject, gradeLevel, topic, type, difficultyCounts, notes, locale = 'vi', route }) {
  const remaining = { ...difficultyCounts };
  const difficultyPlan = [];
  const levels = ['recognition', 'comprehension', 'application_low', 'application_high'];
  const count = Object.values(remaining).reduce((sum, value) => sum + value, 0);
  while (difficultyPlan.length < count) {
    for (const level of levels) {
      if (remaining[level] > 0) {
        difficultyPlan.push(level);
        remaining[level] -= 1;
      }
    }
  }
  const system = `You create high-quality assessment questions for school teachers. Content must be accurate and age-appropriate.
Write all question content, options, explanation and rubric in ${langName(locale)}.
${MATH_GUIDE}
Use these cognitive levels consistently: recognition = recall or identify directly; comprehension = explain, classify or compare; application_low = apply a familiar rule in a simple situation; application_high = combine knowledge and reason through a novel or complex situation.
For EVERY essay question also give "answer_steps": the official worked solution / grading guide as ordered steps. Solve it yourself carefully and double-check calculations. Each step is one line of the solution (key transformations, results, conclusions) with the points awarded for that step; step points are multiples of 0.25 and MUST add up exactly to the question's points. If the question has parts a), b)... start each part's first step with "a) ", "b) ". Write math in LaTeX between $...$ as described above, no Markdown, and do not put the points inside the step text. For non-essay questions "answer_steps" is []. The correct_answer of objective questions must be verified carefully - it is used as the official answer key.
${FIGURE_GUIDE}
Return JSON: {"questions":[{"type":"${type}","content":"...","options":[{"id":"A","text":"..."}],"correct_answer":...,"explanation":"...","rubric":"...","answer_steps":[{"content":"...","points":<number>}],"figure":"<figure script>"|null,"difficulty":"recognition|comprehension|application_low|application_high","points":<number>}]}`;
  const user = `Create ${count} questions.
Subject: ${subject || 'any'}
Grade level: ${gradeLevel || 'any'}
Topic: ${topic}
Exact difficulty totals: ${levels.map((level) => `${level}=${difficultyCounts[level]}`).join(', ')}
Return the questions in this exact difficulty order: ${difficultyPlan.join(', ')}
Question type: ${type} — ${TYPE_SPEC[type]}
${notes ? `Additional requirements: ${notes}` : ''}`;
  const data = await chatJson(
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { temperature: 0.7, category: 'QUESTION_GENERATION', route },
  );
  return (data.questions || []).slice(0, count).map((q, index) => normalizeQuestion(q, type, difficultyPlan[index]));
}

/** Chuẩn hóa câu hỏi AI trả về để khớp định dạng của ngân hàng câu hỏi. */
function normalizeQuestion(q, type, difficulty, points) {
  const options = ['single_choice', 'multiple_choice'].includes(type) && Array.isArray(q.options)
    ? q.options.map((o, i) => ({ id: String.fromCharCode(65 + i), text: String(o?.text ?? o ?? ''), _oldId: String(o?.id ?? '') }))
    : [];
  // AI đôi khi đánh id khác A-D: ánh xạ lại đáp án theo id mới
  const remap = (v) => {
    const hit = options.find((o) => o._oldId && o._oldId === String(v));
    return hit ? hit.id : String(v);
  };
  let correct = q.correct_answer ?? null;
  if (type === 'single_choice') { const v = Array.isArray(correct) ? correct[0] : correct; correct = v == null || v === '' ? null : remap(v); }
  if (type === 'multiple_choice') correct = (Array.isArray(correct) ? correct : [correct]).filter((x) => x != null).map(remap);
  if (type === 'true_false') correct = correct === true || String(correct).toLowerCase() === 'true' || correct === 'Đúng';
  if (type === 'short_answer') correct = (Array.isArray(correct) ? correct : [correct]).filter((x) => x != null && String(x).trim()).map(String);
  if (type === 'essay') correct = null;
  const qPoints = points ?? (Number(q.points) > 0 ? Number(q.points) : 1);
  return {
    answer_steps: type === 'essay' ? normalizeSteps(q.answer_steps, qPoints) : [],
    type,
    content: String(q.content || ''),
    options: options.map(({ _oldId, ...o }) => o),
    correct_answer: correct,
    explanation: q.explanation || '',
    rubric: q.rubric || '',
    illustration: normalizeFigure(q.figure) || normalizeIllustration(q.illustration),
    difficulty: ['recognition', 'comprehension', 'application_low', 'application_high'].includes(q.difficulty) ? q.difficulty : ['recognition', 'comprehension', 'application_low', 'application_high'].includes(difficulty) ? difficulty : 'comprehension',
    points: qPoints,
  };
}

/** Mô tả hình AI trả về → hình đã dựng (bỏ qua nếu không dựng được). */
function normalizeFigure(spec) {
  if (typeof spec !== 'string' || !spec.trim()) return null;
  const fig = normalizeIllustrationValue({ type: 'figure', spec: spec.replace(/\\n/g, '\n') });
  if (!fig) console.warn('[AI] figure script rejected:', spec.slice(0, 300));
  return fig;
}

function normalizeIllustration(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const width = Math.min(800, Math.max(200, Number(raw.width) || 480));
  const height = Math.min(600, Math.max(120, Number(raw.height) || 280));
  const n = (value, max) => Math.min(max, Math.max(0, Number(value) || 0));
  const text = (value, max = 80) => String(value || '').slice(0, max);
  const lines = (Array.isArray(raw.lines) ? raw.lines : []).slice(0, 30).map((x) => ({ x1: n(x.x1, width), y1: n(x.y1, height), x2: n(x.x2, width), y2: n(x.y2, height), label: text(x.label, 30) }));
  const circles = (Array.isArray(raw.circles) ? raw.circles : []).slice(0, 15).map((x) => ({ cx: n(x.cx, width), cy: n(x.cy, height), r: Math.min(Math.max(1, Number(x.r) || 1), Math.min(width, height) / 2), label: text(x.label, 30) }));
  const labels = (Array.isArray(raw.labels) ? raw.labels : []).slice(0, 30).map((x) => ({ x: n(x.x, width), y: n(x.y, height), text: text(x.text) }));
  return lines.length || circles.length || labels.length ? { width, height, lines, circles, labels } : null;
}

/** Bước lời giải AI sinh: bỏ điểm ghi lẫn trong chữ, làm tròn 0,25, tổng = điểm câu. */
export function normalizeSteps(raw, total) {
  const steps = (Array.isArray(raw) ? raw : [])
    .map((s) => ({
      content: String(s?.content || '').replace(/\s*[-–:(\[]?\s*\d+(?:[.,]\d+)?\s*(?:điểm|đ)\s*[)\]]?\s*\.?$/i, '').trim(),
      points: Math.max(0, Math.round(Number(s?.points || 0) * 4) / 4),
    }))
    .filter((s) => s.content)
    .slice(0, 40);
  if (!steps.length) return [];
  return scaleSteps(steps, Number(total));
}

/** Chia lại điểm các bước theo tổng điểm mới (bội số 0,25), dồn phần lệch vào bước cuối. */
export function scaleSteps(steps, total) {
  const sum = steps.reduce((n, s) => n + Number(s.points || 0), 0);
  const out = steps.map((s) => ({ content: s.content, points: sum > 0 ? Math.round((Number(s.points) / sum) * total * 4) / 4 : 0 }));
  if (sum <= 0 && out.length) out[out.length - 1].points = total;
  const diff = Math.round((total - out.reduce((n, s) => n + s.points, 0)) * 100) / 100;
  const last = out[out.length - 1];
  if (diff !== 0 && last && last.points + diff >= 0) last.points = Math.round((last.points + diff) * 100) / 100;
  return out;
}

/**
 * Tạo nguyên một đề theo cơ cấu (ma trận) do giáo viên chọn.
 * sections: [{ type, count, points }] — points là điểm cho MỖI câu của phần đó.
 * sourceText: (tùy chọn) nội dung bài học / tài liệu để AI ra đề bám sát.
 */
export async function generateExam({ title, subject, gradeLevel, topic, sections, difficultyCounts, notes, sourceText, matrixRequirements = [], locale = 'vi', route }) {
  const total = sections.reduce((s, x) => s + x.count, 0);
  const remaining = { ...difficultyCounts };
  const difficultyPlan = [];
  while (difficultyPlan.length < total) {
    for (const level of ['recognition', 'comprehension', 'application_low', 'application_high']) {
      if (remaining[level] > 0) {
        difficultyPlan.push(level);
        remaining[level]--;
      }
    }
  }
  let planOffset = 0;
  const sectionPlans = sections.map((section) => {
    const plan = difficultyPlan.slice(planOffset, planOffset + section.count);
    planOffset += section.count;
    return plan;
  });
  const matrixPlans = new Map();
  for (const requirement of matrixRequirements) {
    const plan = matrixPlans.get(requirement.type) || [];
    const points = requirement.totalPoints > 0 ? Math.round((requirement.totalPoints / requirement.count) * 100) / 100 : 1;
    for (let index = 0; index < requirement.count; index += 1) plan.push({ ...requirement, points });
    matrixPlans.set(requirement.type, plan);
  }
  const system = `You are an expert teacher who designs well-balanced tests and exercises for school students.
Questions must be accurate, unambiguous, age-appropriate, cover different aspects of the topic, and must not repeat each other.
Write everything (content, options, explanation, rubric) in ${langName(locale)}.
${MATH_GUIDE}
For each question also give a short "explanation" of the correct answer. For essay questions give a "rubric" with a point breakdown that sums to the question's points.
Difficulty definitions: recognition = recall or directly identify learned knowledge; comprehension = explain, classify, compare, or show understanding; application_low = apply one familiar rule or procedure in a simple situation; application_high = combine knowledge, reason through a novel or complex situation.
For EVERY essay question also give "answer_steps": the official worked solution / grading guide as ordered steps. Solve it yourself carefully and double-check calculations. Each step is one line of the solution (key transformations, results, conclusions) with the points awarded for that step; step points are multiples of 0.25 and MUST add up exactly to the question's points. If the question has parts a), b)... start each part's first step with "a) ", "b) ". Write math in LaTeX between $...$ as described above, no Markdown, and do not put the points inside the step text. For non-essay questions "answer_steps" is []. The correct_answer of objective questions must be verified carefully - it is used as the official answer key.
${FIGURE_GUIDE}
Return JSON: {"sections":[{"type":"<type>","questions":[{"content":"...","options":[{"id":"A","text":"..."}],"correct_answer":...,"explanation":"...","rubric":"...","answer_steps":[{"content":"...","points":<number>}],"figure":"<figure script>"|null,"difficulty":"recognition|comprehension|application_low|application_high"}]}]}`;
  const user = `Create a ${total}-question ${title ? `exam titled "${title}"` : 'exam'}.
Subject: ${subject || 'any'}
Grade level: ${gradeLevel || 'any'}
Topic / scope: ${topic}
Exact cognitive-level totals: ${difficultyCounts.recognition} recognition, ${difficultyCounts.comprehension} comprehension, ${difficultyCounts.application_low} low application, ${difficultyCounts.application_high} high application.
${notes ? `Additional requirements: ${notes}\n` : ''}Sections (keep this exact order and exact question counts):
${sections.map((s, i) => `${i + 1}. type "${s.type}" — ${s.count} questions, ${s.points} point(s) each — difficulty sequence: ${sectionPlans[i].join(', ')} — ${TYPE_SPEC[s.type]}`).join('\n')}
${matrixRequirements.length ? `\nMandatory matrix allocations. For every item below, create exactly the requested number of questions using that chapter and knowledge content, question type, cognitive level and total points. Keep items of the same question type in this listed order:\n${matrixRequirements.map((item) => `${item.id}: chapter="${item.chapter}"; content="${item.content}"; type=${item.type}; difficulty=${item.difficulty}; count=${item.count}; total_points=${item.totalPoints}`).join('\n')}` : ''}
${sourceText ? `\nBase the questions strictly on this source material:\n"""\n${sourceText.slice(0, 15000)}\n"""` : ''}`;
  const data = await chatJson(
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { temperature: 0.6, category: 'EXAM_GENERATION', route },
  );
  const out = [];
  sections.forEach((s, i) => {
    // Ưu tiên khớp theo thứ tự phần; dự phòng theo loại câu hỏi
    const sec = data.sections?.[i]?.type === s.type ? data.sections[i] : data.sections?.find((x) => x.type === s.type) || data.sections?.[i];
    for (const [questionIndex, q] of (sec?.questions || []).slice(0, s.count).entries()) {
      const matrixItem = matrixPlans.get(s.type)?.[questionIndex];
      const n = normalizeQuestion(q, s.type, matrixItem?.difficulty || sectionPlans[i][questionIndex], matrixItem?.points || s.points);
      if (n.content) out.push(n);
    }
  });
  return out;
}

/** Đọc một đề có sẵn từ văn bản trích xuất hoặc ảnh chụp và chuẩn hóa thành dữ liệu đề/câu hỏi có thể chỉnh sửa. */
export async function importExamDocument({ text = '', images = [], figureIds = [], locale = 'vi', route }) {
  const figureNote = figureIds.length
    ? `\nFIGURES OF THE SOURCE: the figures/diagrams found in the source are labeled ${figureIds.join(', ')} (red boxes with a label in their top-right corner on the page images, or markers [[H1]] in the extracted text at the place of each picture). For every question that uses a figure, list its labels in "figure_ids" (e.g. ["H2"]); the app attaches the original picture to the question, so do not describe the picture in words. Boxes that are only empty answer grids, writing lines or blank answer boxes are NOT figures: never list them. Do not copy the red labels into the content.`
    : '';
  const system = `You digitize an existing school exam into structured data. Preserve the original order, wording, question types, options, points and answer keys when present. When the source gives the answer of an objective question (single_choice, multiple_choice, true_false, short_answer), copy it and set "answer_from_source": true. When the source has NO answer for an objective question, solve it yourself carefully (double-check, this becomes the official key), put your answer in "correct_answer" and set "answer_from_source": false; use null only when the question is unreadable. Never invent essay rubrics that the source does not give; leave them empty. Read every attached image carefully, including diagrams and math. Write in ${langName(locale)}.
${MATH_GUIDE}${figureNote}
Return JSON: {"title":"...","subject":"...","grade_level":"1-12 or empty","duration_minutes":number|null,"assessment_type":"PRACTICE|ORAL|FIFTEEN_MINUTE|FORTY_FIVE_MINUTE|MIDTERM_1|FINAL_1|MIDTERM_2|FINAL_2|OTHER","questions":[{"type":"single_choice|multiple_choice|true_false|short_answer|essay","content":"...","options":[{"id":"A","text":"..."}],"correct_answer":"A"|["A","C"]|true|["value"]|null,"answer_from_source":true|false,"explanation":"","rubric":"","difficulty":"recognition|comprehension|application_low|application_high","points":number,"figure_ids":[]}]}`;
  const content = [{ type: 'text', text: `Digitize this existing exam.${text ? `\nExtracted document text:\n${text.slice(0, 30000)}` : ''}` }];
  for (const url of images) content.push({ type: 'image_url', image_url: { url, detail: 'high' } });
  const data = await chatJson([{ role: 'system', content: system }, { role: 'user', content }], { temperature: 0.1, category: 'EXAM_GENERATION', route });
  const questions = (Array.isArray(data.questions) ? data.questions : []).slice(0, 100)
    .map((q) => ({ ...normalizeQuestion({ ...q, figure: null, illustration: null }, q.type, q.difficulty, Number(q.points) > 0 ? Number(q.points) : 1), figure_ids: Array.isArray(q.figure_ids) ? q.figure_ids.slice(0, 5) : [], answer_by_ai: q.type !== 'essay' && q.answer_from_source === false }))
    .filter((q) => q.content);
  return { title: String(data.title || '').slice(0, 200), subject: String(data.subject || '').slice(0, 100), gradeLevel: String(data.grade_level || '').match(/\d+/)?.[0] || '', durationMinutes: Number(data.duration_minutes) || null, assessmentType: ['PRACTICE','ORAL','FIFTEEN_MINUTE','FORTY_FIVE_MINUTE','MIDTERM_1','FINAL_1','MIDTERM_2','FINAL_2','OTHER'].includes(data.assessment_type) ? data.assessment_type : 'OTHER', questions };
}

const ASSISTANT_MODES = {
  lesson_plan: 'Help the teacher design a lesson plan: objectives, preparation, activities with timing, assessment and homework. Use Markdown headings and lists.',
  remedial: 'Analyze the class results provided, identify the most common misconceptions and weak topics, and propose a concrete remedial plan with example exercises. Use Markdown.',
  feedback: 'Help the teacher write constructive, kind feedback/comments for students or parents. Use Markdown.',
  free: 'Answer the teacher\'s question helpfully and concisely. Use Markdown.',
};

/** Trợ lý AI dạng hỏi-đáp cho giáo viên. Trả về Markdown. */
export async function teacherAssistant({ mode = 'free', prompt, context, locale = 'vi', route }) {
  const system = `You are "Trợ lý AI", a supportive teaching assistant inside the Teacher Workspace app. ${ASSISTANT_MODES[mode] || ASSISTANT_MODES.free}
Always answer in ${langName(locale)}. Return JSON: {"answer":"<markdown>"}`;
  const messages = [{ role: 'system', content: system }];
  if (context) messages.push({ role: 'user', content: `Context data:\n${context}` });
  messages.push({ role: 'user', content: prompt });
  const data = await chatJson(messages, { temperature: 0.6, category: 'ASSISTANT', route });
  return String(data.answer || '');
}

/** Tạo bản tổng hợp kiến thức cốt lõi theo khối và môn; kết quả được cache trong DB. */
export async function curriculumKnowledgeSummary({ gradeLevel, subject, route }) {
  const data = await chatJson([
    { role: 'system', content: `Bạn là chuyên gia chương trình giáo dục phổ thông Việt Nam. Hãy tổng hợp kiến thức cốt lõi môn ${subject}, lớp ${gradeLevel}, bám Chương trình GDPT 2018 và phần giao nhau giữa các bộ sách giáo khoa đang sử dụng. Không khẳng định tên bài hay thứ tự chương nếu có thể khác giữa các bộ sách. Viết chính xác, dễ ôn tập, phù hợp lứa tuổi. Không bịa số liệu, trích dẫn hay quy định. Trả JSON duy nhất theo mẫu: {"overview":"...","topics":[{"title":"...","knowledge":["..."],"skills":["..."],"remember":["..."]}],"connections":["..."],"studyAdvice":["..."]}. Bao quát toàn bộ các mạch nội dung chính trong năm học; 6-14 chủ đề, mỗi danh sách ngắn gọn.` },
    { role: 'user', content: `Tạo bản Tổng Hợp Kiến Thức môn ${subject}, khối ${gradeLevel}.` },
  ], { temperature: 0.2, category: 'CURRICULUM_SUMMARY', route });
  const list = (v, max = 20) => (Array.isArray(v) ? v.map(String).map((x) => x.trim()).filter(Boolean).slice(0, max) : []);
  return {
    overview: String(data.overview || '').trim(),
    topics: (Array.isArray(data.topics) ? data.topics : []).slice(0, 16).map((x) => ({
      title: String(x?.title || '').trim(), knowledge: list(x?.knowledge), skills: list(x?.skills), remember: list(x?.remember),
    })).filter((x) => x.title),
    connections: list(data.connections, 12), studyAdvice: list(data.studyAdvice, 12),
  };
}

/**
 * Sinh đáp án + hướng dẫn chấm cho đề (mục "HƯỚNG DẪN CHẤM VÀ ĐÁP ÁN").
 * - Câu khách quan thiếu đáp án: trả về đáp án ngắn ("C", "Đúng", "7,5").
 * - Câu tự luận: chia thành các bước, mỗi bước có điểm; tổng điểm các bước = điểm của câu.
 * @returns {Promise<{answers: Record<string,string>, essays: Record<string, Array<{content:string, points:number}>>}>}
 */
export async function curriculumKnowledgeSummaryV2({ gradeLevel, subject, route }) {
  const data = await chatJson([
    { role: 'system', content: `Bạn là nhóm biên soạn đề cương ôn tập dành cho học sinh và phụ huynh Việt Nam. Viết đề cương ĐẦY ĐỦ môn ${subject}, lớp ${gradeLevel}, bám phần giao nhau của Chương trình GDPT 2018 giữa các bộ sách.
Học sinh phải dùng được tài liệu này để ôn toàn bộ năm học. Chia theo chương/mạch và từng bài hoặc cụm bài. Mỗi bài giải thích kiến thức bằng câu hoàn chỉnh, có điểm cần nhớ, kỹ năng, ví dụ ngắn có lời giải và lỗi thường gặp. Môn tính toán phải có công thức, điều kiện và đơn vị. Hình học, vật lí, hoá học cần đề xuất hình minh hoạ đơn giản khi hữu ích.
Không sao chép nguyên văn sách, không bịa ngữ liệu, số liệu hay quy định. Dùng Unicode dễ đọc (x², √a, a/b), không dùng LaTeX.
Trả JSON duy nhất: {"schemaVersion":2,"overview":"3-6 câu","chapters":[{"title":"chương/mạch","lessons":[{"title":"bài/cụm bài","summary":"2-5 câu","keyPoints":["kiến thức cụ thể"],"skills":["kỹ năng"],"formulas":[{"name":"tên","expression":"công thức","note":"điều kiện/đơn vị"}],"examples":[{"question":"ví dụ","solution":"lời giải từng bước"}],"mistakes":["lỗi và cách tránh"],"figure":{"type":"triangle|circle|coordinate|ray|circuit|force|atom|none","title":"tên hình","labels":["A","B","C"],"caption":"mô tả hình"}}]}],"quickReference":[{"title":"nhóm tra cứu","items":["công thức/khái niệm"]}],"studyPlan":["cách ôn"],"parentTips":["cách hỗ trợ"]}.
Yêu cầu 6-14 chương/mạch và tối thiểu 18 bài/cụm bài đối với môn kiến thức chính. Không tạo hình nếu không hữu ích.` },
    { role: 'user', content: `Biên soạn đề cương ôn tập toàn năm môn ${subject}, lớp ${gradeLevel}. Ưu tiên độ chính xác, hệ thống và khả năng tự học.` },
  ], { temperature: 0.2, category: 'CURRICULUM_SUMMARY_V2', route });
  const list = (v, max = 30) => (Array.isArray(v) ? v.map(String).map((x) => x.trim()).filter(Boolean).slice(0, max) : []);
  const formulas = (v) => (Array.isArray(v) ? v : []).slice(0, 20).map((x) => ({ name: String(x?.name || '').trim(), expression: String(x?.expression || '').trim(), note: String(x?.note || '').trim() })).filter((x) => x.name || x.expression);
  const examples = (v) => (Array.isArray(v) ? v : []).slice(0, 6).map((x) => ({ question: String(x?.question || '').trim(), solution: String(x?.solution || '').trim() })).filter((x) => x.question && x.solution);
  const figure = (x) => ({ type: ['triangle','circle','coordinate','ray','circuit','force','atom'].includes(x?.type) ? x.type : 'none', title: String(x?.title || '').trim(), labels: list(x?.labels, 12), caption: String(x?.caption || '').trim() });
  return {
    schemaVersion: 2, overview: String(data.overview || '').trim(),
    chapters: (Array.isArray(data.chapters) ? data.chapters : []).slice(0, 16).map((chapter) => ({
      title: String(chapter?.title || '').trim(),
      lessons: (Array.isArray(chapter?.lessons) ? chapter.lessons : []).slice(0, 20).map((x) => ({
        title: String(x?.title || '').trim(), summary: String(x?.summary || '').trim(), keyPoints: list(x?.keyPoints), skills: list(x?.skills),
        formulas: formulas(x?.formulas), examples: examples(x?.examples), mistakes: list(x?.mistakes), figure: figure(x?.figure),
      })).filter((x) => x.title),
    })).filter((x) => x.title && x.lessons.length),
    quickReference: (Array.isArray(data.quickReference) ? data.quickReference : []).slice(0, 20).map((x) => ({ title: String(x?.title || '').trim(), items: list(x?.items) })).filter((x) => x.title && x.items.length),
    studyPlan: list(data.studyPlan, 20), parentTips: list(data.parentTips, 20),
  };
}

export async function generateAnswerKey({ items, subject, gradeLevel, locale = 'vi', route }) {
  const system = `You are an experienced${subject ? ` ${subject}` : ''} teacher${gradeLevel ? ` (grade ${gradeLevel})` : ''} writing the official answer key and grading guide ("Hướng dẫn chấm và đáp án") of a Vietnamese school exam.
Solve every question yourself carefully and correctly; double-check calculations.
For objective questions (single_choice, multiple_choice, true_false, short_answer): give only the final answer — the option letter(s) like "C" or "A, C", "Đúng"/"Sai", or the short value using a decimal comma like "7,5".
For essay questions: write the grading guide as ordered steps. Each step is one line of the solution (key transformations, results, conclusions) followed by the points awarded for that step.
Step points must be multiples of 0.25 and MUST add up exactly to the question's max points. If the question has parts a), b), c)... start each part's first step with "a) ", "b) "...; when the question states the points of a part, the steps of that part must add up to it.
Write math in plain Unicode text (x², √, ≤, ⊥, ∠, π, fractions like 3/5), no LaTeX, no Markdown, no caret powers (write x² not x^2).
Do NOT write the points inside the step content (the points go only in the "points" field).
Write in ${langName(locale)}.
Return JSON: {"answers":[{"id":"<question id>","answer":"<text>"}],"essays":[{"id":"<question id>","steps":[{"content":"<text>","points":<number>}]}]}`;
  const text = items.map(describeQuestion).join('\n\n');
  const data = await chatJson([
    { role: 'system', content: system },
    { role: 'user', content: `Questions:\n\n${text}` },
  ], { temperature: 0.1, category: 'ANSWER_KEY', route });
  const answers = {};
  for (const a of Array.isArray(data.answers) ? data.answers : []) {
    if (a?.id != null && a.answer != null) answers[String(a.id)] = String(a.answer).trim();
  }
  const essays = {};
  for (const e of Array.isArray(data.essays) ? data.essays : []) {
    const steps = (Array.isArray(e?.steps) ? e.steps : [])
      .map((s) => ({ content: String(s?.content ?? '').trim(), points: Math.max(0, round2(Number(s?.points) || 0)) }))
      .filter((s) => s.content);
    if (e?.id != null && steps.length) essays[String(e.id)] = steps;
  }
  return { answers, essays };
}

/**
 * "Chấm bài tự do": học sinh / phụ huynh chụp ảnh bài làm (có thể kèm đề, đáp án). AI đọc bài,
 * tự giải nếu không có đáp án, chấm ước lượng thang 10 và phân tích để em tự ôn tập.
 */
export async function selfGradeWork({ images, subject, gradeLevel, note, locale = 'vi', route }) {
  const system = `You are a patient, encouraging and accurate tutor for Vietnamese school students${subject ? ` (subject: ${subject})` : ''}${gradeLevel ? ` (grade ${gradeLevel})` : ''}.
The user (a student or a parent) uploads photos of a student's homework or test. The photos may contain the questions, the student's handwritten answers, and sometimes an answer key.
Tasks:
1. Read (OCR) every question and the student's answer, including math notation.
2. For each question decide the correct answer. Use the answer key if it appears in the photos or in the user's note; otherwise solve it yourself carefully, step by step.
3. Grade each answer with partial credit. If the test shows points per question use them; otherwise split 10 points evenly.
4. For EVERY question first write "solution": the full worked solution, step by step, ending with a final sentence that states the result ("Kết quả: ..."). Only after solving fill "correct_answer", "verdict" and "score". Then write "explanation": what the student did right or wrong and how to fix it, in complete sentences a student of that grade understands. Never stop a solution or an explanation in the middle; if a question is too long, shorten the steps but always reach the final result.
5. Summarise strengths, weaknesses and concrete next study steps. Be honest when a part of the photo is unreadable and do not invent answers you cannot read.
6. A question you cannot grade (unreadable, or the question itself is missing and cannot be inferred) gets verdict "unreadable", score null and max_score null, and is EXCLUDED from total_score, max_score and score_10 (score_10 = total_score / max_score * 10 over gradable questions only).
Write all text in ${langName(locale)}.
${FEEDBACK_MATH}
Return JSON only:
{"subject":"<detected subject>","grade_level":"<detected grade or empty>",
 "questions":[{"label":"<e.g. Câu 1a>","question":"<short question text>","student_answer":"<as read>","solution":"<worked solution, step by step, ending with the result>","correct_answer":"<correct answer>","verdict":"correct|partial|wrong|unreadable","score":<number>,"max_score":<number>,"explanation":"<what is right/wrong and how to fix>"}],
 "total_score":<number>,"max_score":<number>,"score_10":<0..10, 0.25 steps>,
 "summary":"<2-3 sentences overall>","strengths":["..."],"weaknesses":["..."],"advice":["<next study step>"],"readability":"good|partial|poor"}`;
  const content = [{ type: 'text', text: `Please grade this work.${note ? `\nNote from the user (may contain the question or the answer key): ${note}` : ''}` }];
  for (const url of images) content.push({ type: 'image_url', image_url: { url, detail: 'high' } });
  const data = await chatJson([{ role: 'system', content: system }, { role: 'user', content }], { category: 'SELF_GRADING', route, temperature: 0.1 });
  const num = (v) => (Number.isFinite(Number(v)) ? round2(Number(v)) : null);
  const questions = (Array.isArray(data.questions) ? data.questions : []).slice(0, 80).map((q) => {
    const expl = tidyMath(q.explanation || '').trim();
    const sol = tidyMath(q.solution || '').trim();
    const verdict = ['correct', 'partial', 'wrong', 'unreadable'].includes(q.verdict) ? q.verdict : 'partial';
    // Lời giải từng bước luôn kèm theo khi bài chưa đúng, để em thấy được kết quả cuối cùng.
    const explanation = [expl, verdict !== 'correct' && sol && !expl.includes(sol) ? `Lời giải: ${sol}` : ''].filter(Boolean).join('\n');
    return {
      label: String(q.label || ''), question: tidyMath(q.question || ''), student_answer: tidyMath(q.student_answer ?? ''),
      correct_answer: tidyMath(q.correct_answer ?? ''), verdict,
      score: num(q.score), max_score: num(q.max_score), explanation,
    };
  });
  const list = (v) => (Array.isArray(v) ? v.map((x) => tidyMath(x)).filter(Boolean).slice(0, 10) : []);
  for (const q of questions) if (q.verdict === 'unreadable') { q.score = null; q.max_score = null; }
  // Tự tính lại tổng điểm từ các câu chấm được (không tin hoàn toàn phép cộng của AI).
  const graded = questions.filter((q) => q.score != null && q.max_score > 0);
  if (graded.length) {
    data.total_score = graded.reduce((n, q) => n + Math.min(q.score, q.max_score), 0);
    data.max_score = graded.reduce((n, q) => n + q.max_score, 0);
    data.score_10 = Math.round((data.total_score / data.max_score) * 40) / 4;
  }
  const score10 = num(data.score_10);
  return {
    subject: String(data.subject || subject || ''), grade_level: String(data.grade_level || gradeLevel || ''),
    questions, total_score: num(data.total_score), max_score: num(data.max_score),
    score_10: score10 == null ? null : Math.min(10, Math.max(0, score10)),
    summary: tidyMath(data.summary || ''), strengths: list(data.strengths), weaknesses: list(data.weaknesses), advice: list(data.advice),
    readability: ['good', 'partial', 'poor'].includes(data.readability) ? data.readability : 'partial',
  };
}

/** Tư vấn sau một lượt tự ôn trực tuyến dựa trên điểm từng câu. */
export async function adviseSelfStudy({ exam, scores, score, max, route }) {
  const data = await chatJson([
    { role: 'system', content: `Bạn là gia sư khích lệ và chính xác. Dựa duy nhất trên kết quả từng câu, hãy nhận xét ngắn gọn bằng tiếng Việt, chỉ ra điểm mạnh, phần cần ôn và hành động học tiếp theo. Không bịa dữ liệu. ${FEEDBACK_MATH} Trả JSON: {"summary":"...","strengths":["..."],"weaknesses":["..."],"advice":["..."]}` },
    { role: 'user', content: JSON.stringify({ title: exam.title, subject: exam.subject, grade: exam.gradeLevel, score, max, scores }) },
  ], { category: 'SELF_STUDY_ADVICE', route, temperature: 0.2 });
  const list=(x)=>(Array.isArray(x)?x.map((v)=>tidyMath(v)).filter(Boolean).slice(0,8):[]);
  return { summary:tidyMath(data.summary||''),strengths:list(data.strengths),weaknesses:list(data.weaknesses),advice:list(data.advice) };
}
