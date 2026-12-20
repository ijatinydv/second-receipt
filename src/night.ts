import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { platform } from 'node:os';

import { readGate } from './gate.js';
import { createTirionProvider, planInvestigation } from './agent.js';
import { reproduce, review } from './crew.js';
import { draftRepair } from './repair.js';
import { verifyRepair } from './verify.js';
import { runWorkflow } from './workflow.js';
import { deliver } from './release.js';

const gitExecutable = platform() === 'win32' ? 'C:\\Program Files\\Git\\cmd\\git.exe' : '/usr/bin/git';
const id = process.argv[2];
if (!id || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}$/.test(id)) throw new Error('Usage: npm run night -- shift-id');
const dir = join('runs', 'shifts', id);
mkdirSync(dir, {recursive:true});
const provider = createTirionProvider();
const pathFor = (name: string) => join(dir, name + '.json');
function load<T>(name: string): T {
  return JSON.parse(readFileSync(pathFor(name), 'utf8')) as T;
}
function log(step: string, status: string, detail = '') {
  const at = new Date().toISOString();
  appendFileSync(join(dir, 'events.jsonl'), JSON.stringify({at, id, step, status, detail}) + '\n');
  console.log(at.slice(11,19), step, status, detail);
}
type Evidence = Awaited<ReturnType<typeof reproduce>>;
async function execute(step: string) {
  if (step === 'investigator') {
    const plan = await planInvestigation(provider, 'A refund receiver stores only the latest refund ID. Two partial refunds have equal amounts. Investigate late delivery of the first.');
    return { data: plan, detail: 'seed ' + plan.seed };
  }
  if (step === 'reproducer') {
    const result = await reproduce(provider, load('investigator'));
    const r = result.report;
    return { data: result, detail: r.minimal.join(' > ') + ' | ' + r.reproductions + ' reproductions' };
  }
  const evidence = load<Evidence>('reproducer');
  if (step === 'repair') {
    const sql = await draftRepair(dir, JSON.stringify(evidence));
    const checks = verifyRepair(sql, evidence.report.minimal);
    return { data: {sql, checks}, detail: 'Tirion repair.sql | ' + checks.filter(c => c.ok).length + '/' + checks.length + ' checks passed' };
  }
  if (step !== 'reviewer') throw new Error('Unknown workflow step');
  const {sql} = load<{sql:string}>('repair');
  if (readFileSync(join(dir,'repair.sql'),'utf8').trim() !== sql) throw new Error('Repair changed');
  const checks = verifyRepair(sql, evidence.report.minimal);
  const revision = execFileSync(gitExecutable,['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const clean = !execFileSync(gitExecutable,['status','--porcelain'],{encoding:'utf8'}).trim();
  const gate = await readGate(revision);
  log('SonarQube',gate.status,revision.slice(0,10));
  const passed = clean && gate.status === 'OK' && checks.every(c => c.ok);
  const verdict = await review(provider, JSON.stringify({evidence, sql, checks, clean, gate, scope:'Gate covers repository baseline only. Synthetic SQL with existing conflict-safe writer. Human review required.'}), passed);
  return { data: {...verdict, gate, clean}, detail: verdict.decision + ' | no merge' };
}

async function perform(step: string) {
  const destination = pathFor(step);
  if (existsSync(destination)) {
    load(step);
    log(step, 'reused');
    return;
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    log(step, 'started', 'attempt ' + attempt);
    try {
      const result = await execute(step);
      writeFileSync(destination + '.tmp', JSON.stringify(result.data, null, 2), {flush:true});
      renameSync(destination + '.tmp', destination);
      log(step, 'completed', result.detail);
      return;
    } catch (error) {
      log(step, 'failed', error instanceof Error ? error.name : 'error');
      if (attempt === 2 || existsSync(destination)) throw error;
    }
  }
}

const lock = new DatabaseSync(join(dir, 'owner.sqlite'));
try {
  lock.exec('BEGIN EXCLUSIVE');
  const checkpoint = existsSync(pathFor('checkpoint')) ? load<{nextNodeIds:string[]}>('checkpoint') : undefined;
  log('Omega', checkpoint ? 'resume' : 'start', checkpoint?.nextNodeIds.join(',') ?? id);
  await runWorkflow(dir, perform);
  const result = load<{decision:string}>('reviewer');
  log('Omega', 'finished', result.decision + ' | human review required');
  if (process.argv[3] === '--draft') {
    if (execFileSync(gitExecutable,['status','--porcelain'],{encoding:'utf8'}).trim()) throw new Error('Dirty working tree');
    const base = execFileSync(gitExecutable,['rev-parse','HEAD'],{encoding:'utf8'}).trim();
    await deliver(dir,id,base,log);
  }
} finally { lock.close(); }
