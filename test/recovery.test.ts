import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runWorkflow } from '../src/workflow.js';

test('real process kill resumes Omega from its persisted next step', { timeout: 60000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'receipt-kill-'));
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { runWorkflow } from './dist/src/workflow.js';
    await runWorkflow(process.argv[1], async step => {
      if (step === 'reproducer') {
        process.send('reproducer');
        await new Promise(() => setInterval(() => {}, 1000));
      }
    });
  `, dir], { stdio: ['ignore','ignore','inherit','ipc'] });
  t.after(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    rmSync(dir, { recursive: true, force: true });
  });
  const ended = once(child, 'exit');
  const started = once(child, 'message', { signal: AbortSignal.timeout(45000) });
  const [step] = await Promise.race([started, ended]);
  assert.equal(step,'reproducer');
  assert.equal(child.kill('SIGKILL'),true);
  await ended;
  const checkpoint = JSON.parse(readFileSync(join(dir,'checkpoint.json'),'utf8'));
  assert.deepEqual(checkpoint.nextNodeIds,['reproducer']);
  const resumed: string[] = [];
  await runWorkflow(dir, async name => { resumed.push(name); });
  assert.deepEqual(resumed,['reproducer','repair','reviewer']);
});
