// Debug: gọi OpenAI 1 lần với prompt nhỏ, in RAW response.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, '../..');
const deployEnv = dotenv.parse(await fsp.readFile(path.join(backendDir, '.env.deploy'), 'utf8'));
const { default: OpenAI } = await import('openai');
const client = new OpenAI({ apiKey: deployEnv.OPENAI_API_KEY, baseURL: deployEnv.OPENAI_BASE_URL || undefined });

// Lấy 1 câu TN thật từ cache lop-1
const cache = JSON.parse(await fsp.readFile(path.join(backendDir, 'scripts/scrape/cache/lop-1/toan.json'), 'utf8'));
const exam = cache.exams[0];
const mcq = exam.questions.find((q) => q.type === 'single_choice');
console.log('Câu hỏi:', mcq.content.slice(0, 100));
console.log('Options:', mcq.options.map((o) => `${o.key}. ${o.text.slice(0, 50)}`).join(' | '));

const prompt = `Chọn đúng 1 phương án cho câu hỏi sau (trắc nghiệm tiếng Việt lớp 1).
Trả về DUY NHẤT một mảng JSON: [{"n":${mcq.number},"answer":"<chữ cái>","reason":"<ngắn gọn>"}]

Câu ${mcq.number}: ${mcq.content}
${mcq.options.map((o) => `${o.key}. ${o.text}`).join('\n')}`;

const res = await client.chat.completions.create({
  model: deployEnv.OPENAI_MODEL || 'gpt-5.4',
  messages: [
    { role: 'system', content: 'Bạn là trợ thủ trích xuất JSON chuẩn.' },
    { role: 'user', content: prompt },
  ],
  max_completion_tokens: 2048,
});
console.log('--- FULL choices[0] ---');
console.log(JSON.stringify(res.choices?.[0], null, 1).slice(0, 3000));
console.log('--- message keys:', Object.keys(res.choices?.[0]?.message ?? {}));
console.log('--- top-level keys:', Object.keys(res));