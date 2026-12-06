import test from 'node:test';
import assert from 'node:assert/strict';
import { mailRuntimeState } from '../src/lib/mailer.js';

test('SES never sends unless explicitly enabled and dry-run is disabled', () => {
  assert.deepEqual(mailRuntimeState({ provider: 'ses', sesEnabled: false, sesDryRun: true }), { sends: false, status: 'disabled' });
  assert.deepEqual(mailRuntimeState({ provider: 'ses', sesEnabled: true, sesDryRun: true }), { sends: false, status: 'dry_run' });
  assert.deepEqual(mailRuntimeState({ provider: 'ses', sesEnabled: true, sesDryRun: false }), { sends: true, status: 'sent' });
});

test('SMTP and console retain their explicit behavior', () => {
  assert.deepEqual(mailRuntimeState({ provider: 'smtp' }), { sends: true, status: 'sent' });
  assert.deepEqual(mailRuntimeState({ provider: 'console' }), { sends: false, status: 'logged' });
});
