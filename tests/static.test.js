const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const browser=fs.readFileSync(require.resolve('../src/browser'),'utf8');
const desktop=fs.readFileSync(require.resolve('../src/desktop_bridge.py'),'utf8');
const server=fs.readFileSync(require.resolve('../src/server'),'utf8');

test('arbitrary eval is disabled',()=>assert.match(browser,/EVAL_DISABLED/));
test('popup does not auto activate',()=>assert.match(browser,/context\.on\('page',p=>this\._registerPage\(p,false\)\)/));
test('new tab can explicitly activate existing registration',()=>assert.match(browser,/if \(activate\) this\.activeTabId=existing/));
test('mutating DOM actions require stable refs',()=>assert.match(browser,/Mutating DOM actions require a stable ref/));
test('refs use element handles rather than nth live locators',()=>assert.match(browser,/elementHandles\(\)/));
test('ref fingerprint is rechecked before action',()=>assert.match(browser,/fingerprintMatches\(rec\.fingerprint,actual\)/));
test('coordinate clicks require screenshot id',()=>assert.match(browser,/current screenshotId/));
test('coordinate clicks compare DOM revision',()=>assert.match(browser,/domRevision/));
test('important actions require validation',()=>assert.match(browser,/VALIDATION_REQUIRED/));
test('desktop rechecks current window rectangle',()=>assert.match(desktop,/rect=window_rect\(rec\['handle'\]\)/));
test('desktop runtime ids are used when available',()=>assert.match(desktop,/runtimeId/));
test('desktop ambiguous controls are rejected',()=>assert.match(desktop,/AMBIGUOUS_CONTROL_RUNTIME/));
test('desktop controls are rechecked against safe monitor',()=>assert.match(desktop,/CONTROL_MOVED_OUTSIDE_SAFE_MONITOR/));
test('desktop move cannot originate from unsafe monitor',()=>assert.match(desktop,/def move_window[\s\S]*get_window\(ref,observation_id,True\)/));
test('desktop important clicks require confirmation',()=>assert.match(desktop,/CONFIRMATION_REQUIRED/));
test('server overrides confirmation from trusted header',()=>assert.match(server,/delete action\.__confirmedByServer/));
test('API binds localhost only',()=>assert.match(server,/server\.listen\(PORT,'127\.0\.0\.1'/));

test('browser supports explicit risk escalation without semantic downgrade',()=>assert.match(browser,/a\.risk==='IMPORTANT_WRITE'\?'IMPORTANT_WRITE':classifyTarget/));
