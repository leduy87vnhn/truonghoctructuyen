import assert from 'node:assert/strict';
import test from 'node:test';
import { readableAssignmentQuestion, readableDraftQuestion, readableAssignmentAnswer } from '../src/lib/assignmentMath.js';

test('assignment draft converts math delimiters in questions and answers', () => {
  const source = {
    content: 'Hình thang $ABCD$ có diện tích $3$ ha $450$ m$^2$.',
    options: [{ id: 'A', text: '$AB$' }],
    correct_answer: ['$3,045$'],
    explanation: 'Diện tích $3$ ha $450$ m$^2$.',
    rubric: 'Tính $\\frac{1}{2}$ diện tích.',
  };
  const result = readableAssignmentQuestion(source);
  assert.equal(result.content, 'Hình thang ABCD có diện tích 3 ha 450 m².');
  assert.equal(result.options[0].text, 'AB');
  assert.deepEqual(result.correct_answer, ['3,045']);
  assert.equal(result.explanation, 'Diện tích 3 ha 450 m².');
  assert.equal(result.rubric, 'Tính 1/2 diện tích.');
  assert.match(source.content, /\$/); // Source data remains untouched.
});

test('legacy answer strings display as teacher-friendly answers', () => {
  assert.equal(readableAssignmentAnswer('["3,045"]'), '3,045');
  assert.equal(readableAssignmentAnswer('false'), 'Sai');
  assert.equal(readableAssignmentAnswer('true'), 'Đúng');
  assert.equal(readableAssignmentAnswer('A hoặc B'), 'A hoặc B');
});

test('existing draft is readable without changing stored question', () => {
  const stored = { content: { text: 'Tính $3$ ha $450$ m$^2$' }, answer_key: { text: '$3,045$' }, rubric: 'Vì $450$ m$^2$ = $0,045$ ha' };
  const result = readableDraftQuestion(stored);
  assert.equal(result.content.text, 'Tính 3 ha 450 m²');
  assert.equal(result.answer_key.text, '3,045');
  assert.equal(result.rubric, 'Vì 450 m² = 0,045 ha');
  assert.equal(stored.content.text, 'Tính $3$ ha $450$ m$^2$');
});
