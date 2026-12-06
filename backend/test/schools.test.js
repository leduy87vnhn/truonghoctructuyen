import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSchoolName, normalizeSchoolPhone } from '../src/modules/schools.js';

test('normalizes school business keys without stripping Vietnamese diacritics', () => {
  assert.equal(normalizeSchoolName('  Trường   Tiểu học Ánh Dương '), 'trường tiểu học ánh dương');
  assert.equal(normalizeSchoolPhone('(024) 123-4567'), '0241234567');
});
