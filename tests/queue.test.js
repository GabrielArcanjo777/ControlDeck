const test=require('node:test');
const assert=require('node:assert/strict');
const {ActionQueue}=require('../src/queue');

test('queue serializes actions in order',async()=>{
  const q=new ActionQueue(); const order=[];
  const a=q.run(async()=>{order.push('a-start');await new Promise(r=>setTimeout(r,15));order.push('a-end');});
  const b=q.run(async()=>{order.push('b-start');order.push('b-end');});
  await Promise.all([a,b]);
  assert.deepEqual(order,['a-start','a-end','b-start','b-end']);
  assert.equal(q.depth,0);
});

test('queue rejects overload instead of unbounded stacking',async()=>{
  const q=new ActionQueue(1);
  let release; const hold=q.run(()=>new Promise(r=>{release=r;}));
  await assert.rejects(()=>q.run(async()=>{}),err=>err.code==='QUEUE_FULL');
  release(); await hold;
});
