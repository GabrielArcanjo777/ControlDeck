const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('path');
const os=require('os');
const fs=require('fs');
const {DesktopBridge}=require('../src/desktop');
delete process.env.CONTROLDECK_DISABLE_DESKTOP;

test('missing Python refuses desktop actions instead of crashing the server',async()=>{
  process.env.CONTROLDECK_PYTHON=path.join(os.tmpdir(),'python-que-nao-existe');
  const bridge=new DesktopBridge();
  for (let i=0;i<2;i++) {
    await assert.rejects(()=>bridge.request({op:'monitors'}),err=>err.code==='DESKTOP_BRIDGE_UNAVAILABLE');
  }
});

test('bridge that dies reports the last error line',async()=>{
  const script=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'controldeck-')),'bridge.js');
  fs.writeFileSync(script,"process.stdin.once('data',()=>{ process.stderr.write('Traceback\\nModuleNotFoundError: mss\\n',()=>process.exit(1)); });");
  process.env.CONTROLDECK_PYTHON=process.execPath; // o Node faz o papel do Python
  process.env.CONTROLDECK_DESKTOP_BRIDGE=script;
  const bridge=new DesktopBridge();
  await assert.rejects(()=>bridge.request({op:'monitors'}),err=>err.code==='DESKTOP_BRIDGE_EXITED' && /ModuleNotFoundError: mss/.test(err.message));
});
