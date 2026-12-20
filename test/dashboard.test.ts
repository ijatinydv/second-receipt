import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadDashboard } from '../src/dashboard-data.js';

async function fixture(t: { after(fn: () => void | Promise<void>): void }) {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return {
    root,
    async run(folder: string, id: string, files: Record<string, unknown | string>) {
      const dir = join(root, 'runs', folder, id);
      await mkdir(dir, { recursive: true });
      for (const [name, value] of Object.entries(files)) {
        await writeFile(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
      }
    },
  };
}

test('campaign summaries retain totals and combine control and agent failures', async t => {
  const f = await fixture(t);
  await f.run('rehearse', 'campaign-a', {
    'summary.json': { startedAt: '2025-01-01T00:00:00Z', endedAt: '2025-01-01T00:01:00Z', attempts: 120, totalRequests: 240, mismatches: 3, controlFailures: 2, agentFailures: 4, elapsedMs: 60000 },
  });
  const { runs } = await loadDashboard(f.root);
  assert.equal(runs.length, 1);
  assert.deepEqual(
    { kind: runs[0]?.kind, cases: runs[0]?.cases, requests: runs[0]?.requests, mismatches: runs[0]?.mismatches, failures: runs[0]?.failures, elapsedMs: runs[0]?.elapsedMs, complete: runs[0]?.complete },
    { kind: 'rehearse', cases: 120, requests: 240, mismatches: 3, failures: 6, elapsedMs: 60000, complete: true },
  );
});

test('malformed summaries and event lines are ignored safely', async t => {
  const f = await fixture(t);
  await f.run('overnight', 'bad-json', {
    'summary.json': '{broken',
    'events.jsonl': '{broken\n[]\n{"at":"not-a-time","step":"run","status":"finished"}\n',
  });
  const { runs } = await loadDashboard(f.root);
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.complete, false);
  assert.deepEqual(runs[0]?.events, []);
  assert.equal(runs[0]?.failures, undefined);
});

test('shift cents are integer-only and reviewer gate stays distinct from PR gate', async t => {
  const f = await fixture(t);
  await f.run('shifts', 'shift-a', {
    'reproducer.json': { report: { seed: 7, faulty: { expectedTotalCents: 1250.5, actualTotalCents: 1100 }, correct: { expectedTotalCents: 1250 } } },
    'repair.json': { checks: [{ ok: true, actualTotalCents: 1250 }] },
    'reviewer.json': { gate: { status: 'HUMAN_REVIEW' }, decision: 'approve' },
    'pr-review.json': { number: 42, status: 'PENDING', sha: 'abcdef1234567' },
    'events.jsonl': '{"at":"2025-01-01T00:00:00Z","step":"Omega","status":"finished"}\n',
  });
  const run = (await loadDashboard(f.root)).runs[0];
  assert.ok(run);
  assert.equal(run.expected, undefined);
  assert.equal(run.actual, 1100);
  assert.equal(run.corrected, 1250);
  assert.equal(run.gate, 'HUMAN_REVIEW');
  assert.equal(run.prGate, 'PENDING');
  assert.equal(run.pr, 42);
  assert.equal(run.complete, true);
});

test('event details use an allowlist and redact arbitrary sensitive text', async t => {
  const f = await fixture(t);
  await f.run('overnight', 'safe-events', {
    'events.jsonl': [
      JSON.stringify({ at: '2025-01-01T00:00:00Z', step: 'safe-step', status: 'finished', detail: 'token=secret-value', secret: 'private', seed: 9, decision: 'APPROVE' }),
      JSON.stringify({ at: '2025-01-01T00:01:00Z', step: 'unsafe step', status: 'bad status', detail: 'safe-looking arbitrary detail' }),
    ].join('\n'),
  });
  const events = (await loadDashboard(f.root)).runs[0]?.events;
  assert.deepEqual(events, [
    { at: '2025-01-01T00:00:00Z', step: 'safe-step', status: 'finished', detail: 'seed=9; approve' },
    { at: '2025-01-01T00:01:00Z', step: 'event', status: 'unknown', detail: '' },
  ]);
  assert.equal(JSON.stringify(events).includes('secret-value'), false);
});

test('published logs are visible and a failed final event never counts as finished', async t => {
  const f = await fixture(t);
  for (const [folder,status] of [['public','finished'],['overnight','failed']] as const) {
    await f.run(folder,status,{
      'summary.json':{endedAt:'2025-01-01T00:01:00Z'},
      'events.jsonl':JSON.stringify({at:'2025-01-01T00:01:00Z',step:'run',status})
    });
  }
  const {runs}=await loadDashboard(f.root);
  assert.equal(runs.find(r=>r.id==='finished')?.complete,true);
  assert.equal(runs.find(r=>r.id==='failed')?.complete,false);
});
