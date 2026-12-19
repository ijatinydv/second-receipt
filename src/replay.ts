import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyLatestIdOnly, applyMerchantScopedUnique, applySequence, createLedger, scenario } from './ledger.js';
import { observeCommittedLedger } from './observer.js';

const mode = process.argv[2] ?? 'faulty';
if (mode !== 'faulty' && mode !== 'correct') {
  console.error('Usage: npm run replay -- [faulty|correct]');
  process.exitCode = 2;
} else {
  const directory = mkdtempSync(join(tmpdir(), 'second-receipt-replay-'));
  const path = join(directory, 'ledger.sqlite');
  try {
    const db = createLedger(path, mode === 'correct');
    try {
      applySequence(db, scenario, mode === 'faulty' ? applyLatestIdOnly : applyMerchantScopedUnique);
    } finally {
      db.close();
    }
    const result = observeCommittedLedger(path);
    console.log(JSON.stringify({ mode, ...result }, null, 2));
    if (!result.ok) process.exitCode = 1;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
