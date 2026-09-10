const test=require('node:test');
const assert=require('node:assert/strict');
const { requireUnique, assertSafeDesktopRect, requireObservation, fingerprintMatches, classifyTarget }=require('../src/safety');

test('ambiguous targets are rejected',()=>assert.throws(()=>requireUnique(2),/exactly one target/));
test('missing targets are rejected',()=>assert.throws(()=>requireUnique(0),/No matching target/));
test('single target is accepted',()=>assert.doesNotThrow(()=>requireUnique(1)));
test('left monitor rect is rejected',()=>{const m={left:1600,top:0,width:1600,height:900};assert.throws(()=>assertSafeDesktopRect([0,0,400,400],m),/outside safe monitor/);});
test('right monitor rect is accepted',()=>{const m={left:1600,top:0,width:1600,height:900};assert.doesNotThrow(()=>assertSafeDesktopRect([1600,0,3200,900],m));});
test('invalid desktop rect is rejected',()=>{const m={left:1600,top:0,width:1600,height:900};assert.throws(()=>assertSafeDesktopRect([1700,100,1600,200],m),/Invalid desktop rectangle/);});
test('stale observation is rejected',()=>assert.throws(()=>requireObservation({observationId:'old'},'new',true),/outdated observation/));
test('missing required observation is rejected',()=>assert.throws(()=>requireObservation({},'new',true),/observationId is required/));
test('fingerprint drift is rejected by comparison',()=>assert.equal(fingerprintMatches({tag:'button',text:'Enviar'},{tag:'button',text:'Excluir'}),false));
test('matching fingerprint passes',()=>assert.equal(fingerprintMatches({tag:'button',aria:'Enviar'},{tag:'button',aria:'Enviar'}),true));
test('important Portuguese action is classified',()=>assert.equal(classifyTarget({text:'Enviar proposta'},{op:'click'}),'IMPORTANT_WRITE'));
test('harmless button is low risk',()=>assert.equal(classifyTarget({text:'Próxima página'},{op:'click'}),'LOW_RISK_WRITE'));

test('agent may only escalate risk, semantic important still remains important',()=>assert.equal(classifyTarget({text:'OK'},{op:'click',risk:'IMPORTANT_WRITE'}),'LOW_RISK_WRITE'));
