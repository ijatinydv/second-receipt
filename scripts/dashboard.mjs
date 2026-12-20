import {build} from 'esbuild';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {loadDashboard} from '../dist/src/dashboard-data.js';

const assets = new Map();
const bundle = await build({entryPoints:['web/main.ts'],bundle:true,write:false,outdir:'dist/dashboard',
  format:'esm',target:'es2022',loader:{'.woff2':'file'},minify:true});
for(const f of bundle.outputFiles) assets.set('/'+basename(f.path),f.contents);
assets.set('/',await readFile('web/index.html'));
assets.set('/mark.svg',await readFile('web/mark.svg'));
const types = {js:'text/javascript',css:'text/css',svg:'image/svg+xml',woff2:'font/woff2'};
const port=4173;
const server=createServer(async (req,res)=>{
  const path=req.url;
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  if(req.method!=='GET' || !['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host)){
    res.writeHead(403).end(); return;
  }
  if(path==='/api/runs'){
    try {
      const {runs}=await loadDashboard(process.cwd());
      if(process.env.RECEIPT_EXTRA_ROOT){
        const extra=await loadDashboard(process.env.RECEIPT_EXTRA_ROOT);
        runs.push(...extra.runs.filter(r=>r.kind==='overnight' && !runs.some(item=>item.id===r.id && item.kind===r.kind)));
      }
      const snapshot=!runs.some(r=>r.kind==='shift');
      if(snapshot) runs.push(...JSON.parse(await readFile('web/example.json','utf8')));
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({runs,snapshot}));
    } catch { res.writeHead(500).end(); }
    return;
  }
  if(!assets.has(path)){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':types[path.split('.').pop()]??'text/html; charset=utf-8'}).end(assets.get(path));
});
server.listen(port,'127.0.0.1',()=>console.log('Second Receipt: http://127.0.0.1:'+port));
