// End-to-end check for slice 1, in a real (headless) Chrome:
//   invite link -> password -> 2FA setup -> home -> sign out -> sign in with 2FA -> reload -> unlock.
// Usage: node e2e/slice1-signin.mjs "<invite link>" <username> [screenshot folder]
// Needs the API on :8000 and Vite on :5173. Set CHROME_PATH if Chrome is elsewhere.
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , link, username, shotsArg] = process.argv;
if (!link || !username) {
  console.error('Usage: node e2e/slice1-signin.mjs "<invite link>" <username> [screenshot folder]');
  process.exit(2);
}
const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = shotsArg || join(HERE, '..', '..', '.dev', 'e2e-shots');
mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PASSWORD = 'Correct horse battery 2026';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- a phone authenticator app, in 6 lines (RFC 6238) ----
function b32decode(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of s.replace(/[\s=]/g, '').toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
}
function totp(secret, stepOffset = 0) {
  const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', secret).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

// ---- minimal Chrome DevTools Protocol client ----
const profile = mkdtempSync(join(HERE, '..', '..', '.dev', 'chrome-e2e-'));
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1280,900', 'about:blank']);
let ws;
for (let i = 0; i < 60 && !ws; i++) {
  try {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const p = pages.find((x) => x.type === 'page');
    if (p) ws = new WebSocket(p.webSocketDebuggerUrl);
  } catch { /* not up yet */ }
  if (!ws) await sleep(250);
}
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
const problems = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') problems.push('JS error: ' + m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval failed');
  return r.result.result.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(r.result.data, 'base64'));
};
const text = () => js('return document.body.innerText');
async function waitFor(needle, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((await text()).toLowerCase().includes(needle.toLowerCase())) return;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for "${needle}". Page says:\n${(await text()).slice(0, 600)}`);
}
// React-friendly typing: native value setter + input event.
const type = (sel, value) => js(`const el=document.querySelector(${JSON.stringify(sel)});
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el, ${JSON.stringify(value)});
  el.dispatchEvent(new Event('input',{bubbles:true}));`);
const submit = () => js(`document.querySelector('form button.pri').click()`);

const steps = [];
const ok = (s) => { steps.push(s); console.log('✓', s); };

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: link });

  await waitFor('Step 1 of 2');
  if ((await js('return location.href')).includes('#')) throw new Error('Invite token still in the address bar');
  ok('Invite link opened; token removed from the address bar');
  await shot('01-invite-password');

  await type('#np', 'short'); await type('#np2', 'short'); await submit();
  await waitFor('Use at least 12 characters.');
  ok('Short password refused');
  await type('#np', PASSWORD); await type('#np2', PASSWORD); await submit();
  await waitFor('Set up 2FA');
  await shot('02-invite-2fa');
  const secret = b32decode(await js(`return document.querySelector('code.key').innerText`));
  ok('2FA QR code and key shown');

  await type('#otp', '000000'); await submit();
  await waitFor('2FA code is not right');
  ok('Wrong 2FA code refused');
  await type('#otp', totp(secret)); await submit();
  await waitFor('Your keys', 30000);
  await waitFor('First sign-in: password and 2FA set up');
  const fp = await js(`return [...document.querySelectorAll('dd.mono')].map(x=>x.innerText).join(' | ')`);
  ok(`First sign-in finished; keys unlocked; audit shows it (${fp})`);
  await shot('03-home-after-setup');

  await js(`[...document.querySelectorAll('button')].find(b=>b.innerText==='Sign out').click()`);
  await waitFor('You have signed out.');
  ok('Signed out');

  await type('#un', username); await type('#pw', 'Wrong password 123'); await submit();
  await waitFor('Wrong username, password or code.');
  ok('Wrong password refused with the generic message');
  await type('#un', username); await type('#pw', PASSWORD); await submit();
  await waitFor('Two-step check', 30000);
  await shot('04-signin-code');
  await type('#otp', totp(secret, 1)); await submit();
  await waitFor('Your keys', 30000);
  ok('Signed in again with password + 2FA');

  await send('Page.reload');
  await waitFor('Unlock your keys');
  ok('After reload: session kept, keys locked');
  await shot('05-unlock');
  await type('#pw', 'not my password!!'); await submit();
  await waitFor('Wrong password.', 30000);
  ok('Wrong password does not unlock');
  await type('#pw', PASSWORD); await submit();
  await waitFor('Your keys', 30000);
  await shot('06-home');
  ok('Unlocked with the right password');

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(300);
  const overflow = await js('return document.documentElement.scrollWidth - innerWidth');
  await shot('07-home-phone');
  if (overflow > 0) problems.push(`Page scrolls sideways on a phone by ${overflow}px`);
  else ok('Phone width: no sideways scrolling');
} catch (e) {
  problems.push(String(e.message || e));
  await shot('zz-failure').catch(() => {});
} finally {
  ws.close();
  chrome.kill();
  await sleep(400);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold files */ }
}
console.log(`\n${steps.length} steps passed. Screenshots: ${SHOTS}`);
if (problems.length) {
  console.log('PROBLEMS:\n- ' + problems.join('\n- '));
  process.exit(1);
}
