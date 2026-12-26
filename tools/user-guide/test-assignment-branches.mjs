import { chromium, request } from 'playwright-core';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const output = path.join(root, 'test', 'assignment-branches');
const secrets = Object.fromEntries((await readFile(path.join(output, '.env.test.local'), 'utf8'))
  .split(/\r?\n/).filter(Boolean).map((line) => line.split(/=(.*)/s).slice(0, 2)));
const email = secrets.TEST_EMAIL;
const password = secrets.TEST_PASSWORD;
const origin = 'https://lophoctructuyen.com.vn';
const apiOrigin = `${origin}/api`;
if (!email || !password) throw new Error('Missing test account in test/assignment-branches/.env.test.local');
await mkdir(path.join(output, 'screenshots'), { recursive: true });

const client = await request.newContext({ ignoreHTTPSErrors: true, timeout: 60000 });
const json = async (response) => {
  const body = await response.json().catch(() => ({}));
  if (!response.ok()) throw new Error(`${response.status()} ${JSON.stringify(body)}`);
  return body;
};
if (process.argv.includes('--register')) {
  const response = await client.post(`${apiOrigin}/auth/register`, { data: {
    email, password, fullName: 'Teacher Codex Test', accountType: 'teacher',
    acceptTerms: true, termsVersion: '2026-12-13',
  } });
  if (!response.ok() && response.status() !== 409) await json(response);
  console.log('Test account registration submitted. Activate email in database before capture.');
  await client.dispose();
  process.exit(0);
}

const login = await json(await client.post(`${apiOrigin}/auth/login`, { data: { email, password } }));
const authHeaders = { Authorization: `Bearer ${login.token}` };
const me = await json(await client.get(`${apiOrigin}/auth/me`, { headers: authHeaders }));
const workspace = me.workspaces.find((item) => item.type === 'personal');
if (!workspace) throw new Error('Test teacher has no personal workspace');
authHeaders['X-Workspace-Id'] = workspace.id;
const ctx = () => client.get(`${apiOrigin}/v1/calendar/context`, { headers: authHeaders }).then(json);
if (!(await ctx()).length) {
  await json(await client.post(`${apiOrigin}/classes`, { headers: authHeaders, data: {
    name: 'Lớp kiểm thử Codex', subject: 'Toán', gradeLevel: '8', schoolYear: '2026-2027',
  } }));
}
if (!(await ctx()).length) throw new Error('Could not create test subject class');
if (process.argv.includes('--prepare-delete-check')) {
  const assignmentId = '5c0ba68e-8e6c-4119-bb5c-f80b275b19e9';
  const eligibleUrl = `${apiOrigin}/v1/assignments/${assignmentId}/eligible-recipients`;
  let eligible = await json(await client.get(eligibleUrl, { headers: authHeaders }));
  if (!eligible.length) {
    const subjectClass = (await ctx())[0];
    await json(await client.post(`${apiOrigin}/classes/${subjectClass.physical_class_id}/students`, {
      headers: authHeaders, data: { fullName: 'Học sinh kiểm thử Codex', studentCode: 'CODEX-001' },
    }));
    eligible = await json(await client.get(eligibleUrl, { headers: authHeaders }));
  }
  const detail = await json(await client.get(`${apiOrigin}/v1/assignments/${assignmentId}`, { headers: authHeaders }));
  if (detail.status === 'DRAFT') {
    await json(await client.post(`${apiOrigin}/v1/assignments/${assignmentId}/publish`, {
      headers: authHeaders,
      data: { versionId: detail.versions[0].id, recipientEnrollmentIds: eligible.map((x) => x.enrollment_id), latePolicy: 'BLOCK' },
    }));
  }
  console.log('Dedicated test assignment published with recipients:', eligible.length);
  await client.dispose();
  process.exit(0);
}

const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'vi-VN', ignoreHTTPSErrors: true });
await context.addInitScript(({ token, ws }) => {
  localStorage.setItem('tw.token', token);
  localStorage.setItem('tw.workspace', ws);
}, { token: login.token, ws: workspace.id });
const page = await context.newPage();
const results = [];
const screenshot = (name) => page.screenshot({ path: path.join(output, 'screenshots', name), fullPage: true });
const resumeUpload = process.argv.find((arg) => arg.startsWith('--resume-upload='))?.split('=')[1];
const resumeManual = process.argv.find((arg) => arg.startsWith('--resume-manual='))?.split('=')[1];
if (resumeManual) {
  try {
    await page.goto(`${origin}/assignments/${resumeManual}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Thêm câu' }).click();
    await page.locator('.card-flat').first().locator('textarea').fill('Tính 7 + 5.');
    await page.locator('.card-flat').first().locator('input').nth(1).fill('12');
    await page.getByRole('button', { name: 'Lưu phiên bản mới' }).click();
    await page.getByText('Phiên bản 2', { exact: false }).first().waitFor();
    await screenshot('manual-02-result.png');
    const detail = await json(await client.get(`${apiOrigin}/v1/assignments/${resumeManual}`, { headers: authHeaders }));
    if (detail.questions?.[0]?.content?.text !== 'Tính 7 + 5.') throw new Error('Manual question was not saved');
    await writeFile(path.join(output, 'manual-result.json'), JSON.stringify({ mode: 'manual', url: page.url(), questionCount: 1, status: 'passed' }, null, 2));
  } finally { await browser.close(); await client.dispose(); }
  process.exit(0);
}
if (resumeUpload) {
  try {
    const detail = await json(await client.get(`${apiOrigin}/v1/assignments/${resumeUpload}`, { headers: authHeaders }));
    if (!detail.questions?.length) throw new Error('Uploaded assignment has no questions');
    await page.goto(`${origin}/assignments/${resumeUpload}`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Bản nháp', { exact: true }).first().waitFor({ timeout: 30000 });
    await screenshot('upload-02-result.png');
    results.push({ mode: 'upload', url: page.url(), questionCount: detail.questions.length, status: 'passed' });
    await writeFile(path.join(output, 'upload-result.json'), JSON.stringify(results, null, 2));
  } finally { await browser.close(); await client.dispose(); }
  process.exit(0);
}
const test = async (mode, label, fill) => {
  await page.goto(`${origin}/assignments`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: mode === 'upload' ? 'Tải Bài Giao' : 'Tạo Bài Giao', exact: true }).first().click();
  if (mode === 'ai') await page.getByRole('button', { name: 'AI Tự Động', exact: true }).click();
  await page.getByText('Tiêu đề', { exact: true }).locator('..').locator('input').fill(`Codex test ${label} ${new Date().toISOString().slice(0, 10)}`);
  await fill();
  await screenshot(`${label}-01-form.png`);
  await page.getByRole('button', { name: 'Tạo bản nháp' }).click();
  await page.waitForURL(/\/assignments\/[0-9a-f-]{36}$/, { timeout: 180000 });
  if (await page.getByText('HTTP_502', { exact: true }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Thử lại' }).click();
  }
  await page.getByText('Bản nháp', { exact: true }).first().waitFor();
  const id = page.url().split('/').pop();
  const detail = await json(await client.get(`${apiOrigin}/v1/assignments/${id}`, { headers: authHeaders }));
  if (mode !== 'manual' && !detail.questions?.length) throw new Error(`${mode} saved no questions`);
  if (mode === 'ai' && detail.content_origin !== 'AI') throw new Error('AI assignment is not marked as AI');
  await screenshot(`${label}-02-result.png`);
  results.push({ mode, url: page.url(), questionCount: detail.questions.length, status: 'passed' });
};
try {
  await test('manual', 'manual', async () => {});
  await test('ai', 'ai', async () => {
    await page.getByText('Nội dung kiến thức', { exact: true }).locator('..').locator('textarea').fill('Phép cộng và phép nhân đa thức lớp 8');
    await page.getByText('Số câu', { exact: true }).locator('..').locator('input').fill('1');
  });
  await test('upload', 'upload', async () => {
    await page.locator('input[type=file]').setInputFiles(path.join(root, 'templates', 'BaiTap1.jpg'));
  });
} catch (error) {
  results.push({ status: 'failed', error: String(error), url: page.url() });
  await screenshot('failure.png');
  throw error;
} finally {
  await writeFile(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
  await browser.close();
  await client.dispose();
}
