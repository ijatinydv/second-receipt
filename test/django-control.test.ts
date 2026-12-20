import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateDjangoControlResult } from '../src/django-control.js';

const valid = { refunds: 4, skipped: 12, refundedCents: 10000, remainingCents: 0 };

test('validates the exact Django control result', () => {
  assert.deepEqual(validateDjangoControlResult(valid), valid);
});

test('rejects malformed or unexpected Django control results', () => {
  for (const value of [null, [], 'json', { ...valid, refunds: 3 }, { ...valid, extra: true }]) {
    assert.throws(() => validateDjangoControlResult(value), /invalid result/);
  }
});
