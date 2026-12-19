import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { startReceiver } from '../src/delivery.js';
import { observeCommittedLedger, rowsFromDatabase } from '../src/observer.js';

const a = { merchantId: 'merchant-A', refundId: 'refund-A', orderId: 'order-1', amountCents: 2500 };
const b = { ...a, refundId: 'refund-B' };

async function fixture(t: TestContext, mode: 'correct' | 'faulty') {
  const dir = mkdtempSync(join(tmpdir(), 'receipt-http-'));
  const path = join(dir, 'ledger.sqlite');
  const server = await startReceiver(path, mode);
  t.after(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function send(payload: unknown) {
    const response = await fetch(new URL('/refund', server.url), {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(5000),
    });
    await response.text();
    return response.status;
  }
  return { send, path };
}

for (const mode of ['faulty', 'correct'] as const) {
  test(mode + ' accepts A,B,A with three HTTP 200s and exposes each commit', async t => {
    const { send, path } = await fixture(t, mode);
    for (const [index, event] of [a, b, a].entries()) {
      assert.equal(await send(event), 200);
      const expected = mode === 'correct' ? [a, b] : [a, b, a];
      assert.deepEqual(rowsFromDatabase(path), expected.slice(0, index + 1));
    }
    assert.equal(observeCommittedLedger(path).ok, mode === 'correct');
  });
}

test('simultaneous retries and out-of-order delivery preserve distinct refunds', async t => {
  const { send, path } = await fixture(t, 'correct');
  assert.equal(await send(b), 200);
  const statuses = await Promise.all([a, a, b, a].map(send));
  assert.deepEqual(statuses, [200, 200, 200, 200]);
  assert.equal(observeCommittedLedger(path).ok, true);
});

test('conflicting and malformed deliveries leave the original intact', async t => {
  const { send, path } = await fixture(t, 'correct');
  assert.equal(await send(a), 200);
  assert.equal(await send({ ...a, amountCents: 999 }), 409);
  assert.equal(await send({ ...a, orderId: 'order-2' }), 409);
  for (const invalid of [null, {}, { ...b, amountCents: -1 }, { ...b, refundId: '' }, { ...b, orderId: '' }]) {
    assert.equal(await send(invalid), 400);
  }
  assert.deepEqual(rowsFromDatabase(path), [a]);
});
