import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { loadMatrixWorkbook, parseMatrixWorkbook } from '../src/modules/ai.js';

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

test('repairs non-standard OOXML namespace and content-type metadata', async () => {
  const source = new ExcelJS.Workbook();
  const sheet = source.addWorksheet('Ma trận');
  sheet.addRow(['TT', 'Chương / Chủ đề', 'Nội dung / đơn vị kiến thức', 'Nhiều lựa chọn', 'Nhiều lựa chọn']);
  sheet.addRow(['TT', 'Chương / Chủ đề', 'Nội dung / đơn vị kiến thức', 'Biết', 'Hiểu']);
  sheet.addRow([1, 'Chương I', 'Nội dung I', '1 câu (10 điểm)', null]);
  sheet.addRow(['Tổng số câu / ý', null, null, 1, 0]);
  sheet.addRow(['Tổng số điểm', null, null, 10, 10]);
  const zip = await JSZip.loadAsync(await source.xlsx.writeBuffer());
  const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
  const typesFile = zip.file('[Content_Types].xml');
  let types = await typesFile.async('string');
  types = types.replace(new RegExp(`<Override PartName="/xl/workbook.xml" ContentType="${workbookType}"\\s*/>`), `<Default Extension="xml" ContentType="${workbookType}"/>`);
  zip.file('[Content_Types].xml', types);
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || !/^xl\/(workbook|worksheets\/sheet\d+|styles|sharedStrings)\.xml$/i.test(name)) continue;
    let xml = await entry.async('string');
    if (!xml.includes('http://schemas.openxmlformats.org/spreadsheetml/2006/main')) continue;
    xml = xml
      .replace('xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')
      .replace(/<(\/?)([A-Za-z][\w-]*)(?=[\s/>])/g, '<$1x:$2');
    zip.file(name, xml);
  }
  const malformed = await zip.generateAsync({ type: 'nodebuffer' });
  const repaired = await loadMatrixWorkbook(malformed);
  const result = parseMatrixWorkbook(repaired);
  assert.equal(result.requirements.length, 1);
  assert.equal(result.totalScore, 10);
});
