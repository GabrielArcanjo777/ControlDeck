const { ControlDeckError } = require('./errors');

class ActionQueue {
  constructor(maxDepth=100){ this.tail=Promise.resolve(); this.depth=0; this.maxDepth=maxDepth; }
  run(fn){
    if (this.depth>=this.maxDepth) return Promise.reject(new ControlDeckError('QUEUE_FULL','Action queue is full',{maxDepth:this.maxDepth}));
    this.depth++;
    const run=this.tail.then(fn,fn);
    this.tail=run.then(()=>undefined,()=>undefined).finally(()=>{ this.depth--; });
    return run;
  }
}

module.exports = { ActionQueue };
