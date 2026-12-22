// API e desktop_bridge.py de verdade, com um Windows de mentira (fake_windows.py). Não prova o comportamento do Windows real.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const os=require('os');
const path=require('path');
const {spawnSync}=require('child_process');

const python=[process.env.CONTROLDECK_PYTHON,'python3','python'].find(p=>p && spawnSync(p,['--version']).status===0);
const skip=python?false:'precisa de Python';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'controldeck-'));
const dataDir=path.join(tmp,'.oculta','capturas');
delete process.env.CONTROLDECK_DISABLE_DESKTOP;
Object.assign(process.env,{CONTROLDECK_PYTHON:python||'',CONTROLDECK_DESKTOP_BRIDGE:path.join(__dirname,'fake_windows.py'),CONTROLDECK_DESKTOP_DATA:dataDir,CONTROLDECK_SESSION_TOKEN:'token-de-teste',PORT:'0'});
const ROOT=path.resolve(__dirname,'..');
let server, desktop;

const call=(url,body,headers={})=>fetch(`http://127.0.0.1:${server.address().port}${url}`,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-controldeck-token':'token-de-teste',...headers},body:body&&JSON.stringify(body)});
const act=async(body,headers)=>(await call('/api/desktop/action',body,headers)).json();

test.before(async()=>{
  if (skip) return;
  const api=require('../src/server'); server=api.server; desktop=api.desktop; api.browser.start=async()=>{};
  await api.start(); if (!server.listening) await new Promise(r=>server.once('listening',r));
});
test.after(()=>{ fs.rmSync(tmp,{recursive:true,force:true}); if (server) { desktop.proc?.kill(); server.close(); server.closeAllConnections(); } });

test('desktop screenshot is saved in the configured folder and served by the API',{skip},async()=>{
  const r=await call('/api/desktop/screenshot.png');
  assert.equal(r.status,200);
  assert.match(r.headers.get('content-type'),/image\/png/);
  assert.equal(fs.readdirSync(dataDir).length,1);
});

test('desktop screenshots default to the project folder, not to a fixed drive',{skip},()=>{
  const {CONTROLDECK_DESKTOP_DATA,...env}=process.env;
  const r=spawnSync(python,[path.join(__dirname,'fake_windows.py')],{cwd:tmp,env,input:'{"id":1,"action":{"op":"screenshot"}}\n',encoding:'utf8'});
  const {result}=JSON.parse(r.stdout);
  assert.equal(path.dirname(result.path),path.join(ROOT,'data','desktop'));
  fs.rmSync(result.path);
});

test('Enter on an important desktop control needs confirmation and validation, like a click',{skip},async()=>{
  const seen=(await act({op:'observe_windows'})).result;
  const observationId=seen.observationId, windowRef=seen.windows[0].ref;
  const {controls}=(await act({op:'observe_controls',windowRef,observationId})).result;
  const ref=name=>controls.find(c=>c.name===name).ref;
  const press=(name,key,extra,headers)=>act({op:'press_control',ref:ref(name),observationId,key,...extra},headers);
  const yes={'x-controldeck-confirm':'yes'};
  assert.equal((await press('Pagar','ENTER')).error,'CONFIRMATION_REQUIRED');
  assert.equal((await press('Pagar','ENTER',{__confirmedByServer:true})).error,'CONFIRMATION_REQUIRED');
  assert.equal((await press('Pagar','ENTER',{},yes)).error,'VALIDATION_REQUIRED');
  assert.equal((await act({op:'observe_windows'})).result.windows[0].title,'Loja'); // nenhuma tecla saiu
});

test('confirmed and validated Enter goes through; Tab and harmless controls stay direct',{skip},async()=>{
  const seen=(await act({op:'observe_windows'})).result;
  const observationId=seen.observationId, windowRef=seen.windows[0].ref;
  const {controls}=(await act({op:'observe_controls',windowRef,observationId})).result;
  const ref=name=>controls.find(c=>c.name===name).ref;
  assert.equal((await act({op:'press_control',ref:ref('Pagar'),observationId,key:'TAB'})).ok,true);
  assert.equal((await act({op:'press_control',ref:ref('Valor'),observationId,key:'ESC'})).ok,true);
  const r=await act({op:'press_control',ref:ref('Pagar'),observationId,key:'ENTER',validate:[{type:'window_title_changed'}]},{'x-controldeck-confirm':'yes'});
  assert.equal(r.ok,true,r.error);
});
