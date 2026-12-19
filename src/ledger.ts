import { DatabaseSync } from 'node:sqlite';

export interface Refund {
  readonly refundId: string;
  readonly merchantId: string;
  readonly orderId: string;
  readonly amountCents: number;
}

const refundA: Refund = { refundId: 'refund-A', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 };
const refundB: Refund = { refundId: 'refund-B', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 };

// Three deliveries; the third is the exact same logical refund object as the first.
export const scenario: readonly Refund[] = [refundA, refundB, refundA];

export function createLedger(path: string, correctFixture = false): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS refunds (
    row_id INTEGER PRIMARY KEY AUTOINCREMENT,
    refund_id TEXT NOT NULL,
    merchant_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL
  )`);
  if (correctFixture) {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS refunds_merchant_refund_unique ON refunds (merchant_id, refund_id)');
  }
  return db;
}

// Deliberately faulty: treats the globally latest ID as the dedupe key.
export function applyLatestIdOnly(db: DatabaseSync, refund: Refund): void {
  const latest = db.prepare('SELECT refund_id FROM refunds ORDER BY rowid DESC LIMIT 1').get() as { refund_id: string } | undefined;
  if (latest?.refund_id === refund.refundId) return;
  db.prepare('INSERT INTO refunds (refund_id, merchant_id, order_id, amount_cents) VALUES (?, ?, ?, ?)')
    .run(refund.refundId, refund.merchantId, refund.orderId, refund.amountCents);
}

// Correct merchant-scoped idempotency, enforced by the correct fixture's unique index.
export function applyMerchantScopedUnique(db: DatabaseSync, refund: Refund): void {
  db.prepare('INSERT OR IGNORE INTO refunds (refund_id, merchant_id, order_id, amount_cents) VALUES (?, ?, ?, ?)')
    .run(refund.refundId, refund.merchantId, refund.orderId, refund.amountCents);
}

export function applySequence(db: DatabaseSync, refunds: readonly Refund[], implementation: (db: DatabaseSync, refund: Refund) => void, afterInsert?: () => void): void {
  db.exec('BEGIN');
  try {
    for (const refund of refunds) implementation(db, refund);
    afterInsert?.();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
