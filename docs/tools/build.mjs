// Builds an Asset Vault document as HTML and Word (.docx) from one content file.
//   node build.mjs            -> builds every content/*.mjs
//   node build.mjs design     -> builds content/design.mjs only
// Output goes to docs/<meta.file>.html and docs/<meta.file>.docx.
// Diagrams are inline SVG in the HTML; for Word they are rendered to PNG with headless Chrome
// (set CHROME_PATH if Chrome is not in the default Windows location).
import { readdirSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as D from 'docx';

const HERE = dirname(fileURLToPath(import.meta.url));
const DOCS = join(HERE, '..');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

/* ---------- inline markup: **bold** and `code` ---------- */
function tokens(s) {
  return String(s).split(/(\*\*[^*]+\*\*|`[^`]+`)/).filter(Boolean).map(x =>
    x.startsWith('**') ? { t: 'b', v: x.slice(2, -2) } : x.startsWith('`') ? { t: 'code', v: x.slice(1, -1) } : { t: 'text', v: x });
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inl = s => tokens(s).map(k => k.t === 'b' ? `<b>${esc(k.v)}</b>` : k.t === 'code' ? `<code>${esc(k.v)}</code>` : esc(k.v)).join('');

/* ---------- HTML ---------- */
const CSS = `
:root{
  --bg:#f5f8f7; --surface:#ffffff; --fg:#13201e; --fg-2:#4b5c59; --line:#c6d3d0;
  --acc:#0e6a61; --acc-soft:#e0f0ed; --warn:#9a5200; --warn-soft:#fcefd9;
  --bad:#b42318; --bad-soft:#fdecea; --good:#1c7a3d; --zone:#eef3f2;
  --f-display:"Space Grotesk",ui-sans-serif,system-ui,sans-serif;
  --f-body:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
  --f-mono:"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace;
}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){
  --bg:#0e1514; --surface:#16201f; --fg:#e3ecea; --fg-2:#9db0ac; --line:#2f3f3c;
  --acc:#5ec6b8; --acc-soft:#153330; --warn:#f0b25c; --warn-soft:#3a2a12;
  --bad:#f2857a; --bad-soft:#3a1a17; --good:#71d095; --zone:#121b1a; color-scheme:dark}}
:root[data-theme="dark"]{
  --bg:#0e1514; --surface:#16201f; --fg:#e3ecea; --fg-2:#9db0ac; --line:#2f3f3c;
  --acc:#5ec6b8; --acc-soft:#153330; --warn:#f0b25c; --warn-soft:#3a2a12;
  --bad:#f2857a; --bad-soft:#3a1a17; --good:#71d095; --zone:#121b1a; color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--f-body);font-size:15px;line-height:1.6;
  padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));padding-block:32px 64px}
.wrap{max-width:980px;margin:0 auto;display:flex;flex-direction:column;gap:48px}
h1,h2,h3{font-family:var(--f-display);text-wrap:balance;margin:0;line-height:1.2}
h1{font-size:clamp(28px,5vw,40px);font-weight:700;letter-spacing:-0.01em}
h2{font-size:24px;font-weight:600}
h3{font-size:16px;font-weight:600;margin-top:6px}
p{margin:0;max-width:72ch}
a{color:var(--acc)} a:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.eyebrow{font-family:var(--f-mono);font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--acc)}
.lede{color:var(--fg-2);font-size:16px}
.for{font-size:13px;color:var(--fg-2)}
header{display:flex;flex-direction:column;gap:12px}
.toc{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;padding:0;list-style:none}
.toc a{display:inline-block;padding:4px 12px;border:1px solid var(--line);border-radius:999px;text-decoration:none;color:var(--fg);font-size:13px;background:var(--surface)}
.toc a:hover{border-color:var(--acc);color:var(--acc)}
section{display:flex;flex-direction:column;gap:14px;scroll-margin-top:16px}
ul.plain,ol.plain{margin:0;padding-left:22px;display:flex;flex-direction:column;gap:6px;max-width:76ch}
figure{margin:0;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:20px;display:flex;flex-direction:column;gap:12px;min-width:0}
.scroll{overflow-x:auto}
figcaption{font-size:13px;color:var(--fg-2);max-width:80ch}
svg.dg{display:block;width:100%;min-width:760px;height:auto;font-family:var(--f-body)}
.kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.kv div{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:2px;min-width:0}
.kv b.k{font-size:12px;font-family:var(--f-mono);text-transform:uppercase;letter-spacing:.06em;color:var(--fg-2);font-weight:500}
.kv span{font-size:14px}
.tbl{overflow-x:auto;border:1px solid var(--line);border-radius:12px;background:var(--surface)}
table{border-collapse:collapse;width:100%;min-width:640px;font-size:14px}
th,td{text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;font-weight:600;color:var(--fg-2);text-transform:uppercase;letter-spacing:.05em;background:var(--zone)}
tr:last-child td{border-bottom:0}
code{font-family:var(--f-mono);font-size:.88em;background:var(--zone);border-radius:4px;padding:0 4px}
.note{border-radius:10px;padding:12px 14px;font-size:14px;max-width:none}
.note.warn{background:var(--warn-soft)} .note.acc{background:var(--acc-soft)}
.meta td:first-child{width:28%;color:var(--fg-2);font-size:13px}
.meta table{min-width:0}
.bx{fill:var(--surface);stroke:var(--line);stroke-width:1.5}
.bx-acc{fill:var(--acc-soft);stroke:var(--acc);stroke-width:1.5}
.bx-sec{fill:var(--warn-soft);stroke:var(--warn);stroke-width:1.5}
.band-bad{fill:var(--bad-soft);stroke:var(--bad);stroke-width:1}
.band{fill:var(--zone);stroke:var(--line);stroke-width:1}
.zone{fill:none;stroke:var(--fg-2);stroke-width:1.2;stroke-dasharray:6 5}
.zone2{fill:var(--zone);stroke:var(--line);stroke-width:1.2;stroke-dasharray:4 4}
.ar{stroke:var(--fg-2);stroke-width:1.5;fill:none}
.ah{fill:var(--fg-2)}
.t{fill:var(--fg);font-size:13px}
.ts{fill:var(--fg-2);font-size:11.5px}
.tb{font-weight:600}
.twarn{fill:var(--warn)}
.lbl{fill:var(--fg-2);font-size:11px;letter-spacing:.08em;font-family:var(--f-mono)}
.c{text-anchor:middle}
@media print{body{background:#fff;padding:0}.toc{display:none}figure,table,.note,.kv div{break-inside:avoid}}
`;

function blockHTML(b) {
  if (b.p) return `<p>${inl(b.p)}</p>`;
  if (b.h3) return `<h3>${inl(b.h3)}</h3>`;
  if (b.ul) return `<ul class="plain">${b.ul.map(x => `<li>${inl(x)}</li>`).join('')}</ul>`;
  if (b.ol) return `<ol class="plain">${b.ol.map(x => `<li>${inl(x)}</li>`).join('')}</ol>`;
  if (b.note) return `<p class="note ${b.kind || 'acc'}">${inl(b.note)}</p>`;
  if (b.kv) return `<div class="kv">${b.kv.map(([k, v]) => `<div><b class="k">${esc(k)}</b><span>${inl(v)}</span></div>`).join('')}</div>`;
  if (b.table) { const t = b.table; return `<div class="tbl"><table><thead><tr>${t.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map(c => `<td>${inl(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`; }
  if (b.fig) return `<figure id="fig-${b.fig}"><div class="scroll">${b.svg}</div><figcaption><b>Figure ${b.n}.</b> ${inl(b.caption)}</figcaption></figure>`;
  throw new Error('Unknown block: ' + JSON.stringify(Object.keys(b)));
}

function toHTML(doc) {
  const { meta: m, changelog, related, sections } = doc;
  const control = { id: 'control', title: 'Document control' };
  const all = [control, ...sections];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(m.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@400;500&display=swap">
<!-- Generated by docs/tools/build.mjs from docs/tools/content/${esc(m.file.replace('-document', ''))}.mjs. Edit the content file, not this file. -->
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
<header>
  <span class="eyebrow">${esc(m.eyebrow)} · v${esc(m.version)} · ${esc(m.status)} · ${esc(m.date)}</span>
  <h1>${esc(m.title)}</h1>
  <p class="lede">${inl(m.lede)}</p>
  <p class="for">Written for: ${esc(m.audience)}.</p>
  <nav aria-label="Contents"><ul class="toc">${all.map(s => `<li><a href="#${s.id}">${esc(s.title)}</a></li>`).join('')}</ul></nav>
</header>
<section id="control" aria-labelledby="h-control">
  <h2 id="h-control">Document control</h2>
  <div class="tbl meta"><table><tbody>
    <tr><td>Document</td><td>${esc(m.title)}</td></tr>
    <tr><td>Version</td><td>${esc(m.version)} · ${esc(m.status)}</td></tr>
    <tr><td>Date</td><td>${esc(m.date)}</td></tr>
    <tr><td>Owner</td><td>${esc(m.owner)}</td></tr>
    <tr><td>Approved by</td><td>${esc(m.approvedBy)}</td></tr>
  </tbody></table></div>
  <h3>Change log</h3>
  <div class="tbl"><table><thead><tr><th>Version</th><th>Date</th><th>What changed and why</th><th>Approved by</th></tr></thead><tbody>${changelog.map(r => `<tr>${r.map(c => `<td>${inl(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <p class="note acc"><b>How this document changes.</b> A change is proposed first, the project owner confirms it, and then the document is updated with a new version and a change-log row. Small corrections go from 1.0 to 1.1; changes to scope, architecture or security go to 2.0. Every version stays in git history, and each approved version is also kept as a Word file for ISO evidence.</p>
  <h3>Related documents</h3>
  <div class="tbl"><table><thead><tr><th>Document</th><th>Status</th></tr></thead><tbody>${related.map(r => `<tr><td>${inl(r[0])}</td><td>${inl(r[1])}</td></tr>`).join('')}</tbody></table></div>
</section>
${sections.map(s => `<section id="${s.id}" aria-labelledby="h-${s.id}">
  <h2 id="h-${s.id}">${esc(s.title)}</h2>
  ${s.blocks.map(blockHTML).join('\n  ')}
</section>`).join('\n')}
</div>
</body>
</html>
`;
}

/* ---------- diagrams -> PNG via headless Chrome (DevTools protocol) ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function renderFigures(htmlPath, ids) {
  if (!ids.length) return {};
  // Temporary Chrome profile inside docs/tools/.tmp (D: drive, git-ignored), removed after the build.
  mkdirSync(join(HERE, '.tmp'), { recursive: true });
  const prof = mkdtempSync(join(HERE, '.tmp', 'chrome-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, '--window-size=1100,900', `--user-data-dir=${prof}`, '--no-first-run', 'about:blank']);
  let ws;
  try {
    for (let i = 0; i < 60 && !ws; i++) {
      try { const j = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const pg = j.find(x => x.type === 'page'); if (pg) ws = new WebSocket(pg.webSocketDebuggerUrl); } catch { }
      if (!ws) await sleep(250);
    }
    if (!ws) throw new Error('Chrome did not start. Set CHROME_PATH.');
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pend = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.result.value;
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 2, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await send('Page.navigate', { url: pathToFileURL(htmlPath).href });
    await sleep(800);
    await ev(`(async()=>{document.documentElement.dataset.theme='light';await document.fonts.ready;return 1})()`);
    const out = {};
    for (const f of ids) {
      const r = await ev(`(()=>{const s=document.querySelector('#fig-${f} svg');s.scrollIntoView();const b=s.getBoundingClientRect();return {x:b.left+scrollX,y:b.top+scrollY,w:b.width,h:b.height}})()`);
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: r.x - 8, y: r.y - 8, width: r.w + 16, height: r.h + 16, scale: 1 } });
      out[f] = Buffer.from(shot.result.data, 'base64');
    }
    return out;
  } finally {
    try { ws && ws.close(); } catch { }
    proc.kill();
    await sleep(300);
    try { rmSync(prof, { recursive: true, force: true }); } catch { }
  }
}
const pngSize = b => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

/* ---------- Word ---------- */
const ACC = '0E6A61', FG2 = '4B5C59', LINE = 'C6D3D0', ZONE = 'EEF3F2';
const FONT = 'Arial', MONO = 'Consolas';
const PAGE_W = 11906, MARGIN = 1440, CW = PAGE_W - 2 * MARGIN; // A4, 1 inch margins

function runs(s, extra = {}) {
  return tokens(s).map(k => new D.TextRun({ text: k.v, bold: k.t === 'b' || extra.bold, font: k.t === 'code' ? MONO : FONT, size: k.t === 'code' ? (extra.size || 21) - 2 : extra.size, color: extra.color, italics: extra.italics }));
}
const para = (s, o = {}) => new D.Paragraph({ children: runs(s, o.run), spacing: { after: 120, ...(o.spacing || {}) }, ...o.p });
const border = { style: D.BorderStyle.SINGLE, size: 4, color: LINE };
const borders = { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border };

function cell(text, w, head, shade) {
  return new D.TableCell({
    width: { size: w, type: D.WidthType.DXA },
    shading: head ? { fill: ZONE, type: D.ShadingType.CLEAR, color: 'auto' } : shade ? { fill: shade, type: D.ShadingType.CLEAR, color: 'auto' } : undefined,
    margins: { top: 70, bottom: 70, left: 110, right: 110 },
    children: [new D.Paragraph({ children: runs(text, head ? { bold: true, size: 18, color: FG2 } : { size: 19 }), spacing: { after: 0 } })],
  });
}
function table(cols, rows, pct, opts = {}) {
  const sum = pct.reduce((a, b) => a + b, 0);
  const widths = pct.map(p => Math.floor(CW * p / sum)); widths[widths.length - 1] += CW - widths.reduce((a, b) => a + b, 0);
  const tr = [];
  if (cols) tr.push(new D.TableRow({ tableHeader: true, cantSplit: true, children: cols.map((c, i) => cell(c, widths[i], true)) }));
  rows.forEach(r => tr.push(new D.TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, widths[i], false, opts.firstColShade && i === 0 ? ZONE : null)) })));
  return new D.Table({ width: { size: CW, type: D.WidthType.DXA }, columnWidths: widths, borders, rows: tr });
}
const gap = () => new D.Paragraph({ children: [], spacing: { after: 80 } });

function blockDOCX(b, ctx) {
  if (b.p) return [para(b.p)];
  if (b.h3) return [new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: runs(b.h3) })];
  if (b.ul) return b.ul.map(x => new D.Paragraph({ children: runs(x), numbering: { reference: 'bul', level: 0 }, spacing: { after: 80 } }));
  if (b.ol) { const inst = ++ctx.ol; return b.ol.map(x => new D.Paragraph({ children: runs(x), numbering: { reference: 'num', level: 0, instance: inst }, spacing: { after: 80 } })); }
  if (b.note) return [new D.Paragraph({
    children: runs(b.note, { size: 20 }), spacing: { before: 60, after: 160 },
    shading: { fill: b.kind === 'warn' ? 'FCEFD9' : 'E0F0ED', type: D.ShadingType.CLEAR, color: 'auto' },
    border: { left: { style: D.BorderStyle.SINGLE, size: 18, color: b.kind === 'warn' ? '9A5200' : ACC, space: 6 } },
    indent: { left: 120, right: 120 },
  })];
  if (b.kv) return [table(null, b.kv.map(([k, v]) => [`**${k}**`, v]), [24, 76], { firstColShade: true }), gap()];
  if (b.table) return [table(b.table.cols, b.table.rows, b.table.widths), gap()];
  if (b.fig) {
    // Diagrams get their own landscape page so their labels stay readable on paper (see toDOCX).
    const png = ctx.figs[b.fig]; if (!png) throw new Error('Missing figure ' + b.fig);
    const { w, h } = pngSize(png); const dw = Math.min(930, w / 2); const dh = Math.round(h * dw / w);
    return [para(`Figure ${b.n} is on the next page.`, { run: { italics: true, size: 18, color: FG2 } }), { landscape: [
      new D.Paragraph({ alignment: D.AlignmentType.CENTER, keepNext: true, spacing: { before: 240, after: 120 }, children: [new D.ImageRun({ type: 'png', data: png, transformation: { width: dw, height: dh }, altText: { title: `Figure ${b.n}`, description: b.caption.replace(/\*\*|`/g, ''), name: b.fig } })] }),
      para(`**Figure ${b.n}.** ${b.caption}`, { run: { size: 19, color: FG2 }, p: { alignment: D.AlignmentType.CENTER } })] }];
  }
  throw new Error('Unknown block');
}

async function toDOCX(doc, figs) {
  const { meta: m, changelog, related, sections } = doc;
  const ctx = { ol: 0, figs };
  const H1 = t => new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, children: [new D.TextRun({ text: t })] });
  const body = [
    new D.Paragraph({ children: [new D.TextRun({ text: `${m.eyebrow.toUpperCase()}`, font: MONO, size: 18, color: ACC })], spacing: { after: 120 } }),
    new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: [new D.TextRun({ text: m.title })] }),
    new D.Paragraph({ children: [new D.TextRun({ text: m.subtitle, size: 26, color: FG2, font: FONT })], spacing: { after: 200 } }),
    para(m.lede),
    para(`Written for: ${m.audience}.`, { run: { italics: true, color: FG2, size: 19 } }),
    new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, children: [new D.TextRun({ text: 'Document control' })] }),
    table(null, [['Document', m.title], ['Version', `${m.version} · ${m.status}`], ['Date', m.date], ['Owner', m.owner], ['Approved by', m.approvedBy]], [28, 72], { firstColShade: true }), gap(),
    new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: [new D.TextRun({ text: 'Change log' })] }),
    table(['Version', 'Date', 'What changed and why', 'Approved by'], changelog, [12, 18, 50, 20]), gap(),
    ...blockDOCX({ note: '**How this document changes.** A change is proposed first, the project owner confirms it, and then the document is updated with a new version and a change-log row. Small corrections go from 1.0 to 1.1; changes to scope, architecture or security go to 2.0. Every version stays in git history, and each approved version is also kept as a Word file for ISO evidence.', kind: 'acc' }, ctx),
    new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: [new D.TextRun({ text: 'Related documents' })] }),
    table(['Document', 'Status'], related, [22, 78]), gap(),
    new D.Paragraph({ children: [new D.PageBreak()] }),
    new D.Paragraph({ children: [new D.TextRun({ text: 'Contents', bold: true, size: 32, font: FONT, color: ACC })], spacing: { after: 160 } }),
    new D.TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-1' }),
    new D.Paragraph({ children: [new D.TextRun({ text: 'If the contents list is empty, right-click it in Word and choose Update Field.', italics: true, size: 17, color: FG2, font: FONT })] }),
  ];
  const parts = [{ landscape: false, children: body }];
  const add = x => { if (x.landscape) { parts.push({ landscape: true, children: x.landscape }, { landscape: false, children: [] }); } else parts[parts.length - 1].children.push(x); };
  sections.forEach((s, i) => {
    add(new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, pageBreakBefore: i === 0, children: [new D.TextRun({ text: s.title })] }));
    s.blocks.forEach(b => blockDOCX(b, ctx).forEach(add));
  });

  const hd = { run: { font: FONT, color: ACC, bold: true }, paragraph: { keepNext: true, keepLines: true } };
  const docx = new D.Document({
    creator: 'Asset Vault project', title: m.title, description: `${m.title} v${m.version}`,
    features: { updateFields: true },
    styles: {
      default: { document: { run: { font: FONT, size: 21 }, paragraph: { spacing: { line: 288 } } } },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { font: FONT, size: 52, bold: true, color: '13201E' }, paragraph: { spacing: { before: 0, after: 80 }, keepNext: true } },
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { ...hd.run, size: 32 }, paragraph: { ...hd.paragraph, spacing: { before: 360, after: 140 }, outlineLevel: 0 } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { ...hd.run, size: 24, color: '13201E' }, paragraph: { ...hd.paragraph, spacing: { before: 220, after: 100 }, outlineLevel: 1 } },
      ],
    },
    numbering: { config: [
      { reference: 'bul', levels: [{ level: 0, format: D.LevelFormat.BULLET, text: '\u2022', alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] },
      { reference: 'num', levels: [{ level: 0, format: D.LevelFormat.DECIMAL, text: '%1.', alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 320 } } } }] },
    ]},
    sections: parts.filter(x => x.children.length).map(part => ({
      properties: { page: { size: { width: PAGE_W, height: 16838, orientation: part.landscape ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN, header: 600, footer: 600 } } },
      headers: { default: new D.Header({ children: [new D.Paragraph({ alignment: D.AlignmentType.RIGHT, children: [new D.TextRun({ text: `Asset Vault · ${m.short} · v${m.version} (${m.status})`, size: 16, color: FG2, font: FONT })] })] }) },
      footers: { default: new D.Footer({ children: [new D.Paragraph({ children: [
        new D.TextRun({ text: 'Internal · Logimax', size: 16, color: FG2, font: FONT }),
        new D.TextRun({ children: [new D.PositionalTab({ alignment: D.PositionalTabAlignment.RIGHT, relativeTo: D.PositionalTabRelativeTo.MARGIN, leader: D.PositionalTabLeader.NONE }), 'Page ', D.PageNumber.CURRENT, ' of ', D.PageNumber.TOTAL_PAGES], size: 16, color: FG2, font: FONT }),
      ] })] }) },
      children: part.children,
    })),
  });
  return withoutFolderEntries(await D.Packer.toBuffer(docx));
}

// Word has refused files whose ZIP holds folder entries when opened through cloud co-editing, so drop them.
async function withoutFolderEntries(buf) {
  const { default: JSZip } = await import('jszip');
  const src = await JSZip.loadAsync(buf), out = new JSZip();
  const order = Object.entries(src.files).sort(([a], [b]) => (b === '[Content_Types].xml') - (a === '[Content_Types].xml'));
  for (const [name, f] of order) if (!f.dir) out.file(name, await f.async('uint8array'), { createFolders: false });
  return out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

/* ---------- main ---------- */
const only = process.argv[2];
const files = readdirSync(join(HERE, 'content')).filter(f => f.endsWith('.mjs') && (!only || f === only + '.mjs'));
if (!files.length) { console.error('No content file found' + (only ? ' for ' + only : '')); process.exit(1); }
for (const f of files) {
  const doc = await import(pathToFileURL(join(HERE, 'content', f)).href);
  const base = join(DOCS, doc.meta.file);
  let fn = 0; doc.sections.forEach(s => s.blocks.forEach(b => { if (b.fig) b.n = ++fn; }));
  writeFileSync(base + '.html', toHTML(doc));
  const figIds = doc.sections.flatMap(s => s.blocks.filter(b => b.fig).map(b => b.fig));
  const figs = await renderFigures(base + '.html', figIds);
  writeFileSync(base + '.docx', await toDOCX(doc, figs));
  console.log(`Built ${doc.meta.file}.html and ${doc.meta.file}.docx (v${doc.meta.version}, ${figIds.length} diagrams)`);
}
