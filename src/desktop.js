const path=require('path');
const { spawn }=require('child_process');
const { ControlDeckError }=require('./errors');

const ROOT=path.resolve(__dirname,'..');

class DesktopBridge {
  constructor(){ this.proc=null; this.seq=1; this.pending=new Map(); if (process.env.CONTROLDECK_DISABLE_DESKTOP!=='1') this._spawn(); }
  _spawn(){
    if (this.proc) return;
    const py=process.env.CONTROLDECK_PYTHON || 'py';
    const bridgePath=process.env.CONTROLDECK_DESKTOP_BRIDGE || path.join(__dirname,'desktop_bridge.py');
    const args=process.env.CONTROLDECK_PYTHON ? [bridgePath] : ['-3.11',bridgePath];
    this.proc=spawn(py,args,{cwd:ROOT,stdio:['pipe','pipe','pipe'],windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8',PYTHONUTF8:'1'}});
    let buf='', lastError='';
    this.proc.stdout.on('data',chunk=>{
      buf+=chunk.toString(); const lines=buf.split(/\r?\n/); buf=lines.pop();
      for (const line of lines) {
        if (!line.trim().startsWith('{')) continue;
        try { const msg=JSON.parse(line); const p=this.pending.get(msg.id); if (p){ this.pending.delete(msg.id); clearTimeout(p.timer); p.resolve(msg); } } catch {}
      }
    });
    this.proc.stderr.on('data',chunk=>{ lastError=chunk.toString().trim().split(/\r?\n/).at(-1)||lastError; });
    this.proc.stdin.on('error',()=>{}); // a morte do processo já é tratada em 'error' e 'exit'
    this.proc.on('error',e=>this._fail(new ControlDeckError('DESKTOP_BRIDGE_UNAVAILABLE',`Could not start the desktop bridge (${py}): ${e.code||e.message}`)));
    this.proc.on('exit',()=>this._fail(new ControlDeckError('DESKTOP_BRIDGE_EXITED',`Desktop bridge exited${lastError?`: ${lastError}`:''}`)));
  }
  _fail(err){
    for (const p of this.pending.values()){ clearTimeout(p.timer); p.reject(err); }
    this.pending.clear();
    this.proc=null;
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
module.exports={ DesktopBridge };
