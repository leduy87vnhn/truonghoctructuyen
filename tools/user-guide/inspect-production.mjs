import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';

const base = 'http://lophoctructuyen.com.vn:8602';
const out = path.resolve('artifacts', 'user-guide', 'screenshots');
await fs.mkdir(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' });
const page = await context.newPage();
page.on('console', (msg) => console.log('[browser]', msg.type(), msg.text()));
page.on('pageerror', (err) => console.log('[pageerror]', err.message));

await page.goto(`${base}/register`, { waitUntil: 'networkidle', timeout: 30000 });
await page.screenshot({ path: path.join(out, '00-register.png'), fullPage: true });
console.log('URL', page.url());
console.log('TITLE', await page.title());
console.log('INPUTS', await page.locator('input').evaluateAll((els) => els.map((e) => ({ type: e.type, placeholder: e.placeholder, name: e.name }))));
console.log('BUTTONS', await page.locator('button').allTextContents());
console.log('TEXT', (await page.locator('body').innerText()).slice(0, 3000));

await browser.close();
