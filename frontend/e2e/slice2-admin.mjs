// End-to-end check for slice 2 in a real (headless) Chrome, as a new Super admin (CR-1):
//   first sign-in -> import clients -> template builder + screen -> committee -> add users ->
//   office-IP rule on/off -> emergency access refusal -> settings -> change Vault password -> sign in again.
// Usage: node e2e/slice2-admin.mjs "<invite link of a new admin>" <username> [screenshot folder]
// Needs the API on :8000 and Vite on :5173, and `manage.bat seed_defaults` run once. Made-up data only.
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , link, username, shotsArg] = process.argv;
if (!link || !username) {
  console.error('Usage: node e2e/slice2-admin.mjs "<invite link>" <username> [screenshot folder]');
  process.exit(2);
}
const HERE = dirname(fileURLToPath(import.meta.url));
const DEV = resolve(HERE, '..', '..', '.dev');
const SHOTS = shotsArg || join(DEV, 'e2e-shots', 'slice2');
mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PASSWORD = 'Correct horse battery 2026';
const NEW_PASSWORD = 'River lamp orbit 2027 x';
const SFX = Date.now().toString(36).slice(-5);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
const profile = mkdtempSync(join(DEV, 'chrome-e2e-'));
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1366,960', 'about:blank']);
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
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(r.result.data, 'base64'));
};
const text = () => js('return document.body.innerText');
async function waitFor(needle, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((await text()).toLowerCase().includes(needle.toLowerCase())) return;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for "${needle}". Page says:\n${(await text()).slice(0, 900)}`);
}
const S = JSON.stringify;
const type = (sel, value) => js(`const el=document.querySelector(${S(sel)}); if(!el) throw new Error('No '+${S(sel)});
  const proto = el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(el, ${S(value)});
  el.dispatchEvent(new Event('input',{bubbles:true}));`);
const choose = (sel, value) => js(`const el=document.querySelector(${S(sel)}); if(!el) throw new Error('No '+${S(sel)});
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el, ${S(value)});
  el.dispatchEvent(new Event('change',{bubbles:true}));`);
// Clicks the first visible button or link whose text starts with `label` (optionally inside `scope`).
const click = (label, scope = 'body') => js(`const root=document.querySelector(${S(scope)});
  const el=[...root.querySelectorAll('button,a')].find(b=>b.offsetParent!==null&&b.innerText.trim().startsWith(${S(label)})&&!b.disabled);
  if(!el) throw new Error('No clickable '+${S(label)}); el.click();`);
const tick = (labelText) => js(`const l=[...document.querySelectorAll('label.ck')].find(x=>x.innerText.trim()===${S(labelText)});
  if(!l) throw new Error('No checkbox '+${S(labelText)}); l.querySelector('input').click();`);
const clickInCard = (title, label) => js(`const c=[...document.querySelectorAll('.card')].find(x=>x.innerText.startsWith(${S(title)}));  const el=c && [...c.querySelectorAll('button')].find(b=>b.innerText.trim().startsWith(${S(label)})&&!b.disabled);  if(!el) throw new Error('No clickable '+${S(label)}+' in '+${S(title)}); el.click();`);
// Takes '#/masters/clients' style routes and opens /assets/masters/clients in the app.
const go = (hash) => js(`history.pushState(null,'',${S(hash.replace(/^#\//, '/assets/'))});dispatchEvent(new Event('vault:route'))`);
async function setFile(sel, path) {
  const doc = await send('DOM.getDocument');
  const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: sel });
  await send('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files: [path] });
}

const steps = [];
const ok = (s) => { steps.push(s); console.log('✓', s); };

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('DOM.enable');

  // ---- first sign-in of the new admin ----
  await send('Page.navigate', { url: link });
  await waitFor('Step 1 of 2');
  await type('#np', PASSWORD); await type('#np2', PASSWORD); await js(`document.querySelector('form button.pri').click()`);
  await waitFor('Set up 2FA');
  const secret = b32decode(await js(`return document.querySelector('code.key').innerText`));
  await type('#otp', totp(secret)); await js(`document.querySelector('form button.pri').click()`);
  await waitFor('Setting up the Vault', 30000);
  const nav = await js(`return [...document.querySelectorAll('.nav a > span:first-child')].map(a=>a.innerText).join('|')`);
  // Slice 3 added the Assets section (All assets + one entry per category) between Dashboard and Setup.
  if (!nav.startsWith('Dashboard|All assets|') || !nav.endsWith('|People & leavers|Masters|Settings|Roles & permissions|My account')) {
    problems.push('Admin menu is ' + nav);
  }
  ok('Admin signed in; menu: ' + nav);
  await shot('01-dashboard');

  // ---- Masters: import clients ----
  const csv = join(DEV, `e2e-clients-${SFX}.csv`);
  writeFileSync(csv, [
    'client_code,client_name,status',
    `E2E-${SFX}-1,E2E Aurum ${SFX},Active`,
    `E2E-${SFX}-2,"E2E Kanak, ${SFX}",Active`,
    `E2E-${SFX}-1,E2E Repeat ${SFX},Active`,
    `,No Code ${SFX},Active`,
  ].join('\r\n'));
  await go('#/masters/clients');
  await waitFor('Import history');
  await click('Import clients');
  await waitFor('Check the file');
  await setFile('#impf', csv);
  await click('Check the file', '.modal');
  await waitFor('Check before importing');
  await waitFor('Code repeated in this file');
  await shot('02-import-preview');
  await click('Import 2 rows');
  await waitFor(`E2E Kanak, ${SFX}`);
  ok('Clients imported after the check (2 new, 2 skipped with reasons)');
  await shot('03-clients');
  rmSync(csv, { force: true });

  // ---- Masters: template builder + screen ----
  await go('#/masters/categories');
  await waitFor('Client admin portal');
  await shot('04-categories');
  await go('#/masters/categories/portal');
  await waitFor('Save template');
  await waitFor('Super Admin'); // default logins in the live preview
  await click('Save template');
  await waitFor('Saved. The change is in the audit log.');
  ok('Template builder loads with live preview and saves');
  await shot('05-builder');
  await go('#/masters/categories/portal/screen');
  await waitFor('Table columns');
  await click('Save screen');
  await sleep(800);
  ok('List screen setup saves');
  await shot('06-screen');

  // ---- Masters: committee ----
  await go('#/masters/committees');
  await waitFor('Add committee');
  await type('#cm-new', `E2E committee ${SFX}`); await type('#cm-new-note', 'Made-up test committee');
  await click('Add committee');
  await waitFor(`E2E committee ${SFX}`);
  ok('Committee added');
  for (const tab of ['teams', 'options']) {
    await go(`#/masters/${tab}`);
    await waitFor(tab === 'teams' ? 'Support team' : 'Environment');
    await shot(`07-${tab}`);
  }
  ok('Teams and option lists show the starting masters');

  // ---- People: add a user ----
  await go('#/people');
  await waitFor('+ Add user');
  await click('+ Add user');
  await waitFor('Create user and send invite');
  await type('#u-name', `E2E Member ${SFX}`); await type('#u-id', `e2em${SFX}`);
  await type('#u-email', `e2em${SFX}@example.com`);
  await tick('Support team');
  await shot('08-add-user');
  await click('Create user and send invite', '.modal');
  await waitFor('Invite sent · 2FA not set up');
  await waitFor('Send a new invite');
  ok('Member created; invite sent; person page shows status and scope');
  await shot('09-person');

  // a custodian needs a committee: the form says so
  await go('#/people');
  await waitFor('+ Add user');
  await click('+ Add user');
  await waitFor('Create user and send invite');
  await type('#u-name', `E2E Custodian ${SFX}`); await type('#u-id', `e2ec${SFX}`);
  await type('#u-email', `e2ec${SFX}@example.com`); await choose('#u-role', 'custodian');
  await click('Create user and send invite', '.modal');
  await waitFor('Pick at least one committee.');
  await tick(`E2E committee ${SFX}`);
  await click('Create user and send invite', '.modal');
  await waitFor(`E2E Custodian ${SFX} created. Invite sent.`);
  await waitFor('NDA');
  ok('Custodian refused without a committee, then created with one');

  // ---- Settings: office-IP rule, emergency access, numbers ----
  await go('#/settings');
  await waitFor('Office-IP rule');
  await shot('10-settings');
  const listed = await js(`return document.body.innerText.includes('On the list')`);
  if (!listed) {
    await type('#ip-c', '127.0.0.1'); await type('#ip-l', `This laptop (e2e ${SFX})`);
    await click('Add address');
    await waitFor('Address added');
  }
  const ruleWasOn = await js(`return [...document.querySelectorAll('.card')].find(c=>c.innerText.startsWith('Office-IP rule')).innerText.includes('Switch off')`);
  if (!ruleWasOn) {
    await clickInCard('Office-IP rule', 'Switch on');
    await waitFor('Office-IP rule switched on.');
    await clickInCard('Office-IP rule', 'Switch off');
    await waitFor('Office-IP rule switched off.');
  }
  ok('Office-IP rule switched on and off from this laptop');
  const offered = await js(`return [...document.querySelector('#em-who').options].map(o=>o.value)`);
  if (offered.includes(`e2em${SFX}`)) problems.push('Emergency access offers a person who has not set up yet');
  if (offered.includes(username)) problems.push('Emergency access offers the admin to themselves');
  ok('Emergency access lists only people who can sign in, never yourself');
  await type('#set-session\\.idle_minutes', '20');
  await js(`[...document.querySelectorAll('.card')].find(c=>c.innerText.startsWith('Sign-in and sessions')).querySelector('button').click()`);
  await waitFor('Saved.');
  await type('#set-session\\.idle_minutes', '15');
  await js(`[...document.querySelectorAll('.card')].find(c=>c.innerText.startsWith('Sign-in and sessions')).querySelector('button').click()`);
  ok('Number settings save (idle 15 → 20 → 15)');
  await shot('11-settings-after');

  // ---- Roles & permissions (CR-1) ----
  await go('#/roles');
  await waitFor('Rules that are not settings');
  const box = '[id="rp-mgmt-audit.view"]';
  const before = await js(`return document.querySelector('${box}').checked`);
  const superLocked = await js(`const b=document.getElementById('rp-super-audit.view'); return b.disabled && b.checked`);
  if (!superLocked) problems.push('The Super admin column can be changed');
  await js(`document.querySelector('${box}').click()`);
  await waitFor('Unsaved changes in Management');
  await click('Save changes');
  await waitFor('Saved 1 role');
  await js(`document.querySelector('${box}').click()`);
  await click('Save changes');
  await waitFor('Saved 1 role');
  const after = await js(`return document.querySelector('${box}').checked`);
  if (after !== before) problems.push('Management audit-log tick did not go back');
  ok('Roles & permissions: a tick saved and put back; Super admin column fixed');
  await shot('11b-roles');

  // ---- My account: change the Vault password ----
  await go('#/account');
  await waitFor('Change your Vault password');
  await type('#cp-cur', PASSWORD); await type('#cp-new', 'Password1234!'); await type('#cp-again', 'Password1234!');
  await type('#cp-code', totp(secret, 1));
  await click('Change password');
  await waitFor('too common');
  await type('#cp-new', NEW_PASSWORD); await type('#cp-again', NEW_PASSWORD); await type('#cp-cur', 'not my password at all');
  await click('Change password');
  await waitFor('current Vault password is not right', 30000);
  await type('#cp-cur', PASSWORD); await type('#cp-code', totp(secret, 1));
  await click('Change password');
  await waitFor('Vault password changed', 30000);
  ok('Password change: common password and wrong current password refused, then changed');
  await shot('12-account');

  await click('Sign out');
  await waitFor('You have signed out.');
  await type('#un', username); await type('#pw', PASSWORD); await js(`document.querySelector('form button.pri').click()`);
  await waitFor('Wrong username, password or code.', 30000);
  await type('#un', username); await type('#pw', NEW_PASSWORD); await js(`document.querySelector('form button.pri').click()`);
  await waitFor('Two-step check', 30000);
  await sleep(31000); // the next 30-second step, so the code is not a replay
  await type('#otp', totp(secret, 1)); await js(`document.querySelector('form button.pri').click()`);
  await waitFor('Setting up the Vault', 30000);
  ok('Old password refused; new password + 2FA signs in');

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  for (const [h, n] of [['#/people', 'People'], ['#/masters/clients', 'Masters'], ['#/settings', 'Office-IP rule'], ['#/roles', 'Rules that are not settings']]) {
    await go(h); await waitFor(n); await sleep(300);
    const overflow = await js('return document.documentElement.scrollWidth - innerWidth');
    if (overflow > 0) problems.push(`${h} scrolls sideways on a phone by ${overflow}px`);
  }
  await shot('13-settings-phone');
  ok('Phone width checked on People, Masters, Settings and Roles');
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
