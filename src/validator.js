const { ControlDeckError } = require('./errors');

const STRONG = new Set(['url_changed','text_appeared','text_disappeared','selector_appeared','selector_disappeared']);
function hasStrongValidation(rules=[]) { return rules.some(r=>STRONG.has(r.type)); }

async function visible(page,selector){
  const loc=page.locator(selector); const count=await loc.count();
  return count===1 && await loc.first().isVisible().catch(()=>false);
}

async function capture(page,rules=[]){
  const bodyNeeded=rules.some(r=>['text_appeared','text_disappeared'].includes(r.type));
  const body=bodyNeeded?await page.locator('body').innerText():null;
  const out=[];
  for(const r of rules){
    if(r.type==='url_changed') out.push(page.url());
    else if(r.type==='text_appeared' || r.type==='text_disappeared') out.push(body.includes(String(r.value)));
    else if(r.type==='selector_appeared' || r.type==='selector_disappeared') out.push(await visible(page,r.selector));
    else out.push(null);
  }
  return out;
}

async function check(page,r,before){
  let ok=false, actual=null;
  if (r.type==='url_contains') { actual=page.url(); ok=actual.includes(String(r.value)); }
  else if (r.type==='url_equals') { actual=page.url(); ok=actual===String(r.value); }
  else if (r.type==='url_changed') { actual=page.url(); ok=actual!==before && (!r.contains || actual.includes(String(r.contains))); }
  else if (r.type==='title_contains') { actual=await page.title(); ok=actual.includes(String(r.value)); }
  else if (r.type==='text_present') { actual=await page.locator('body').innerText(); ok=actual.includes(String(r.value)); }
  else if (r.type==='text_absent') { actual=await page.locator('body').innerText(); ok=!actual.includes(String(r.value)); }
  else if (r.type==='text_appeared') { actual=(await page.locator('body').innerText()).includes(String(r.value)); ok=before===false && actual===true; }
  else if (r.type==='text_disappeared') { actual=(await page.locator('body').innerText()).includes(String(r.value)); ok=before===true && actual===false; }
  else if (r.type==='selector_visible') { actual=await visible(page,r.selector); ok=actual; }
  else if (r.type==='selector_hidden') { actual=await visible(page,r.selector); ok=!actual; }
  else if (r.type==='selector_appeared') { actual=await visible(page,r.selector); ok=before===false && actual===true; }
  else if (r.type==='selector_disappeared') { actual=await visible(page,r.selector); ok=before===true && actual===false; }
  else throw new ControlDeckError('UNKNOWN_VALIDATOR',`Unknown validator ${r.type}`);
  return {ok,actual};
}

async function validate(page,rules=[],baseline=[]){
  const results=[];
  for(let i=0;i<rules.length;i++){
    const r=rules[i]; const timeout=Math.max(0,Number(r.timeout??3000)); const start=Date.now(); let last;
    do {
      last=await check(page,r,baseline[i]);
      if(last.ok) break;
      if(Date.now()-start>=timeout) break;
      await page.waitForTimeout(Math.min(75,Math.max(10,timeout)));
    } while(true);
    results.push({rule:r,ok:last.ok,actual:typeof last.actual==='string'?last.actual.slice(0,500):last.actual});
    if(!last.ok) throw new ControlDeckError('VALIDATION_FAILED','Post-action validation failed',{rule:r,actual:last.actual,before:baseline[i]});
  }
  return results;
}

module.exports = { validate, capture, hasStrongValidation };
