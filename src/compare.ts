import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startReceiver } from './delivery.js';
import { scenario } from './ledger.js';
import { observeCommittedLedger } from './observer.js';

type Mode = 'faulty' | 'correct';

async function compareMode(mode: Mode) {
  const directory = mkdtempSync(join(tmpdir(), `second-receipt-${mode}-`));
  const path = join(directory, 'ledger.sqlite');
  let receiver: Awaited<ReturnType<typeof startReceiver>> | undefined;
  try {
    receiver = await startReceiver(path, mode);
    const statuses: number[] = [];
    for (const refund of scenario) {
      const response = await fetch(`${receiver.url}/refund`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(refund),
        signal: AbortSignal.timeout(5_000),
      });
      statuses.push(response.status);
      await response.text();
    }
    return { mode, statuses, observation: observeCommittedLedger(path) };
  } finally {
    try {
      await receiver?.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

const results = {
  faulty: await compareMode('faulty'),
  correct: await compareMode('correct'),
};
console.log(JSON.stringify(results, null, 2));
if (Object.values(results).some(result => result.statuses.some(status => status !== 200)) ||
    results.faulty.observation.ok || results.faulty.observation.actualCount !== 3 ||
    results.faulty.observation.expectedCount !== 2 || !results.correct.observation.ok) {
  process.exitCode = 1;
}
