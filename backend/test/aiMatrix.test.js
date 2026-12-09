import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { parseMatrixWorkbook } from '../src/modules/ai.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('parses every chapter allocation from the provided matrix template', async () => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path.resolve(here, '../../templates/Ma_tran_va_dac_ta_de_kiem_tra_Template.xlsx'));
  const result = parseMatrixWorkbook(workbook);

  assert.equal(new Set(result.requirements.map((item) => item.chapter)).size, 5);
  assert.equal(result.requirements.reduce((sum, item) => sum + item.count, 0), 23);
  assert.equal(result.totalScore, 10);
  assert.match(result.sourceText, /Chương I\. Đa thức/);
  assert.match(result.sourceText, /Đơn thức, đa thức nhiều biến/);
});

test('supports a variable number of content rows and count labels mixed with text', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Ma trận');
  sheet.addRow(['TT', 'Chương / Chủ đề', 'Nội dung / đơn vị kiến thức', 'Nhiều lựa chọn', 'Nhiều lựa chọn']);
  sheet.addRow(['TT', 'Chương / Chủ đề', 'Nội dung / đơn vị kiến thức', 'Biết', 'Hiểu']);
  const labels = ['1 câu', '1 ý', '1 bài', 'một câu', '1 câu hỏi', '1 ý nhỏ', '1 bài tập'];
  labels.forEach((label, index) => sheet.addRow([index + 1, `Chương ${index + 1}`, `Nội dung ${index + 1}`, `${label}\n(2 điểm)`, null]));
  sheet.addRow(['Tổng số câu / ý', null, null, '7 câu', 0]);
  sheet.addRow(['Tổng số điểm', null, null, 14, 14]);

  const result = parseMatrixWorkbook(workbook);
  assert.equal(new Set(result.requirements.map((item) => item.chapter)).size, 7);
  assert.equal(result.requirements.reduce((sum, item) => sum + item.count, 0), 7);
  assert.equal(result.totalScore, 14);
  assert.ok(result.warnings.some((warning) => warning.includes('lớn hơn 10')));
});
