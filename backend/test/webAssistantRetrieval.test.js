import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSearchText, rankKbDocuments } from '../src/lib/webAssistantProvider.js';

test('Vietnamese search normalization removes diacritics', () => {
  assert.equal(normalizeSearchText('Đăng ký học sinh'), 'dang ky hoc sinh');
});

test('retrieval ranks the relevant feature and preserves reference metadata', () => {
  const docs = [
    { id: '1', title: 'Giao bài cho lớp', keywords: ['giao bài'], body: 'Chọn lớp và hạn nộp.', slide_number: 20, route_key: '/assignments' },
    { id: '2', title: 'Thêm học sinh vào lớp', keywords: ['đăng ký học sinh', 'danh sách học sinh'], body: 'Mở lớp và thêm học sinh.', slide_number: 6, route_key: '/classes' },
  ];
  const result = rankKbDocuments(docs, 'Làm sao đăng ký danh sách học sinh?');
  assert.equal(result[0].id, '2');
  assert.equal(result[0].slide_number, 6);
});

test('retrieval returns no unrelated guide sections', () => {
  const docs = [{ id: '1', title: 'Điểm danh', keywords: ['điểm danh'], body: 'Đánh dấu có mặt.' }];
  assert.deepEqual(rankKbDocuments(docs, 'thanh toán hóa đơn'), []);
});
