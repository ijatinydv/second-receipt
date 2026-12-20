import { createLedger, applyMerchantScopedUnique, scenario } from './ledger.js';
import { compareManifest, expectedManifest } from './observer.js';
import { validateRepair } from './repair.js';

const PREFIX = 'export const migration = ';
const SUFFIX = ';\n';

export function proposalSource(sql: string): string {
  return `${PREFIX}${JSON.stringify(validateRepair(sql))}${SUFFIX}`;
}

export function parseProposal(source: string): string {
  if (!source.startsWith(PREFIX) || !source.endsWith(SUFFIX)) {
    throw new TypeError('proposal must use the canonical migration module format');
  }
  const encoded = source.slice(PREFIX.length, -SUFFIX.length);
  let sql: unknown;
  try {
    sql = JSON.parse(encoded);
  } catch {
    throw new TypeError('proposal migration must be a JSON string');
  }
  if (typeof sql !== 'string' || proposalSource(sql) !== source) {
    throw new TypeError('proposal must use the canonical migration module format');
  }
  return validateRepair(sql);
}

export function runCandidate(source?: string) {
  const db = createLedger(':memory:');
  try {
    if (source !== undefined) db.exec(parseProposal(source));
    for (const refund of scenario) applyMerchantScopedUnique(db, refund);
    const rows = db.prepare('SELECT refund_id AS refundId, merchant_id AS merchantId, order_id AS orderId, amount_cents AS amountCents FROM refunds ORDER BY row_id').all();
    return compareManifest(rows as { refundId: string; merchantId: string; orderId: string; amountCents: number }[], expectedManifest);
  } finally {
    db.close();
  }
}
