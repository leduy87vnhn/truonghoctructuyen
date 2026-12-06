import test from 'node:test';
import assert from 'node:assert/strict';
import { computeWeightedAverage } from '../src/lib/gradebook.js';

test('weighted average excludes empty, absent and exempt results', () => {
  const items = [
    { state: 'SCORED', score: 8, max_score: 10, weight: 1 },
    { state: 'ABSENT', score: null, max_score: 10, weight: 3 },
    { state: 'SCORED', score: 9, max_score: 10, weight: 3 },
  ];
  assert.equal(computeWeightedAverage(items, 10, 2), 8.75);
  assert.equal(computeWeightedAverage([{ state: 'EMPTY', score: null, max_score: 10, weight: 1 }], 10), null);
});
