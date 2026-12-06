// Scratch debugger inside VS Code: a replica of the Scratch Addons "debugger" addon UI
// (Logs / Threads / Performance / Timing), fed by the srth-sync addon while the debugger addon is active in the browser.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const MAX_LOGS = 5000;
let panel = null, ctx = null, getServer = null;
const hist = { logs: [], timers: [], threads: [], perf: [], ping: [], state: { active: false, paused: false } };
let unread = false, pingTimer = null, statusItem = null;

function init(context, serverGetter, status) {
  ctx = context; getServer = serverGetter; statusItem = status;
}
const notify = (o) => { const s = getServer(); if (s) try { s.notify({ kind: 'dbg', ...o }); } catch (e) { /* no browser */ } };
const post = (m) => { if (panel) panel.webview.postMessage(m); };

/** llamado por el servidor al recibir {type:'dbg'} del navegador */
function onBrowserMessage(m) {
  if (m.kind === 'pong') { const ms = Date.now() - m.t; const r = { kind: 'ping', ms, ts: Date.now() }; hist.ping.push(r); if (hist.ping.length > 200) hist.ping.shift(); post(r); return; }
  if (m.kind === 'log' || m.kind === 'greenflag') {
    const r = m.kind === 'greenflag' ? { kind: 'log', level: 'internal', text: 'Green flag clicked.', ts: m.ts } : m;
    hist.logs.push(r); if (hist.logs.length > MAX_LOGS) hist.logs.shift();
    if (!panel || !panel.visible) { if (r.level !== 'internal' && r.level !== 'internal-warn') { unread = true; refreshStatus(); } }
  } else if (m.kind === 'timer') { hist.timers.push(m); if (hist.timers.length > 20000) hist.timers.shift(); }
  else if (m.kind === 'perf') { hist.perf.push(m); if (hist.perf.length > 200) hist.perf.shift(); }
  else if (m.kind === 'threads') hist.threads = m.threads;
  else if (m.kind === 'state') { Object.assign(hist.state, { active: m.active }); if (m.paused !== undefined) hist.state.paused = m.paused; }
  else if (m.kind === 'paused') hist.state.paused = m.paused;
  post(m);
}
function refreshStatus() { if (statusItem) statusItem.text = '$(bug)' + (unread ? ' •' : '') + ' Debugger'; }
function onBrowserConnected() { if (panel) notify({ cmd: 'subscribe', on: true }); }

/** The debugger lives in the activity bar (left sidebar): "SRTH Sync" container > "Debugger" view. */
function open() { return vscode.commands.executeCommand('srthDebugger.focus'); }

const provider = {
  resolveWebviewView(view) {
    panel = view;
    const media = vscode.Uri.file(path.join(ctx.extensionPath, 'media'));
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    view.webview.html = html(view.webview, media);
    unread = false; refreshStatus();
    notify({ cmd: 'subscribe', on: true });
    clearInterval(pingTimer);
    pingTimer = setInterval(() => notify({ cmd: 'ping', t: Date.now() }), 1000);
    view.onDidChangeVisibility(() => { if (panel && panel.visible) { unread = false; refreshStatus(); } });
    view.onDidDispose(() => { if (panel === view) panel = null; clearInterval(pingTimer); notify({ cmd: 'subscribe', on: false }); });
    view.webview.onDidReceiveMessage(onWebviewMessage);
  },
};
function register(context) {
  context.subscriptions.push(vscode.window.registerWebviewViewProvider('srthDebugger', provider, { webviewOptions: { retainContextWhenHidden: true } }));
}

async function onWebviewMessage(m) {
  if (m.cmd === 'ready') { post({ kind: 'replay', ...hist, strings: null }); return; }
  if (m.cmd === 'unpause' || m.cmd === 'step') { notify({ cmd: m.cmd }); return; }
  if (m.cmd === 'clear') { hist.logs = []; hist.timers = []; return; }
  if (m.cmd === 'goto') return gotoSprite(m.sprite);
  if (m.cmd === 'export') {
    let content = m.content, name = m.name;
    if (m.format) {
      let fmt = m.format;
      if (m.custom) { fmt = await vscode.window.showInputBox({ prompt: 'Enter export format:', value: m.format, ignoreFocusOut: true }); if (!fmt) return; }
      content = m.rows.map(r => (fmt.replace(/\{(sprite|type|content)\}/g, (_, k) => ({ sprite: r.sprite || '(unknown sprite)', type: r.type, content: r.text })[k]) + '\n').repeat(r.count || 1)).join('');
    }
    const root = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
    const uri = await vscode.window.showSaveDialog({ defaultUri: root ? vscode.Uri.joinPath(root.uri, name) : undefined, saveLabel: 'Export' });
    if (uri) { fs.writeFileSync(uri.fsPath, content); vscode.window.showInformationMessage('Exportado: ' + uri.fsPath); }
  }
}
function gotoSprite(sprite) {
  const root = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  if (!root) return;
  const name = String(sprite || '').replace(/^Clone of /, '');
  const dirs = [root.uri.fsPath, ...fs.readdirSync(root.uri.fsPath, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(root.uri.fsPath, e.name))];
  for (const d of dirs) {
    try { const j = JSON.parse(fs.readFileSync(path.join(d, 'data.json'), 'utf8')); const f = path.join(d, d === root.uri.fsPath ? 'stage.srth' : 'code.srth');
      if ((j.name || path.basename(d)) === name && fs.existsSync(f)) { vscode.window.showTextDocument(vscode.Uri.file(f)); return; } } catch (e) { /* siguiente */ }
  }
}

const CSS = `
:root{--bg:#fff;--fg:#575e75;--border:rgba(0,0,0,.15);--teal:#29beb8;--teal-d:#3aa8a4;--purple:#855cd6}
*{box-sizing:border-box;-webkit-user-select:none;user-select:none;-webkit-user-drag:none;cursor:default}
::selection{background:transparent}
html,body{margin:0!important;padding:0!important;height:100%;background:var(--vscode-sideBar-background,transparent);color:var(--fg);font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;overflow:hidden}
.card{display:flex;flex-direction:column;height:calc(100% - 12px);margin:6px;background:var(--bg);color:var(--fg);border-radius:14px;overflow:hidden;border:1px solid rgba(0,0,0,.25)}
.sa-debugger-tabs li,button,a,.sort{cursor:pointer}
.hdr{background:var(--teal);border-bottom:1px solid var(--teal-d);display:flex;justify-content:space-between;align-items:center}
.sa-debugger-tabs{margin:0;display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:8px 15px;font-size:.75rem;list-style:none}
.sa-debugger-tabs li{margin:0;display:flex;align-items:center;padding:.5em 1em;background:rgba(0,0,0,.1);border:1px solid rgba(0,0,0,.15);border-radius:1rem;color:#fff;cursor:pointer;font-weight:bold}
.sa-debugger-tabs li:hover{background:rgba(0,0,0,.15)}
.sa-debugger-tabs li.sel{background:#fff;border-color:rgba(0,0,0,.25);color:var(--purple)}
.sa-debugger-tabs li img{margin-right:.25rem;width:1rem;height:1rem;filter:brightness(0) invert(1)}.sa-debugger-tabs li.sel img{filter:none}
.conn{color:#fff;font-size:11px;padding-right:15px}
.content{flex:1;min-height:0;overflow:auto}
.ftr{border-top:1px solid var(--border);display:flex;justify-content:center;padding:8px 15px}
.fb{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.btn{background:var(--teal);font-weight:bold;border-radius:4px;display:flex;align-items:center;padding:.3rem .6rem;color:#fff;cursor:pointer;gap:4px;font-size:12px;user-select:none}
.btn:hover{background:var(--teal-d)}.btn img{width:16px;height:16px}
.unpause{animation:pulse 1.5s ease-in-out infinite alternate}
@keyframes pulse{0%{box-shadow:0 0 0 4px rgb(41 190 184/0)}100%{box-shadow:0 0 0 4px rgb(41 190 184/35%)}}
.upc{border-right:1px solid var(--border);padding-right:10px;display:flex}
.logo{position:relative;overflow-y:auto;font-size:12px;line-height:1.2;height:100%}
.empty{display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:20px;font-style:italic}
.row{height:20px;display:flex;align-items:center;border-bottom:1px solid var(--border);padding-left:4px;font-family:monospace;width:100%}
.row[data-type=warn]{border-color:hsl(38,100%,80%);color:hsl(38,100%,18%);background:hsl(38,100%,95%)}
.row[data-type=error]{border-color:hsl(20,100%,85%);color:hsl(20,100%,45%);background:hsl(20,100%,95%)}
.rep{background:var(--teal);color:#fff;border-radius:100px;padding:1px 6px;margin-right:4px}
.icon{width:16px;height:16px;margin-right:4px;background-size:contain}
.row[data-type=warn] .icon{background-image:url(%ICON_warning%)}.row[data-type=error] .icon{background-image:url(%ICON_error%)}
.thr .icon{background-image:url(%ICON_subthread%)}
.link{color:inherit;cursor:pointer;opacity:.5;text-decoration:underline;text-align:right;max-width:100%;padding-left:4px;margin:0 4px 0 auto}.link:hover{color:var(--purple);opacity:1}
.txt{overflow:hidden;text-overflow:ellipsis;white-space:pre}.txt.e,.internal .txt{font-style:italic}
.ind{width:calc(16px*var(--level));margin-right:4px}.tt .ind{margin:0}
.tn{font-weight:bold;margin-right:8px}.run{background:rgba(255,187,0,.233);font-weight:bold}
.bp{padding:1px 6px;margin-right:4px;color:#fff;border-radius:3px;white-space:nowrap}
.perf{padding:15px}.perf h2{font-size:1.2em;margin:.6em 0 .3em}.perf .cw{position:relative;height:160px}
.tim{display:flex;flex-direction:column;height:100%}
.trow{display:flex;align-items:center;border-bottom:1px solid var(--border);padding:2px 4px;font-family:monospace;justify-content:space-around;font-size:12px}
.trow>span{width:95px;text-align:center}.trow>:first-child{width:100px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.thead{font-weight:bold}.thead span{cursor:pointer;user-select:none}.thead span.act{color:var(--purple)}
.cb{margin-right:4px}
`;
const COLORS = { motion: '#4c97ff', looks: '#9966ff', sounds: '#cf63cf', events: '#ffbf00', control: '#ffab19', sensing: '#5cb1d6', operators: '#59c059', data: '#ff8c1a', list: '#ff661a', more: '#ff6680', pen: '#0fbd8c', extension: '#0fbd8c' };

function html(webview, media) {
  const u = (f) => webview.asWebviewUri(vscode.Uri.joinPath(media, f)).toString();
  const css = CSS.replace(/%ICON_(\w+)%/g, (_, n) => u(`icons/${n}.svg`));
  const nonce = Math.random().toString(36).slice(2);
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src 'unsafe-inline'; script-src ${webview.cspSource} 'nonce-${nonce}';">
<style>${css}</style></head><body><div class="card">
<div class="hdr"><ul class="sa-debugger-tabs" id="tabs"></ul><span class="conn" id="conn"></span></div>
<div class="content" id="content"></div>
<div class="ftr"><div class="fb" id="fb"></div></div></div>
<script src="${u('chart.min.js')}"></script>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
// the UI behaves like a drawn interface: nothing can be selected or dragged
for (const ev of ['selectstart', 'dragstart']) document.addEventListener(ev, e => e.preventDefault());
const ICON = n => ${JSON.stringify(u('icons/'))} + n + '.svg';
const COLORS = ${JSON.stringify(COLORS)};
const S = { tab: 'logs', logs: [], threads: [], timers: {}, order: [], fps: [], clones: [], ping: [], maxFps: 60, paused: false, active: false, sort: null, desc: true, ratio: false, profiling: true };
const $ = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
const TABS = [['logs', 'Logs', 'logs'], ['threads', 'Threads', 'threads'], ['perf', 'Performance', 'performance'], ['timing', 'Timing', 'timing']];
const tabs = document.getElementById('tabs'), content = document.getElementById('content'), fb = document.getElementById('fb'), conn = document.getElementById('conn');
let charts = null, dirty = true;

function addLog(m) {
  const last = S.logs[S.logs.length - 1];
  const internal = m.level === 'internal' || m.level === 'internal-warn';
  const type = m.level === 'internal' ? 'log' : m.level === 'internal-warn' ? 'warn' : m.level;
  const row = { text: m.text, type, internal, sprite: m.sprite, blockId: m.blockId, count: 1 };
  if (last && last.text === row.text && last.type === row.type && last.internal === row.internal && last.sprite === row.sprite && last.blockId === row.blockId) last.count++;
  else { S.logs.push(row); if (S.logs.length > 5000) S.logs.shift(); }
}
function timer(m) {
  const k = m.label === '' ? '__empty_timer__' : m.label;
  if (m.op === 'start') {
    const t = S.timers[k];
    if (t) { t.start = m.t; t.count++; t.active = true; } else { S.timers[k] = { start: m.t, total: 0, count: 1, active: true, label: m.label, sprite: m.sprite, idx: S.order.length }; S.order.push(k); }
  } else { const t = S.timers[k]; if (t && t.active) { t.total += m.t - t.start; t.active = false; } }
}
function on(m) {
  switch (m.kind) {
    case 'replay': S.logs = []; S.timers = {}; S.order = []; m.logs.forEach(addLog); m.timers.forEach(timer); S.threads = m.threads; m.perf.forEach(perf); m.ping.forEach(p => S.ping.push(p.ms)); S.paused = m.state.paused; S.active = m.state.active; break;
    case 'log': addLog(m); break; case 'greenflag': addLog({ level: 'internal', text: 'Green flag clicked.' }); break;
    case 'timer': timer(m); break; case 'threads': S.threads = m.threads; break; case 'perf': perf(m); break;
    case 'ping': S.ping.push(m.ms); if (S.ping.length > 20) S.ping.shift(); break;
    case 'state': S.active = m.active; if (m.paused !== undefined) S.paused = m.paused; break; case 'paused': S.paused = m.paused; break;
  }
  dirty = true;
}
function perf(m) { S.fps.push(m.fps); S.clones.push(m.clones); S.maxFps = m.maxFps; if (S.fps.length > 20) { S.fps.shift(); S.clones.shift(); } }
window.addEventListener('message', e => on(e.data));

function renderTabs() {
  tabs.textContent = '';
  for (const [id, label, icon] of TABS) {
    const li = $('li', id === S.tab ? 'sel' : ''); const im = $('img'); im.src = ICON(icon); li.append(im, $('span', '', label));
    li.onclick = () => { S.tab = id; charts = null; dirty = true; }; tabs.append(li);
  }
}
function btn(text, icon, fn, cls) { const b = $('div', 'btn ' + (cls || '')); if (icon) { const i = $('img'); i.src = ICON(icon); b.append(i); } b.append($('span', '', text)); b.onclick = fn; return b; }
function footer() {
  fb.textContent = '';
  if (S.paused) { const c = $('div', 'upc'); c.append(btn('Resume', 'play', () => vscode.postMessage({ cmd: 'unpause' }), 'unpause')); fb.append(c); }
  if (S.tab === 'logs') {
    fb.append(btn('Export', 'download-white', e => vscode.postMessage({ cmd: 'export', name: 'logs.txt', custom: e.shiftKey, format: '{sprite}: {content} ({type})', rows: S.logs })));
    fb.append(btn('Clear', 'delete', () => { S.logs = []; vscode.postMessage({ cmd: 'clear' }); dirty = true; }));
  } else if (S.tab === 'threads') { if (S.paused) fb.append(btn('Step', 'step', () => vscode.postMessage({ cmd: 'step' }))); }
  else if (S.tab === 'perf') fb.append(btn('Export', 'download-white', () => {
    const n = Math.max(S.fps.length, S.ping.length), rows = ['fps,clones,ping_ms'];
    for (let i = 0; i < n; i++) rows.push([S.fps[i] ?? '', S.clones[i] ?? '', S.ping[i] ?? ''].join(','));
    vscode.postMessage({ cmd: 'export', name: 'performance.csv', content: rows.join('\\n') });
  }));
  else if (S.tab === 'timing') {
    fb.append(btn('Export', 'download-white', () => vscode.postMessage({ cmd: 'export', name: 'timing.csv', content: timingCsv() })));
    fb.append(btn('Clear', 'delete', () => { S.timers = {}; S.order = []; vscode.postMessage({ cmd: 'clear' }); dirty = true; }));
  }
}
const link = (sprite) => { const a = $('a', 'link', sprite); a.onmousedown = () => vscode.postMessage({ cmd: 'goto', sprite }); return a; };
function viewLogs() {
  if (!S.logs.length) return $('div', 'empty', 'There are no logs to display.');
  const o = $('div', 'logo'), atEnd = true;
  for (const r of S.logs) {
    const row = $('div', 'row' + (r.internal ? ' internal' : '')); row.dataset.type = r.type;
    row.append($('div', 'icon'));
    if (r.count > 1) row.append($('div', 'rep', r.count));
    const t = $('div', 'txt' + (r.text.length ? '' : ' e'), r.text.length ? r.text : '(empty string)'); t.title = r.text; row.append(t);
    if (r.sprite) row.append(link(r.sprite));
    o.append(row);
  }
  setTimeout(() => { o.scrollTop = o.scrollHeight; });
  return o;
}
function preview(b) { const e = $('span', 'bp', b.text); e.style.background = COLORS[b.category] || COLORS.more; if (b.shape === 'round') e.style.borderRadius = '100px'; return e; }
function viewThreads() {
  if (!S.threads.length) return $('div', 'empty', 'No threads running.');
  const o = $('div', 'logo thr');
  for (const t of S.threads) {
    const h = $('div', 'row tt' + (t.running ? ' run' : '')); const i = $('div', 'ind'); i.style.setProperty('--level', 0); h.append(i, $('div', 'tn', t.name), $('div', '', 'Thread ' + t.id)); o.append(h);
    for (const b of t.stack) { const r = $('div', 'row' + (t.running ? ' run' : '')); const ii = $('div', 'ind'); ii.style.setProperty('--level', 1); r.append(ii, preview(b), link(t.name)); o.append(r); }
  }
  return o;
}
function viewPerf() {
  const o = $('div', 'perf');
  for (const [id, title] of [['fps', 'FPS'], ['clones', 'Clones'], ['ping', 'Ping (browser ↔ VS Code, ms)']]) { o.append($('h2', '', title)); const w = $('div', 'cw'), c = $('canvas'); c.id = 'c_' + id; w.append(c); o.append(w); }
  charts = null;
  return o;
}
function mkChart(id, data, max, label) {
  const el = document.getElementById('c_' + id); if (!el) return null;
  const labels = Array.from(Array(20).keys()).reverse();
  return new Chart(el.getContext('2d'), { type: 'line', data: { labels, datasets: [{ data: [], borderWidth: 2, fill: false, backgroundColor: '#29beb8', borderColor: 'hsla(178,65%,45%,1)' }] },
    options: { animation: false, maintainAspectRatio: false, scales: { x: { ticks: { color: '#575e75' }, grid: { color: 'rgba(0,0,0,.1)' } }, y: { min: 0, max, ticks: { color: '#575e75' }, grid: { color: 'rgba(0,0,0,.1)' } } }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => label + ': ' + c.parsed.y } } } } });
}
function updateCharts() {
  if (S.tab !== 'perf') return;
  if (!charts) charts = { fps: mkChart('fps', 0, S.maxFps, 'FPS'), clones: mkChart('clones', 0, 300, 'Clones'), ping: mkChart('ping', 0, undefined, 'Ping ms') };
  const fill = a => { const d = a.slice(-20); while (d.length < 20) d.unshift(-1); return d; };
  for (const [k, a] of [['fps', S.fps], ['clones', S.clones], ['ping', S.ping]]) { const c = charts[k]; if (!c) continue; c.data.datasets[0].data = fill(a); if (k === 'fps') c.options.scales.y.max = S.maxFps; c.update(); }
}
function rowsTiming() {
  const total = Object.values(S.timers).reduce((a, t) => a + t.total + (t.active ? 0 : 0), 0) || 1, max = Math.max(...Object.values(S.timers).map(t => t.total), 1e-9);
  const rows = S.order.map(k => { const t = S.timers[k]; return { label: t.label === '' ? '' : t.label, sprite: t.sprite, total: t.total, avg: t.total / t.count, pct: S.ratio ? t.total / max : t.total / total * 100, count: t.count }; });
  if (S.sort) rows.sort((a, b) => (S.desc ? -1 : 1) * (typeof a[S.sort] === 'string' ? a[S.sort].localeCompare(b[S.sort]) : a[S.sort] - b[S.sort]));
  return rows;
}
const fmt = n => n.toFixed(2);
function timingCsv() { return ['Label,Total Time,Average Time,' + (S.ratio ? 'Ratio Time' : 'Percent Time') + ',Call Count', ...rowsTiming().map(r => [JSON.stringify(r.label), fmt(r.total), fmt(r.avg), fmt(r.pct), r.count].join(','))].join('\\n'); }
function viewTiming() {
  const o = $('div', 'tim');
  if (!S.order.length) { o.append($('div', 'empty', 'No timers started.')); return o; }
  const h = $('div', 'trow thead');
  for (const [k, l] of [['label', 'Label'], ['total', 'Total Time'], ['avg', 'Average Time'], ['pct', S.ratio ? 'Ratio Time' : 'Percent Time'], ['count', 'Call Count']]) {
    const s = $('span', S.sort === k ? 'act' : '', l + (S.sort === k ? (S.desc ? ' ▼' : ' ▲') : ''));
    s.onclick = () => { if (S.sort === k) S.desc = !S.desc; else { S.sort = k; S.desc = true; } dirty = true; };
    if (k === 'pct') s.ondblclick = () => { S.ratio = !S.ratio; dirty = true; };
    h.append(s);
  }
  o.append(h);
  const l = $('div', 'logo');
  for (const r of rowsTiming()) { const row = $('div', 'trow'); row.append($('span', '', r.label || '(empty)'), $('span', '', fmt(r.total) + ' ms'), $('span', '', fmt(r.avg) + ' ms'), $('span', '', S.ratio ? fmt(r.pct) : fmt(r.pct) + '%'), $('span', '', r.count)); l.append(row); }
  o.append(l);
  return o;
}
function render() {
  renderTabs(); footer();
  conn.textContent = S.active ? 'debugger: active' : 'debugger addon not detected';
  if (S.tab === 'perf' && charts) { updateCharts(); return; }
  content.textContent = '';
  content.append({ logs: viewLogs, threads: viewThreads, perf: viewPerf, timing: viewTiming }[S.tab]());
  if (S.tab === 'perf') updateCharts();
}
setInterval(() => { if (dirty) { dirty = false; render(); } else if (S.tab === 'perf') updateCharts(); }, 250);
vscode.postMessage({ cmd: 'ready' }); render();
</script></body></html>`;
}

module.exports = { init, register, open, onBrowserMessage, onBrowserConnected, refreshStatus };
