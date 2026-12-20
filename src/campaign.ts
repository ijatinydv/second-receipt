import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startReceiver } from './delivery.js';
import type { Refund } from './ledger.js';
import { compareManifest, rowsFromDatabase } from './observer.js';

const INDEX_MASK = 0x00ff_ffff;
const PERMUTATION_MULTIPLIER = 0x009e_3779;
const ALPHABET = 'ABCD';

const delivered: Readonly<Record<string, Refund>> = {
  A: { refundId: 'refund-A', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 },
  B: { refundId: 'refund-B', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 },
  C: { refundId: 'refund-A', merchantId: 'merchant-B', orderId: 'order-2', amountCents: 2500 },
  D: { refundId: 'refund-D', merchantId: 'merchant-A', orderId: 'order-2', amountCents: 2500 },
};

// Kept separate from the delivery table as the independent literal oracle.
const manifestRecords: Readonly<Record<string, Refund>> = {
  A: { refundId: 'refund-A', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 },
  B: { refundId: 'refund-B', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 },
  C: { refundId: 'refund-A', merchantId: 'merchant-B', orderId: 'order-2', amountCents: 2500 },
  D: { refundId: 'refund-D', merchantId: 'merchant-A', orderId: 'order-2', amountCents: 2500 },
};

export function traceFor(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index > INDEX_MASK) {
    throw new RangeError('index must be an integer from 0 through 16777215');
  }
  let permuted = (index * PERMUTATION_MULTIPLIER) & INDEX_MASK;
  let suffix = '';
  for (let digit = 0; digit < 12; digit++) {
    suffix = ALPHABET[permuted & 3]! + suffix;
    permuted >>>= 2;
  }
  // Adjacent A/C share a provider ID but belong to distinct merchants.
  const prefixes = ['ABCD','ACBD','CADB','DBAC'];
  return `${prefixes[index % prefixes.length]}${suffix}`;
}

async function replay(mode: 'faulty' | 'correct', refunds: readonly Refund[], index: number) {
  const directory = await mkdtemp(join(tmpdir(), `second-receipt-campaign-${mode}-`));
  const path = join(directory, 'ledger.sqlite');
  let receiver: Awaited<ReturnType<typeof startReceiver>> | undefined;
  try {
    receiver = await startReceiver(path, mode);
    for (const refund of refunds) {
      const response = await fetch(`${receiver.url}/refund`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(refund),
        signal: AbortSignal.timeout(5_000),
      });
      await response.arrayBuffer();
      if (response.status !== 200) throw new Error(`${mode} receiver returned ${response.status} for case ${index}`);
    }
    return rowsFromDatabase(path);
  } finally {
    try {
      await receiver?.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

export async function runCase(index: number): Promise<{
  index: number;
  trace: string;
  requests: number;
  missing: number;
  extra: number;
  controlOk: boolean;
}> {
  const trace = traceFor(index);
  const deliveries = [...trace].map(symbol => delivered[symbol]!);
  const manifest = Object.values(manifestRecords);
  const [faultyRows, correctRows] = await Promise.all([
    replay('faulty', deliveries, index),
    replay('correct', deliveries, index),
  ]);
  const faulty = compareManifest(faultyRows, manifest);
  const control = compareManifest(correctRows, manifest);
  return {
    index,
    trace,
    requests: deliveries.length * 2,
    missing: faulty.missing.length,
    extra: faulty.unexpected.length,
    controlOk: control.ok,
  };
}
