const test=require('node:test');
const assert=require('node:assert/strict');
const {capture,validate,hasStrongValidation}=require('../src/validator');
function fakePage(){
  return {
    _url:'https://a.test/start', _body:'Ready', _visible:new Map(),
    url(){return this._url;}, async title(){return 'Title';}, async waitForTimeout(){},
    locator(sel){
      if(sel==='body') return {innerText:async()=>this._body};
      const self=this; return {count:async()=>self._visible.has(sel)?1:0,first(){return {isVisible:async()=>!!self._visible.get(sel)}}};
    }
  };
}
test('change validators are recognized as strong',()=>{assert.equal(hasStrongValidation([{type:'url_changed'}]),true);assert.equal(hasStrongValidation([{type:'text_present',value:'x'}]),false);});
test('url_changed requires an actual change',async()=>{const p=fakePage();const rules=[{type:'url_changed',timeout:0}];const base=await capture(p,rules);await assert.rejects(()=>validate(p,rules,base),/validation failed/i);p._url='https://a.test/next';await validate(p,rules,base);});
test('text_appeared requires absent before and present after',async()=>{const p=fakePage();const rules=[{type:'text_appeared',value:'Success',timeout:0}];const base=await capture(p,rules);p._body='Ready Success';await validate(p,rules,base);});
test('selector_disappeared requires visible before and absent after',async()=>{const p=fakePage();p._visible.set('#modal',true);const rules=[{type:'selector_disappeared',selector:'#modal',timeout:0}];const base=await capture(p,rules);p._visible.delete('#modal');await validate(p,rules,base);});
