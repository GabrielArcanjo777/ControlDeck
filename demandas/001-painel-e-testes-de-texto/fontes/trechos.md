# Trechos

`static/index.html`:

```js
async function api(url,opt={}){const r=await fetch(url,{headers:{'Content-Type':'application/json'},...opt});return r.json()}
```

`src/server.js` — nenhum `express.static`/`sendFile` para `static/`; middleware:

```js
const t=req.headers['x-controldeck-token'];
if (t!==sessionToken) return res.status(401).json({ok:false,error:'unauthorized'});
```

`tests/static.test.js`:

```js
test('arbitrary eval is disabled',()=>assert.match(browser,/EVAL_DISABLED/));
```
