const fs = require('fs');
const { chromium } = require('playwright-core');

const PROFILE = 'D:/ControlDeck/data/browser-profile';
const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  `${process.env.LOCALAPPDATA}/Programs/Opera/opera.exe`,
].filter(Boolean);

class BrowserEngine {
  constructor(emit = () => {}) {
    this.emit = emit;
    this.context = null;
    this.page = null;
    this.pageSeq = 1;
    this.pageIds = new WeakMap();
    this.lastExecutable = null;
  }

  pageId(page) {
    if (!this.pageIds.has(page)) this.pageIds.set(page, `p${this.pageSeq++}`);
    return this.pageIds.get(page);
  }
  async start(force = false) {
    if (!force && this.context) {
      try { this.context.pages(); return; } catch {}
    }
    await this.stop().catch(() => {});
    const executablePath = CANDIDATES.find(p => fs.existsSync(p));
    if (!executablePath) throw new Error('No Chromium browser found');
    this.lastExecutable = executablePath;
    this.context = await chromium.launchPersistentContext(PROFILE, {
      executablePath,
      headless: false,
      viewport: null,
      args: [
        '--window-position=1600,0',
        '--window-size=1600,900',
        '--disable-session-crashed-bubble',
        '--disable-features=TranslateUI',
      ],
    });
    this.page = this.context.pages()[0] || await this.context.newPage();
    for (const p of this.context.pages()) this.bindPage(p);
    this.context.on('page', p => this.bindPage(p));
    this.context.on('close', () => {
      this.context = null; this.page = null;
      this.emit('browser:closed', {});
    });
    this.emit('browser:started', { executablePath, profile: PROFILE });
  }
  bindPage(p) {
    this.pageIds.set(p, this.pageId(p));
    this.page = p;
    p.on('close', () => {
      if (this.page === p) this.page = this.context?.pages().at(-1) || null;
      this.emit('browser:page-closed', { id: this.pageId(p) });
    });
    p.on('domcontentloaded', () => {
      this.emit('browser:navigated', { id: this.pageId(p), url: p.url() });
    });
    this.emit('browser:new-page', { id: this.pageId(p), url: p.url() });
  }

  async stop() {
    if (!this.context) return;
    const c = this.context;
    this.context = null; this.page = null;
    await c.close().catch(() => {});
  }

  async current() {
    await this.start();
    if (!this.page || this.page.isClosed()) {
      this.page = this.context.pages().at(-1) || await this.context.newPage();
    }
    return this.page;
  }
  async tabs() {
    await this.start();
    return Promise.all(this.context.pages().map(async (p, index) => ({
      id: this.pageId(p), index,
      title: await p.title().catch(() => ''),
      url: p.url(), active: p === this.page,
    })));
  }

  async select(target) {
    await this.start();
    const pages = this.context.pages();
    const p = typeof target === 'string'
      ? pages.find(x => this.pageId(x) === target)
      : pages[Number(target)];
    if (!p) throw new Error(`Tab not found: ${target}`);
    this.page = p;
    await p.bringToFront();
    return { id: this.pageId(p), index: pages.indexOf(p), url: p.url() };
  }

  locatorCandidates(page, a) {
    const out = [];
    if (a.ref) out.push(page.locator(`[data-cd-ref="${String(a.ref)}"]`).first());
    if (a.selector) out.push(page.locator(a.selector).first());
    if (a.role) out.push(page.getByRole(a.role, a.name ? { name: a.name, exact: !!a.exact } : {}).first());
    if (a.label) out.push(page.getByLabel(a.label, { exact: !!a.exact }).first());
    if (a.placeholder) out.push(page.getByPlaceholder(a.placeholder, { exact: !!a.exact }).first());
    if (a.text) out.push(page.getByText(a.text, { exact: !!a.exact }).first());
    return out;
  }

  async resolve(page, a, timeout = 1800) {
    const candidates = this.locatorCandidates(page, a);
    if (!candidates.length) throw new Error('ref, selector, role, label, placeholder or text required');
    let last;
    for (const locator of candidates) {
      try {
        await locator.waitFor({ state: a.state || 'visible', timeout });
        return locator;
      } catch (e) { last = e; }
    }
    throw new Error(`Target not found (${candidates.length} strategies): ${last?.message || 'unknown'}`);
  }

  async withRetry(fn, retries = 1) {
    let last;
    for (let i = 0; i <= retries; i++) {
      try { return await fn(i); }
      catch (e) {
        last = e;
        if (i < retries) await new Promise(r => setTimeout(r, 120));
      }
    }
    throw last;
  }
  async action(a) {
    const page = await this.current();
    const op = a.op;
    if (op === 'goto') {
      await page.goto(a.url, { waitUntil: a.waitUntil || 'domcontentloaded', timeout: a.timeout || 15000 });
      return page.url();
    }
    if (op === 'new') {
      this.page = await this.context.newPage();
      if (a.url) await this.page.goto(a.url, { waitUntil: 'domcontentloaded' });
      return { id: this.pageId(this.page), url: this.page.url() };
    }
    if (op === 'select') return this.select(a.id ?? a.index);
    if (op === 'close') {
      const pages = this.context.pages();
      const p = a.id ? pages.find(x => this.pageId(x) === a.id) : pages[a.index ?? pages.indexOf(page)];
      if (!p) throw new Error('Tab not found');
      await p.close(); this.page = this.context.pages().at(-1) || null; return true;
    }
    if (op === 'back') { await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {}); return page.url(); }
    if (op === 'forward') { await page.goForward({ waitUntil: 'domcontentloaded' }).catch(() => {}); return page.url(); }
    if (op === 'reload') { await page.reload({ waitUntil: 'domcontentloaded' }); return page.url(); }
    if (op === 'press') { await page.keyboard.press(a.key); return true; }
    if (op === 'clickAt') { await page.mouse.click(Number(a.x), Number(a.y)); return true; }
    if (['click','fill','type','check','uncheck','hover','selectOption'].includes(op)) {
      return this.withRetry(async retry => {
        const l = await this.resolve(page, a, a.findTimeout || 1800);
        if (retry) this.emit('browser:retry', { op, retry });
        if (op === 'click') { await l.click({ timeout: a.timeout || 4000 }); return true; }
        if (op === 'fill') { await l.fill(String(a.value ?? '')); return true; }
        if (op === 'type') { await l.click(); await l.pressSequentially(String(a.value ?? ''), { delay: a.delay || 0 }); return true; }
        if (op === 'check') { await l.check(); return true; }
        if (op === 'uncheck') { await l.uncheck(); return true; }
        if (op === 'hover') { await l.hover(); return true; }
        if (op === 'selectOption') { return l.selectOption(a.value); }
      }, a.retries ?? 1);
    }
    if (op === 'waitFor') {
      const l = await this.resolve(page, a, a.timeout || 5000);
      await l.waitFor({ state: a.state || 'visible', timeout: a.timeout || 5000 });
      return true;
    }
    if (op === 'scroll') {
      await page.mouse.wheel(Number(a.x || 0), Number(a.y || 700)); return true;
    }
    if (op === 'wait') { await page.waitForTimeout(Number(a.ms || 250)); return true; }
    if (op === 'text') return (await page.locator(a.selector || 'body').innerText()).slice(0, a.limit || 20000);
    if (op === 'html') return (await page.locator(a.selector || 'body').innerHTML()).slice(0, a.limit || 30000);
    if (op === 'eval') return page.evaluate(a.script);
    throw new Error(`Unknown browser op: ${op}`);
  }
  async snapshot(limit = 220) {
    const page = await this.current();
    const items = await page.locator('a,button,input,textarea,select,[role="button"],[contenteditable="true"],summary').evaluateAll((nodes, lim) => {
      document.querySelectorAll('[data-cd-ref]').forEach(n => n.removeAttribute('data-cd-ref'));
      return nodes.slice(0, lim).map((n, i) => {
        const ref = `r${i + 1}`;
        n.setAttribute('data-cd-ref', ref);
        const r = n.getBoundingClientRect();
        return {
          ref,
          tag: n.tagName.toLowerCase(),
          text: (n.innerText || n.value || n.getAttribute('aria-label') || '').trim().replace(/\s+/g,' ').slice(0,140),
          aria: n.getAttribute('aria-label') || '',
          placeholder: n.getAttribute('placeholder') || '',
          type: n.getAttribute('type') || '',
          role: n.getAttribute('role') || '',
          visible: !!(r.width && r.height),
          box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        };
      });
    }, limit);
    return { id: this.pageId(page), title: await page.title(), url: page.url(), items };
  }

  async screenshot(opts = {}) {
    const page = await this.current();
    return page.screenshot({ type: 'jpeg', quality: opts.quality || 74, fullPage: !!opts.fullPage });
  }
  async status() {
    const tabs = await this.tabs();
    return {
      running: !!this.context,
      executablePath: this.lastExecutable,
      profile: PROFILE,
      tabs,
      active: tabs.find(t => t.active) || null,
    };
  }
}

module.exports = BrowserEngine;
