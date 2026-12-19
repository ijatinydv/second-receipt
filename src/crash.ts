import { fork, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareManifest, expectedManifest, rowsFromDatabase } from './observer.js';
import type { CrashPoint } from './delivery.js';

export interface CrashResult {
  point: CrashPoint;
  rowsBeforeRetry: number;
  rowsAfterRetry: number;
  retryStatus: number;
}

function launch(path: string, point?: CrashPoint): Promise<{ child: ChildProcess; url: string }> {
  return new Promise((resolve, reject) => {
    const child = fork(new URL('./crash-child.js', import.meta.url), point ? [path, point] : [path], { execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const timer = setTimeout(() => { child.kill(); reject(new Error('receiver startup timed out')); }, 5000);
    child.once('error', reject);
    child.on('message', message => {
      if (typeof message === 'object' && message !== null && 'url' in message && typeof message.url === 'string') {
        clearTimeout(timer);
        resolve({ child, url: message.url });
      }
    });
  });
}

function waitForExit(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('crash child did not exit')); }, 5000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
}

function expectExit(child: ChildProcess, code: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('crash child did not exit')); }, 5000);
    child.once('exit', (actual, signal) => {
      clearTimeout(timer);
      actual === code && signal === null ? resolve() : reject(new Error(`unexpected child exit: code=${actual}, signal=${signal}`));
    });
  });
}

export async function runCrash(point: CrashPoint): Promise<CrashResult> {
  const dir = mkdtempSync(join(tmpdir(), 'receipt-crash-'));
  const path = join(dir, 'ledger.sqlite');
  let child: ChildProcess | undefined;
  try {
    const first = await launch(path, point);
    child = first.child;
    const exit = expectExit(child, point === 'before-commit' ? 71 : 72);
    const refund = expectedManifest[0];
    if (!refund) throw new Error('expected refund manifest is empty');
    let lostResponse = false;
    try {
      await fetch(new URL('/refund', first.url), { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(refund), signal: AbortSignal.timeout(5000) });
    } catch { lostResponse = true; }
    await exit;
    if (!lostResponse) throw new Error('crashing delivery unexpectedly received a response');
    const rowsBeforeRetry = rowsFromDatabase(path).length;
    const expectedRowsBeforeRetry = point === 'before-commit' ? 0 : 1;
    if (rowsBeforeRetry !== expectedRowsBeforeRetry) throw new Error(`unexpected rows before retry: ${rowsBeforeRetry}`);
    const retryReceiver = await launch(path);
    child = retryReceiver.child;
    let retryStatus: number;
    try {
      const response = await fetch(new URL('/refund', retryReceiver.url), { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(refund), signal: AbortSignal.timeout(5000) });
      retryStatus = response.status;
      await response.text();
    } finally {
      const retryExit = waitForExit(retryReceiver.child);
      retryReceiver.child.kill();
      await retryExit;
    }
    const rows = rowsFromDatabase(path);
    const comparison = compareManifest(rows, [refund]);
    if (!comparison.ok || retryStatus !== 200) throw new Error('retry did not produce exactly one correct refund row');
    return { point, rowsBeforeRetry, rowsAfterRetry: rows.length, retryStatus };
  } finally {
    if (child && child.exitCode === null) child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
}
