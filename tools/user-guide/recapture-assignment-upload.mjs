import { chromium, request } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const secrets = Object.fromEntries((await readFile(path.join(root, 'test/assignment-branches/.env.test.local'), 'utf8'))
  .split(/\r?\n/).filter(Boolean).map((line) => line.split(/=(.*)/s).slice(0, 2)));
const origin = 'https://lophoctructuyen.com.vn';
const client = await request.newContext({ ignoreHTTPSErrors: true });
const login = await client.post(`${origin}/api/auth/login`, { data: { identifier: secrets.TEST_EMAIL, password: secrets.TEST_PASSWORD } });
if (!login.ok()) throw new Error(`Test login failed: ${login.status()}`);
const { token } = await login.json();
const headers = { Authorization: `Bearer ${token}` };
const me = await client.get(`${origin}/api/auth/me`, { headers });
if (!me.ok()) throw new Error(`Current user failed: ${me.status()}`);
const workspace = (await me.json()).workspaces.find((item) => item.type === 'personal');
if (!workspace) throw new Error('Test workspace was not found');
headers['X-Workspace-Id'] = workspace.id;
const response = await client.get(`${origin}/api/v1/assignments?status=DRAFT`, { headers });
if (!response.ok()) throw new Error(`Assignment list failed: ${response.status()}`);
const assignment = (await response.json()).find((item) => item.title?.startsWith('Codex test upload'));
if (!assignment) throw new Error('Upload test assignment was not found');
const detail = await client.get(`${origin}/api/v1/assignments/${assignment.id}`, { headers });
if (!detail.ok()) throw new Error(`Assignment detail failed: ${detail.status()}`);
const data = await detail.json();
const current = data.questions.filter((q) => q.version_id === data.current_version_id);
if (!current.length || current.some((q) => /\$/.test(`${q.content?.text || ''}${q.answer_key?.text || ''}${q.rubric || ''}`)
  || /^\["/.test(q.answer_key?.text || '') || ['true', 'false'].includes(q.answer_key?.text))) {
  throw new Error('Raw AI notation is still visible in the upload draft');
}
const browser = await chromium.launch({ executablePath: process.env.CHROME || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await page.addInitScript((value) => localStorage.setItem('tw.token', value), token);
  await page.goto(`${origin}/assignments/${assignment.id}`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(root, 'test/assignment-branches/screenshots/upload-02-result.png'), fullPage: true });
  console.log(`Verified ${current.length} questions and recaptured the upload draft.`);
} finally {
  await browser.close();
  await client.dispose();
}
