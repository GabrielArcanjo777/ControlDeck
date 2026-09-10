const assert=require('node:assert/strict');
const http=require('http');
process.env.CONTROLDECK_HEADLESS='1';
const os=require('os'); const path=require('path');
process.env.CONTROLDECK_PROFILE=process.env.CONTROLDECK_PROFILE||path.join(os.tmpdir(),'controldeck-browser-smoke');
const BrowserEngine=require('../src/browser');

async function expectCode(promise,code){
  try{await promise;}catch(e){assert.equal(e.code,code,`expected ${code}, got ${e.code}: ${e.message}`);return;}
  throw new Error(`Expected rejection ${code}`);
}
function serve(){
  const server=http.createServer((req,res)=>{
    res.setHeader('Content-Type','text/html; charset=utf-8');
    if(req.url==='/dup') return res.end('<button>Duplicate</button><button>Duplicate</button>');
    if(req.url==='/next') return res.end('<button id="x">Next</button><div id="status"></div>');
    if(req.url==='/target') return res.end('<button id="x">Target</button>');
    if(req.url==='/send') return res.end('<button id="send" onclick="document.querySelector(\'#status\').textContent=\'Sent\'">Enviar proposta</button><div id="status"></div>');
    if(req.url==='/popup') return res.end('<button id="pop" onclick="window.open(\'/pop\',\'_blank\')">Open popup</button>');
    if(req.url==='/pop') return res.end('<h1>POP</h1>');
    if(req.url==='/coord') return res.end('<button id="coord">Coordinate</button>');
    if(req.url==='/new') return res.end('<h1>New tab</h1>');
    res.statusCode=404;res.end('not found');
  });
  return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server)));
}
(async()=>{
  const web=await serve(); const port=web.address().port; const u=p=>`http://127.0.0.1:${port}${p}`;
  const e=new BrowserEngine();
  try{
    await e.start(); const page=await e.current();
    await e.action({op:'goto',url:u('/dup')});
    await expectCode(e.action({op:'text',text:'Duplicate'}),'TARGET_AMBIGUOUS');

    await e.action({op:'goto',url:u('/next')});
    let o=await e.action({op:'observe'}); let next=o.items.find(x=>x.text==='Next'); assert(next);
    await e.action({op:'click',ref:next.ref,observationId:o.observationId});

    await e.action({op:'goto',url:u('/target')});
    o=await e.action({op:'observe'}); let target=o.items.find(x=>x.text==='Target');
    await (await e.current()).evaluate(()=>document.querySelector('#x').textContent='Different');
    await expectCode(e.action({op:'click',ref:target.ref,observationId:o.observationId}),'TARGET_CHANGED');

    await e.action({op:'goto',url:u('/send')});
    o=await e.action({op:'observe'}); let send=o.items.find(x=>x.text==='Enviar proposta'); assert(send);
    await expectCode(e.action({op:'click',ref:send.ref,observationId:o.observationId}),'CONFIRMATION_REQUIRED');
    await expectCode(e.action({op:'click',ref:send.ref,observationId:o.observationId,__confirmedByServer:true,validate:[{type:'text_present',value:'Sent',timeout:0}]}),'VALIDATION_REQUIRED');
    await e.action({op:'click',ref:send.ref,observationId:o.observationId,__confirmedByServer:true,validate:[{type:'text_appeared',value:'Sent',timeout:500}]});
    assert.equal(await page.locator('#status').innerText(),'Sent');

    await e.action({op:'goto',url:u('/popup')});
    o=await e.action({op:'observe'}); const original=o.tabId; const pop=o.items.find(x=>x.text==='Open popup');
    await e.action({op:'click',ref:pop.ref,observationId:o.observationId});
    const deadline=Date.now()+2000; let tabs=[];
    while(Date.now()<deadline){ tabs=await e.tabs(); if(tabs.length>=2) break; await page.waitForTimeout(25); }
    assert(tabs.length>=2); assert.equal(tabs.find(t=>t.active).tabId,original);

    await e.action({op:'goto',url:u('/coord')});
    o=await e.action({op:'observe'}); const shot=await e.screenshot();
    await (await e.current()).evaluate(()=>document.body.append('changed'));
    await expectCode(e.action({op:'clickAt',screenshotId:shot.screenshotId,x:10,y:10,__confirmedByServer:true,validate:[{type:'text_appeared',value:'never'}]}),'STALE_SCREENSHOT');

    const n=await e.action({op:'new',url:u('/new')});
    assert.equal((await e.tabs()).find(t=>t.active).tabId,n.tabId);
    console.log(JSON.stringify({ok:true,checks:7,tabsCreated:tabs.length}));
  } finally {
    try{await e.context?.close();}catch{}
    await new Promise(r=>web.close(r));
  }
})().catch(e=>{console.error(e);process.exit(1);});
