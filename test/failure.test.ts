import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runCrash } from '../src/crash.js';
import { investigate } from '../src/investigate.js';

for (const point of ['before-commit', 'after-commit'] as const) {
  test('lost HTTP response ' + point + ' survives restart and retry', { timeout: 30000 }, async () => {
    assert.deepEqual(await runCrash(point), {
      point, rowsBeforeRetry: point === 'before-commit' ? 0 : 1,
      rowsAfterRetry: 1, retryStatus: 200,
    });
  });
}

test('reduces delayed retries without changing the offending refund', async () => {
  for (const seed of [0, 42, 4294967295]) {
    const report = await investigate(seed);
    assert.deepEqual(report.minimal, ['refund-A', 'refund-B', 'refund-A']);
    assert.ok(report.deliveries.length > report.minimal.length);
    assert.equal(report.correct.ok, true);
    assert.deepEqual(report.faulty.unexpected, ['["refund-A","merchant-A","order-1",2500]']);
    assert.equal(report.reproductions, 3);
    if (seed === 42) assert.deepEqual(await investigate(seed), report);
  }
  await assert.rejects(investigate(-1), TypeError);
});
