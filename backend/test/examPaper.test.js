import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { contentBlocks, fmtPoints, mathText } from '../src/lib/examPaper.js';
import { buildExamPaperDocx } from '../src/lib/examPaperDocx.js';
import { buildExamPaperPdf } from '../src/lib/examPaperPdf.js';

test('fmtPoints uses Vietnamese decimal comma', () => {
  assert.equal(fmtPoints(3), '3,0');
  assert.equal(fmtPoints(1.25), '1,25');
  assert.equal(fmtPoints(0.5), '0,5');
});

test('mathText turns caret powers into superscripts', () => {
  assert.equal(mathText('3x^2y^3 + x^{10} - a^n'), '3x²y³ + x¹⁰ - aⁿ');
  assert.equal(mathText('e^{x+1}'), 'e^{x+1}');
});

test('contentBlocks extracts markdown tables', () => {
  const blocks = contentBlocks(['Bảng:', '| A | B |', '|---|---|', '| 1 | 2 |', 'Hỏi?']);
  assert.deepEqual(blocks.map((b) => b.type), ['p', 'table', 'p']);
  assert.deepEqual(blocks[1].rows, [['A', 'B'], ['1', '2']]);
});

const paper = {
  header: { authority: 'UBND PHƯỜNG', school: 'TRƯỜNG', title: 'ĐỀ KIỂM TRA - NĂM HỌC 2026 – 2027', subject: 'MÔN: TOÁN 8', duration: 'Thời gian làm bài: 45 phút ', durationNote: '(không kể thời gian giao đề)' },
  parts: [
    { title: 'PHẦN I. TRẮC NGHIỆM KHÁCH QUAN (1,0 điểm)', sections: [{ title: '1. Trắc nghiệm nhiều lựa chọn (1,0 điểm)', instruction: 'Chọn đáp án đúng.', items: [{ label: 'Câu 1.', lines: ['MD ⊥ AB & 1 < 2?'], note: '', options: [{ id: 'A', text: '1' }, { id: 'B', text: '2' }] }] }] },
    { title: 'PHẦN II. TỰ LUẬN (1,0 điểm)', essays: [{ label: 'Bài 1 (1,0 điểm).', lines: ['a) Tính 1 + 1.'] }] },
  ],
  answers: {
    title: 'HƯỚNG DẪN CHẤM VÀ ĐÁP ÁN ĐỀ KIỂM TRA', subtitle: 'Môn: TOÁN – Lớp 8',
    objective: { title: 'PHẦN I', sections: [{ title: '1. Trắc nghiệm', rowLabel: 'Câu', cells: [{ label: 'Câu 1', answer: 'A' }] }] },
    essay: { title: 'PHẦN II', rows: [{ answerLabel: 'Bài 1', answerPoints: '(1,0 đ)', steps: [{ content: 'a) 1 + 1 = 2', points: '0,5' }, { content: 'Kết luận', points: '0,5' }] }] },
    note: 'Lưu ý',
  },
};

test('DOCX keeps the template header and escapes content', async () => {
  const zip = await JSZip.loadAsync(await buildExamPaperDocx(paper));
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, />UBND PHƯỜNG</);
  assert.match(xml, />TRƯỜNG</);
  assert.doesNotMatch(xml, /VÕ THỊ SÁU|AN BIÊN/);
  assert.match(xml, /MD ⊥ AB &amp; 1 &lt; 2\?/);
  assert.match(xml, /HƯỚNG DẪN CHẤM VÀ ĐÁP ÁN/);
  assert.ok(zip.file('word/styles.xml'));
});

test('DOCX optionally renders score and teacher comment box', async () => {
  const withBox = { ...paper, header: { ...paper.header, showScoreCommentBox: true } };
  const zip = await JSZip.loadAsync(await buildExamPaperDocx(withBox));
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, />Điểm</);
  assert.match(xml, />Nhận xét của giáo viên</);
});

test('PDF renders', async () => {
  const buf = await buildExamPaperPdf(paper);
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(buf.length > 5000);
});
