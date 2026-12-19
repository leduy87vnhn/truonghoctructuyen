// Chụp ảnh màn hình cho tài liệu hướng dẫn từ môi trường LOCAL có dữ liệu demo
// (không tạo dữ liệu trên production).
//
//   GUIDE_WEB=http://localhost:5180 GUIDE_API=http://localhost:4100/api \
//   GUIDE_ACCOUNTS=path/to/accounts.json node capture-guide.mjs [tên-ảnh ...]
//
// accounts.json (không commit): { "teacher": {"email","password"}, "student": {...}, "parent": {...}, "admin": {...},
//   "classId": "...", "assignmentId": "...", "submissionId": "...", "examId": "..." }
// Ảnh → artifacts/user-guide/screenshots/<tên>.png (1440×900). Footer có email cá nhân bị ẩn.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { SHOTS } from './guide-content.mjs';

const WEB = process.env.GUIDE_WEB || 'http://localhost:5180';
const API = process.env.GUIDE_API || 'http://localhost:4100/api';
const acc = JSON.parse(fs.readFileSync(process.env.GUIDE_ACCOUNTS, 'utf8'));
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const OUT = path.join(ROOT, 'artifacts', 'user-guide', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const only = new Set(process.argv.slice(2));
const HIDE = '.site-footer{display:none!important} .welcome-splash{display:none!important}';

const browser = await chromium.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pages = {};
async function pageFor(role) {
  if (pages[role]) return pages[role];
  const a = acc[role];
  const token = a ? (await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: a.email, password: a.password }) })).json()).token : null;
  const mobile = role.endsWith('-mobile');
  const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: mobile ? 2 : 1.25, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', hasTouch: mobile });
  await ctx.addInitScript(({ token, css }) => {
    if (token) localStorage.setItem('tw.token', token);
    localStorage.setItem('tw.lang', 'vi');
    sessionStorage.setItem('tw.welcome', '1');
    document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); });
  }, { token, css: HIDE });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(`[${role}] pageerror`, e.message));
  pages[role] = p;
  return p;
}
const fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => acc[k] || '');

for (const shot of SHOTS) {
  if (only.size && !only.has(shot.file)) continue;
  const p = await pageFor(shot.role);
  try {
    await p.goto(WEB + fill(shot.route), { waitUntil: 'networkidle' });
    await p.waitForTimeout(900);
    for (const step of shot.steps || []) {
      if (step.click) await p.getByText(step.click, { exact: !!step.exact }).first().click();
      if (step.role) await p.getByRole(step.role[0], { name: step.role[1] }).first().click();
      if (step.css) await p.locator(step.css).first().click();
      if (step.fill) await p.locator(step.fill[0]).first().fill(step.fill[1]);
      if (step.scroll) await p.evaluate((t) => { const el = [...document.querySelectorAll('h1,h2,h3,b,div,span,label')].find((e) => e.children.length === 0 && e.textContent.includes(t)); el?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); }, step.scroll);
      await p.waitForTimeout(step.wait ?? 700);
    }
    await p.mouse.move(5, 895);
    await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(OUT, `${shot.file}.png`), fullPage: false });
    console.log('✔', shot.file);
  } catch (e) {
    console.log('✘', shot.file, e.message.split('\n')[0]);
  }
}
await browser.close();
