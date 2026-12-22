const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const { id } = require('./ids');
const { ControlDeckError } = require('./errors');
const { requireUnique, requireObservation, fingerprintMatches, classifyTarget } = require('./safety');
const { validate, capture, hasStrongValidation } = require('./validator');

const CANDIDATES = [
  process.env.CONTROLDECK_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  `${process.env.LOCALAPPDATA||''}/Programs/Opera/opera.exe`,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].filter(Boolean);

const DEFAULT_PROFILE = path.resolve(__dirname,'..','data','browser-profile');
const NOT_TYPEABLE = ['button','submit','reset','image','checkbox','radio','file','color','range'];
const ENTER = /(^|\+)(enter|numpadenter|[\r\n])$/i;
const INTERACTIVE = 'a,button,input,textarea,select,[role="button"],[contenteditable="true"]';

class BrowserEngine {
  constructor(emit=()=>{}) {
    this.emit=emit;
    this.context=null;
    this.starting=null;
    this.activeTabId=null;
    this.tabsById=new Map();
    this.observationId=null;
    this.refs=new Map();
    this.lastScreenshot=null;
  }

  _invalidateObservation(reason='state-change') {
    this.observationId=null;
    for (const rec of this.refs.values()) { try { rec.handle?.dispose?.().catch(()=>{}); } catch {} }
    this.refs.clear();
    this.lastScreenshot=null;
    this.emit('browser:observation-invalidated',{reason});
  }

  // Chamadas que chegam juntas esperam a mesma abertura; duas abririam dois navegadores no mesmo perfil.
  start(){
    if (!this.starting) this.starting=this._launch().finally(()=>{ this.starting=null; });
    return this.starting;
  }

  async _launch(){
    if (this.context) return;
    const executablePath=CANDIDATES.find(p=>fs.existsSync(p));
    if (!executablePath) throw new ControlDeckError('BROWSER_NOT_FOUND','No supported Chromium browser found');
    const userDataDir=process.env.CONTROLDECK_PROFILE || DEFAULT_PROFILE;
    this.context=await chromium.launchPersistentContext(userDataDir,{
      executablePath,
      headless:process.env.CONTROLDECK_HEADLESS==='1',
      viewport:process.env.CONTROLDECK_HEADLESS==='1'?{width:1280,height:800}:null,
      args:['--window-position=1600,0','--window-size=1600,900','--disable-session-crashed-bubble',...(process.platform==='win32'?[]:['--no-sandbox'])],
    });
    for (const p of this.context.pages()) this._registerPage(p,false);
    if (!this.activeTabId) {
      const p=this.context.pages()[0] || await this.context.newPage();
      this._registerPage(p,true);
    }
    this.context.on('page',p=>this._registerPage(p,false));
    this.context.on('close',()=>{ this.context=null; this.tabsById.clear(); this.activeTabId=null; this._invalidateObservation('browser-closed'); });
  }

  _tabIdForPage(page) {
    for (const [tabId,rec] of this.tabsById) if (rec.page===page) return tabId;
    return null;
  }

  _registerPage(page,activate=false){
    const existing=this._tabIdForPage(page);
    if (existing) {
      if (activate) this.activeTabId=existing;
      return existing;
    }
    const tabId=id('tab');
    this.tabsById.set(tabId,{page,tabId,createdAt:Date.now()});
    page.on('close',()=>{
      this.tabsById.delete(tabId);
      if (this.activeTabId===tabId) this.activeTabId=[...this.tabsById.keys()].at(-1)||null;
      this._invalidateObservation('tab-closed');
    });
    page.on('framenavigated',frame=>{
      if (frame===page.mainFrame() && this.activeTabId===tabId) this._invalidateObservation('navigation');
    });
    if (activate || !this.activeTabId) this.activeTabId=tabId;
    this.emit('browser:tab-created',{tabId,url:page.url()});
    return tabId;
  }

  async current(){
    await this.start();
    const rec=this.tabsById.get(this.activeTabId);
    if (!rec) throw new ControlDeckError('NO_ACTIVE_TAB','No active tab');
    return rec.page;
  }

  async tabs(){
    await this.start();
    const out=[];
    for (const [tabId,{page}] of this.tabsById) {
      out.push({tabId,title:await page.title().catch(()=>''),url:page.url(),active:tabId===this.activeTabId});
    }
    return out;
  }

  async select(tabId){
    await this.start();
    const rec=this.tabsById.get(tabId);
    if (!rec) throw new ControlDeckError('TAB_NOT_FOUND',`Unknown tab ${tabId}`);
    this.activeTabId=tabId;
    this._invalidateObservation('tab-selected');
    await rec.page.bringToFront();
    return {tabId,url:rec.page.url()};
  }

  async _fingerprint(handle){
    return handle.evaluate(n=>({
      tag:n.tagName.toLowerCase(),
      // O que foi digitado numa senha não sai daqui: isto vai para quem chama a API.
      text:n.getAttribute('type')?.toLowerCase()==='password'?'':(n.innerText||n.value||'').trim().slice(0,160),
      aria:n.getAttribute('aria-label')||'',
      placeholder:n.getAttribute('placeholder')||'',
      role:n.getAttribute('role')||'',
      type:n.getAttribute('type')||'',
      disabled:!!n.disabled,
      visible:!!(n.offsetWidth||n.offsetHeight||n.getClientRects().length),
    }));
  }

  async observe(){
    const page=await this.current();
    this.refs.clear();
    const handles=(await page.locator(INTERACTIVE).elementHandles()).slice(0,200);
    const items=[];
    const obs=id('obs');
    for (let i=0;i<handles.length;i++) {
      const handle=handles[i];
      const fingerprint=await this._fingerprint(handle).catch(()=>null);
      if (!fingerprint) continue;
      const ref=`@e${items.length+1}`;
      this.refs.set(ref,{handle,fingerprint,observationId:obs});
      items.push({...fingerprint,ref});
    }
    this.observationId=obs;
    this.lastScreenshot=null;
    return {observationId:obs,tabId:this.activeTabId,title:await page.title(),url:page.url(),items};
  }

  async _resolveRead(a){
    const page=await this.current();
    let locator;
    if (a.selector) locator=page.locator(a.selector);
    else if (a.role) locator=page.getByRole(a.role,a.name?{name:a.name,exact:a.exact!==false}:{});
    else if (a.label) locator=page.getByLabel(a.label,{exact:a.exact!==false});
    else if (a.placeholder) locator=page.getByPlaceholder(a.placeholder,{exact:a.exact!==false});
    else if (a.text) locator=page.getByText(a.text,{exact:a.exact!==false});
    else throw new ControlDeckError('TARGET_REQUIRED','selector/role/label/placeholder/text required');
    const count=await locator.count();
    requireUnique(count,{selector:a.selector,role:a.role,name:a.name,label:a.label,text:a.text});
    return locator.first();
  }

  async _resolveRef(a){
    requireObservation(a,this.observationId,true);
    if (!a.ref) throw new ControlDeckError('REF_REQUIRED','Mutating DOM actions require a stable ref from observe');
    const rec=this.refs.get(a.ref);
    if (!rec) throw new ControlDeckError('UNKNOWN_REF',`Unknown ref ${a.ref}`);
    if (rec.observationId!==this.observationId) throw new ControlDeckError('STALE_REF','Reference belongs to an old observation');
    const connected=await rec.handle.evaluate(el=>el.isConnected).catch(()=>false);
    if (!connected) throw new ControlDeckError('STALE_REF','Referenced element is detached');
    const actual=await this._fingerprint(rec.handle).catch(()=>null);
    if (!actual || !fingerprintMatches(rec.fingerprint,actual)) {
      throw new ControlDeckError('TARGET_CHANGED','Referenced element changed after observation',{expected:rec.fingerprint,actual});
    }
    return {target:rec.handle,info:actual};
  }

  async _domRevision(page){
    return page.evaluate(()=>{
      if (!window.__controldeckRevState) {
        const state={rev:0};
        const observer=new MutationObserver(()=>state.rev++);
        observer.observe(document.documentElement||document,{subtree:true,childList:true,attributes:true,characterData:true});
        window.__controldeckRevState={state,observer};
      }
      return window.__controldeckRevState.state.rev;
    });
  }

  // Enter num campo aciona o botão de envio do formulário: o risco é o desse botão.
  async _enterInfo(handle,info){
    const submit=await handle.evaluate(n=>{
      if (n.tagName!=='INPUT' || !n.form) return '';
      const b=[...n.form.elements].find(e=>e.type==='submit');
      return b?[b.innerText||b.value||'',b.getAttribute('aria-label')||''].join(' '):'';
    });
    return {...info,text:`${info.text} ${submit}`};
  }

  _requireImportantSafety(info,a){
    const risk=a.risk==='IMPORTANT_WRITE'?'IMPORTANT_WRITE':classifyTarget(info,a);
    if (risk!=='IMPORTANT_WRITE') return risk;
    if (!a.__confirmedByServer) throw new ControlDeckError('CONFIRMATION_REQUIRED','Important action requires explicit confirmation',{target:info});
    if (!Array.isArray(a.validate) || a.validate.length===0 || !hasStrongValidation(a.validate)) {
      throw new ControlDeckError('VALIDATION_REQUIRED','Important action requires at least one change-based post-action validator',{target:info});
    }
    return risk;
  }

  async action(a){
    const op=a.op;
    if (op==='new') { // antes de current(): precisa funcionar também depois de fechar a última aba
      await this.start();
      const p=await this.context.newPage();
      const tabId=this._registerPage(p,true);
      if (a.url) await p.goto(a.url,{waitUntil:'domcontentloaded',timeout:a.timeout||15000});
      this._invalidateObservation('new-tab');
      return {tabId,url:p.url()};
    }
    const page=await this.current();
    if (op==='goto') {
      await page.goto(a.url,{waitUntil:a.waitUntil||'domcontentloaded',timeout:a.timeout||15000});
      this._invalidateObservation('goto');
      return {url:page.url()};
    }
    if (op==='observe') return this.observe();
    if (op==='select') return this.select(a.tabId);
    if (op==='close') {
      const rec=this.tabsById.get(a.tabId||this.activeTabId);
      if (!rec) throw new ControlDeckError('TAB_NOT_FOUND','Tab not found');
      await rec.page.close();
      return true;
    }
    if (op==='reload') {
      await page.reload({waitUntil:'domcontentloaded',timeout:a.timeout||15000});
      this._invalidateObservation('reload');
      return {url:page.url()};
    }
    if (op==='clickAt') {
      if (!a.screenshotId || !this.lastScreenshot || a.screenshotId!==this.lastScreenshot.screenshotId) {
        throw new ControlDeckError('STALE_SCREENSHOT','Coordinate click requires the current screenshotId');
      }
      const currentRev=await this._domRevision(page);
      const age=Date.now()-this.lastScreenshot.createdAt;
      const currentScroll=await page.evaluate(()=>({x:window.scrollX,y:window.scrollY}));
      if (age>1500 || page.url()!==this.lastScreenshot.url || currentRev!==this.lastScreenshot.domRevision || currentScroll.x!==this.lastScreenshot.scroll.x || currentScroll.y!==this.lastScreenshot.scroll.y) {
        throw new ControlDeckError('STALE_SCREENSHOT','Page changed or screenshot expired',{expected:this.lastScreenshot,actual:{url:page.url(),domRevision:currentRev,scroll:currentScroll,age}});
      }
      const size=page.viewportSize() || await page.evaluate(()=>({width:window.innerWidth,height:window.innerHeight}));
      if (!Number.isFinite(a.x)||!Number.isFinite(a.y) || a.x<0 || a.y<0 || a.x>=size.width || a.y>=size.height) {
        throw new ControlDeckError('BAD_COORDINATES','x/y are outside current viewport',{x:a.x,y:a.y,viewport:size});
      }
      if (!a.__confirmedByServer) throw new ControlDeckError('CONFIRMATION_REQUIRED','Coordinate click requires explicit confirmation');
      if (!Array.isArray(a.validate) || !hasStrongValidation(a.validate)) throw new ControlDeckError('VALIDATION_REQUIRED','Coordinate click requires change-based validation');
      const baseline=await capture(page,a.validate);
      await page.mouse.click(a.x,a.y);
      await validate(page,a.validate,baseline);
      this._invalidateObservation('coordinate-click');
      return true;
    }
    if (op==='press') {
      const {target,info}=await this._resolveRef(a);
      if (!info.visible || info.disabled) throw new ControlDeckError('TARGET_NOT_ACTIONABLE','Target is hidden or disabled',{target:info});
      this._requireImportantSafety(ENTER.test(a.key)?await this._enterInfo(target,info):info,a);
      const baseline=a.validate?await capture(page,a.validate):[];
      await target.focus();
      await target.press(a.key);
      if (a.validate) await validate(page,a.validate,baseline);
      return true;
    }
    if (op==='click' || op==='fill' || op==='type') {
      const {target,info}=await this._resolveRef(a);
      if (!info.visible || info.disabled) throw new ControlDeckError('TARGET_NOT_ACTIONABLE','Target is hidden or disabled',{target:info});
      if (op==='click') this._requireImportantSafety(info,a);
      if (op==='type') {
        const editable=info.tag==='input'?!NOT_TYPEABLE.includes(info.type.toLowerCase()):['textarea','select'].includes(info.tag) || await target.evaluate(n=>n.isContentEditable);
        if (!editable) throw new ControlDeckError('TARGET_NOT_EDITABLE','type only works on editable fields; use click for buttons',{target:info});
        if (/[\r\n]/.test(String(a.value??''))) this._requireImportantSafety(await this._enterInfo(target,{text:''}),{...a,op:'press'});
      }
      const baseline=a.validate?await capture(page,a.validate):[];
      if (op==='click') await target.click({timeout:a.timeout||3000});
      if (op==='fill') await target.fill(String(a.value??''),{timeout:a.timeout||3000});
      if (op==='type') { await target.click(); await target.type(String(a.value??''),{delay:a.delay||0}); }
      if (a.validate) await validate(page,a.validate,baseline);
      return true;
    }
    if (op==='text') {
      const l=await this._resolveRead(a);
      return (await l.innerText()).slice(0,a.limit||20000);
    }
    if (op==='wait') { await page.waitForTimeout(Number(a.ms||250)); return true; }
    if (op==='eval') throw new ControlDeckError('EVAL_DISABLED','Arbitrary page eval is disabled in safe mode');
    throw new ControlDeckError('UNKNOWN_BROWSER_OP',`Unknown browser op ${op}`);
  }

  async screenshot(){
    const page=await this.current();
    const domRevision=await this._domRevision(page);
    const screenshotId=id('shot');
    const viewport=page.viewportSize() || await page.evaluate(()=>({width:window.innerWidth,height:window.innerHeight}));
    const scroll=await page.evaluate(()=>({x:window.scrollX,y:window.scrollY}));
    const buffer=await page.screenshot({type:'jpeg',quality:75});
    this.lastScreenshot={screenshotId,observationId:this.observationId,url:page.url(),domRevision,viewport,scroll,createdAt:Date.now()};
    return {buffer,...this.lastScreenshot};
  }
}

module.exports = BrowserEngine;
