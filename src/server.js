const express = require('express');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { WebSocketServer } = require('ws');
const BrowserEngine = require('./browser');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 4782);
const TOKEN = process.env.CONTROLDECK_TOKEN || '';
const startedAt = Date.now();
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

app.use(express.json({ limit: '4mb' }));
app.use((req, res, next) => {
  if (!TOKEN || !req.path.startsWith('/api/')) return next();
  const supplied = req.headers['x-controldeck-token'] || req.query.token;
  if (supplied !== TOKEN) return res.status(401).json({ ok: false, error: 'Unauthorized' });
  next();
});
app.use(express.static(path.join(ROOT, 'static')));

const events = [];
const metrics = { actions: 0, ok: 0, failed: 0, totalMs: 0, byKind: {} };
function emit(type, data = {}) {
  const evt = { ts: Date.now(), type, data };
  events.push(evt);
  if (events.length > 400) events.splice(0, events.length - 400);
  const msg = JSON.stringify(evt);
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(msg);
}

class ActionQueue {
  constructor() { this.tail = Promise.resolve(); this.pending = 0; this.running = null; this.seq = 1; }
  enqueue(label, fn) {
    const id = `q${this.seq++}`;
    this.pending++;
    const run = async () => {
      this.pending--;
      this.running = { id, label, startedAt: Date.now() };
      emit('queue:start', this.running);
      try { return await fn(id); }
      finally { emit('queue:end', { id, label }); this.running = null; }
    };
    const p = this.tail.then(run, run);
    this.tail = p.catch(() => {});
    return p;
  }
  status() { return { pending: this.pending, running: this.running }; }
}

const queue = new ActionQueue();
const browser = new BrowserEngine(emit);
class DesktopBridge {
  constructor() { this.seq = 1; this.pending = new Map(); this.proc = null; this.buffer = ''; this.start(); }
  start() {
    if (this.proc && !this.proc.killed) return;
    this.proc = spawn('py', ['-3.11', path.join(__dirname, 'desktop_bridge.py')], {
      cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    this.buffer = '';
    this.proc.stdout.on('data', chunk => {
      this.buffer += chunk.toString();
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim().startsWith('{')) continue;
        try {
          const msg = JSON.parse(line);
          const p = this.pending.get(msg.id);
          if (p) { this.pending.delete(msg.id); p.resolve(msg); }
        } catch {}
      }
    });
    this.proc.stderr.on('data', d => emit('desktop:stderr', { text: d.toString().slice(0, 1200) }));
    this.proc.on('exit', code => {
      emit('desktop:exit', { code });
      this.proc = null;
      for (const [id, p] of this.pending) { p.reject(new Error('Desktop bridge exited')); this.pending.delete(id); }
    });
    emit('desktop:started', {});
  }
  request(action, timeout = 6000) {
    this.start();
    const id = this.seq++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Desktop timeout for ${action.op}`));
      }, timeout);
      this.pending.set(id, {
        resolve: m => { clearTimeout(timer); resolve(m); },
        reject: e => { clearTimeout(timer); reject(e); },
      });
      this.proc.stdin.write(JSON.stringify({ id, action }) + '\n');
    });
  }

  async restart() {
    if (this.proc && !this.proc.killed) this.proc.kill();
    this.proc = null;
    await new Promise(r => setTimeout(r, 120));
    this.start();
    return true;
  }
}

const desktop = new DesktopBridge();

async function timed(kind, payload, fn) {
  const t0 = performance.now();
  emit('action:start', { kind, payload });
  try {
    const result = await fn();
    const ms = Math.round((performance.now() - t0) * 10) / 10;
    metrics.actions++; metrics.ok++; metrics.totalMs += ms;
    metrics.byKind[kind] = metrics.byKind[kind] || { count: 0, ok: 0, failed: 0, totalMs: 0 };
    metrics.byKind[kind].count++; metrics.byKind[kind].ok++; metrics.byKind[kind].totalMs += ms;
    emit('action:end', { kind, ms, ok: true, result });
    return { ok: true, ms, result };
  } catch (e) {
    const ms = Math.round((performance.now() - t0) * 10) / 10;
    metrics.actions++; metrics.failed++; metrics.totalMs += ms;
    metrics.byKind[kind] = metrics.byKind[kind] || { count: 0, ok: 0, failed: 0, totalMs: 0 };
    metrics.byKind[kind].count++; metrics.byKind[kind].failed++; metrics.byKind[kind].totalMs += ms;
    emit('action:end', { kind, ms, ok: false, error: e.message });
    return { ok: false, ms, error: e.message };
  }
}

function publicMetrics() {
  const byKind = {};
  for (const [k, v] of Object.entries(metrics.byKind)) {
    byKind[k] = { ...v, avgMs: v.count ? Math.round((v.totalMs / v.count) * 10) / 10 : 0 };
  }
  return {
    ...metrics,
    avgMs: metrics.actions ? Math.round((metrics.totalMs / metrics.actions) * 10) / 10 : 0,
    uptimeMs: Date.now() - startedAt,
    queue: queue.status(), byKind,
  };
}
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'ControlDeck', version: '2.0.0', uptimeMs: Date.now() - startedAt, queue: queue.status() });
});
app.get('/api/metrics', (_req, res) => res.json({ ok: true, ...publicMetrics() }));
app.get('/api/events', (req, res) => {
  const limit = Math.min(400, Math.max(1, Number(req.query.limit || 120)));
  res.json({ ok: true, events: events.slice(-limit) });
});
app.get('/api/state', async (_req, res) => {
  const [browserState, mons, wins] = await Promise.all([
    browser.status().catch(e => ({ running: false, error: e.message, tabs: [] })),
    desktop.request({ op: 'monitors' }).catch(() => ({ result: [] })),
    desktop.request({ op: 'windows' }).catch(() => ({ result: [] })),
  ]);
  res.json({
    ok: true, browser: browserState,
    tabs: browserState.tabs || [],
    monitors: mons.result || [], safeMonitor: 1,
    windows: wins.result || [], queue: queue.status(), metrics: publicMetrics(),
  });
});

app.get('/api/browser/snapshot', async (req, res) => {
  res.json(await timed('browser:snapshot', {}, () => browser.snapshot(Number(req.query.limit || 220))));
});
app.post('/api/browser/action', async (req, res) => {
  const out = await queue.enqueue(`browser:${req.body.op}`, () => timed('browser:action', req.body, () => browser.action(req.body)));
  res.json(out);
});

app.post('/api/browser/batch', async (req, res) => {
  const actions = Array.isArray(req.body) ? req.body : req.body.actions || [];
  const stopOnError = Array.isArray(req.body) ? true : req.body.stopOnError !== false;
  const result = await queue.enqueue('browser:batch', async () => {
    const out = []; const t0 = performance.now();
    for (const action of actions) {
      const r = await timed('browser:batch-item', action, () => browser.action(action));
      out.push({ action, ...r });
      if (!r.ok && stopOnError) break;
    }
    return { ok: out.every(x => x.ok), ms: Math.round((performance.now()-t0)*10)/10, results: out };
  });
  res.json(result);
});

app.post('/api/browser/restart', async (_req, res) => {
  const out = await queue.enqueue('browser:restart', () => timed('browser:restart', {}, async () => {
    await browser.start(true); return browser.status();
  }));
  res.json(out);
});
app.get('/api/browser/screenshot.jpg', async (req, res) => {
  try {
    const buf = await browser.screenshot({ quality: Number(req.query.quality || 74), fullPage: req.query.fullPage === '1' });
    res.type('jpg').send(buf);
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.post('/api/desktop/action', async (req, res) => {
  const out = await queue.enqueue(`desktop:${req.body.op}`, () => timed('desktop:action', req.body, async () => {
    let r;
    try { r = await desktop.request(req.body, req.body.timeout || 6000); }
    catch (e) { await desktop.restart(); r = await desktop.request(req.body, req.body.timeout || 6000); }
    if (!r.ok) throw new Error(r.error);
    return { bridgeMs: r.ms, data: r.result };
  }));
  res.json(out);
});

app.get('/api/desktop/windows', async (_req, res) => {
  const r = await desktop.request({ op: 'windows' });
  res.json(r);
});
app.get('/api/desktop/controls', async (req, res) => {
  const r = await desktop.request({ op: 'controls', title: String(req.query.title || ''), limit: Number(req.query.limit || 160) });
  res.json(r);
});
app.get('/api/desktop/screenshot.png', async (req, res) => {
  try {
    const r = await desktop.request({ op: 'screenshot', monitor: req.query.monitor || 1 });
    if (!r.ok) throw new Error(r.error);
    res.sendFile(r.result);
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

async function executeStep(step) {
  if (step.engine === 'browser') return timed('sequence:browser', step.action, () => browser.action(step.action));
  if (step.engine === 'desktop') return timed('sequence:desktop', step.action, async () => {
    const r = await desktop.request(step.action, step.action?.timeout || 6000);
    if (!r.ok) throw new Error(r.error);
    return r.result;
  });
  return { ok: false, error: `Unknown engine: ${step.engine}` };
}

app.post('/api/sequence', async (req, res) => {
  const steps = req.body.steps || [];
  const stopOnError = req.body.stopOnError !== false;
  const out = await queue.enqueue('sequence', async () => {
    const results = [];
    for (const step of steps) {
      const r = await executeStep(step); results.push({ step, ...r });
      if (!r.ok && stopOnError) break;
    }
    return { ok: results.every(x => x.ok), results };
  });
  res.json(out);
});
app.post('/api/command', async (req, res) => {
  const body = req.body || {};
  if (body.steps) {
    const stopOnError = body.stopOnError !== false;
    const out = await queue.enqueue('command:sequence', async () => {
      const results = [];
      for (const step of body.steps) {
        const r = await executeStep(step); results.push({ step, ...r });
        if (!r.ok && stopOnError) break;
      }
      return { ok: results.every(x => x.ok), results };
    });
    return res.json(out);
  }
  if (!body.engine || !body.action) return res.status(400).json({ ok: false, error: 'engine/action or steps required' });
  const out = await queue.enqueue(`command:${body.engine}`, () => executeStep({ engine: body.engine, action: body.action }));
  res.json(out);
});

app.post('/api/desktop/restart', async (_req, res) => {
  res.json(await timed('desktop:restart', {}, () => desktop.restart()));
});

const shutdown = async signal => {
  emit('server:shutdown', { signal });
  await browser.stop().catch(() => {});
  if (desktop.proc && !desktop.proc.killed) desktop.proc.kill();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

(async () => {
  await browser.start();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`ControlDeck v2 http://127.0.0.1:${PORT}`);
    emit('server:ready', { port: PORT, version: '2.0.0' });
  });
})();
