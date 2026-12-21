import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeHandoff } from '../src/handoff.js';
import { traceFor } from '../src/campaign.js';

const event = (step: string, status: string, at: number, fields: Record<string, unknown> = {}) =>
  JSON.stringify({ step, status, at: new Date(at).toISOString(), ...fields });

test('summarizes finished overnight cases, reviews and hourly windows', () => {
  const start = Date.UTC(2025, 0, 1);
  const text = [
    event('run', 'started', start),
    event('case', 'completed', start + 10, { index: 0, trace: traceFor(0), missing: 2, extra: 1 }),
    event('review', 'completed', start + 3_600_000, {decision:'hold'}),
    event('plan', 'started', start + 2 * 3_600_000),
    event('case', 'completed', start + 9 * 3_600_000, { index: 1, trace: traceFor(1), missing: 0, extra: 4 }),
    event('run', 'finished', start + 9 * 3_600_000 + 5),
  ].join('\n');
  assert.deepEqual(summarizeHandoff(text), {
    extra: 5, missing: 2, affected: 1, balanced: 0, reviews: 1, holds: 1, maxGapMs: 7 * 3_600_000,
    worst: { index: 1, trace: traceFor(1), extra: 4, missing: 0, line: 5 }, ties: 0,
    hours: [1, 0, 0, 0, 0, 0, 0, 1],
  });
});

test('rejects malformed case data and runs without cases', () => {
  const start = Date.UTC(2025, 0, 1);
  assert.throws(() => summarizeHandoff(event('run', 'started', start) + '\n' +
    event('case', 'completed', start + 1, { index: 0, trace: 'unsafe', missing: 0, extra: 0 }) + '\n' +
    event('run', 'finished', start + 2)));
  assert.throws(() => summarizeHandoff([event('run', 'started', start), event('run', 'finished', start + 1)].join('\n')));
});
