import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkKnowledgeText, normalizeKnowledgeText } from '../src/lib/knowledgeBase.js';

test('knowledge text normalization supports Vietnamese legal queries', () => {
  assert.equal(normalizeKnowledgeText('Thông tư về Giáo dục'), 'thong tu ve giao duc');
});

test('knowledge documents are split into bounded overlapping chunks', () => {
  const text = Array.from({ length: 80 }, (_, i) => `Điều ${i + 1}. Nội dung quy định giáo dục và hướng dẫn thực hiện.`).join('\n');
  const chunks = chunkKnowledgeText(text, 500, 60);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 500));
  assert.match(chunks[0], /Điều 1/);
});
