import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { traceFor } from './campaign.js';
import { HOUR, LIMIT } from './window.js';

const [, , requestedMode, id] = process.argv;
if (!id || !/^[a-z0-9-]{1,48}$/.test(id) || (requestedMode !== 'rehearse' && requestedMode !== 'overnight' && requestedMode !== 'public')) {
  throw new Error('Usage: node dist/src/audit.js rehearse|overnight|public run-id');
}
const mode = requestedMode === 'rehearse' ? 'rehearse' : 'overnight';
const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789-';
let safeId = '';
for (const character of id) {
  const index = alphabet.indexOf(character);
  if (index < 0) throw new Error('Invalid run id');
  safeId += alphabet.charAt(index);
}
const dir = join('runs',requestedMode === 'public' ? 'public' : mode,safeId);
const summary = JSON.parse(readFileSync(join(dir,'summary.json'),'utf8'));
let previous = Date.parse(summary.startedAt);
let longestGap = 0;
let count = 0;
let requests = 0;
let mismatches = 0;
let reviews = 0;
let failures = 0;
let expectedIndex: number | undefined;
let finished = false;
let djangoSamples = 0;
let pendingIndex: number | undefined;
let usesDjango = false;
for await (const line of createInterface({input:createReadStream(join(dir,'events.jsonl')),crlfDelay:Infinity})) {
  const event = JSON.parse(line);
  const timestamp = Date.parse(event.at);
  if (!Number.isFinite(timestamp) || timestamp < previous || finished) throw new Error('Invalid event order');
  longestGap = Math.max(longestGap,timestamp-previous);
  previous = timestamp;
  if (event.status === 'failed') failures++;
  if (event.step === 'review' && event.status === 'completed') reviews++;
  if (event.step === 'run' && event.status === 'started') usesDjango = event.djangoEvery === 16;
  if (event.step === 'django') {
    if (!usesDjango || count % 16 !== 0 || pendingIndex !== undefined || event.status !== 'completed' ||
        event.trace !== traceFor(event.index) || event.refunds !== 4 || event.skipped !== 12 ||
        event.refundedCents !== 10000 || event.remainingCents !== 0) throw new Error('Invalid Django reconciliation');
    pendingIndex = event.index;
    djangoSamples++;
  }
  if (event.step === 'case') {
    if (usesDjango && count % 16 === 0 && pendingIndex !== event.index) throw new Error('Missing Django reconciliation');
    pendingIndex = undefined;
    if (event.trace !== traceFor(event.index) || (expectedIndex !== undefined && event.index !== expectedIndex)
        || count >= LIMIT || event.requests !== 32 || event.controlOk !== true) throw new Error('Inconsistent case');
    expectedIndex = (event.index+1)%LIMIT;
    count++;
    requests += event.requests;
    mismatches += event.missing + event.extra;
  }
  finished = event.step === 'run' && event.status === 'finished';
}
if (pendingIndex !== undefined || (usesDjango ? summary.djangoSamples !== djangoSamples : summary.djangoSamples !== undefined)) throw new Error('Inconsistent Django totals');
if (!finished || !count || count !== summary.attempts || requests !== summary.totalRequests ||
    summary.mode !== mode || summary.id !== id || mismatches !== summary.mismatches) throw new Error('Incomplete or inconsistent run');
const hours = (previous-Date.parse(summary.startedAt))/HOUR;
console.log(JSON.stringify({id,mode,count,requests,mismatches,reviews,failures,djangoSamples,longestGapMs:longestGap,hours,
  sixHourSpan:mode === 'overnight' && hours >= 6 && summary.elapsedMs >= 6*HOUR}));
if (failures || !reviews || (mode === 'rehearse' ? count !== 6 : hours < 6 || !(summary.elapsedMs >= 6*HOUR))) process.exitCode = 1;
