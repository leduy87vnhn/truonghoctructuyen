import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveLimit, normalizeCategory } from '../src/lib/dailyLimits.js';

test('database limit is capped by ENV and zero means unlimited', () => {
  assert.equal(effectiveLimit(50, 100), 50);
  assert.equal(effectiveLimit(200, 100), 100);
  assert.equal(effectiveLimit(0, 100), 100);
  assert.equal(effectiveLimit(50, 0), 50);
  assert.equal(effectiveLimit(0, 0), 0);
});

test('daily limit category is normalized consistently', () => {
  assert.equal(normalizeCategory('Reset password'), 'RESET_PASSWORD');
});
