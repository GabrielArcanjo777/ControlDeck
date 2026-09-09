async function main(){
  const health=await fetch('http://127.0.0.1:4782/api/health').then(r=>r.json());
  const b=await fetch('http://127.0.0.1:4782/api/browser/screenshot.jpg');
  const d=await fetch('http://127.0.0.1:4782/api/desktop/screenshot.png?monitor=1');
  const w=await fetch('http://127.0.0.1:4782/api/desktop/windows').then(r=>r.json());
  const s=await fetch('http://127.0.0.1:4782/api/browser/snapshot').then(r=>r.json());
  console.log(JSON.stringify({
    health:health.ok,
    browserShot:{status:b.status,bytes:(await b.arrayBuffer()).byteLength},
    desktopShot:{status:d.status,bytes:(await d.arrayBuffer()).byteLength},
    windows:{ok:w.ok,count:(w.result||[]).length},
    snapshot:{ok:s.ok,items:s.result?.items?.length||0,url:s.result?.url}
  },null,2));
}
main().catch(e=>{console.error(e);process.exit(1)});