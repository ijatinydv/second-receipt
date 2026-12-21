import { lstat, open, readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { validateRepair } from './repair.js';

import { summarizeHandoff, type HandoffSummary } from './handoff.js';

export interface Run {
  handoff?: HandoffSummary;
  id: string;
  kind: 'shift' | 'rehearse' | 'overnight';
  start: string;
  end: string;
  events: { at: string; step: string; status: string; detail: string }[];
  seed?: number;
  minimal?: string[];
  deliveries?: string[];
  repeats?: number;
  expected?: number;
  actual?: number;
  corrected?: number;
  checks?: boolean[];
  sql?: string;
  gate?: string;
  pr?: number;
  prGate?: string;
  sha?: string;
  decision?: string;
  cases?: number;
  djangoSamples?: number;
  requests?: number;
  mismatches?: number;
  failures?: number;
  elapsedMs?: number;
  complete: boolean;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const str = (v: unknown): string | undefined => typeof v === 'string' ? v : undefined;
const strings = (v: unknown): string[] | undefined => Array.isArray(v) && v.every(x => typeof x === 'string') ? v : undefined;

async function regularDirectory(path: string): Promise<boolean> {
  try { const s = await lstat(path); return s.isDirectory() && !s.isSymbolicLink(); } catch { return false; }
}
async function readJson(path: string): Promise<Json | undefined> {
  try {
    const s = await lstat(path);
    if (!s.isFile() || s.isSymbolicLink() || s.size > 1_000_000) return undefined;
    const value: unknown = JSON.parse(await readFile(path, 'utf8'));
    return isObject(value) ? value : undefined;
  } catch { return undefined; }
}
async function readLinesBounded(path: string): Promise<string[]> {
  try {
    const s = await lstat(path);
    if (!s.isFile() || s.isSymbolicLink()) return [];
    const file = await open(path, 'r');
    try {
      const cap = 48 * 1024;
      const firstSize = Math.min(s.size, cap / 2);
      const first = Buffer.alloc(firstSize);
      await file.read(first, 0, firstSize, 0);
      let text = first.toString('utf8');
      if (s.size > firstSize) {
        const tailSize = Math.min(s.size - firstSize, cap / 2);
        const tail = Buffer.alloc(tailSize);
        await file.read(tail, 0, tailSize, s.size - tailSize);
        text += (s.size > cap ? '\n' : '') + tail.toString('utf8');
      }
      return text.split(/\r?\n/).filter(Boolean).slice(-1000);
    } finally { await file.close(); }
  } catch { return []; }
}
function safeDetail(raw: Json): string {
  const parts: string[] = [];
  for (const key of ['seed', 'cycle', 'index', 'cases', 'reproductions', 'requests', 'mismatches', 'failures', 'extra', 'missing']) {
    const value = num(raw[key]); if (value !== undefined) parts.push(`${key}=${value}`);
  }
  const decision = str(raw.decision);
  if (decision && ['approve', 'hold', 'reject', 'revise', 'pass', 'fail'].includes(decision.toLowerCase())) parts.push(decision.toLowerCase());
  const text = str(raw.detail);
  if (text && /^(?:attempt \d+|seed \d+|approve \| no merge|approve \| human review required|Tirion repair\.sql \| \d+\/\d+ checks passed)$/i.test(text)) parts.push(text);
  return parts.join('; ');
}
async function loadEvents(dir: string): Promise<Run['events']> {
  const rows: Run['events'] = [];
  for (const line of await readLinesBounded(join(dir, 'events.jsonl'))) {
    try {
      const x: unknown = JSON.parse(line); if (!isObject(x)) continue;
      const at = str(x.at), step = str(x.step), status = str(x.status);
      if (!at || !step || !status || !/^\d{4}-\d\d-\d\dT/.test(at)) continue;
      rows.push({ at, step: /^(?:[a-zA-Z0-9_-]{1,32}|SonarQube PR)$/.test(step) ? step : 'event', status: /^[a-zA-Z0-9_-]{1,32}$/.test(status) ? status : 'unknown', detail: safeDetail(x) });
    } catch { /* ignore incomplete JSONL records */ }
  }
  return rows.slice(-40);
}
async function children(path: string): Promise<string[]> {
  const parent = dirname(path);
  if (!await regularDirectory(parent) || !await regularDirectory(path)) return [];
  try {
    const names = await readdir(path);
    const result: string[] = [];
    for (const name of names) if (/^[a-zA-Z0-9_-]{1,100}$/.test(name) && await regularDirectory(join(path, name))) result.push(name);
    return result;
  } catch { return []; }
}

export async function loadDashboard(root: string): Promise<{ runs: Run[] }> {
  const runs: Run[] = [];
  for (const [folder, kind] of [['shifts', 'shift'], ['rehearse', 'rehearse'], ['public', 'overnight'], ['overnight', 'overnight']] as const) {
    for (const id of await children(join(root, 'runs', folder))) {
      if (runs.some(r => r.id === id && r.kind === kind)) continue;
      const dir = join(root, 'runs', folder, id);
      const events = await loadEvents(dir);
      const summary = await readJson(join(dir, 'summary.json'));
      if (kind !== 'shift') {
        const times = events.map(e => e.at);
        const start = str(summary?.startedAt) ?? times[0] ?? '';
        const end = str(summary?.endedAt) ?? times.at(-1) ?? '';
        const run: Run = { id, kind, start, end, events, complete: events.some(e => e.step === 'run' && e.status === 'finished') || (kind === 'rehearse' && !events.length && Boolean(summary?.endedAt)) };
        const samples = num(summary?.djangoSamples); if (samples !== undefined) run.djangoSamples = samples;
        const attempts = num(summary?.attempts); if (attempts !== undefined) run.cases = attempts;
        const totalRequests = num(summary?.totalRequests); if (totalRequests !== undefined) run.requests = totalRequests;
        const mismatches = num(summary?.mismatches); if (mismatches !== undefined) run.mismatches = mismatches;
        const elapsedMs = num(summary?.elapsedMs); if (elapsedMs !== undefined) run.elapsedMs = elapsedMs;
        const failureCount = num(summary?.failures) ?? ((num(summary?.controlFailures) ?? 0) + (num(summary?.agentFailures) ?? 0));
        if (summary) run.failures = failureCount;
        if (folder === 'public' && run.complete && run.cases !== undefined) {
          const path = join(dir,'events.jsonl');
          const info = await lstat(path);
          if (!info.isFile() || info.size > 64 * 1024 * 1024) throw new Error('Unexpected public log');
          const details = summarizeHandoff(await readFile(path,'utf8'));
          if (details.hours.reduce((a,b)=>a+b,0) !== run.cases || details.extra + details.missing !== run.mismatches) throw new Error('Public totals disagree');
          run.handoff = details;
        }
        runs.push(run); continue;
      }
      const reproducer = await readJson(join(dir, 'reproducer.json'));
      const report = isObject(reproducer?.report) ? reproducer.report : reproducer;
      const repair = await readJson(join(dir, 'repair.json'));
      const reviewer = await readJson(join(dir, 'reviewer.json'));
      const prReview = await readJson(join(dir, 'pr-review.json'));
      const checksRaw = repair?.checks;
      const checks = Array.isArray(checksRaw) ? checksRaw.map(c => isObject(c) && c.ok === true) : undefined;
      const pr = num(prReview?.number);
      const gate = isObject(reviewer?.gate) ? str(reviewer.gate.status) : undefined;
      const times = events.map(e => e.at);
      const terminal = events.filter(e => e.step === 'Omega' && e.status === 'finished');
      const sonarPr = events.find(e => e.step === 'SonarQube PR');
      const end = sonarPr?.at ?? terminal[0]?.at ?? times.at(-1) ?? '';
      const run: Run = { id, kind, start: times[0] ?? '', end, events, complete: terminal.length > 0 };
      const seed = num(report?.seed); if (seed !== undefined) run.seed = seed;
      const minimal = strings(report?.minimal); if (minimal) run.minimal = minimal;
      const deliveries = strings(report?.deliveries); if (deliveries) run.deliveries = deliveries;
      const repeats = num(report?.reproductions); if (repeats !== undefined) run.repeats = repeats;
      const faulty = isObject(report?.faulty) ? report.faulty : undefined;
      const corrected = isObject(report?.correct) ? report.correct : undefined;
      const cents = (value: unknown): number | undefined => { const n = num(value); return n !== undefined && Number.isInteger(n) ? n : undefined; };
      const expected = cents(faulty?.expectedTotalCents); if (expected !== undefined) run.expected = expected;
      const actual = cents(faulty?.actualTotalCents); if (actual !== undefined) run.actual = actual;
      const firstCheck = Array.isArray(checksRaw) && isObject(checksRaw[0]) ? checksRaw[0] : undefined;
      const correctedCents = cents(firstCheck?.actualTotalCents); if (correctedCents !== undefined) run.corrected = correctedCents;
      if (checks) run.checks = checks;
      const sql = str(repair?.sql);
      if (sql) { try { run.sql = validateRepair(sql); } catch { /* do not expose unvalidated SQL */ } }
      if (gate) run.gate = gate;
      if (pr !== undefined) run.pr = pr;
      const prGate = str(prReview?.status); if (prGate) run.prGate = prGate;
      const sha = str(prReview?.sha); if (sha && /^[a-f0-9]{7,40}$/i.test(sha)) run.sha = sha;
      const decision = str(reviewer?.decision); if (decision && /^[a-zA-Z -]{1,40}$/.test(decision)) run.decision = decision;
      runs.push(run);
    }
  }
  runs.sort((a, b) => b.start.localeCompare(a.start));
  return { runs };
}
