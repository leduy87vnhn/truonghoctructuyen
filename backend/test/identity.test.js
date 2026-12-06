import test from 'node:test';
import assert from 'node:assert/strict';
import { maskContact, normalizeEmail, normalizePhone, policySatisfied } from '../src/lib/identity.js';

test('normalizes login contacts without changing email semantics', () => {
  assert.equal(normalizeEmail('  Teacher+1@Example.COM '), 'teacher+1@example.com');
  assert.equal(normalizePhone('090 123 4567'), '+84901234567');
  assert.equal(normalizePhone('+84-901-234-567'), '+84901234567');
  assert.equal(normalizePhone('abc'), null);
});

test('verification policy requires the configured channels', () => {
  const email = { email_verified_at: new Date(), phone_verified_at: null };
  const both = { email_verified_at: new Date(), phone_verified_at: new Date() };
  assert.equal(policySatisfied('EMAIL_ONLY', email), true);
  assert.equal(policySatisfied('PHONE_ONLY', email), false);
  assert.equal(policySatisfied('EMAIL_AND_PHONE', email), false);
  assert.equal(policySatisfied('EMAIL_AND_PHONE', both), true);
  assert.equal(policySatisfied('EMAIL_OR_PHONE', email), true);
  assert.equal(policySatisfied('UNKNOWN', both), false);
});

test('masks contacts shown in administrative views', () => {
  assert.equal(maskContact('email', 'teacher@example.com'), 'te***@example.com');
  assert.equal(maskContact('phone', '+84901234567'), '+84***567');
});
