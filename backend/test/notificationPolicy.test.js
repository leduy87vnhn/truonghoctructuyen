import test from 'node:test';
import assert from 'node:assert/strict';
import { isWithinQuietHours, retryDelayMinutes } from '../src/lib/notificationPolicy.js';

test('quiet hours work across midnight', () => {
  assert.equal(isWithinQuietHours(22 * 60, 21 * 60, 7 * 60), true);
  assert.equal(isWithinQuietHours(6 * 60 + 59, 21 * 60, 7 * 60), true);
  assert.equal(isWithinQuietHours(12 * 60, 21 * 60, 7 * 60), false);
});
test('retry policy stops after three retries', () => {
  assert.deepEqual([1,2,3,4].map(retryDelayMinutes), [1,5,30,null]);
});
