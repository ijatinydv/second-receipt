import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyLatestIdOnly, applyMerchantScopedUnique, applySequence, createLedger, scenario, type Refund } from '../src/ledger.js';
import { compareManifest, expectedManifest, observeCommittedLedger, rowsFromDatabase } from '../src/observer.js';

function withDb(run: (path: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'second-receipt-'));
  try { run(join(dir, 'test.sqlite')); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('scenario is one merchant with two distinct refunds and redelivers A third', () => {
  const first = scenario[0];
  const second = scenario[1];
  const third = scenario[2];
  if (first === undefined || second === undefined || third === undefined) throw new Error('Scenario must contain A, B, A deliveries');
  assert.equal(first.merchantId, 'merchant-A');
  assert.equal(second.merchantId, 'merchant-A');
  assert.notEqual(first.refundId, second.refundId);
  assert.equal(first.amountCents, 2500);
  assert.equal(second.amountCents, 2500);
  assert.deepEqual(third, first);
});

test('faulty latest-ID-only schema commits duplicate A,B,A rows', () => withDb(path => {
  const db = createLedger(path);
  applySequence(db, scenario, applyLatestIdOnly);
  db.close();
  const actual = rowsFromDatabase(path);
  const result = observeCommittedLedger(path);
  assert.equal(actual.length, 3);
  assert.deepEqual(actual[0], actual[2]);
  assert.equal(result.ok, false);
  assert.equal(result.expectedCount, 2);
  assert.equal(result.actualCount, 3);
  assert.equal(result.expectedTotalCents, 5000);
  assert.equal(result.actualTotalCents, 7500);
  assert.equal(result.unexpected.length, 1);
}));

test('correct fixture deduplicates A,A and remains correct on repeated replay', () => withDb(path => {
  const firstDelivery = scenario[0];
  if (firstDelivery === undefined) throw new Error('Scenario must include refund A');
  const duplicateA: Refund[] = [firstDelivery, firstDelivery];
  const db = createLedger(path, true);
  applySequence(db, duplicateA, applyMerchantScopedUnique);
  applySequence(db, scenario, applyMerchantScopedUnique);
  applySequence(db, scenario, applyMerchantScopedUnique);
  db.close();
  assert.deepEqual(rowsFromDatabase(path), expectedManifest);
  assert.equal(observeCommittedLedger(path).ok, true);
}));

test('same refund ID is unique per merchant, not globally', () => withDb(path => {
  const rows: Refund[] = [
    { refundId: 'shared-id', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 900 },
    { refundId: 'shared-id', merchantId: 'merchant-B', orderId: 'order-1', amountCents: 900 },
  ];
  const db = createLedger(path, true);
  applySequence(db, rows, applyMerchantScopedUnique);
  applySequence(db, rows, applyMerchantScopedUnique);
  db.close();
  assert.deepEqual(rowsFromDatabase(path), rows);
}));

test('observer detects missing and wrong values by complete row multiplicity', () => {
  const wrong: Refund = { refundId: 'wrong', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 };
  const expected: Refund[] = [{ refundId: 'refund-A', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 }];
  const result = compareManifest([wrong], expected);
  assert.equal(result.ok, false);
  assert.equal(result.missing.length, 1);
  assert.equal(result.unexpected.length, 1);
});
