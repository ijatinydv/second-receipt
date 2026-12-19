import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareManifest, expectedManifest } from '../src/observer.js';
import { planInvestigation } from '../src/agent.js';

test('a duplicate and a missing refund cannot cancel each other', () => {
  const [first] = expectedManifest;
  assert.ok(first);
  const result = compareManifest([first, first], expectedManifest);
  assert.equal(result.expectedCount, result.actualCount);
  assert.equal(result.actualTotalCents, result.expectedTotalCents);
  assert.equal(result.missing.length, 1);
  assert.equal(result.unexpected.length, 1);
  assert.equal(result.ok, false);
});

test('Omega Investigator accepts only bounded structured plans', async () => {
  const plan = (content: string) => planInvestigation({
    id: 'test-provider', supports: ['text'], generate: async () => ({ content }),
  }, 'Two equal partial refunds followed by a retry');
  const valid = { seed: 14, reason: 'Probe delivery order' };
  assert.deepEqual(await plan(JSON.stringify(valid)), valid);
  await assert.rejects(plan('{"seed":-1,"reason":"bad seed"}'), /uint32/);
  await assert.rejects(plan('not JSON'), /raw JSON/);
});
