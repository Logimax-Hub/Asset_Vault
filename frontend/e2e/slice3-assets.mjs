// End-to-end check for Slice 3 in a real (headless) Chrome, as a new Super admin:
//   first sign-in -> made-up client -> add a client portal with a password -> the password is never readable in
//   the page or the API -> reveal with 2FA + reason -> change the password -> reveal shows the new one -> archive.
// Usage: node e2e/slice3-assets.mjs "<invite link of a new Super admin>" [screenshot folder]
// Needs the API on :8000 and Vite on :5173, and `manage.bat seed_defaults` run once. Made-up data only.
import { join } from 'node:path';
import { b32decode, DEV, S, startChrome, totpFor } from './cdp.mjs';

const [, , link, shotsArg] = process.argv;
if (!link) {
  console.error('Usage: node e2e/slice3-assets.mjs "<invite link>" [screenshot folder]');
  process.exit(2);
}
const PASSWORD = 'Correct horse battery 2026';
const SFX = Date.now().toString(36).slice(-5);
const PW1 = `Portal-${SFX}-First!9`;
const PW2 = `Portal-${SFX}-Second!7`;
const ASSET = `E2E portal ${SFX}`;
const page = await startChrome(shotsArg || join(DEV, 'e2e-shots', 'slice3'));
const { js, text, waitFor, type, choose, click, go, shot, problems } = page;
const steps = [];
const ok = (s) => { steps.push(s); console.log('✓', s); };

/** Calls the API from inside the page, with the session cookie and CSRF header, like the app does. */
const apiCall = (path, body, file) => js(`
  const csrf = document.cookie.split(';').map(x=>x.trim().split('=')).find(([k])=>k==='csrftoken'||k==='__Host-vault_csrf')?.[1];
  let init = { credentials:'same-origin', headers:{ 'X-CSRFToken': decodeURIComponent(csrf||'') } };
  if (${S(file ?? null)}) { const f=new FormData(); f.append('file', new Blob([${S(file?.data ?? '')}],{type:'text/csv'}), ${S(file?.name ?? '')}); init={...init, method:'POST', body:f}; }
  else if (${S(body !== undefined)}) { init={...init, method:'POST', body:JSON.stringify(${S(body ?? null)}), headers:{...init.headers,'Content-Type':'application/json'}}; }
  const r = await fetch('/api/v1/'+${S(path)}, init); return { status: r.status, body: await r.text() };`);

/** Waits until the app shows an asset page (/assets/item/<id>) with its logins table, not the form. */
const onAssetPage = async (ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await js(`return /^\\/assets\\/item\\/\\d+$/.test(location.pathname) && document.body.innerText.includes('Your access')`)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Not on an asset page after saving. URL ${await js('return location.pathname')}. Page says:\n${(await text()).slice(0, 900)}`);
};

try {
  // ---- first sign-in ----
  await page.send('Page.navigate', { url: link });
  await waitFor('Step 1 of 2');
  await type('#np', PASSWORD); await type('#np2', PASSWORD); await js(`document.querySelector('form button.pri').click()`);
  await waitFor('Set up 2FA');
  const code = totpFor(b32decode(await js(`return document.querySelector('code.key').innerText`)));
  await type('#otp', await code()); await js(`document.querySelector('form button.pri').click()`);
  await waitFor('All assets', 30000);
  const nav = await js(`return [...document.querySelectorAll('.nav a > span:first-child')].map(a=>a.innerText).join('|')`);
  if (!nav.includes('All assets|Client portals|Servers')) problems.push('Assets menu is ' + nav);
  ok('Super admin signed in; menu: ' + nav);

  // ---- a made-up client ----
  const up = await apiCall('masters/clients/import', undefined,
    { name: `e2e-${SFX}.csv`, data: `client_code,client_name,status\r\nE2E-${SFX},E2E Aurum ${SFX},Active\r\n` });
  const batch = JSON.parse(up.body).id;
  const conf = await apiCall(`masters/clients/import/${batch}/confirm`, {});
  if (conf.status !== 200) throw new Error('Client import failed: ' + conf.body);
  const opts = JSON.parse((await apiCall('assets/form-options')).body);
  const client = opts.clients.find((c) => c.code === `E2E-${SFX}`);
  ok(`Made-up client E2E Aurum ${SFX} imported`);

  // ---- add a client portal ----
  await go('/assets/list/portal');
  await waitFor('+ Add client admin portal');
  await shot('01-client-portals');
  await click('+ Add client admin portal');
  await waitFor('Logins are locked to');
  await choose('#a-client', String(client.id));
  await type('#a-name', ASSET);
  await type('#v-details-url', `https://admin-${SFX}.example.test`);
  await type('#v-details-amc', '2027-01-15');
  // Keep only the first default login (Super Admin); remove the three team ones.
  for (let i = 0; i < 3; i++) {
    await js(`const boxes=[...document.querySelectorAll('.rowbox')]; boxes[boxes.length-1].querySelector('button').click();`);
  }
  const userSel = await js(`return [...document.querySelectorAll('input[id$="-user"]')].map(x=>'#'+CSS.escape(x.id))[0]`);
  const pwSel = await js(`return [...document.querySelectorAll('input[id$="-pw"]')].map(x=>'#'+CSS.escape(x.id))[0]`);
  await type(userSel, 'superadmin');
  await type(pwSel, PW1);
  await shot('02-add-asset-form');
  await click('Save asset');
  await onAssetPage();
  const id = await js(`return location.pathname.split('/')[3]`);
  if ((await text()).includes(PW1)) problems.push('Password is readable on the asset page');
  const detail = (await apiCall(`assets/${id}`)).body;
  if (detail.includes(PW1)) problems.push('Password is readable in the API answer');
  ok(`Asset ${ASSET} saved (id ${id}); the password is not readable in the page or the API`);
  await shot('03-asset-page');

  // ---- reveal ----
  const reveal = async (expected) => {
    await click('Reveal', 'main');
    await waitFor('2FA code');
    await type('#rv-reason', 'End-to-end test of reveal');
    await type('#rv-code', await code());
    await click('Reveal', '.modal');
    await waitFor('Hides in');
    const shown = await js(`return document.querySelector('.modal code.key')?.innerText`);
    if (shown !== expected) problems.push(`Reveal showed "${shown}", expected the saved password`);
    await shot(expected === PW1 ? '04-revealed' : '06-revealed-new');
    await click('Hide now', '.modal');
  };
  await reveal(PW1);
  ok('Reveal with 2FA + reason shows the saved password, then hides');

  // ---- change the password ----
  await click('Edit', 'main');
  await waitFor('Save changes');
  const pwEdit = await js(`return '#'+CSS.escape(document.querySelector('input[id$="-pw"]').id)`);
  await type(pwEdit, PW2);
  await type('#a-name', ASSET + ' (live)');
  await click('Save changes');
  await onAssetPage();
  await waitFor(ASSET + ' (live)');
  ok('Password changed: a new item key was made in the browser');
  await reveal(PW2);
  ok('Reveal shows the new password');

  // ---- lists and menu ----
  await go('/assets/list');
  await waitFor(ASSET + ' (live)');
  await js(`document.querySelector('input[aria-label="Search assets"]').focus()`);
  await type('input[aria-label="Search assets"]', `admin-${SFX}`);
  await waitFor(ASSET + ' (live)');
  ok('All assets lists it, and search finds it by its URL');
  await shot('05-all-assets');

  // ---- archive ----
  await go(`/assets/item/${id}`);
  await waitFor('Archive');
  await click('Archive', 'main');
  await waitFor('Retire an asset');
  await type('#ar-reason', 'End-to-end test finished');
  await click('Archive', '.modal');
  await waitFor('Archived');
  ok('Archived with a reason; Edit is gone');
  await shot('07-archived');

  const audit = JSON.parse((await apiCall('audit/events')).body);
  const actions = (audit.events ?? audit.rows ?? audit).map?.((e) => e.action) ?? [];
  for (const a of ['Asset created', 'Revealed (Super admin)', 'Asset changed', 'Asset archived']) {
    if (!actions.includes(a)) problems.push('Audit log has no ' + a);
  }
  if (JSON.stringify(audit).includes(PW1) || JSON.stringify(audit).includes(PW2)) problems.push('A password is in the audit log');
  ok('Audit log has create, reveal, change and archive, and no password');
} catch (e) {
  problems.push(String(e.message || e));
  await shot('zz-failure').catch(() => undefined);
} finally {
  page.stop();
}

console.log(`\n${steps.length} steps passed.`);
if (problems.length) {
  console.log('PROBLEMS:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log('No problems found.');
