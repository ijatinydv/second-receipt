import type { Run } from '../src/dashboard-data.js';
import './night.css';

const base = 'https://github.com/ijatinydv/second-receipt';
const fmt = (n:number) => n.toLocaleString('en-US');
function add(parent:HTMLElement,tag:string,cls:string,copy=''){
  const node=document.createElement(tag);
  node.className=cls;
  node.textContent=copy;
  parent.append(node);
  return node;
}
function link(parent:HTMLElement,name:string,url:string){
  const a=document.createElement('a');
  a.href=url;
  a.textContent=name;
  a.target='_blank';
  a.rel='noopener noreferrer';
  parent.append(a);
}
export function nightReceipt(paper:HTMLElement,run:Run){
  const h=run.handoff!;
  const path='runs/public/'+run.id+'/';
  const files=base+'/blob/main/'+path;
  const raw='https://raw.githubusercontent.com/ijatinydv/second-receipt/main/'+path;
  paper.classList.add('night');
  paper.replaceChildren();
  const top=add(paper,'header','nt-top');
  add(top,'span','','SECOND RECEIPT  /  SYNTHETIC REFUNDS');
  add(top,'span','nt-pass','✓  8 HOURS AUDITED');
  add(paper,'h1','sr-title','Morning Receipt');
  add(paper,'p','nt-time','20 Dec, 8:41 PM → 21 Dec, 4:41 AM IST   ·   2026   ·   No live payments');
  const story=add(paper,'section','nt-story');
  add(story,'h2','',fmt(h.balanced)+' times, the total was right and the ledger was wrong.');
  add(story,'p','','Case 1,699 · Two merchants shared a refund ID. The faulty receiver skipped C and counted D twice. Each refund was $25.');
  for(const [name,letters] of [['Expected','DBAC'],['Recorded','DBAD']] as const){
    const row=add(story,'div','nt-row');
    add(row,'span','',name);
    [...letters].forEach((c,i)=>add(row,'b',i===3?(c==='C'?'nt-good':'nt-bad'):'',c));
    add(row,'strong','','$100');
  }
  const grid=add(paper,'section','nt-grid');
  for(const [label,n] of [['Cases',run.cases],['HTTP requests',run.requests],['Extra rows',h.extra],['Missing rows',h.missing]] as const){
    const cell=add(grid,'div','');
    add(cell,'strong','',fmt(n!));
    add(cell,'small','',label);
  }
  const timeline=add(paper,'section','nt-timeline');
  add(timeline,'h2','nt-label','Cases per hour · '+(h.maxGapMs/1000)+'s longest event gap');
  const bars=add(timeline,'div','nt-bars');
  for(const [i,n] of h.hours.entries()){
    const cell=add(bars,'div','');
    cell.title='Hour '+(i+1)+' · '+fmt(n)+' cases';
    const bar=add(cell,'div','');
    bar.style.height=(24*n/Math.max(...h.hours))+'px';
    add(cell,'span','',fmt(n));
  }
  add(paper,'p','nt-body',h.reviews+' agent reviews · '+h.holds+' holds · '+run.failures+' agent or control failures. The corrected receiver passed every case. All '+fmt(run.djangoSamples!)+' django-payments samples reached zero balance after Second Receipt filtered retries.');
  const action=add(paper,'section','nt-action');
  add(action,'h2','nt-label','One decision for this morning');
  add(action,'p','','Before approving draft #1, replay case 1,699. Require one row per refund, even when the $100 total balances. The overnight campaign deployed no changes.');
  add(paper,'p','nt-note','After the audit, the export rejected a file path. We reran the export and verified both files byte for byte.');
  const links=add(paper,'nav','nt-links');
  link(links,'Review draft #1 ↗',base+'/pull/1');
  link(links,'Full run log ↗',raw+'events.jsonl');
  link(links,'Audit ↗',files+'audit.json');
  link(links,'Case notes ↗',files+'Morning-Receipt.md');
  return ['Second Receipt · '+run.id,fmt(run.cases!)+' cases in 8 hours. '+h.balanced+' cases balanced despite missing refunds.','Review draft #1 against case 1,699. No changes deployed.',files+'Morning-Receipt.md'].join('\n');
}
