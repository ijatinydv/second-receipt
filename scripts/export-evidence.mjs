import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ID = /^[a-z0-9-]{1,48}$/;
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789-';
const SCRIPT_DIR = fileURLToPath(new URL('.', import.meta.url));
const CHECKOUT_ROOT = resolve(SCRIPT_DIR, '..');
const TONIGHT_ROOT = resolve(CHECKOUT_ROOT, '../tonight');
function reconstructRunId(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 48) throw new Error('Invalid run id');
  let safeId = '';
  for (const character of value) {
    const index = ALPHABET.indexOf(character);
    if (index < 0) throw new Error('Invalid run id');
    safeId += ALPHABET.charAt(index);
  }
  return safeId;
}
const EVENT_KEYS = new Set(['at', 'step', 'status', 'mode', 'id', 'framework', 'provider', 'revision', 'cycle', 'seed', 'reproductions', 'minimal', 'decision', 'index', 'trace', 'extra', 'missing', 'controlOk', 'indexOffset', 'requests', 'cases', 'received', 'consecutiveFailures', 'error', 'djangoEvery', 'refunds', 'skipped', 'refundedCents', 'remainingCents']);
const SUMMARY_KEYS = new Set(['id', 'mode', 'startedAt', 'endedAt', 'elapsedMs', 'controlFailures', 'attempts', 'agentFailures', 'totalRequests', 'mismatches', 'peakSeverity', 'djangoSamples']);
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const patterns = new Map(Object.entries({
  id: ID, mode: /^(overnight|rehearse)$/, framework: /^Omega$/, provider: /^Tirion$/,
  step: /^(run|plan|reproduce|review|case|model|batch|django)$/, status: /^(started|completed|finished|failed)$/,
  revision: /^[a-f0-9]{40}$/, decision: /^(approve|hold)$/, trace: /^[ABCD]{16}$/,
  minimal: /^refund-[AB](,refund-[AB]){1,15}$/, at: timestamp, startedAt: timestamp, endedAt: timestamp
}));
function safeObject(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid evidence object');
  for (const [key, item] of Object.entries(value)) {
    const pattern = patterns.get(key);
    let valid = Number.isSafeInteger(item) && item >= 0;
    if (pattern) valid = typeof item === 'string' && pattern.test(item);
    if (key === 'elapsedMs') valid = Number.isFinite(item) && item >= 0;
    if (key === 'controlOk') valid = typeof item === 'boolean';
    if (!keys.has(key) || !valid || key === 'error') throw new Error('Evidence needs manual review');
  }
}
function report(events, summary, audit) {
  const cases = events.filter(e => e.step === 'case');
  const worst = cases.reduce((best, e) => !best || (e.missing + e.extra) > (best.missing + best.extra) ? e : best, undefined);
  const reviews = events.filter(e => e.step === 'review' && e.status === 'completed');
  const holds = reviews.filter(e => e.decision === 'hold').length;
  const controls = events.filter(e => e.step === 'case' && e.controlOk === false).length;
  const failed = events.filter(e => e.status === 'failed').length;
  const action = controls || failed ? 'Investigate the recorded control or run failures before any further use.' : holds ? 'Resolve the reviewer hold with a human before proceeding.' : 'Have a human review the synthetic results before proceeding.';
  const scope = summary.mode === 'overnight' ? 'Overnight campaign' : 'Rehearsal only';
  return `# Morning Receipt — ${summary.id}

**${scope} · synthetic refunds**
${summary.startedAt} to ${summary.endedAt}

The faulty receiver had **${summary.mismatches} extra or missing ledger rows** across ${cases.length} cases and ${summary.totalRequests} HTTP requests to both receivers. No money moved.

${summary.djangoSamples ? `**django-payments · DummyProvider** checked ${summary.djangoSamples} sampled histories. Each started with three payments ($50, $25, $25). Second Receipt filtered 12 repeat deliveries and the app applied four $25 refunds per sample. All three stored balances reached $0.` : ''}

- Completed reviews: ${reviews.length}. Human holds: ${holds}.
- Control failures: ${controls}. Failed events: ${failed}.
- Worst trace: ${worst ? `${worst.trace} (missing ${worst.missing}, extra ${worst.extra})` : 'none'}.
- Longest gap between logged events: ${audit.longestGapMs} ms.

### What changed

The campaign compared a faulty receiver with a corrected control. It did not deploy or merge a change. The merchant-scoped index is a [separate draft for review](https://github.com/ijatinydv/second-receipt/pull/1).

### Your next step

${action} Check that two merchants can still use the same refund ID. Compare the [event log](events.jsonl) with the [totals](summary.json).
`;
}

export function generateReport(events, summary, audit = {}) { return report(events, summary, audit); }
export function exportEvidence(checkoutRoot, runId, preview = false) {
  const safeRunId = reconstructRunId(runId);
  const root = resolve(checkoutRoot);
  const mode = preview ? 'rehearse' : 'overnight';
  const input = join(root, 'runs', mode, safeRunId);
  const eventText = readFileSync(join(input, 'events.jsonl'), 'utf8');
  const summaryText = readFileSync(join(input, 'summary.json'), 'utf8');
  const summary = JSON.parse(summaryText);
  safeObject(summary, SUMMARY_KEYS);
  if (summary.id !== safeRunId || summary.mode !== mode || Object.keys(summary).length !== SUMMARY_KEYS.size - (summary.djangoSamples === undefined ? 1 : 0) ||
      summary.agentFailures || summary.controlFailures || !(Date.parse(summary.endedAt) - Date.parse(summary.startedAt) >= (preview ? 0 : 21600000))) throw new Error('Incomplete or failed campaign');
  const events = eventText.trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
  if (!events.length) throw new Error('No events');
  for (const e of events) safeObject(e, EVENT_KEYS);
  const first = events[0], last = events.at(-1);
  if (first.step !== 'run' || first.status !== 'started' || first.mode !== mode || first.id !== safeRunId ||
      first.framework !== 'Omega' || first.provider !== 'Tirion' || !first.revision ||
      last.step !== 'run' || last.status !== 'finished' || last.mode !== mode || last.cases !== summary.attempts ||
      !(Date.parse(last.at) - Date.parse(first.at) >= (preview ? 0 : 21600000))) throw new Error('Missing campaign boundaries');
  if (JSON.stringify(summary,null,2)+'\n' !== summaryText || events.map(e => JSON.stringify(e)+'\n').join('') !== eventText) throw new Error('Unexpected log encoding');
  const auditPath = join(fileURLToPath(new URL('..', import.meta.url)), 'dist', 'src', 'audit.js');
  const audited = spawnSync(process.execPath, [auditPath, mode, safeRunId], { cwd: root, encoding: 'utf8' });
  if (audited.error || audited.status !== 0) throw new Error(`Audit rejected evidence: ${audited.stderr || audited.stdout || audited.error}`);
  const auditLine = audited.stdout.trim().split(/\r?\n/).at(-1) ?? '';
  const audit = JSON.parse(auditLine);
  if (preview) return report(events, summary, audit);
  if (audit.sixHourSpan !== true) throw new Error('Audit did not verify six-hour span');
  const out = join(process.cwd(), 'runs', 'public', safeRunId);
  mkdirSync(join(process.cwd(), 'runs', 'public'), { recursive: true });
  mkdirSync(out); // exclusive: never replace a prior export
  writeFileSync(join(out, 'events.jsonl'), eventText, { flag: 'wx' });
  writeFileSync(join(out, 'summary.json'), summaryText, { flag: 'wx' });
  writeFileSync(join(out, 'Morning-Receipt.md'), report(events, summary, audit), { flag: 'wx' });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const preview = process.argv.length === 5 && process.argv[4] === '--preview-rehearsal';
    if ((!preview && process.argv.length !== 4) || (preview && process.argv.length !== 5)) throw new Error('Invalid arguments');
    const rootArgument = process.argv[2];
    const root = rootArgument === '.' ? CHECKOUT_ROOT : rootArgument === '../tonight' ? TONIGHT_ROOT : undefined;
    if (!root) throw new Error('Invalid root');
    const safeRunId = reconstructRunId(process.argv[3]);
    exportEvidence(root, safeRunId, preview);
    if (preview) console.log('Rehearsal evidence verified');
    else console.log('Evidence ready for local review');
  } catch {
    console.error('Evidence export failed');
    process.exitCode = 1;
  }
}
