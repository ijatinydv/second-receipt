import { mkdir, appendFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createTirionProvider, planInvestigation } from './agent.js';
import { investigate } from './investigate.js';

const file = 'runs/investigation-' + randomUUID() + '.jsonl';
await mkdir('runs', { recursive: true });
async function record(step: string, facts: object) {
  const event = { at: new Date().toISOString(), step, ...facts };
  await appendFile(file, JSON.stringify(event) + '\n');
  console.log(event.at, step, JSON.stringify(facts));
}

await record('Omega Investigator', { provider: 'Tirion', file });
try {
  const plan = await planInvestigation(createTirionProvider(),
    'Synthetic SQLite refund handler checks only the latest refund ID. Two different partial refunds have the same amount. Choose a seed for delayed duplicate delivery and explain the risk.');
  await record('Investigation plan', plan);
  const result = await investigate(plan.seed);
  await record('HTTP replay', { deliveries: result.deliveries, minimal: result.minimal });
  await record('Read-only SQLite verification', result);
} catch (error) {
  console.error(error instanceof Error ? error.message.slice(0, 220) : 'Unknown investigation error');
  await record('Investigation failed', { verified: false });
  process.exitCode = 1;
}
