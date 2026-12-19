import { DatabaseSync } from 'node:sqlite';
import type { Refund } from './ledger.js';

// Intentionally independent literal oracle: never constructed from deliveries.
export const expectedManifest: readonly Refund[] = [
  { refundId: 'refund-A', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 },
  { refundId: 'refund-B', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 },
];

function rowKey(row: Refund): string {
  return JSON.stringify([row.refundId, row.merchantId, row.orderId, row.amountCents]);
}

export function multiplicities(rows: readonly Refund[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = rowKey(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function rowsFromDatabase(path: string): Refund[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db.prepare('SELECT refund_id AS refundId, merchant_id AS merchantId, order_id AS orderId, amount_cents AS amountCents FROM refunds ORDER BY row_id').all();
    return rows.map(row => {
      const value = row as { refundId: string; merchantId: string; orderId: string; amountCents: number };
      return { refundId: value.refundId, merchantId: value.merchantId, orderId: value.orderId, amountCents: value.amountCents };
    });
  } finally {
    db.close();
  }
}

function total(rows: readonly Refund[]): number {
  return rows.reduce((sum, row) => sum + row.amountCents, 0);
}

export interface Observation {
  ok: boolean;
  expectedCount: number;
  actualCount: number;
  expectedTotalCents: number;
  actualTotalCents: number;
  missing: string[];
  unexpected: string[];
  discrepancy: string;
}

export function compareManifest(actual: readonly Refund[], manifest: readonly Refund[]): Observation {
  const expectedCounts = multiplicities(manifest);
  const actualCounts = multiplicities(actual);
  const missing: string[] = [];
  const unexpected: string[] = [];
  for (const [row, count] of expectedCounts) {
    for (let i = count - (actualCounts.get(row) ?? 0); i > 0; i--) missing.push(row);
  }
  for (const [row, count] of actualCounts) {
    for (let i = count - (expectedCounts.get(row) ?? 0); i > 0; i--) unexpected.push(row);
  }
  const ok = missing.length === 0 && unexpected.length === 0;
  return {
    ok,
    expectedCount: manifest.length,
    actualCount: actual.length,
    expectedTotalCents: total(manifest),
    actualTotalCents: total(actual),
    missing,
    unexpected,
    discrepancy: ok ? 'none' : `${missing.length} missing row(s), ${unexpected.length} unexpected row(s)`,
  };
}

// Separate read-only connection; call after the writer transaction commits.
export function observeCommittedLedger(path: string): Observation {
  return compareManifest(rowsFromDatabase(path), expectedManifest);
}
