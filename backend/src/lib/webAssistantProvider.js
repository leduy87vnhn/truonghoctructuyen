// F09 Web Assistant: AI routing (LOCAL_FIRST / LOCAL_ONLY / OPENAI_ONLY)
// Local LLM must be OpenAI-compatible (/v1/chat/completions).
import OpenAI from 'openai';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { searchKnowledgeDocuments } from './knowledgeBase.js';
import { consumeAiQuota, refundAiQuota } from './subscriptionPolicy.js';

// In-process circuit breaker — resets on server restart; acceptable for single-instance MVP.
const CB = {
  local: { failures: 0, openAt: null },
  openai: { failures: 0, openAt: null },
};
const CB_THRESHOLD = 3;
const CB_RETRY_MS = 30_000;
const CB_WINDOW_MS = 60_000;
let cbWindowStart = Date.now();

function resetWindowIfNeeded() {
  if (Date.now() - cbWindowStart >= CB_WINDOW_MS) {
    CB.local.failures = 0;
    CB.openai.failures = 0;
    cbWindowStart = Date.now();
  }
}

function isCircuitOpen(provider) {
  resetWindowIfNeeded();
  const s = CB[provider];
  if (!s.openAt) return false;
  if (Date.now() - s.openAt >= CB_RETRY_MS) {
    s.openAt = null; // Allow one probe
    return false;
  }
  return true;
}

function recordFailure(provider) {
  resetWindowIfNeeded();
  const s = CB[provider];
  s.failures++;
  if (s.failures >= CB_THRESHOLD) s.openAt = Date.now();
}

function recordSuccess(provider) {
  CB[provider].failures = 0;
  CB[provider].openAt = null;
}

/** Returns the latest active config row, or ENV-based defaults. */
export async function getActiveConfig() {
  const { rows } = await query('SELECT * FROM wa_config_versions ORDER BY created_at DESC LIMIT 1');
  if (rows[0]) return rows[0];
  return {
    id: null,
    mode: 'LOCAL_FIRST',
    local_url: config.localAi.baseURL,
    local_model: config.localAi.model,
    cloud_model: config.openai.model,
    timeout_ms: 15000,
    fallback_enabled: true,
    limits_json: {},
  };
}

const VI_STOP_WORDS = new Set(['cach', 'cho', 'co', 'cua', 'de', 'duoc', 'gi', 'khi', 'la', 'lam', 'mot', 'nao', 'nhu', 'sao', 'the', 'thi', 'toi', 'tren', 'va', 'vao', 'voi']);

export function normalizeSearchText(value = '') {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

export function rankKbDocuments(documents, question, routeKey = '') {
  const normalizedQuestion = normalizeSearchText(question);
  const terms = [...new Set(normalizedQuestion.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((term) => term.length >= 2 && !VI_STOP_WORDS.has(term)))];
  if (!terms.length) return [];
  return documents.map((doc) => {
    const title = normalizeSearchText(doc.title || '');
    const keywords = normalizeSearchText((doc.keywords || []).join(' '));
    const body = normalizeSearchText(doc.body || '');
    const slug = normalizeSearchText(doc.slug || '');
    let score = routeKey && doc.route_key === routeKey ? 20 : 0;
    for (const term of terms) {
      if (title.includes(term)) score += 9;
      if (keywords.includes(term)) score += 7;
      if (slug.includes(term)) score += 4;
      if (body.includes(term)) score += 2;
    }
    if (title && normalizedQuestion.includes(title)) score += 18;
    return { ...doc, _score: score };
  }).filter((doc) => doc._score > 0)
    .sort((a, b) => b._score - a._score || Number(a.slide_number || 0) - Number(b.slide_number || 0))
    .slice(0, 5);
}

/** Hybrid Vietnamese retrieval over the published guide. */
export async function searchKb(question, roleScope, routeKey) {
  const { rows } = await query(
    `SELECT av.id, av.body, av.title, av.reference_label, av.source_document,
            av.source_url, av.slide_number, a.slug, a.route_key, a.keywords
     FROM wa_articles a
     JOIN wa_article_versions av ON av.id = a.current_version_id
     WHERE a.status = 'PUBLISHED'
       AND (a.role_scope = 'ALL' OR a.role_scope = $1)
       AND ($2 = '' OR a.route_key = '' OR a.route_key = $2)
       AND av.source_document IS NOT NULL
     ORDER BY av.published_at DESC`,
    [roleScope, routeKey],
  );
  // The optional document library must never make the built-in user guide unavailable.
  const knowledgeDocs = await searchKnowledgeDocuments(question).catch((err) => {
    console.error('[web-assistant] knowledge retrieval failed:', err);
    return [];
  });
  const guideDocs = rankKbDocuments(rows, question, routeKey);
  return [...guideDocs, ...knowledgeDocs]
    .sort((a, b) => Number(b._score || 0) - Number(a._score || 0))
    .slice(0, 5);
}

function toReference(doc, index) {
  return {
    index: index + 1,
    articleVersionId: doc.id,
    title: doc.title || doc.slug,
    referenceLabel: doc.reference_label,
    documentTitle: doc.source_document,
    documentUrl: doc.source_url,
    slideNumber: doc.slide_number,
    routeKey: doc.route_key,
    category: doc.category || 'USER_GUIDE',
    documentNumber: doc.document_number || null,
    issuer: doc.issuer || null,
    officialSourceUrl: doc.official_source_url || null,
  };
}

function roleLabel(roleScope) {
  if (roleScope === 'teacher') return 'giáo viên';
  if (roleScope === 'student') return 'học sinh';
  if (roleScope === 'parent') return 'phụ huynh';
  return 'người dùng';
}

function buildMessages(question, roleScope, kbDocs) {
  const system = kbDocs.length
    ? `Bạn là AI Chat thân thiện của Lớp Học Trực Tuyến dành cho ${roleLabel(roleScope)}. Hãy trả lời bằng tiếng Việt. Nếu câu hỏi liên quan đến cách sử dụng website, giáo dục hoặc văn bản trong nguồn, hãy ưu tiên nguồn được cung cấp và dẫn [1], [2] ngay sau nhận định tương ứng; không bịa thao tác, nội dung hay hiệu lực. Nếu câu hỏi không liên quan đến nguồn (ví dụ chào hỏi, kiến thức phổ thông, lên ý tưởng hoặc trò chuyện thông thường), vẫn trả lời hữu ích như một trợ lý AI tổng quát và không gắn nguồn khi nguồn không hỗ trợ câu trả lời. Với vấn đề pháp lý, y tế, tài chính hoặc an toàn có tính rủi ro cao, nêu giới hạn và khuyến nghị kiểm tra nguồn/chuyên gia phù hợp. Không hỗ trợ hành vi gây hại và không yêu cầu hoặc nhắc lại dữ liệu cá nhân, mật khẩu hay thông tin nhạy cảm.`
    : `Bạn là AI Chat thân thiện của Lớp Học Trực Tuyến dành cho ${roleLabel(roleScope)}. Hãy trò chuyện và trả lời hữu ích như một trợ lý AI tổng quát, bằng tiếng Việt. Có thể chào hỏi, giải thích kiến thức, hỗ trợ ý tưởng và công việc giáo dục. Không tuyên bố rằng câu trả lời dựa trên thư viện tài liệu khi không có nguồn được cung cấp. Không bịa quy định pháp luật hiện hành; với câu hỏi pháp lý cần nguồn chính thức, nói rõ chưa tìm thấy tài liệu trong thư viện và đề nghị người dùng kiểm tra văn bản có hiệu lực. Không yêu cầu hoặc nhắc lại dữ liệu cá nhân, mật khẩu hay thông tin nhạy cảm.`;
  const msgs = [{ role: 'system', content: system }];
  if (kbDocs.length) {
    msgs.push({
      role: 'user',
      content: `Các đoạn được truy xuất từ tài liệu hướng dẫn:\n${kbDocs.map((d, i) => `[${i + 1}] ${d.reference_label || d.title || d.slug}\n${d.body}`).join('\n\n---\n\n')}`,
    });
    msgs.push({ role: 'assistant', content: 'Tôi đã đọc tài liệu hướng dẫn và sẵn sàng trả lời.' });
  }
  msgs.push({ role: 'user', content: question });
  return msgs;
}

async function callLocal(cfg, messages) {
  if (!cfg.local_url) {
    const e = new Error('LOCAL_NOT_CONFIGURED');
    e.code = 'LOCAL_NOT_CONFIGURED';
    throw e;
  }
  const client = new OpenAI({
    apiKey: config.localAi.token || 'ollama',
    baseURL: cfg.local_url,
    timeout: cfg.timeout_ms || 15000,
  });
  const start = Date.now();
  const res = await client.chat.completions.create({
    model: cfg.local_model || config.localAi.model || 'local-default',
    messages,
    max_tokens: 1024,
    stream: false,
  });
  return {
    text: res.choices[0]?.message?.content || '',
    latency: Date.now() - start,
    tokens: res.usage?.total_tokens ?? null,
  };
}

async function callOpenAI(cfg, messages) {
  if (!config.openai.apiKey) {
    const e = new Error('OPENAI_NOT_CONFIGURED');
    e.code = 'OPENAI_NOT_CONFIGURED';
    throw e;
  }
  const client = new OpenAI({ apiKey: config.openai.apiKey, baseURL: config.openai.baseURL });
  const start = Date.now();
  try {
    const res = await client.chat.completions.create({
      model: cfg.cloud_model || config.openai.model,
      messages,
      max_completion_tokens: 2048,
    });
    return {
      text: res.choices[0]?.message?.content || '',
      latency: Date.now() - start,
      tokens: res.usage?.total_tokens ?? null,
    };
  } catch (err) {
    console.error('[web-assistant] OpenAI request failed:', {
      model: cfg.cloud_model || config.openai.model,
      status: err?.status ?? null,
      code: err?.code ?? err?.error?.code ?? 'UNKNOWN',
      type: err?.type ?? err?.error?.type ?? null,
      message: String(err?.message || 'Unknown OpenAI error').slice(0, 500),
    });
    throw err;
  }
}

/** True when the error is a connection/infrastructure failure eligible for fallback. */
function isFallbackEligible(err) {
  if (!err) return false;
  const status = err.status ?? err.statusCode ?? 0;
  if (status >= 502 && status <= 504) return true;
  const code = err.cause?.code ?? err.code ?? '';
  if (['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'ECONNABORTED'].includes(code)) return true;
  return err.name === 'APIConnectionTimeoutError' || /timed?\s*out/i.test(err.message || '');
}

const STATIC_FALLBACK = 'Dịch vụ hỗ trợ tạm thời không khả dụng. Vui lòng liên hệ hỗ trợ hoặc thử lại sau.';

/**
 * Route a question through the configured AI providers.
 * Returns { answer, runs, articleVersionIds }.
 * Never throws — all errors produce a user-facing message.
 */
export async function routeQuestion({ question, roleScope, routeKey = '', accountId } = {}) {
  const cfg = await getActiveConfig();
  let policy = null;
  if (accountId) {
    policy = await consumeAiQuota({ query }, { accountId, capability: 'WEB_ASSISTANT' });
    cfg.mode = policy.provider === 'LOCAL' ? 'LOCAL_ONLY' : 'OPENAI_ONLY';
    if (policy.provider === 'LOCAL') cfg.local_model = policy.model || config.localAi.model;
    if (policy.provider === 'OPENAI') cfg.cloud_model = policy.model || config.openai.model;
  }
  let result;
  try {
    result = await answerQuestion({ question, roleScope, routeKey, cfg });
  } catch (err) {
    if (policy) await refundAiQuota({ query }, policy);
    throw err;
  }
  const aiAnswered = result.runs.some((run) => run.status === 'OK');
  // Không có lượt gọi AI nào thành công (lỗi / câu hỏi rỗng) → hoàn lại lượt.
  if (policy && !aiAnswered) await refundAiQuota({ query }, policy);
  // Câu hỏi ngoài tài liệu (chào hỏi, kiến thức chung): AI không trích [n] → không gắn nguồn không liên quan.
  if (aiAnswered && result.references?.length) {
    const cited = new Set([...String(result.answer || '').matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
    result.references = result.references.filter((r) => cited.has(r.index));
    const keep = new Set(result.references.map((r) => r.articleVersionId));
    result.articleVersionIds = result.articleVersionIds.filter((id) => keep.has(id));
  }
  return result;
}

async function answerQuestion({ question, roleScope, routeKey, cfg }) {
  const sanitized = question
    .slice(0, config.webAssistant.maxQuestionLen)
    .replace(/<[^>]*>/g, '')
    .trim();
  if (!sanitized) return { answer: 'Vui lòng nhập câu hỏi.', runs: [], articleVersionIds: [] };

  const kbDocs = await searchKb(sanitized, roleScope, routeKey).catch((err) => {
    console.error('[web-assistant] guide retrieval failed:', err);
    return [];
  });
  const articleVersionIds = kbDocs.map((d) => d.id);
  const references = kbDocs.map(toReference);
  const messages = buildMessages(sanitized, roleScope, kbDocs);
  const runs = [];

  const makeRun = (provider, status, err, latency, tokens) => ({
    provider,
    status,
    error_code: err ? (err.code ?? err.message?.slice(0, 100) ?? 'UNKNOWN') : null,
    latency_ms: latency ?? 0,
    token_count: tokens ?? null,
    config_version_id: cfg.id,
  });

  // --- LOCAL_ONLY ---
  if (cfg.mode === 'LOCAL_ONLY') {
    if (!cfg.local_url) {
      runs.push(makeRun('LOCAL', 'ERROR', { code: 'LOCAL_NOT_CONFIGURED' }, 0, null));
      return { answer: STATIC_FALLBACK, runs, articleVersionIds, references };
    }
    if (isCircuitOpen('local')) {
      runs.push(makeRun('LOCAL', 'CIRCUIT_OPEN', null, 0, null));
      return { answer: STATIC_FALLBACK, runs, articleVersionIds, references };
    }
    try {
      const r = await callLocal(cfg, messages);
      recordSuccess('local');
      runs.push(makeRun('LOCAL', 'OK', null, r.latency, r.tokens));
      return { answer: r.text, runs, articleVersionIds, references };
    } catch (err) {
      recordFailure('local');
      runs.push(makeRun('LOCAL', 'ERROR', err, 0, null));
      return { answer: STATIC_FALLBACK, runs, articleVersionIds, references };
    }
  }

  // --- OPENAI_ONLY ---
  if (cfg.mode === 'OPENAI_ONLY') {
    try {
      const r = await callOpenAI(cfg, messages);
      runs.push(makeRun('OPENAI', 'OK', null, r.latency, r.tokens));
      return { answer: r.text, runs, articleVersionIds, references };
    } catch (err) {
      runs.push(makeRun('OPENAI', 'ERROR', err, 0, null));
      return { answer: STATIC_FALLBACK, runs, articleVersionIds, references };
    }
  }

  // --- LOCAL_FIRST (default) ---
  let localEligibleForFallback = false;
  if (cfg.local_url && !isCircuitOpen('local')) {
    try {
      const r = await callLocal(cfg, messages);
      recordSuccess('local');
      runs.push(makeRun('LOCAL', 'OK', null, r.latency, r.tokens));
      return { answer: r.text, runs, articleVersionIds, references };
    } catch (err) {
      recordFailure('local');
      localEligibleForFallback = isFallbackEligible(err);
      runs.push(makeRun('LOCAL', localEligibleForFallback ? 'FALLBACK' : 'ERROR', err, 0, null));
      if (!localEligibleForFallback || !cfg.fallback_enabled) {
        const staticAnswer = kbDocs.length
          ? `Dựa trên hướng dẫn có sẵn:\n\n${kbDocs.map((d) => d.body).join('\n\n').slice(0, 1500)}`
          : STATIC_FALLBACK;
        return { answer: staticAnswer, runs, articleVersionIds, references };
      }
    }
  } else if (!cfg.local_url) {
    localEligibleForFallback = true; // No local configured → use cloud directly
  }

  // Fall through to OpenAI
  try {
    const r = await callOpenAI(cfg, messages);
    runs.push(makeRun('OPENAI', 'OK', null, r.latency, r.tokens));
    return { answer: r.text, runs, articleVersionIds, references };
  } catch (err) {
    runs.push(makeRun('OPENAI', 'ERROR', err, 0, null));
    const staticAnswer = kbDocs.length
      ? `Dựa trên hướng dẫn có sẵn:\n\n${kbDocs.map((d) => d.body).join('\n\n').slice(0, 1500)}`
      : STATIC_FALLBACK;
    return { answer: staticAnswer, runs, articleVersionIds, references };
  }
}

/** Returns the in-process circuit breaker state (for /health). */
export function getCircuitState() {
  return {
    local: { failures: CB.local.failures, open: CB.local.openAt !== null },
    openai: { failures: CB.openai.failures, open: CB.openai.openAt !== null },
  };
}
