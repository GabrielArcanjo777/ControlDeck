const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('module');
const path=require('path');
process.env.CONTROLDECK_BROWSER=process.execPath; // só precisa existir: o playwright daqui é falso
delete process.env.CONTROLDECK_PROFILE;
const chromium={};
const originalLoad=Module._load;
Module._load=function(request,parent,isMain){
  if(request==='playwright-core') return {chromium};
  return originalLoad.call(this,request,parent,isMain);
};
const BrowserEngine=require('../src/browser');
Module._load=originalLoad;

function element(text='Next', attrs={}){
  return {
    isConnected:true, tagName:(attrs.tag||'BUTTON').toUpperCase(), innerText:text, value:attrs.value||'', disabled:!!attrs.disabled,
    offsetWidth:100, offsetHeight:20, form:attrs.form||null, getClientRects(){return [1]},
    getAttribute(k){ return ({'aria-label':attrs.aria||'',placeholder:attrs.placeholder||'',role:attrs.role||'',type:attrs.type||''})[k]||''; }
  };
}
function handle(el){
  return {
    el, clicks:0, fills:[], presses:[],
    async evaluate(fn){ return fn(this.el); },
    async click(){ this.clicks++; },
    async fill(v){ this.fills.push(v); this.el.value=v; },
    async type(v){ this.el.value+=v; },
    async focus(){}, async press(k){ this.presses.push(k); }, async innerText(){return this.el.innerText;}
  };
}
function page(){
  const handlers={};
  return {
    handlers, _url:'https://example.test/',
    on(name,fn){handlers[name]=fn;}, mainFrame(){return this;}, url(){return this._url;}, async title(){return 'Test';}, async bringToFront(){},
    viewportSize(){return {width:800,height:600};}, async evaluate(){return {x:0,y:0};}, async waitForTimeout(){}, mouse:{clicks:[],async click(x,y){this.clicks.push([x,y]);}},
    locator(sel){
      if(sel==='body') return {async innerText(){return 'Operação concluída com sucesso';}};
      return {async count(){return 0;},first(){return this;},async isVisible(){return false;},async innerText(){return '';}};
    }
  };
}
function engineWithHandle(elText='Next'){
  const e=new BrowserEngine(); const p=page(); const h=handle(element(elText));
  e.context={}; e.activeTabId='tab_a'; e.tabsById.set('tab_a',{page:p,tabId:'tab_a'}); e.observationId='obs_a';
  const fp={tag:'button',text:elText,aria:'',placeholder:'',role:'',type:'',disabled:false,visible:true};
  e.refs.set('@e1',{handle:h,fingerprint:fp,observationId:'obs_a'});
  return {e,p,h};
}

test('stable ref refuses retarget after element text changes',async()=>{
  const {e,h}=engineWithHandle('Enviar'); h.el.innerText='Excluir';
  await assert.rejects(()=>e.action({op:'click',ref:'@e1',observationId:'obs_a'}),err=>err.code==='TARGET_CHANGED');
  assert.equal(h.clicks,0);
});

test('mutation without observation fails closed',async()=>{
  const {e}=engineWithHandle('Next');
  await assert.rejects(()=>e.action({op:'click',ref:'@e1'}),err=>err.code==='OBSERVATION_REQUIRED');
});

test('important ref requires confirmation and validator',async()=>{
  const {e,h,p}=engineWithHandle('Enviar proposta');
  await assert.rejects(()=>e.action({op:'click',ref:'@e1',observationId:'obs_a'}),err=>err.code==='CONFIRMATION_REQUIRED');
  await assert.rejects(()=>e.action({op:'click',ref:'@e1',observationId:'obs_a',__confirmedByServer:true}),err=>err.code==='VALIDATION_REQUIRED');
  h.click=async()=>{h.clicks++; p._url='https://example.test/success';};
  const r=await e.action({op:'click',ref:'@e1',observationId:'obs_a',__confirmedByServer:true,validate:[{type:'url_changed'}]});
  assert.equal(r,true); assert.equal(h.clicks,1);
});

test('harmless stable ref remains fast path without confirmation',async()=>{
  const {e,h}=engineWithHandle('Próxima página');
  assert.equal(await e.action({op:'click',ref:'@e1',observationId:'obs_a'}),true);
  assert.equal(h.clicks,1);
});

test('coordinate click rejects stale screenshot and accepts current unchanged screenshot',async()=>{
  const {e,p}=engineWithHandle('Next'); e._domRevision=async()=>7;
  e.lastScreenshot={screenshotId:'shot_new',url:p.url(),domRevision:7,observationId:'obs_a',scroll:{x:0,y:0},createdAt:Date.now()};
  await assert.rejects(()=>e.action({op:'clickAt',screenshotId:'shot_old',x:10,y:10}),err=>err.code==='STALE_SCREENSHOT');
  p.mouse.click=async function(x,y){this.clicks.push([x,y]);p._url='https://example.test/after';};
  assert.equal(await e.action({op:'clickAt',screenshotId:'shot_new',x:10,y:10,__confirmedByServer:true,validate:[{type:'url_changed'}]}),true);
  assert.deepEqual(p.mouse.clicks,[[10,10]]);
});

test('coordinate click rejects DOM revision change',async()=>{
  const {e,p}=engineWithHandle('Next'); e._domRevision=async()=>8;
  e.lastScreenshot={screenshotId:'shot_new',url:p.url(),domRevision:7,observationId:'obs_a',scroll:{x:0,y:0},createdAt:Date.now()};
  await assert.rejects(()=>e.action({op:'clickAt',screenshotId:'shot_new',x:10,y:10}),err=>err.code==='STALE_SCREENSHOT');
  assert.equal(p.mouse.clicks.length,0);
});

test('registering an already-known page with activate=true switches active tab',()=>{
  const e=new BrowserEngine(); e.context={}; const p1=page(),p2=page();
  const t1=e._registerPage(p1,true), t2=e._registerPage(p2,false); assert.equal(e.activeTabId,t1);
  e._registerPage(p2,true); assert.equal(e.activeTabId,t2);
});

test('main-frame navigation invalidates refs',()=>{
  const e=new BrowserEngine(); e.context={}; const p=page(); const t=e._registerPage(p,true); e.activeTabId=t;
  e.observationId='obs_x'; e.refs.set('@e1',{}); p.handlers.framenavigated(p);
  assert.equal(e.observationId,null); assert.equal(e.refs.size,0);
});

test('arbitrary eval is refused at runtime',async()=>{
  const {e}=engineWithHandle('Next');
  await assert.rejects(()=>e.action({op:'eval',code:'1+1'}),err=>err.code==='EVAL_DISABLED');
});

test('popup opened by the page does not steal the active tab',async()=>{
  const handlers={}; const first=page();
  chromium.launchPersistentContext=async()=>({pages:()=>[first],on(name,fn){handlers[name]=fn;}});
  const e=new BrowserEngine(); await e.start();
  const active=e.activeTabId;
  handlers.page(page());
  assert.equal(e.tabsById.size,2); assert.equal(e.activeTabId,active);
});

test('default browser profile lives inside the project, not on a fixed drive',async()=>{
  let dir; chromium.launchPersistentContext=async d=>{ dir=d; return {pages:()=>[page()],on(){}}; };
  await new BrowserEngine().start();
  assert.equal(dir,path.resolve(__dirname,'..','data','browser-profile'));
});

test('new tab works after the last tab was closed',async()=>{
  const {e}=engineWithHandle('Next');
  e.tabsById.clear(); e.activeTabId=null;
  e.context={async newPage(){return page();}};
  const r=await e.action({op:'new'});
  assert.equal(e.activeTabId,r.tabId);
});

test('type is refused on a button, because it would click it without confirmation',async()=>{
  const {e,h}=engineWithHandle('Pagar');
  await assert.rejects(()=>e.action({op:'type',ref:'@e1',observationId:'obs_a',value:'x'}),err=>err.code==='TARGET_NOT_EDITABLE');
  assert.equal(h.clicks,0);
});

test('Enter inside a form with an important submit button needs confirmation',async()=>{
  const inForm=label=>{
    const {e}=engineWithHandle('');
    const h=handle(element('',{tag:'input',form:{elements:[element(label,{type:'submit'})]}})); h.el.form.elements[0].type='submit';
    e.refs.set('@e1',{handle:h,observationId:'obs_a',fingerprint:{tag:'input',text:'',aria:'',placeholder:'',role:'',type:''}});
    return {e,h};
  };
  const pay=inForm('Pagar agora'), id={ref:'@e1',observationId:'obs_a'};
  for (const key of ['Enter','NumpadEnter','Control+Enter','\n']) {
    await assert.rejects(()=>pay.e.action({op:'press',key,...id}),err=>err.code==='CONFIRMATION_REQUIRED');
  }
  await assert.rejects(()=>pay.e.action({op:'type',value:'123\n',...id}),err=>err.code==='CONFIRMATION_REQUIRED');
  assert.deepEqual([pay.h.presses,pay.h.el.value],[[],'']);
  assert.equal(await pay.e.action({op:'press',key:'Tab',...id}),true);
  assert.equal(await pay.e.action({op:'type',value:'123',...id}),true);
  assert.equal(await inForm('Buscar').e.action({op:'press',key:'Enter',...id}),true);
});

test('button that had no text and gained one is refused',async()=>{
  const {e,h}=engineWithHandle(''); h.el.innerText='Sim';
  await assert.rejects(()=>e.action({op:'click',ref:'@e1',observationId:'obs_a'}),err=>err.code==='TARGET_CHANGED');
  assert.equal(h.clicks,0);
});

test('calls that arrive together open one browser only',async()=>{
  let launches=0;
  chromium.launchPersistentContext=async()=>{ launches++; await new Promise(r=>setTimeout(r,5)); return {pages:()=>[page()],on(){}}; };
  const e=new BrowserEngine();
  await Promise.all([e.tabs(),e.tabs(),e.tabs()]);
  assert.equal(launches,1); assert.equal(e.tabsById.size,1);
});

test('observation never carries what was typed in a password field',async()=>{
  const e=new BrowserEngine();
  const senha=await e._fingerprint(handle(element('',{tag:'input',type:'password',value:'minha-senha'})));
  assert.ok(!JSON.stringify(senha).includes('minha-senha'));
  const busca=await e._fingerprint(handle(element('',{tag:'input',type:'text',value:'livros'})));
  assert.equal(busca.text,'livros');
});
