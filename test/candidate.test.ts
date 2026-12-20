import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { parseProposal, proposalSource, runCandidate } from '../src/candidate.js';

const safeSql = 'CREATE UNIQUE INDEX IF NOT EXISTS idx_refunds_merchant_refund ON refunds (merchant_id, refund_id);';

test('candidate requires a proposal', () => {
  assert.equal(runCandidate().actualCount,3);
  assert.equal(runCandidate().ok,false);
});

test('safe migration repairs the duplicate replay', () => {
  const source = proposalSource(safeSql);
  assert.equal(parseProposal(source), safeSql);
  assert.equal(runCandidate(source).ok, true);
});

test('malformed proposal is blocked without evaluation', () => {
  assert.throws(() => parseProposal('export const migration = "DROP TABLE refunds;";\n'));
  assert.throws(() => parseProposal(proposalSource(safeSql).replace('export const migration', 'export let migration')));
});

test('existing proposal module has a successful candidate outcome', () => {
  const path = 'src/proposal.ts';
  if (!existsSync(path)) {
    assert.equal(runCandidate().ok,false);
    return;
  }
  const source = readFileSync(path, 'utf8');
  assert.equal(runCandidate(source).ok, true);
});
