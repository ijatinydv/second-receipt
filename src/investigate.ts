import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Refund } from './ledger.js';
import { expectedManifest, compareManifest, rowsFromDatabase, type Observation } from './observer.js';
import { startReceiver } from './delivery.js';

export interface InvestigationReport {
  seed: number;
  deliveries: string[];
  minimal: string[];
  faulty: Observation;
  correct: Observation;
  reproductions: number;
}

const A: Refund = { refundId: 'refund-A', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 };
const B: Refund = { refundId: 'refund-B', merchantId: 'merchant-A', orderId: 'order-1', amountCents: 2500 };
const TIMEOUT_MS = 5000;

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function makeDeliveries(seed: number): Refund[] {
  const rng = random(seed);
  const result: Refund[] = [A, B, A];
  const extraDuplicates = 1 + Math.floor(rng() * 5);
  for (let i = 0; i < extraDuplicates; i++) {
    const duplicate = rng() < 0.5 ? A : B;
    const position = Math.floor(rng() * (result.length + 1));
    result.splice(position, 0, duplicate);
  }
  return result;
}

async function replay(sequence: readonly Refund[], mode: 'faulty' | 'correct'): Promise<Observation> {
  const directory = await mkdtemp(join(tmpdir(), 'second-receipt-'));
  const database = join(directory, 'ledger.sqlite');
  let receiver: Awaited<ReturnType<typeof startReceiver>> | undefined;
  try {
    receiver = await startReceiver(database, mode);
    for (const refund of sequence) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const response = await fetch(`${receiver.url}/refund`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(refund),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`delivery returned HTTP ${response.status}`);
        await response.arrayBuffer();
      } finally {
        clearTimeout(timer);
      }
    }
    await receiver.close();
    receiver = undefined;
    return compareManifest(rowsFromDatabase(database), expectedManifest);
  } finally {
    if (receiver) await receiver.close();
    await rm(directory, { recursive: true, force: true });
  }
}

function isCandidate(sequence: readonly Refund[], observation: Observation): boolean {
  const aCount = sequence.filter(item => item.refundId === A.refundId).length;
  const bCount = sequence.filter(item => item.refundId === B.refundId).length;
  return aCount >= 2 && bCount >= 1 && !observation.ok &&
    observation.unexpected.includes(JSON.stringify([A.refundId, A.merchantId, A.orderId, A.amountCents])) &&
    observation.missing.length === 0;
}

export async function investigate(seed: number): Promise<InvestigationReport> {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new TypeError('seed must be a uint32');
  const deliveries = makeDeliveries(seed);
  const initial = await replay(deliveries, 'faulty');
  if (!isCandidate(deliveries, initial)) throw new Error('generated trace did not reproduce the faulty behavior');

  let minimal = deliveries.slice();
  for (let index = 0; index < minimal.length;) {
    if (minimal.length <= 3) break;
    const candidate = minimal.slice();
    candidate.splice(index, 1);
    const observation = await replay(candidate, 'faulty');
    if (isCandidate(candidate, observation)) minimal = candidate;
    else index++;
  }

  let faulty: Observation | undefined;
  for (let run = 0; run < 3; run++) {
    const observation = await replay(minimal, 'faulty');
    if (!isCandidate(minimal, observation)) throw new Error('minimized failure was not reproducible');
    faulty = observation;
  }
  const correct = await replay(minimal, 'correct');
  const originalCorrect = await replay(deliveries, 'correct');
  if (!correct.ok || !originalCorrect.ok) throw new Error('correct control failed');
  if (!faulty) throw new Error('faulty reproduction was not captured');
  return {
    seed,
    deliveries: deliveries.map(item => item.refundId),
    minimal: minimal.map(item => item.refundId),
    faulty,
    correct,
    reproductions: 3,
  };
}
