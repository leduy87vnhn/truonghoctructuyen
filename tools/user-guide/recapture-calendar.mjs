import { chromium } from 'playwright-core';
import path from 'node:path';

const root = path.resolve('artifacts', 'user-guide');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true });
const context = await browser.newContext({ storageState: path.join(root, 'storage-state.json'), viewport: { width: 1440, height: 900 }, locale: 'vi-VN' });
const page = await context.newPage();
await page.goto('http://lophoctructuyen.com.vn:8602/calendar', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Giáo án' }).click();
await page.waitForTimeout(1000);
await page.screenshot({ path: path.join(root, 'screenshots', '13-lich-day.png'), fullPage: true });
await browser.close();
