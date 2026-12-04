// Shared helpers for the end-to-end scripts: headless Chrome over the DevTools Protocol, TOTP codes, and small
// page actions. Each script starts one browser with startChrome() and stops it with its stop().
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEV = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '.dev');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const S = JSON.stringify;

export function b32decode(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of s.replace(/[\s=]/g, '').toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
}

/** 2FA codes. The server takes each 30-second step once, so code() waits for a step it has not seen yet. */
export function totpFor(secret) {
  let last = -Infinity;
  const at = (step) => {
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(step));
    const h = createHmac('sha1', secret).update(msg).digest();
    const o = h[h.length - 1] & 15;
    return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
  };
  return async function code() {
    for (;;) {
      const now = Math.floor(Date.now() / 1000 / 30);
      const step = Math.max(now, last + 1);
      if (step <= now + 1) { last = step; return at(step); }
      await sleep(1000);
    }
  };
}

export async function startChrome(shots) {
  mkdirSync(shots, { recursive: true });
  const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const profile = mkdtempSync(join(DEV, 'chrome-e2e-'));
  const port = 9400 + Math.floor(Math.random() * 400);
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--window-size=1366,960', 'about:blank']);
  let ws;
  for (let i = 0; i < 60 && !ws; i++) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const p = pages.find((x) => x.type === 'page');
      if (p) ws = new WebSocket(p.webSocketDebuggerUrl);
    } catch { /* not up yet */ }
    if (!ws) await sleep(250);
  }
  if (!ws) throw new Error('Chrome did not start. Set CHROME_PATH if it is installed somewhere else.');
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const problems = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') problems.push('JS error: ' + m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval failed');
    return r.result.result.value;
  };
  const text = () => js('return document.body.innerText');
  const page = {
    send, js, text, problems,
    async shot(name) {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      writeFileSync(join(shots, `${name}.png`), Buffer.from(r.result.data, 'base64'));
    },
    async waitFor(needle, ms = 20000) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if ((await text()).toLowerCase().includes(needle.toLowerCase())) return;
        await sleep(200);
      }
      throw new Error(`Timed out waiting for "${needle}". Page says:\n${(await text()).slice(0, 900)}`);
    },
    type: (sel, value) => js(`const el=document.querySelector(${S(sel)}); if(!el) throw new Error('No '+${S(sel)});
      const proto = el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(el, ${S(value)});
      el.dispatchEvent(new Event('input',{bubbles:true}));`),
    choose: (sel, value) => js(`const el=document.querySelector(${S(sel)}); if(!el) throw new Error('No '+${S(sel)});
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el, ${S(value)});
      el.dispatchEvent(new Event('change',{bubbles:true}));`),
    /** Clicks the first visible button or link whose text starts with `label`, inside `scope`. */
    click: (label, scope = 'body') => js(`const root=document.querySelector(${S(scope)});
      const el=[...root.querySelectorAll('button,a')].find(b=>b.offsetParent!==null&&b.innerText.trim().startsWith(${S(label)})&&!b.disabled);
      if(!el) throw new Error('No clickable '+${S(label)}); el.click();`),
    /** Opens an app page by path, e.g. '/assets/list', without reloading (keys stay unlocked). */
    go: (path) => js(`history.pushState(null,'',${S(path)});dispatchEvent(new Event('vault:route'))`),
    stop() {
      try { ws.close(); } catch { /* closed */ }
      chrome.kill();
      setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch { /* still locked */ } }, 1500);
    },
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('DOM.enable');
  return page;
}
