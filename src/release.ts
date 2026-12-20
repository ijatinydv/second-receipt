import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { proposalSource, runCandidate } from './candidate.js';
import { publishDraft, reviseDraft } from './publish.js';
import { readPrGate } from './pr-gate.js';
import { draftRepair } from './repair.js';
import { verifyRepair } from './verify.js';
import { readGate } from './gate.js';

type Log = (step:string,status:string,detail:string) => void;
type Draft = Awaited<ReturnType<typeof publishDraft>>;

function persist(path:string, value:unknown) {
  writeFileSync(path+'.tmp',JSON.stringify(value,null,2),{flush:true});
  renameSync(path+'.tmp',path);
}

export function checkCandidate(sql:string, trace:string[]) {
  const source = proposalSource(sql);
  const baseline = runCandidate();
  const patched = runCandidate(source);
  const checks = verifyRepair(sql,trace);
  if (baseline.ok || !patched.ok || !checks.every(c=>c.ok)) throw new Error('Candidate regression failed');
  return {source,baseline,patched};
}

async function waitForGate(draft:Draft, base:string) {
  for (let count=0; count<12; count++) {
    const result = await readPrGate(draft.number,draft.sha,base);
    if (result.status !== 'PENDING') return result;
    await pause(6000);
  }
  return {status:'PENDING',findings:[]};
}

export async function deliver(dir:string, id:string, base:string, log:Log) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Draft IDs require lowercase letters, digits or hyphens');
  const read = (name:string) => readFileSync(join(dir,name),'utf8');
  const reviewer = JSON.parse(read('reviewer.json'));
  const gate = await readGate(base);
  if (reviewer.decision !== 'approve' || reviewer.gate?.revision !== base || gate.status !== 'OK') {
    throw new Error('A current passing base and local approval are required');
  }
  const sql = read('repair.sql').trim();
  if (sql !== JSON.parse(read('repair.json')).sql) throw new Error('Changed proposal');
  const {report} = JSON.parse(read('reproducer.json'));
  const {source,baseline,patched} = checkCandidate(sql,report.minimal);
  const branch = 'second-receipt/'+id;
  const body = [
    '## Synthetic refund replay',
    'Tirion proposed a merchant-scoped SQLite index. The existing conflict-safe writer needs this index to reject delayed duplicates.',
    'A, B, A produced '+baseline.actualCount+' rows before the migration and '+patched.actualCount+' afterwards. All four local controls passed.',
    'Run `npm ci` and `npm test` on this branch. The candidate test reads the proposed module as data and validates its SQL before replay.',
    'This targets fresh synthetic databases only. Existing duplicates require separate reconciliation. Human review required. No automatic merge.',
  ].join('\n\n');
  const revision = join(dir,'revision');
  const saved = join(dir,'draft.json');
  const revising = existsSync(join(revision,'repair.sql'));
  const initial:Draft = revising ? JSON.parse(read('draft.json')) : await publishDraft(base,branch,source,body);
  if (!revising) persist(saved,initial);
  log('GitHub','draft',initial.url);
  let draft = initial;
  let result = await waitForGate(initial,base);
  if (revising || (result.status === 'ERROR' && result.findings.length)) {
    mkdirSync(revision,{recursive:true});
    log('Tirion','revision','One bounded attempt using Sonar findings');
    const next = await draftRepair(revision,JSON.stringify({previous:sql,findings:result.findings,
      task:'Resolve relevant Sonar findings within the approved migration scope only. Leave unchanged if unrelated.'}));
    const candidate = checkCandidate(next,report.minimal);
    if (candidate.source !== source) {
      draft = {...initial,sha:await reviseDraft(branch,initial.sha,candidate.source)};
      result = await waitForGate(draft,base);
    }
  }
  persist(join(dir,'pr-review.json'),{...draft,base,...result});
  log('SonarQube PR',result.status,draft.sha);
  if (result.status !== 'OK') throw new Error('Draft held for review: '+result.status);
}
