import { test } from 'node:test';
import assert from 'node:assert/strict';
const { generateReport, exportEvidence } = await import(new URL('../../scripts/export-evidence.mjs', import.meta.url).href);

test('receipt is generated from bounded synthetic event fields', () => {
  const events = [
    { step: 'case', status: 'completed', trace: 'ABCDABCDABCDABCD', missing: 2, extra: 1, controlOk: true },
    { step: 'review', status: 'completed', decision: 'hold' },
    { step: 'case', status: 'completed', trace: 'ACBDABCDABCDABCD', missing: 0, extra: 0, controlOk: true },
  ];
  const result = generateReport(events, { id: 'sample-run' });
  assert.match(result, /Worst trace: ABCDABCDABCDABCD \(missing 2, extra 1\)/);
  assert.match(result, /Completed reviews: 1. Human holds: 1/);
  assert.match(result, /Resolve the reviewer hold with a human/);
  assert.match(result, /synthetic/);
});

test('report avoids arbitrary event free text', () => {
  const result = generateReport([{ step: 'review', status: 'completed', decision: 'approve', detail: 'private secret' }], { id: 'safe-run' });
  assert.doesNotMatch(result, /private|secret/);
});

test('export rejects unsafe IDs and an incomplete campaign without writing a packet', async t => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = await mkdtemp(join(tmpdir(), 'receipt-export-'));
  t.after(() => rm(root, {recursive:true,force:true}));
  assert.throws(() => exportEvidence(root, '../private'), /Invalid run id/);
  const dir = join(root,'runs','overnight','incomplete');
  await mkdir(dir, {recursive:true});
  await writeFile(join(dir,'events.jsonl'), '');
  await writeFile(join(dir,'summary.json'), '{}');
  assert.throws(() => exportEvidence(root, 'incomplete'), /Incomplete/);
  await writeFile(join(dir,'summary.json'), '{"note":"private"}');
  assert.throws(() => exportEvidence(root, 'incomplete'), /manual review/);
});
