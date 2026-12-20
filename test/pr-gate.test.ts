import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPrGate } from '../src/pr-gate.js';
import { checkCandidate } from '../src/release.js';

const sha = 'a'.repeat(40);
const base = 'b'.repeat(40);
const repo = { full_name: 'ijatinydv/second-receipt' };
const pr = {state:'open', draft:true, base:{repo,ref:'main',sha:base},head:{repo,sha}};
const check = {name:'SonarCloud Code Analysis',head_sha:sha,status:'completed',conclusion:'success',app:{slug:'sonarqubecloud'}};

test('only the official passing check on the exact draft and base is sufficient', async t => {
  let current = check;
  t.mock.method(globalThis,'fetch',async (url:string) => {
    if (url.includes('/pulls/')) return Response.json(pr);
    if (url.includes('/check-runs')) return Response.json({check_runs:[current]});
    return Response.json({issues:[{rule:'example',message:'test finding'}]});
  });
  assert.equal((await readPrGate(1,sha,base)).status,'OK');
  assert.equal((await readPrGate(1,sha,sha)).status,'STALE');
  assert.equal((await readPrGate(1,base,base)).status,'STALE');
  current = {...check,app:{slug:'other'}};
  assert.equal((await readPrGate(1,sha,base)).status,'PENDING');
  current = {...check,head_sha:base};
  assert.equal((await readPrGate(1,sha,base)).status,'PENDING');
  current = {...check,conclusion:'failure'};
  assert.deepEqual(await readPrGate(1,sha,base),{status:'ERROR',findings:['example: test finding']});
});

test('network failure cannot authorize a draft', async t => {
  t.mock.method(globalThis,'fetch',async () => { throw new Error('offline'); });
  assert.equal((await readPrGate(1,sha,base)).status,'UNKNOWN');
});

test('candidate must change the measured result and preserve the full manifest', () => {
  const sql = 'CREATE UNIQUE INDEX IF NOT EXISTS idx_refunds ON refunds(merchant_id,refund_id);';
  assert.throws(()=>checkCandidate(sql,['refund-A']));
  const result = checkCandidate(sql,['refund-A','refund-B','refund-A']);
  assert.equal(result.baseline.actualCount,3);
  assert.equal(result.patched.actualCount,2);
});
