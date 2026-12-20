import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { djangoControl } from './django-control.js';
import { runBatch } from './batch.js';
import { createTirionProvider, planInvestigation } from './agent.js';
import { reproduce, review } from './crew.js';

import { nextSlice, timeLeft } from './window.js';
const MASK = 0x00ff_ffff;
const requestedMode = process.argv[2];
const id = process.argv[3];
if ((requestedMode !== 'rehearse' && requestedMode !== 'overnight') || !id || !/^[a-z0-9-]{1,48}$/.test(id) ||
    (requestedMode === 'rehearse' ? process.argv.length !== 4 : process.argv[4] !== '--confirm-eight-hours' || process.argv.length !== 5)) {
  throw new Error('Usage: node dist/src/overnight.js rehearse id | overnight id --confirm-eight-hours');
}
const rehearsal = requestedMode === 'rehearse';
const mode = rehearsal ? 'rehearse' : 'overnight';
const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789-';
let safeId = '';
for (const character of id) {
  const index = alphabet.indexOf(character);
  if (index < 0) throw new Error('Invalid run id');
  safeId += alphabet.charAt(index);
}
const dir = join('runs', mode, safeId);
mkdirSync(join('runs', mode), { recursive: true, mode: 0o700 });
mkdirSync(dir, { mode: 0o700 });
const events = join(dir, 'events.jsonl');
const summaryPath = join(dir, 'summary.json');
const startedAt = new Date().toISOString();
const start = performance.now();
const summary = { id, mode, startedAt, endedAt: '', elapsedMs: 0, controlFailures: 0, attempts: 0, agentFailures: 0, totalRequests: 0, mismatches: 0, peakSeverity: 0, djangoSamples: 0 };
function redact(value: string): string {
  return value.replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/g, '[timestamp]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|Bearer\s+\S+)\b/gi, '[redacted]');
}
function log(event: Record<string, string | number | boolean>): void {
  appendFileSync(events, JSON.stringify({ at: new Date().toISOString(), ...event, ...(typeof event.trace === 'string' ? { trace: redact(event.trace) } : {}) }) + '\n');
}
function save(): void {
  summary.elapsedMs = Math.max(0, performance.now() - start);
  summary.endedAt = new Date().toISOString();
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n');
}
const provider = createTirionProvider();
const revision = process.env.RECEIPT_COMMIT ?? '';
log({step:'run',status:'started',mode,id,framework:'Omega',provider:'Tirion',djangoEvery:16,revision:/^[a-f0-9]{40}$/.test(revision)?revision:'unknown'});
console.log('Starting',mode,id,'in',dir);
let firstSeed: number | undefined;
let index = 0;
let prior = { cases: 0, requests: 0, mismatches: 0, controlFailures: 0 };
let fatal: unknown;
let consecutiveFailures = 0;
let lastProgress = start;
try {
  const cycles = rehearsal ? 1 : 8;
  for (let cycle = 0; cycle < cycles; cycle++) {
    const remaining = () => timeLeft(cycle,performance.now()-start,rehearsal);
    if (!remaining()) continue;
    const cycleLabel = cycle + 1;
    try {
      log({step:'plan',status:'started',cycle:cycleLabel});
      const plan = await planInvestigation(provider, JSON.stringify({ ...prior, cycle:cycleLabel, risk:'Partial refunds with shared IDs across merchants and late duplicates. Choose a replay seed.' }));
      const seed = plan.seed & MASK;
      if (firstSeed === undefined) firstSeed = seed;
      log({ step: 'plan', status: 'completed', cycle: cycleLabel, seed: plan.seed });
      log({step:'reproduce',status:'started',cycle:cycleLabel});
      const evidence = await reproduce(provider, plan);
      const measured = { ...evidence.report, aggregate: prior, priorDjangoSamples: summary.djangoSamples };
      log({ step: 'reproduce', status: 'completed', reproductions:evidence.report.reproductions, minimal:evidence.report.minimal.join(','), cycle: cycleLabel, seed: plan.seed });
      const checksPassed = !evidence.report.faulty.ok && evidence.report.correct.ok;
      log({step:'review',status:'started',cycle:cycleLabel});
      const verdict = await review(provider, JSON.stringify({ ...measured, diagnosis: evidence.diagnosis }), checksPassed);
      log({ step: 'review', status: 'completed', cycle: cycleLabel, decision: verdict.decision });
    } catch (error) {
      summary.agentFailures++;
      log({ step: 'model', status: 'failed', cycle: cycleLabel, error: error instanceof Error ? error.name : 'error' });
      if (rehearsal) throw new Error('rehearsal model cycle failed');
    }
    firstSeed ??= 0;
    while (remaining() > 0 && (!rehearsal || summary.attempts < 6)) {
      const slice = nextSlice(firstSeed,index,remaining(),rehearsal);
      if (!slice) throw new Error('Trace space exhausted');
      const deadline = Date.now() + remaining();
      let received = 0;
      try {
        await runBatch(dir, slice.start, slice.count, deadline, async result => {
          received++;
          index++;
          summary.attempts++;
          prior.cases++;
          prior.requests += result.requests;
          summary.totalRequests += result.requests;
          const mismatch = result.missing + result.extra;
          summary.mismatches += mismatch;
          prior.mismatches += mismatch;
          summary.peakSeverity = Math.max(summary.peakSeverity, mismatch);
          if (!result.controlOk) {
            summary.controlFailures++;
            prior.controlFailures++;
            log({ step: 'case', status: 'failed', index: result.index, trace: result.trace, extra: result.extra, missing: result.missing, controlOk: result.controlOk, indexOffset: index, requests: result.requests });
            throw new Error('control failure');
          }
          if ((index - 1) % 16 === 0) {
            try {
              const proof = await djangoControl(result.trace);
              log({step:'django', status:'completed', index:result.index, trace:result.trace, ...proof});
              summary.djangoSamples++;
            } catch {
              summary.controlFailures++;
              log({step:'django',status:'failed',index:result.index,trace:result.trace});
              throw new Error('Payment control failed');
            }
          }
          log({ step: 'case', status: 'completed', index: result.index, trace: result.trace, extra: result.extra, missing: result.missing, controlOk: result.controlOk, indexOffset: index, requests: result.requests });
        });
        consecutiveFailures = 0;
      } catch (error) {
        if (summary.controlFailures) throw new Error('control failure');
        if (rehearsal) throw new Error('rehearsal batch cycle failed');
        consecutiveFailures++;
        log({ step: 'batch', status: 'failed', cycle: cycleLabel, received, consecutiveFailures, error: error instanceof Error ? error.name : 'error' });
        if (consecutiveFailures >= 3) throw new Error('three consecutive batch failures');
        // Cases reported by callbacks are consumed; the next call starts at the next offset.
      }
      if (performance.now() - lastProgress >= 60_000) {
        console.log(`${mode} ${id}: cycle ${cycleLabel}/${cycles}, ${summary.attempts} cases, ${Math.round((performance.now() - start) / 1000)}s elapsed`);
        lastProgress = performance.now();
      }
      if (received === 0 && !remaining()) break;
    }
    if (rehearsal && summary.attempts !== 6) throw new Error('rehearsal did not complete six cases');
  }
} catch (error) {
  fatal = error;
} finally {
  log({step:'run',status:fatal?'failed':'finished',mode,cases:summary.attempts});
  save();
  console.log(JSON.stringify(summary));
}
if (fatal) throw new Error('Overnight run stopped safely');
