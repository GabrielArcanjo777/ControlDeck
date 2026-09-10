const express=require('express');
const http=require('http');
const crypto=require('crypto');
const path=require('path');
const { spawn }=require('child_process');
const BrowserEngine=require('./browser');
const { ActionQueue }=require('./queue');

const ROOT=path.resolve(__dirname,'..');
const app=express();
const server=http.createServer(app);
const queue=new ActionQueue();
const sessionToken=process.env.CONTROLDECK_SESSION_TOKEN || crypto.randomBytes(24).toString('hex');
const browser=new BrowserEngine(()=>{});

app.disable('x-powered-by');
app.use(express.json({limit:'1mb'}));
app.use((req,res,next)=>{
  if (req.path==='/api/health') return next();
  const t=req.headers['x-controldeck-token'];
  if (t!==sessionToken) return res.status(401).json({ok:false,error:'unauthorized'});
  next();
});

class DesktopBridge {
  constructor(){ this.proc=null; this.seq=1; this.pending=new Map(); if (process.env.CONTROLDECK_DISABLE_DESKTOP!=='1') this._spawn(); }
  _spawn(){
    if (this.proc) return;
    const py=process.env.CONTROLDECK_PYTHON || 'py';
    const bridgePath=process.env.CONTROLDECK_DESKTOP_BRIDGE || path.join(__dirname,'desktop_bridge.py');
    const args=process.env.CONTROLDECK_PYTHON ? [bridgePath] : ['-3.11',bridgePath];
    this.proc=spawn(py,args,{cwd:ROOT,stdio:['pipe','pipe','pipe'],windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8',PYTHONUTF8:'1'}});
    let buf='';
    this.proc.stdout.on('data',chunk=>{
      buf+=chunk.toString(); const lines=buf.split(/\r?\n/); buf=lines.pop();
      for (const line of lines) {
        if (!line.trim().startsWith('{')) continue;
        try { const msg=JSON.parse(line); const p=this.pending.get(msg.id); if (p){ this.pending.delete(msg.id); clearTimeout(p.timer); p.resolve(msg); } } catch {}
      }
    });
    this.proc.on('exit',()=>{ const err=new Error('Desktop bridge exited'); for (const p of this.pending.values()){ clearTimeout(p.timer); p.reject(err); } this.pending.clear(); this.proc=null; });
  }
  request(action,timeout=6000){
    if (process.env.CONTROLDECK_DISABLE_DESKTOP==='1') return Promise.reject(new Error('Desktop disabled'));
    if (!this.proc) this._spawn();
    const id=this.seq++;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{ this.pending.delete(id); try{this.proc?.kill();}catch{} reject(new Error(`Desktop timeout for ${action.op}`)); },timeout);
      this.pending.set(id,{resolve,reject,timer});
      this.proc.stdin.write(JSON.stringify({id,action})+'\n');
    });
  }
}
const desktop=new DesktopBridge();

function confirmed(req){ return req.headers['x-controldeck-confirm']==='yes'; }
function cleanAction(body,req){ const action={...(body||{})}; delete action.__confirmedByServer; action.__confirmedByServer=confirmed(req); return action; }
function errorResponse(res,e,status=400){ return res.status(status).json({ok:false,error:e.message,code:e.code,details:e.details}); }

app.get('/api/health',(_q,res)=>res.json({ok:true,name:'ControlDeck',version:'3.2.0-hardened',desktop:process.env.CONTROLDECK_DISABLE_DESKTOP!=='1'}));
app.get('/api/state',async(_q,res)=>{ try{res.json({ok:true,tabs:await browser.tabs(),queueDepth:queue.depth});}catch(e){errorResponse(res,e,500);} });
app.post('/api/browser/action',(req,res)=>queue.run(async()=>{ try{res.json({ok:true,result:await browser.action(cleanAction(req.body,req))});}catch(e){errorResponse(res,e);} }).catch(e=>errorResponse(res,e,503)));

app.post('/api/browser/batch',(req,res)=>queue.run(async()=>{
  try{
    const actions=Array.isArray(req.body)?req.body:(req.body.actions||[]);
    if (actions.length>50) return res.status(413).json({ok:false,code:'BATCH_TOO_LARGE',error:'Maximum 50 actions per batch'});
    const results=[];
    for (const raw of actions) {
      try { results.push({ok:true,result:await browser.action(cleanAction(raw,req))}); }
      catch(e) { results.push({ok:false,error:e.message,code:e.code,details:e.details}); if (req.body.stopOnError!==false) break; }
    }
    res.json({ok:results.every(x=>x.ok),results});
  } catch(e){ errorResponse(res,e); }
}).catch(e=>errorResponse(res,e,503)));
app.get('/api/browser/screenshot.jpg',async(req,res)=>{ try{const shot=await browser.screenshot(); res.set('X-ControlDeck-Screenshot',shot.screenshotId); res.set('X-ControlDeck-Observation',shot.observationId||''); res.type('jpg').send(shot.buffer);}catch(e){errorResponse(res,e,500);} });
app.post('/api/desktop/action',(req,res)=>queue.run(async()=>{ try{const r=await desktop.request(cleanAction(req.body,req)); if(!r.ok) throw new Error(r.error); res.json({ok:true,bridgeMs:r.ms,result:r.result});}catch(e){errorResponse(res,e);} }).catch(e=>errorResponse(res,e,503)));
app.get('/api/desktop/screenshot.png',async(req,res)=>{ try{const r=await desktop.request({op:'screenshot',observationId:req.query.observationId||undefined}); if(!r.ok) throw new Error(r.error); res.set('X-ControlDeck-Screenshot',r.result.screenshotId); res.set('X-ControlDeck-Observation',r.result.observationId||''); res.sendFile(r.result.path);}catch(e){errorResponse(res,e,500);} });

const PORT=Number(process.env.PORT||4782);
(async()=>{
  await browser.start();
  server.listen(PORT,'127.0.0.1',()=>console.log(`ControlDeck safe mode: http://127.0.0.1:${PORT}\nSession token: ${sessionToken}`));
})().catch(e=>{ console.error(e); process.exit(1); });
