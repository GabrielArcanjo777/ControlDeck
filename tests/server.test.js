// Sobe a API de verdade (porta livre, sem navegador e sem desktop) e confere as travas pela rede.
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('path');
const {spawnSync}=require('child_process');
process.env.CONTROLDECK_DISABLE_DESKTOP='1';
process.env.CONTROLDECK_SESSION_TOKEN='token-de-teste';
process.env.PORT='0';
const {server,browser,start}=require('../src/server');

let received=[];
browser.start=async()=>{};
browser.action=async a=>{ received.push(a); return 'feito'; };

function call(path,{headers={},body}={}){
  const {port}=server.address();
  return fetch(`http://127.0.0.1:${port}${path}`,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-controldeck-token':'token-de-teste',...headers},body});
}
test.before(async()=>{ await start(); if (!server.listening) await new Promise(r=>server.once('listening',r)); });
test.after(()=>new Promise(r=>{ server.close(r); server.closeAllConnections(); }));
test.beforeEach(()=>{ received=[]; });

test('server listens on loopback only',()=>assert.equal(server.address().address,'127.0.0.1'));

test('requests without the session token are refused before any action',async()=>{
  for (const token of ['','errado']) {
    const r=await call('/api/browser/action',{headers:{'x-controldeck-token':token},body:'{"op":"observe"}'});
    assert.equal(r.status,401);
  }
  assert.equal(received.length,0);
  assert.equal((await call('/api/health',{headers:{'x-controldeck-token':''}})).status,200);
});

test('confirmation comes from the header, never from the body',async()=>{
  const body='{"op":"click","__confirmedByServer":true}';
  await call('/api/browser/action',{body});
  await call('/api/browser/action',{body,headers:{'x-controldeck-confirm':'yes'}});
  assert.deepEqual(received.map(a=>a.__confirmedByServer),[false,true]);
});

test('invalid JSON gets a JSON error without stack trace',async()=>{
  const r=await call('/api/browser/action',{body:'{errado'});
  assert.equal(r.status,400);
  const text=await r.text();
  assert.equal(JSON.parse(text).ok,false);
  assert.doesNotMatch(text,/node_modules|<html/i);
});

test('batch refuses non-lists and more than 50 actions',async()=>{
  const bad=await call('/api/browser/batch',{body:'{"actions":5}'});
  assert.equal(bad.status,400); assert.equal((await bad.json()).code,'BAD_BATCH');
  const big=await call('/api/browser/batch',{body:JSON.stringify(Array(51).fill({op:'observe'}))});
  assert.equal(big.status,413);
  assert.equal(received.length,0);
});

test('busy port ends with a clear message',()=>{
  const code="const s=require('./src/server'); s.browser.start=async()=>{}; s.start();";
  const r=spawnSync(process.execPath,['-e',code],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:String(server.address().port)},encoding:'utf8'});
  assert.equal(r.status,1);
  assert.match(r.stderr,/is already in use/); assert.doesNotMatch(r.stderr,/at Server/);
});
