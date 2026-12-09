'use strict';
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');
const core = require('./core');
const { LinkServer } = require('./server/link');
const { buildApplyPayload } = require('./core/livepayload');
const updater = require('./core/updater');
const B = core.blocks;

let server = null, root = null, status, diag, out, dbgStatus;
const dbg = require('./debugger-panel');
const collab = require('./collab');
const colors = require('./colors');
const pylib = require('./pylib');
const { notify } = require('./notify');
let ctxRef = null, upd = { commits: [], etag: null, at: 0, error: null }, updTimer = null;
let assetsDirty = false, lastPush = 0, browserDirty = false, pushTimer = null, hello = null;

const cfg = () => vscode.workspace.getConfiguration('srth');
const log = m => out.appendLine(`[${new Date().toLocaleTimeString()}] ${m}`);

function findRoot() {
  const folders = vscode.workspace.workspaceFolders || [];
  for (const f of folders) {
    const d = f.uri.fsPath;
    if (fs.existsSync(path.join(d, 'stage.srth'))) return d;
    try { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && fs.existsSync(path.join(d, e.name, 'stage.srth'))) return path.join(d, e.name); } catch {}
  }
  return null;
}
const rel = fsPath => root && path.relative(root, fsPath).split(path.sep).join('/');
const inProject = fsPath => root && !rel(fsPath).startsWith('..');

function updateStatus() {
  if (!status) return;
  if (!server) { status.text = '$(circle-slash) SRTH: off'; status.tooltip = 'Server stopped. Click to open the menu.'; status.backgroundColor = undefined; }
  else if (!server.connected) { status.text = `$(plug) SRTH: waiting for browser: ${server.port}`; status.tooltip = 'Open Scratch with the "SRTH Sync" addon enabled.'; status.backgroundColor = undefined; }
  else if (browserDirty) { status.text = '$(sync) SRTH: browser modified'; status.tooltip = 'The project changed in the browser. Use "SRTH: Pull from Browser" to fetch it.'; status.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground'); }
  else if (assetsDirty) { status.text = '$(file-media) SRTH: assets modified'; status.tooltip = 'Costumes/sounds changed. A normal Push only sends code: use "SRTH: Push Full Project".'; status.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground'); }
  else { status.text = '$(check) SRTH: connected'; status.tooltip = 'Browser connected.'; status.backgroundColor = undefined; }
  status.show();
}

async function startServer(silent) {
  if (server) { if (!silent) vscode.window.showInformationMessage('The server is already running.'); return; }
  const s = new LinkServer({ port: cfg().get('port'), allowedOrigins: cfg().get('allowedOrigins'), provider: {
    // "Pull from VS Code" requested from the browser (addon)
    code: async () => { if (!root) throw new Error('VS Code has no .srth project open'); const p = buildApplyPayload(core.readFolder(root)); lastPush = Date.now(); return p; },
    // updates requested from the browser
    versions: async () => versionsInfo(true),
    install: async a => installVersion(String(a.sha || ''), true),
    full: async () => { if (!root) throw new Error('VS Code has no .srth project open'); const r = core.packFolder(core.readFolder(root)); lastPush = Date.now(); return r.sb3; },
  } });
  s.on('pull', m => { log(`browser requested Pull from VS Code (${m === 'full' ? 'full project' : 'code'})`); lastPush = Date.now(); });
  try { await s.start(); } catch (e) { vscode.window.showErrorMessage(`Could not start the server on port ${s.port}: ${e.message}`); return; }
  server = s;
  global.__srv = s;
  s.on('hello', async (h, c) => { hello = h; versionsInfo(false).then(v => s.notify({ kind: 'status', installed: v.installed, latest: v.latest, behind: v.behind, repo: v.repo }, c)).catch(() => {});
    log(`browser connected (${h.client} v${h.version})`); notify('SRTH Sync', `Scratch connected (${h.client})`); browserDirty = false; updateStatus(); collab.refresh();
    if (!root) {
      const a = await vscode.window.showInformationMessage('Browser connected, but no .srth project is open. Pull the project from the browser into a folder?', 'Pull', 'No');
      if (a === 'Pull') await pull(true);
    } else if (cfg().get('autoPush') && !browserDirty) { /* nothing is sent on connect: avoids overwriting the browser */ }
  });
  s.on('disconnect', () => { log('browser disconnected'); notify('SRTH Sync', 'Scratch disconnected'); updateStatus(); collab.refresh(); });
  s.on('dbg', m => dbg.onBrowserMessage(m));
  s.on('hello', () => dbg.onBrowserConnected());
  s.on('changed', () => { if (Date.now() - lastPush > 4000) { browserDirty = true; updateStatus(); } });
  log(`server on ws://127.0.0.1:${s.port}`);
  try { await collab.apply(s); } catch (e) { vscode.window.showWarningMessage('Collaboration could not start: ' + e.message); }
  collab.refresh();
  updateStatus();
}
async function stopServer() { if (server) { await server.stop(); server = null; log('server stopped'); } updateStatus(); collab.refresh(); }

// ---------- diagnostics ----------
function publish(details, clear) {
  if (clear) diag.clear();
  const by = new Map();
  for (const e of details) {
    const uri = vscode.Uri.file(path.join(root, ...e.file.split('/')));
    if (!by.has(uri.toString())) by.set(uri.toString(), { uri, list: [] });
    const ln = Math.max(0, (e.line || 1) - 1);
    const d = new vscode.Diagnostic(new vscode.Range(ln, 0, ln, 1000), e.msg, e.warning ? vscode.DiagnosticSeverity.Information : vscode.DiagnosticSeverity.Error);
    d.source = 'srth';
    by.get(uri.toString()).list.push(d);
  }
  for (const { uri, list } of by.values()) diag.set(uri, list);
}
function targetNameOf(files, relPath) {
  const t = core.listTargets(files).find(t => t.codePath === relPath);
  return t ? (t.data.name || t.dir || 'Stage') : null;
}
function checkDocument(doc) {
  if (!root || doc.languageId !== 'srth' || !inProject(doc.uri.fsPath)) return;
  try {
    const files = core.readFolder(root, new Map([[rel(doc.uri.fsPath), doc.getText()]]));
    const name = targetNameOf(files, rel(doc.uri.fsPath));
    if (!name) return;
    const cp = core.compileProject(files, { only: name });
    diag.delete(doc.uri);
    publish([...cp.errors, ...cp.warnings.map(w => ({ ...w, warning: true }))].filter(e => e.file === rel(doc.uri.fsPath)));
  } catch (e) { log('diagnostics: ' + e.message); }
}

// ---------- block colours (like the Scratch editor) ----------
let colorTimer = null;
function colorize(editor) {
  if (!editor || editor.document.languageId !== 'srth') return;
  let lineOps = null;
  try {
    if (root && inProject(editor.document.uri.fsPath)) {
      const f = rel(editor.document.uri.fsPath);
      const files = core.readFolder(root, new Map([[f, editor.document.getText()]]));
      const name = targetNameOf(files, f);
      if (name) { const cp = core.compileProject(files, { only: name }); const r = cp.results.find(x => x.name === name); lineOps = r && r.res.lineOps; }
    }
  } catch (e) { /* partial colours (keyword based) are fine */ }
  try { colors.apply(editor, core, lineOps); } catch (e) { log('colors: ' + e.message); }
}
function scheduleColors(editor) { clearTimeout(colorTimer); colorTimer = setTimeout(() => colorize(editor), 350); }

// ---------- push / pull ----------
function declaredToDisk(targets) {
  for (const t of targets) {
    const dec = t.declared; if (!dec || (!dec.vars.length && !dec.lists.length)) continue;
    const f = path.join(root, t.isStage ? 'data.json' : path.join(core.sanitize(t.name), 'data.json'));
    const dirGuess = fs.existsSync(f) ? f : null; if (!dirGuess) continue;
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    d.variables = d.variables || {}; d.lists = d.lists || {};
    for (const v of dec.vars) if (!(v.name in d.variables)) d.variables[v.name] = 0;
    for (const l of dec.lists) if (!(l.name in d.lists)) d.lists[l.name] = [];
    fs.writeFileSync(f, JSON.stringify(d, null, 4) + '\n');
    log(`declared in ${rel(f)}: ${[...dec.vars, ...dec.lists].map(x => x.name).join(', ')}`);
  }
}
async function push(only, quiet) {
  if (!root) return vscode.window.showWarningMessage('No .srth project open (stage.srth is missing).');
  if (!server || !server.connected) return quiet ? null : vscode.window.showWarningMessage('No browser connected.');
  let p;
  try { p = buildApplyPayload(core.readFolder(root), only); }
  catch (e) { if (e.details) { publish(e.details, true); { notify('SRTH Sync', `Not sent: ${e.details.length} syntax error(s)`); vscode.window.showErrorMessage(`Not sent: ${e.details.length} syntax error(s) (see Problems).`); } } else vscode.window.showErrorMessage(e.message); return; }
  diag.clear();
  try {
    lastPush = Date.now();
    const r = await server.apply(p.targets);
    lastPush = Date.now();
    declaredToDisk(p.targets);
    log(`sent: ${(r.applied || []).join(', ')}${r.skipped && r.skipped.length ? ' | not present in the browser: ' + r.skipped.join(', ') : ''}`);
    if (r.skipped && r.skipped.length) vscode.window.showWarningMessage(`Objects not present in the browser: ${r.skipped.join(', ')}. Use "Push Full Project" to create them.`);
    else vscode.window.setStatusBarMessage('$(check) Sent to Scratch', 2500);
  } catch (e) { vscode.window.showErrorMessage('Push failed: ' + e.message); }
}
async function pushFull() {
  if (!root) return; if (!server || !server.connected) return vscode.window.showWarningMessage('No browser connected.');
  const ok = await vscode.window.showWarningMessage('This reloads the ENTIRE browser project from the folders (running state is lost).', { modal: true }, 'Reload');
  if (ok !== 'Reload') return;
  try { const { sb3 } = core.packFolder(core.readFolder(root)); lastPush = Date.now(); await server.loadProject(sb3); lastPush = Date.now(); assetsDirty = false; updateStatus(); vscode.window.showInformationMessage('Project reloaded in the browser (costumes and sounds picked up from the folders).'); }
  catch (e) { if (e.details) publish(e.details, true); vscode.window.showErrorMessage(e.message.split('\n')[0]); }
}
// Shows the files a Pull from Browser would change (native VS Code diff) and lets the user apply or cancel.
async function reviewPullDiff(old, write) {
  const text = k => /\.(srth|json|md|txt)$/i.test(k);
  const changed = [];
  for (const [k, v] of write) {
    const cur = old.get(k);
    if (cur && Buffer.from(cur).equals(Buffer.from(v))) continue;
    changed.push({ k, isNew: !cur, bin: !text(k) });
  }
  if (!changed.length) return true;
  const tmp = path.join(os.tmpdir(), 'srth-pull-' + Date.now());
  const put = (sub, k, buf) => { const f = path.join(tmp, sub, ...k.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); return vscode.Uri.file(f); };
  try {
    for (;;) {
      const items = [{ label: '$(check) Apply ' + changed.length + ' change(s)', act: 'ok' }, { label: '$(x) Cancel', act: 'no' },
        ...changed.map(c => ({ label: (c.isNew ? '$(diff-added) ' : '$(diff-modified) ') + c.k, description: c.isNew ? 'new' : c.bin ? 'binary (replaced)' : 'modified', c }))];
      const pick = await vscode.window.showQuickPick(items, { placeHolder: 'Pull from Browser: pick a file to view its diff (Local ↔ Browser)', ignoreFocusOut: true });
      if (!pick || pick.act === 'no') return false;
      if (pick.act === 'ok') return true;
      const c = pick.c;
      if (c.bin) { vscode.window.showInformationMessage(`${c.k}: binary file, no text diff available.`); continue; }
      const left = c.isNew ? put('local', c.k, '') : put('local', c.k, old.get(c.k));
      const right = put('browser', c.k, write.get(c.k));
      await vscode.commands.executeCommand('vscode.diff', left, right, `${c.k}  (Local ↔ Browser)`);
    }
  } finally { setTimeout(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} }, 600000); }
}
async function pull(askFolder) {
  if (!server || !server.connected) return vscode.window.showWarningMessage('No browser connected.');
  let target = root;
  if (!target || askFolder) {
    const pick = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Project folder' });
    if (!pick) return; target = pick[0].fsPath;
  } else {
    const ok = await vscode.window.showWarningMessage('Pulling the project from the browser will update local files (equivalent code keeps your comments).', { modal: true }, 'Pull');
    if (ok !== 'Pull') return;
  }
  try {
    const { files, warnings } = core.unpackSb3(await server.pullSb3());
    const old = fs.existsSync(path.join(target, 'data.json')) ? core.readFolder(target) : new Map();
    const { write, kept } = core.mergePull(old, files);
    if (cfg().get('diffOnPull') && old.size && !(await reviewPullDiff(old, write))) { vscode.window.showInformationMessage('Pull cancelled: no files were changed.'); return; }
    core.writeFolder(target, write);
    core.syncDocs(target);
    warnings.forEach(w => log('warning: ' + w));
    browserDirty = false; updateStatus();
    log(`pull: ${write.size} file(s) written, ${kept.length} code file(s) unchanged`);
    if (!root && target) { root = target; await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(target)); }
    notify('SRTH Sync', `Project pulled: ${write.size} file(s) updated.`);
    vscode.window.showInformationMessage(`Project pulled: ${write.size} file(s) updated.`);
  } catch (e) { vscode.window.showErrorMessage('Could not pull the project: ' + e.message); }
}

// ---------- unrecognized blocks ----------
/** Toggles "unofficial_functions" in the active object's data.json: blocks that do not exist in Scratch become unofficial functions (no error). */
async function toggleUnofficial(uri, forceOn) {
  const ed = vscode.window.activeTextEditor;
  const f = uri && uri.fsPath ? uri.fsPath : ed && ed.document.fileName;
  if (!root || !f || !inProject(f)) return vscode.window.showWarningMessage('Open a .srth file from the project.');
  const dj = path.join(path.dirname(f), 'data.json');
  if (!fs.existsSync(dj)) return vscode.window.showWarningMessage('This file has no data.json next to it (it is not an object).');
  const d = JSON.parse(fs.readFileSync(dj, 'utf8'));
  const on = forceOn === true ? true : !d.unofficial_functions;
  if (on) d.unofficial_functions = true; else delete d.unofficial_functions;
  delete d.ignore_unknown_blocks;
  fs.writeFileSync(dj, JSON.stringify(d, null, 4) + '\n');
  vscode.window.showInformationMessage(on ? `"${d.name || 'object'}": unrecognized blocks are saved as unofficial functions (no errors).` : `"${d.name || 'object'}": unrecognized blocks are flagged as errors again.`);
  const doc = vscode.workspace.textDocuments.find(x => x.uri.fsPath === f); if (doc) checkDocument(doc);
}

// ---------- other commands ----------
async function newProject() {
  const pick = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Destination folder (empty)' });
  if (!pick) return;
  const dir = pick[0].fsPath;
  if (fs.readdirSync(dir).length) return vscode.window.showErrorMessage('The folder must be empty.');
  core.writeFolder(dir, core.addDocs(core.template.newProject()));
  await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(dir));
}
async function importSb3() {
  const f = await vscode.window.showOpenDialog({ filters: { SRTH: ['sb3'] }, canSelectMany: false }); if (!f) return;
  const d = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Destination folder (empty)' }); if (!d) return;
  if (fs.readdirSync(d[0].fsPath).length) return vscode.window.showErrorMessage('The destination folder must be empty.');
  try { const { files, warnings } = core.unpackSb3(fs.readFileSync(f[0].fsPath)); core.writeFolder(d[0].fsPath, core.addDocs(files)); warnings.forEach(w => log('warning: ' + w)); await vscode.commands.executeCommand('vscode.openFolder', d[0]); }
  catch (e) { vscode.window.showErrorMessage(e.message); }
}
async function exportSb3() {
  if (!root) return vscode.window.showWarningMessage('No .srth project open.');
  const u = await vscode.window.showSaveDialog({ filters: { SRTH: ['sb3'] }, defaultUri: vscode.Uri.file(path.join(path.dirname(root), path.basename(root) + '.sb3')) }); if (!u) return;
  try { const { sb3 } = core.packFolder(core.readFolder(root)); fs.writeFileSync(u.fsPath, sb3); vscode.window.showInformationMessage(`Exported: ${u.fsPath}`); }
  catch (e) { if (e.details) publish(e.details, true); vscode.window.showErrorMessage(e.message.split('\n')[0]); }
}
function checkProject() {
  if (!root) return vscode.window.showWarningMessage('No .srth project open.');
  const cp = core.compileProject(core.readFolder(root), { autoDeclare: true });
  publish(cp.errors, true);
  vscode.window.showInformationMessage(cp.errors.length ? `${cp.errors.length} error(s). Check the Problems panel.` : `No errors (${cp.results.length} objects).`);
}
// ---------- updates (GitHub) ----------
const repoName = () => cfg().get('repo') || updater.DEFAULT_REPO;
const stateFile = () => path.join(ctxRef.globalStorageUri.fsPath, 'installed.json');
const instSha = () => updater.installedSha(stateFile());
async function fetchCommits(force) {
  if (!force && upd.commits.length && Date.now() - upd.at < 60000) return upd.commits;
  try {
    const r = await updater.listCommits(repoName(), { branch: cfg().get('branch') || undefined, etag: upd.etag });
    if (!r.notModified) { upd.commits = r.commits; upd.etag = r.etag; }
    upd.at = Date.now(); upd.error = null;
  } catch (e) { upd.error = e.message; if (!upd.commits.length) throw e; }
  return upd.commits;
}
async function versionsInfo(force) {
  const commits = await fetchCommits(force);
  const installed = instSha(), latest = commits[0] || null;
  const idx = installed ? commits.findIndex(c => c.sha === installed) : -1;
  return { repo: repoName(), installed, latest, behind: idx >= 0 ? idx : (installed && latest && installed !== latest.sha ? null : 0), commits };
}
async function checkUpdates(manual) {
  let v;
  try { v = await versionsInfo(true); } catch (e) { if (manual) vscode.window.showWarningMessage('Could not query GitHub: ' + e.message); log('updates: ' + e.message); return; }
  if (!v.latest) return;
  const seen = ctxRef.globalState.get('srth.lastSeen');
  let fresh = [];
  if (seen && seen !== v.latest.sha) { const i = v.commits.findIndex(c => c.sha === seen); fresh = i >= 0 ? v.commits.slice(0, i) : v.commits.slice(0, 1); }
  await ctxRef.globalState.update('srth.lastSeen', v.latest.sha);
  if (fresh.length) {
    log(`new commit on GitHub: ${fresh.map(c => c.short + ' ' + c.message).join(' | ')}`);
    if (server) server.notify({ kind: 'commit', commits: fresh, latest: v.latest, installed: v.installed, repo: v.repo });
    const a = await vscode.window.showInformationMessage(`New commit in ${v.repo}: "${fresh[0].message}" (${fresh[0].short})${fresh.length > 1 ? ` and ${fresh.length - 1} more` : ''}.`, 'Update', 'View versions', 'Dismiss');
    if (a === 'Update') installVersion(v.latest.sha, false);
    else if (a === 'View versions') showVersions();
  } else if (manual) {
    const same = v.installed === v.latest.sha;
    const a = await vscode.window.showInformationMessage(same ? `You are on the latest version (${v.latest.short}: ${v.latest.message}).` : `Latest version on GitHub: ${v.latest.short} "${v.latest.message}". ${v.installed ? 'Installed: ' + v.installed.slice(0, 7) : 'No installed version recorded.'}`, ...(same ? ['View versions'] : ['Update', 'View versions']));
    if (a === 'Update') installVersion(v.latest.sha, false); else if (a === 'View versions') showVersions();
  }
}
async function installVersion(sha, fromBrowser) {
  if (!updater.SHA_RE.test(sha)) throw new Error('invalid version');
  const commits = upd.commits, c = commits.find(x => x.sha === sha), cur = instSha();
  const older = c && cur && commits.findIndex(x => x.sha === cur) >= 0 && commits.findIndex(x => x.sha === sha) > commits.findIndex(x => x.sha === cur);
  const label = c ? `${c.short} "${c.message}"` : sha.slice(0, 7);
  const ok = await vscode.window.showWarningMessage(`${older ? 'Roll back to' : 'Install'} version ${label}? The extension files${cfg().get('programFolder') ? ' and the program folder' : ''} will be replaced (a backup is kept).${fromBrowser ? ' (requested from the browser)' : ''}`, { modal: true }, 'Install');
  if (ok !== 'Install') throw new Error('Cancelled in VS Code');
  const programDir = (cfg().get('programFolder') || '').trim() || null;
  const r = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Installing ${label}...` }, () => updater.install(repoName(), sha, { programDir, extensionDir: ctxRef.extensionPath, backupDir: path.join(ctxRef.globalStorageUri.fsPath, 'backups'), stateFile: stateFile(), message: c && c.message }));
  log(`version ${label} installed: ${r.changed} files changed, ${r.removed} removed, backup: ${r.backup || '—'}`);
  await ctxRef.globalState.update('srth.lastSeen', (upd.commits[0] || {}).sha || sha);
  if (server) server.notify({ kind: 'installed', sha, label, changed: r.changed, programDir: !!programDir });
  vscode.window.showInformationMessage(`Version ${label} installed (${r.changed} files). Reload VS Code to use it.`, 'Reload VS Code').then(a => { if (a) vscode.commands.executeCommand('workbench.action.reloadWindow'); });
  return { sha, label, changed: r.changed, programDir: !!programDir };
}
async function showVersions() {
  let v;
  try { v = await versionsInfo(true); } catch (e) { return vscode.window.showWarningMessage('Could not query GitHub: ' + e.message); }
  const pick = await vscode.window.showQuickPick(v.commits.map(c => ({ label: `${c.sha === v.installed ? '$(check) ' : ''}${c.short}  ${c.message}`, description: `${c.sha === v.latest.sha ? '(latest) ' : ''}${c.sha === v.installed ? '(installed) ' : ''}${(c.date || '').slice(0, 10)} · ${c.author}`, detail: c.body ? c.body.split('\n')[0] : undefined, sha: c.sha })), { placeHolder: 'Pick a version to install (older than the installed one = roll back)' });
  if (pick) { try { await installVersion(pick.sha, false); } catch (e) { vscode.window.showWarningMessage(e.message); } }
}
function startUpdatePolling() {
  clearInterval(updTimer);
  if (!cfg().get('checkUpdates')) return;
  const min = Math.max(5, Number(cfg().get('updateCheckMinutes')) || 10);
  setTimeout(() => checkUpdates(false), 5000);
  updTimer = setInterval(() => checkUpdates(false), min * 60000);
}

async function menu() {
  const items = [['Start Server', 'srth.startServer'], ['Stop Server', 'srth.stopServer'], ['Push to Browser', 'srth.push'], ['Pull from Browser', 'srth.pull'], ['Green Flag', 'srth.greenFlag'], ['Run Script at Cursor', 'srth.runAtCursor'], ['Stop All', 'srth.stopAll'], ['Check Project', 'srth.check'], ['Ignore unrecognized blocks (toggle, this object)', 'srth.toggleUnofficial'], ['Export .sb3', 'srth.exportSb3'], ['Check for Updates', 'srth.checkUpdates'], ['Versions (install / roll back)', 'srth.versions']];
  const p = await vscode.window.showQuickPick(items.map(i => i[0]), { placeHolder: 'SRTH Sync' });
  if (p) vscode.commands.executeCommand(items.find(i => i[0] === p)[1]);
}

// ---------- autocompletado ----------
function snippetOf(d) {
  let i = 1;
  const esc = o => o.replace(/[$}\\,|]/g, '\\$&');
  return d.parts.map(p => {
    if (!p.slot) return p.s.replace(/[$}\\]/g, '\\$&');
    const opts = /^[@$]/.test(p.type || '') ? core.extensions.menuOptions(p.type.slice(1)) : [];
    const close = p.br === '(' ? ')' : ']';
    // extension menus: list of exact options to choose from
    if (opts.length) return `${p.br}\${${i++}|${opts.map(esc).join(',')}|}${close}`;
    return `${p.br}\${${i++}:${p.name.toLowerCase()}}${close}`;
  }).join('');
}
function completion() {
  return {
    provideCompletionItems(doc, pos) {
      const line = doc.lineAt(pos).text.slice(0, pos.character);
      const items = [];
      const mk = (label, kind, insert, detail) => { const it = new vscode.CompletionItem(label, kind); if (insert) it.insertText = insert; it.detail = detail; return it; };
      const m = /\b(var|variables|list|lis)\.\w*$/.exec(line);
      if (m && root) {
        try {
          const files = core.readFolder(root);
          const t = core.listTargets(files);
          const here = t.find(x => x.codePath === rel(doc.uri.fsPath));
          const src = [t[0].data, here && here.data].filter(Boolean);
          const isList = m[1].startsWith('lis');
          for (const d of src) for (const n of Object.keys(isList ? d.lists || {} : d.variables || {})) items.push(mk(n, vscode.CompletionItemKind.Variable, /^[A-Za-z_]\w*$/.test(n) ? n : JSON.stringify(n), isList ? 'list' : 'variable'));
        } catch {}
        return items;
      }
      for (const d of B.DEFS) {
        if (d.special) continue;
        const kind = d.kind === 'hat' ? vscode.CompletionItemKind.Event : d.kind === 'reporter' || d.kind === 'bool' ? vscode.CompletionItemKind.Value : vscode.CompletionItemKind.Function;
        const it = mk(d.pat.replace(/\(([A-Z_0-9]+):[@$\w]+\)/g, '($1)').replace(/\[([A-Z_0-9]+):[@$\w]+\]/g, '[$1]'), kind, new vscode.SnippetString(snippetOf(d)), `${d.cat} · ${d.kind}`);
        it.filterText = d.pat.split(/[(\[]/)[0]; items.push(it);
      }
      for (const [l, t] of [['if', 'if ${1:condition}:\n\t$0'], ['else', 'else:\n\t$0'], ['repeat_until', 'repeat_until ${1:condition}:\n\t$0'], ['wait_until', 'wait_until ${1:condition}'], ['def', 'def ${1:name}(${2:a: str}):\n\t$0']])
        items.push(mk(l, vscode.CompletionItemKind.Keyword, new vscode.SnippetString(t), 'control'));
      return items;
    },
  };
}

async function syncPythonLib(ctx, force) {
  if (!force && !cfg().get('python.autoUpdate', true)) return;
  const ver = ctx.extension && ctx.extension.packageJSON ? ctx.extension.packageJSON.version : null;
  if (!force && ver && ctx.globalState.get('srth.pylibVersion') === ver) return;
  const r = await pylib.update(ctx.extensionPath, { python: cfg().get('python.path', ''), log });
  log('Python library: ' + r.status + (r.message ? ' - ' + r.message : ''));
  if (r.status === 'ok') {
    if (ver) await ctx.globalState.update('srth.pylibVersion', ver);
    notify('SRTH Sync', 'Python library updated (pygame / pygame-ce untouched).');
    if (force) vscode.window.showInformationMessage('SRTH: Python library updated (pygame / pygame-ce untouched).');
  } else if (force || r.status === 'failed') {
    vscode.window.showWarningMessage('SRTH: could not update the Python library: ' + r.message);
  }
}

function activate(ctx) {
  ctxRef = ctx;
  out = vscode.window.createOutputChannel('SRTH Sync');
  diag = vscode.languages.createDiagnosticCollection('srth');
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.command = 'srth.menu';
  dbgStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 49);
  dbgStatus.command = 'srth.debugger'; dbgStatus.tooltip = 'Open the Scratch debugger (data from the debugger addon)';
  if (vscode.window.onDidChangeActiveTextEditor) {
    ctx.subscriptions.push(
      vscode.window.onDidChangeActiveTextEditor(e => e && colorize(e)),
      vscode.workspace.onDidChangeTextDocument(e => { const ed = vscode.window.activeTextEditor; if (ed && ed.document === e.document) scheduleColors(ed); }),
      vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('srth.blockColors')) { colors.disposeTypes(); (vscode.window.visibleTextEditors || []).forEach(colorize); } }),
    );
    colorize(vscode.window.activeTextEditor);
  }
  syncPythonLib(ctx, false).catch(e => log('Python library: ' + e.message));
  ctx.subscriptions.push(vscode.commands.registerCommand('srth.testNotification', () => { const sent = require('./notify').send('SRTH Sync', 'System notifications work.'); vscode.window.showInformationMessage('SRTH: a system notification was requested (check your notification centre).'); return sent; }));
  ctx.subscriptions.push(vscode.commands.registerCommand('srth.updatePython', () => syncPythonLib(ctx, true)));
  collab.init({ getServer: () => server, getRoot: () => root, core, log }); collab.register(ctx); dbg.register(ctx);
  dbg.init(ctx, () => server, dbgStatus); dbg.refreshStatus(); dbgStatus.show(); ctx.subscriptions.push(dbgStatus);
  root = findRoot();
  const reg = (id, fn) => ctx.subscriptions.push(vscode.commands.registerCommand(id, fn));
  reg('srth.startServer', () => startServer(false)); reg('srth.stopServer', stopServer);
  reg('srth.push', () => push()); reg('srth.pushFull', pushFull); reg('srth.pull', () => pull(false));
  reg('srth.runAtCursor', async (uri, line) => {
    const ed = vscode.window.activeTextEditor;
    const file = uri && uri.fsPath ? uri.fsPath : ed && ed.document.fileName;
    const ln = typeof line === 'number' ? line + 1 : ed ? ed.selection.active.line + 1 : null;
    if (!root || !file || !inProject(file)) return vscode.window.showWarningMessage('Open a .srth file of the project first.');
    try {
      const files = core.readFolder(root, new Map(ed && ed.document.fileName === file ? [[rel(file), ed.document.getText()]] : []));
      const plan = core.run.planRun(files, rel(file), ln);
      for (const id of plan.scripts) await server.runScript(plan.target, id);
    } catch (e) { vscode.window.showWarningMessage(e.message); }
  });
  ctx.subscriptions.push(vscode.languages.registerCodeLensProvider('srth', { provideCodeLenses(doc) {
    const lenses = [];
    for (let i = 0; i < doc.lineCount; i++) {
      if (/^when(_|\[|\()/.test(doc.lineAt(i).text)) lenses.push(new vscode.CodeLens(new vscode.Range(i, 0, i, 0), { title: '$(play) Run script', command: 'srth.runAtCursor', arguments: [doc.uri, i] }));
    }
    return lenses;
  } }));
  reg('srth.greenFlag', async () => { try { await server.greenFlag(); } catch (e) { vscode.window.showWarningMessage(e.message); } });
  reg('srth.stopAll', async () => { try { await server.stopAll(); } catch (e) { vscode.window.showWarningMessage(e.message); } });
  reg('srth.check', checkProject); reg('srth.newProject', newProject); reg('srth.importSb3', importSb3); reg('srth.exportSb3', exportSb3); reg('srth.menu', menu);
  reg('srth.toggleUnofficial', toggleUnofficial);
  reg('srth.debugger', () => dbg.open());
  reg('srth.checkUpdates', () => checkUpdates(true)); reg('srth.versions', showVersions);
  startUpdatePolling();
  ctx.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('srth.checkUpdates') || e.affectsConfiguration('srth.updateCheckMinutes')) startUpdatePolling();
    if (e.affectsConfiguration('srth.collaboration') && server) collab.apply(server).catch(err => vscode.window.showWarningMessage(err.message)); }), { dispose: () => clearInterval(updTimer) });
  ctx.subscriptions.push(status, diag, out,
    vscode.languages.registerCompletionItemProvider('srth', completion(), '.', '_'),
    vscode.languages.registerCodeActionsProvider('srth', { provideCodeActions(doc, range, c) {
      const hit = c.diagnostics.find(d => d.source === 'srth' && /unrecogni[sz]ed|unknown block/i.test(d.message));
      if (!hit) return [];
      const a = new vscode.CodeAction('Ignore unrecognized blocks in this object (unofficial functions)', vscode.CodeActionKind.QuickFix);
      a.command = { command: 'srth.toggleUnofficial', title: 'Ignore unrecognized blocks', arguments: [doc.uri, true] }; a.diagnostics = [hit]; a.isPreferred = false; return [a];
    } }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
    vscode.workspace.onDidSaveTextDocument(doc => {
      if (!root || !inProject(doc.uri.fsPath)) return;
      const r = rel(doc.uri.fsPath);
      if (!/\.srth$|(^|\/)data\.json$/.test(r)) return;
      checkDocument(doc);
      collab.onSaved(r, doc.getText());
      if (!cfg().get('autoPush') || !server || !server.connected) return;
      clearTimeout(pushTimer);
      pushTimer = setTimeout(() => {
        let only;
        if (r !== 'data.json') { try { only = targetNameOf(core.readFolder(root), /\.srth$/.test(r) ? r : r.replace('data.json', 'code.srth')); } catch {} }
        push(only, true);
      }, 250);
    }),
    vscode.workspace.onDidOpenTextDocument(checkDocument),
    ...(() => {
      // costumes/sounds are detected in the folder: warn when they change (a code Push does not send them)
      const w = vscode.workspace.createFileSystemWatcher('**/*.{svg,png,jpg,jpeg,wav,mp3}');
      const w2 = vscode.workspace.createFileSystemWatcher('**/assets.json');
      let t;
      const h = uri => {
        if (!root || !inProject(uri.fsPath) || !server || !server.connected) return;
        clearTimeout(t);
        t = setTimeout(async () => {
          if (assetsDirty) return;
          assetsDirty = true; updateStatus();
          const a = await vscode.window.showInformationMessage('Costumes/sounds changed in the folders. A normal Push only sends code.', 'Push Full Project', 'Later');
          if (a === 'Push Full Project') vscode.commands.executeCommand('srth.pushFull');
        }, 600);
      };
      return [w, w2, w.onDidCreate(h), w.onDidChange(h), w.onDidDelete(h), w2.onDidCreate(h), w2.onDidChange(h), w2.onDidDelete(h)];
    })(),
    vscode.workspace.onDidChangeTextDocument(e => { clearTimeout(checkDocument._t); checkDocument._t = setTimeout(() => checkDocument(e.document), 350); }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => { root = findRoot(); updateStatus(); }));
  updateStatus();
  if (root) { try { core.syncDocs(root); } catch (e) { log('docs: ' + e.message); } }
  if ((root && cfg().get('autoStart')) ) startServer(true);
  vscode.workspace.textDocuments.forEach(checkDocument);
}
function deactivate() { return stopServer(); }
module.exports = { activate, deactivate };
