import {createElement,LayoutDashboard,History,Activity,ChevronDown,GitBranch,ReceiptText,
  ArrowUpRight,ArrowRight,Clock3,ShieldCheck,GitPullRequest,Search,Repeat2,Wrench,Eye,
  CircleCheck,ChevronRight,RefreshCw,CalendarDays,Download,Layers,TriangleAlert,FlaskConical,Radio,CheckCheck} from 'lucide';
import type { Run } from '../src/dashboard-data.js';
import { paint } from './sky.js';
import { openReceipt } from './receipt.js';
import { replayPanel } from './replay.js';
import './main.css';

declare const __PUBLIC_RECEIPT__: boolean | undefined;
const publicBuild = typeof __PUBLIC_RECEIPT__ !== 'undefined' && __PUBLIC_RECEIPT__;

const app=document.querySelector<HTMLElement>('#app')!;
const repo='https://github.com/ijatinydv/second-receipt';
const sonar='https://sonarcloud.io/project/overview?id=ijatinydv_second-receipt';
const pages=['Overview','Run history','Activity'];
type Glyph=typeof Eye;
function icon(g:Glyph,size=17){return createElement(g,{width:size,height:size,'stroke-width':1.8,'aria-hidden':'true'})}
function el(tag:string,cls='',...kids:(Node|string)[]){
  const node=document.createElement(tag); node.className=cls; node.append(...kids);return node;
}
function btn(cls:string,onClick:()=>void,...kids:(Node|string)[]){
  const node=el('button',cls,...kids);node.onclick=onClick;return node;
}
function link(url:string,cls:string,...kids:(Node|string)[]){
  const a=document.createElement('a'); a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.className=cls;a.append(...kids);return a;
}
function time(at:string,date=false) {
  if(!Number.isFinite(Date.parse(at)))return '—';
  return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',...(date?{day:'numeric',month:'short',year:'numeric'}:{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}).format(new Date(at));
}
function duration(r:Run){
  const s=Math.round((r.elapsedMs??(Date.parse(r.end)-Date.parse(r.start)))/1000);
  return Number.isFinite(s)&&s>=0?[Math.floor(s/3600)+'h',Math.floor(s/60)%60+'m',s%60+'s'].filter(x=>x[0]!=='0').join(' ')||'0s':'—';
}
const kind=(r:Run)=>({shift:'Repair shift',overnight:'Overnight',rehearse:'Rehearsal'})[r.kind];
const key=(r:Run)=>r.kind+'/'+r.id;
let runs:Run[]=[],active:Run,example=false,page=0;
const pending=()=>publicBuild&&!runs.some(r=>r.kind==='overnight');
const pick=(r:Run)=>{active=r;go(0)};
function go(i:number){page=i;render();window.scrollTo(0,0)}
function mark(){
  const logo=document.createElement('img');logo.src='./mark.svg';logo.alt='';logo.width=34;logo.height=34;
  return btn('brand',()=>go(0),logo,'Second Receipt');
}
function header(){
  const tabs=el('nav','',...pages.map((p,i)=>btn(page===i?'tab current':'tab',()=>go(i),icon([LayoutDashboard,History,Activity][i]!),p)));
  const github=link(repo,'repo',icon(GitBranch,16),'ijatinydv/second-receipt',icon(ArrowUpRight,14));
  const avatar=el('span','avatar','JK');avatar.title='Jatin Kumar · Project owner';
  return el('header','top',el('div','wrap bar',mark(),tabs,el('div','account',github,avatar)));
}
function picker(){
  const select=document.createElement('select'); select.setAttribute('aria-label','Select a run');
  for(const r of runs)select.append(new Option(kind(r)+' · '+r.id,key(r),false,r===active));
  select.onchange=()=>{active=runs.find(r=>key(r)===select.value)!;render()};
  return el('label','picker',icon(Layers,15),el('span','',active.id),icon(ChevronDown,15),select);
}
const ok=(r:Run)=>r.complete&&!r.failures&&(r.kind!=='shift'||(r.decision==='approve'&&r.gate==='OK'&&(!r.pr||r.prGate==='OK')&&r.checks?.length&&r.checks.every(Boolean)))&&(!r.prGate||r.prGate==='OK')&&(!r.gate||r.gate==='OK');
function status(r:Run){
  return el('span','state '+(ok(r)?'positive':'warn'),el('i'),!r.complete?'Incomplete':ok(r)?(r.kind==='shift'?'Shift complete':kind(r)+' complete'):'Needs attention');
}
function hero(r:Run){
  const canvas=document.createElement('canvas');canvas.setAttribute('aria-hidden','true');paint(canvas);
  const line=el('div','hero-line',status(r),el('span','date',icon(CalendarDays,14),time(r.start,true)));

  let message='Review the latest recorded activity for this run.';
  if(r.kind!=='shift' && r.complete)message=(r.cases??0).toLocaleString()+' cases tested. '+(r.failures? r.failures+' failures need review.':(r.mismatches??'—')+' extra or missing ledger rows.');
  if(r.kind==='shift'&&r.complete)message=!ok(r)?'The repair is on hold. Review the gate and checks.':r.pr?'One duplicate refund caught. One fix ready for review.':'Duplicate refund reproduced. Review the proposed fix.';
  if(r.handoff)message=r.handoff.balanced+' cases balanced despite missing refunds.';
  const actions=el('div','actions',btn('primary',()=>openReceipt(r,pending()),icon(ReceiptText,18),'Morning Receipt'));
  if(r.handoff)actions.append(link(repo+'/tree/main/runs/public/'+r.id,'secondary','View evidence',icon(ArrowUpRight,16)));
  if(r.pr)actions.append(link(repo+'/pull/'+r.pr,'secondary','Review PR #'+r.pr,icon(ArrowUpRight,16)));
  return el('section','hero',canvas,el('div','hero-content',line,el('h1','','Good morning, Jatin.'),el('p','',message),actions));
}
function stats(r:Run){
  const gate=r.prGate??r.gate;
  const items:[Glyph,string,string,string][]=[[Clock3,'Run duration',duration(r),'violet']];
  if(r.kind==='shift'){
    items.push([Repeat2,'Reproductions',String(r.repeats??'—'),'blue'],
      [CheckCheck,'Repair checks',r.checks?r.checks.filter(Boolean).length+' / '+r.checks.length:'—','mint'],
      [ShieldCheck,'SonarQube gate',gate==='OK'?'Passed':gate??'Unknown',gate==='OK'?'mint':'amber']);
  } else items.push([Layers,'Cases',r.cases?.toLocaleString()??'—','blue'],[Radio,'HTTP requests',r.requests?.toLocaleString()??'—','violet'],[TriangleAlert,'Failures',String(r.failures??'—'),r.failures?'amber':'mint']);
  return el('section','stats',...items.map(([g,label,value,tone])=>{
    const kids=[el('span','tile '+tone,icon(g,21)),el('div','',el('div','caption',label),el('strong',g===ShieldCheck?tone:'',value))];
    return g===ShieldCheck?link(r.prGate?'https://sonarcloud.io/summary/new_code?id=ijatinydv_second-receipt&pullRequest='+r.pr:sonar,'metric panel',...kids):el('div','metric panel',...kids);
  }));
}
const roles:Record<string,[Glyph,string,string,string]>={
  investigator:[Search,'Investigator','Selected a replay seed','violet'],
  reproducer:[Repeat2,'Reproducer','Isolated the duplicate','blue'],
  repair:[Wrench,'Tirion','Drafted the SQL repair','amber'],
  reviewer:[Eye,'Reviewer','Checked the proposal','mint'],
};
function timeline(r:Run){
  const list=el('div','timeline');
  for(const [step,[glyph,name,desc,tone]] of Object.entries(roles)){
    const event=r.events.find(e=>e.step===step&&e.status==='completed');
    if(!event)continue;
    const copy=step==='investigator'&&r.seed!==undefined?'Selected seed '+r.seed:step==='reviewer'&&r.decision==='hold'?'Held for human review':desc;
    list.append(el('div','stage',el('span','tile '+tone,icon(glyph,17)),el('div','stage-copy',el('strong','',name),el('small','',copy)),el('time','',time(event.at))));
  }
  return el('section','panel agents',el('div','row',el('h2','','Agent activity'),el('span','tz','IST')),list,
    btn('all',()=>go(2),'View activity log',icon(ArrowRight,15)));
}
function log(r:Run,short=false){
  const entries=short?r.events.slice(-7):r.events;
  const download=btn('secondary',()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}));
    a.download=r.id+'-summary.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  },icon(Download,15),'Export summary');
  const section=el('section','panel log',el('div','row',el('h2','',short?'Recent events':'Event log'),download));
  section.append(el('p','caption',time(r.start,true)+' · IST · '+(r.kind==='shift'?'Recorded events':'Sampled campaign events')));
  for(const e of entries) section.append(el('div','entry',el('time','',time(e.at)),el('strong','',e.step),el('span','caption',e.detail),el('span',/failed|ERROR/.test(e.status)?'red':'',e.status)));
  return section;
}
function overview(r:Run){
  const body=el('div','overview',hero(r),stats(r));
  const replay=r.minimal?.join(',')==='refund-A,refund-B,refund-A'&&r.expected!==undefined&&r.actual!==undefined&&r.corrected!==undefined;
  if(replay)body.append(el('div','split',replayPanel(r),timeline(r)));
  else body.append(log(r,true));
  if(r.pr)body.append(el('section','panel draft',el('span','tile violet',icon(GitPullRequest,20)),el('div','',el('strong','','Review draft PR #'+r.pr),el('p','caption','Merchant-scoped refund index · Synthetic SQLite ledger · No automatic merge')),link(repo+'/pull/'+r.pr,'secondary','Open GitHub',icon(ArrowUpRight,16))));
  return body;
}
function historyPanel(){
  const list=el('section','panel history');
  for(const r of runs)list.append(btn('history-item',()=>pick(r),el('span','tile violet',icon(r.kind==='shift'?GitPullRequest:FlaskConical)),el('div','',el('strong','',r.id),el('small','',kind(r)+' · '+time(r.start,true)+' · '+time(r.start)+' IST')),el('time','',duration(r)),status(r),icon(ChevronRight,16)));
  return list;
}
function render(){
  const main=el('main','wrap');
  const title=el('div','page-heading',el('h2','',page===0?'Shift overview':pages[page]!));
  const controls=el('div','controls');
  if(page!==1)controls.append(picker());
  const refresh=btn('refresh',()=>void load(true),icon(RefreshCw,16));refresh.title='Refresh evidence';refresh.setAttribute('aria-label',refresh.title);
  controls.append(refresh);title.append(controls);main.append(title);
  if(publicBuild&&active.kind==='shift')main.append(el('p','caption',pending()?'Recorded short shift · Overnight results pending':'Recorded short shift'));
  if(example&&active.kind==='shift')main.append(el('p','caption','Saved example · Recorded synthetic run'));
  main.append(page===0?overview(active):page===1?historyPanel():log(active));
  main.append(el('footer','foot',el('span','','Second Receipt  /  Synthetic refund lab'),el('span','','Built with Tirion · Powered by Omega')));
  app.replaceChildren(header(),main);
}
async function load(refresh=false){
  try{
    const data=publicBuild
      ? {runs:await (await fetch('./runs.json')).json() as Run[],snapshot:false}
      : await (await fetch('/api/runs')).json();
    runs=data.runs.sort((a:Run,b:Run)=>b.start.localeCompare(a.start)); example=data.snapshot;
    active=(refresh&&active&&runs.find(r=>key(r)===key(active)))||runs.find(r=>r.kind==='overnight')||runs.find(r=>r.pr)||runs[0]!;
    if(!active)throw new Error('No data');
    render();
    if(publicBuild&&!refresh)openReceipt(active,pending());
    if(refresh){
      const notice=el('div','notice',icon(CircleCheck),'Evidence refreshed');
      notice.role='status';app.append(notice);setTimeout(()=>notice.remove(),2000);
    }
  }catch{app.replaceChildren(el('main','wrap',el('h2','','Evidence unavailable'),btn('secondary',()=>void load(),'Retry')))}
}
void load();
