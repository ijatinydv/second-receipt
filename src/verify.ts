import { createLedger, applySequence, applyMerchantScopedUnique, type Refund } from './ledger.js';
import { compareManifest, expectedManifest } from './observer.js';
import { validateRepair } from './repair.js';

/** Fresh synthetic databases only. Never apply a proposal to an existing ledger. */
export function verifyRepair(sql: string, trace: readonly string[]) {
  const [a, b] = expectedManifest;
  if (!a || !b) throw new Error('Missing reference rows');
  const sequence = trace.map(id => {
    const row = expectedManifest.find(item => item.refundId === id);
    if (!row) throw new Error('Unknown delivery');
    return row;
  });
  const other = { ...a, merchantId: 'merchant-B' };
  const cases = [
    { input: sequence, expected: expectedManifest },
    { input: [b, a, b], expected: expectedManifest },
    { input: [a, other, a], expected: [a, other] },
    { input: [a, a], expected: [a] },
  ];
  function replay(input: readonly Refund[], expected: readonly Refund[], migration?: string) {
    const db = createLedger(':memory:');
    try {
      if (migration) db.exec(validateRepair(migration));
      for (const refund of input) applySequence(db, [refund], applyMerchantScopedUnique);
      const rows = db.prepare('SELECT refund_id refundId, merchant_id merchantId, order_id orderId, amount_cents amountCents FROM refunds').all();
      return compareManifest(rows as unknown as Refund[], expected);
    } finally { db.close(); }
  }
  const baseline = replay([a,b,a], expectedManifest);
  if (baseline.ok || baseline.actualCount !== 3) throw new Error('Unindexed control did not reproduce');
  return cases.map(({input,expected}) => replay(input,expected,validateRepair(sql)));
}
