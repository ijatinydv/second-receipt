import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runWorkflow } from '../src/workflow.js';
import { review } from '../src/crew.js';
import { draftRepair, validateRepair } from '../src/repair.js';
import { verifyRepair } from '../src/verify.js';

const sql = 'CREATE UNIQUE INDEX IF NOT EXISTS idx_test ON refunds(merchant_id, refund_id);';

test('Omega resumes at failed work and a finished shift runs no steps', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'omega-check-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const calls: string[] = [];
  await assert.rejects(runWorkflow(dir, async name => {
    calls.push(name);
    if (name === 'reproducer') throw new Error('test interruption');
  }));
  assert.deepEqual(calls, ['investigator','reproducer']);
  await runWorkflow(dir, async name => { calls.push(name); });
  assert.deepEqual(calls, ['investigator','reproducer','reproducer','repair','reviewer']);
  await runWorkflow(dir, async () => assert.fail('completed step repeated'));
  writeFileSync(join(dir,'checkpoint.json'), '{');
  await assert.rejects(runWorkflow(dir, async () => assert.fail()), /checkpoint/);
});

test('only a scoped migration can be reused and checked', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'repair-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  writeFileSync(join(dir,'repair.sql'), sql);
  assert.equal(await draftRepair(dir,'existing proposal'), sql);
  assert.throws(() => validateRepair(sql + ' SELECT 1;'));
  assert.throws(() => validateRepair(sql.replace('merchant_id, ','')));
  const checks = verifyRepair(sql,['refund-A','refund-B','refund-A']);
  assert.equal(checks.length,4);
  assert.ok(checks.every(check => check.ok));
  assert.equal(verifyRepair(sql,['refund-A'])[0]?.ok,false);
});

test('failed deterministic checks override model approval', async () => {
  const result = await review({
    id:'test-review', supports:['text'],
    generate: async () => ({content:'{"decision":"approve","reason":"ok"}'}),
  }, 'mismatched rows', false);
  assert.equal(result.decision,'hold');
});
