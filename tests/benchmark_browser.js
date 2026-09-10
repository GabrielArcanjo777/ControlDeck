const http=require('http'), os=require('os'), path=require('path');
const {performance}=require('perf_hooks');
process.env.CONTROLDECK_HEADLESS='1';
process.env.CONTROLDECK_PROFILE=path.join(os.tmpdir(),'controldeck-bench-'+Date.now());
const BrowserEngine=require('../src/browser');
const stats=a=>{a=[...a].sort((x,y)=>x-y);const q=p=>a[Math.min(a.length-1,Math.floor((a.length-1)*p))];return {n:a.length,min:+a[0].toFixed(2),p50:+q(.5).toFixed(2),p95:+q(.95).toFixed(2),max:+a.at(-1).toFixed(2),avg:+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(2)}};
const time=async fn=>{const s=performance.now();const r=await fn();return [performance.now()-s,r]};
(async()=>{
 const srv=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<h1>ControlDeck Bench</h1><input aria-label="Name"><button id="b" onclick="this.dataset.n=(+(this.dataset.n||0)+1)">Toggle</button><a href="/next">Next</a>')});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const url=`http://127.0.0.1:${srv.address().port}/`;
 const e=new BrowserEngine(); let t,r; [t]=await time(()=>e.start()); const coldStart=t;
 const gotos=[]; for(let i=0;i<20;i++){[t]=await time(()=>e.action({op:'goto',url:url+'?i='+i}));gotos.push(t)}
 const observes=[]; for(let i=0;i<30;i++){[t,r]=await time(()=>e.action({op:'observe'}));observes.push(t)}
 const reads=[]; for(let i=0;i<50;i++){[t]=await time(()=>e.action({op:'text',selector:'h1'}));reads.push(t)}
 let o=await e.action({op:'observe'}), btn=o.items.find(x=>x.text==='Toggle'); const clicks=[];
 for(let i=0;i<50;i++){[t]=await time(()=>e.action({op:'click',ref:btn.ref,observationId:o.observationId}));clicks.push(t)}
 let external=null; try{[t]=await time(()=>e.action({op:'goto',url:'https://example.com',timeout:10000}));external=+t.toFixed(2)}catch(err){external={error:err.message}}
 console.log(JSON.stringify({coldStartMs:+coldStart.toFixed(2),localGotoMs:stats(gotos),observeMs:stats(observes),readMs:stats(reads),stableRefClickMs:stats(clicks),externalExampleGotoMs:external},null,2));
 await e.context.close(); await new Promise(r=>srv.close(r));
})().catch(e=>{console.error(e);process.exit(1)});