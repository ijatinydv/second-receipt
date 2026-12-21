import { traceFor } from './campaign.js';
import { HOUR, LIMIT } from './window.js';

export type HandoffSummary = {
  extra: number; missing: number; affected: number; balanced: number; reviews: number; holds: number; maxGapMs: number;
  worst: { index: number; trace: string; extra: number; missing: number; line: number };
  ties: number; hours: number[];
};

const safeCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const record = (value: unknown): Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Malformed event');
  return value as Record<string, unknown>;
};

export function summarizeHandoff(jsonl: string): HandoffSummary {
  const lines = jsonl.split(/\r?\n/).filter(line => line.trim() !== '');
  if (!lines.length) throw new Error('No cases');
  let previous = -Infinity;
  let start = NaN;
  let finished = false;
  let extra = 0, missing = 0, affected = 0, balanced = 0, reviews = 0, holds = 0, maxGapMs = 0;
  const hours = Array<number>(8).fill(0);
  let worst: HandoffSummary['worst'] | undefined;
  let ties = 0, cases = 0;
  for (let i = 0; i < lines.length; i++) {
    let event: Record<string, unknown>;
    try { event = record(JSON.parse(lines[i]!)); } catch { throw new Error(`Malformed event at line ${i + 1}`); }
    const at = typeof event.at === 'string' ? Date.parse(event.at) : NaN;
    if (!Number.isFinite(at) || at < previous || finished) throw new Error(`Invalid event order at line ${i + 1}`);
    if (previous !== -Infinity) maxGapMs = Math.max(maxGapMs, at - previous);
    previous = at;
    if (event.step === 'run' && event.status === 'started') {
      if (Number.isFinite(start) || cases !== 0) throw new Error('Malformed run start');
      start = at;
    }
    if (!Number.isFinite(start)) throw new Error('Missing run start');
    if (event.step === 'case') {
      if (!safeCount(event.index) || event.index >= LIMIT || event.trace !== traceFor(event.index) ||
          !safeCount(event.extra) || !safeCount(event.missing)) throw new Error(`Malformed case at line ${i + 1}`);
      cases++;
      extra += event.extra; missing += event.missing;
      if (!Number.isSafeInteger(extra) || !Number.isSafeInteger(missing)) throw new Error('Unsafe totals');
      if (event.missing > 0) affected++;
      if (event.missing > 0 && event.extra === event.missing) balanced++;
      const score = event.extra + event.missing;
      if (!Number.isSafeInteger(score)) throw new Error('Unsafe case total');
      if (!worst || score > worst.extra + worst.missing) { worst = { index: event.index, trace: event.trace, extra: event.extra, missing: event.missing, line: i + 1 }; ties = 0; }
      else if (score === worst.extra + worst.missing) ties++;
      hours[Math.min(7, Math.floor((at - start) / HOUR))]!++;
    }
    if (event.step === 'review' && event.status === 'completed') reviews++;
    if (event.step === 'review' && event.status === 'completed' && event.decision === 'hold') holds++;
    if (event.step === 'run' && event.status === 'finished') finished = true;
  }
  if (!finished || cases === 0 || !worst) throw new Error('Incomplete or empty run');
  return { extra, missing, affected, balanced, reviews, holds, maxGapMs, worst, ties, hours };
}
