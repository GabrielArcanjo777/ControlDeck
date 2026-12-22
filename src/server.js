const express=require('express');
const http=require('http');
const crypto=require('crypto');
const BrowserEngine=require('./browser');
const { DesktopBridge }=require('./desktop');
const { ActionQueue }=require('./queue');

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
    if (!Array.isArray(actions)) return res.status(400).json({ok:false,code:'BAD_BATCH',error:'actions must be an array'});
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
app.get('/api/desktop/screenshot.png',async(req,res)=>{ try{const r=await desktop.request({op:'screenshot',observationId:req.query.observationId||undefined}); if(!r.ok) throw new Error(r.error); res.set('X-ControlDeck-Screenshot',r.result.screenshotId); res.set('X-ControlDeck-Observation',r.result.observationId||''); res.sendFile(r.result.path,{dotfiles:'allow'});}catch(e){errorResponse(res,e,500);} });

// JSON inválido vira resposta JSON; o padrão do Express é uma página HTML com o stack trace
app.use((e,_req,res,_next)=>errorResponse(res,e,e.status||500));

const PORT=Number(process.env.PORT||4782);
async function start(){
  await browser.start();
  server.once('error',e=>{
    console.error(e.code==='EADDRINUSE'?`Port ${PORT} is already in use. Close the other ControlDeck or set PORT.`:e);
    process.exit(1);
  });
  server.listen(PORT,'127.0.0.1',()=>console.log(`ControlDeck safe mode: http://127.0.0.1:${PORT}\nSession token: ${sessionToken}`));
}
if (require.main===module) {
  // o Playwright intercepta o SIGTERM e só fecha o navegador; sem isto o servidor continuaria no ar depois de um kill
  process.once('SIGTERM',()=>Promise.resolve(browser.context?.close()).catch(()=>{}).finally(()=>process.exit(143)));
  start().catch(e=>{ console.error(e); process.exit(1); });
}

module.exports={ server, browser, desktop, start };
