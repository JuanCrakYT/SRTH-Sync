'use strict';
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const core = require('./core');
const { LinkServer } = require('./server/link');
const { buildApplyPayload } = require('./core/livepayload');
const B = core.blocks;

let server = null, root = null, status, diag, out;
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
  if (!server) { status.text = '$(circle-slash) SRTH: off'; status.tooltip = 'Servidor detenido. Clic para abrir el menú.'; status.backgroundColor = undefined; }
  else if (!server.connected) { status.text = `$(plug) SRTH: esperando navegador :${server.port}`; status.tooltip = 'Abre Scratch con el addon "SRTH Sync" activo.'; status.backgroundColor = undefined; }
  else if (browserDirty) { status.text = '$(sync) SRTH: navegador modificado'; status.tooltip = 'El proyecto cambió en el navegador. Usa "Scratch: Pull from Browser" para traerlo.'; status.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground'); }
  else if (assetsDirty) { status.text = '$(file-media) SRTH: assets modificados'; status.tooltip = 'Cambiaron disfraces/sonidos. El Push normal solo envía código: usa "Scratch: Push Full Project".'; status.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground'); }
  else { status.text = '$(check) SRTH: conectado'; status.tooltip = 'Navegador conectado.'; status.backgroundColor = undefined; }
  status.show();
}

async function startServer(silent) {
  if (server) { if (!silent) vscode.window.showInformationMessage('El servidor ya está activo.'); return; }
  const s = new LinkServer({ port: cfg().get('port'), allowedOrigins: cfg().get('allowedOrigins'), provider: {
    // "Pull from VS Code" pedido desde el navegador (addon)
    code: async () => { if (!root) throw new Error('VS Code no tiene un proyecto .srth abierto'); const p = buildApplyPayload(core.readFolder(root)); lastPush = Date.now(); return p; },
    full: async () => { if (!root) throw new Error('VS Code no tiene un proyecto .srth abierto'); const r = core.packFolder(core.readFolder(root)); lastPush = Date.now(); return r.sb3; },
  } });
  s.on('pull', m => { log(`el navegador pidió Pull from VS Code (${m === 'full' ? 'proyecto completo' : 'código'})`); lastPush = Date.now(); });
  try { await s.start(); } catch (e) { vscode.window.showErrorMessage(`No se pudo iniciar el servidor en el puerto ${s.port}: ${e.message}`); return; }
  server = s;
  global.__srv = s;
  s.on('hello', async h => { hello = h; log(`navegador conectado (${h.client} v${h.version})`); browserDirty = false; updateStatus();
    if (!root) {
      const a = await vscode.window.showInformationMessage('Navegador conectado, pero no hay un proyecto .srth abierto. ¿Traer el proyecto del navegador a una carpeta?', 'Traer', 'No');
      if (a === 'Traer') await pull(true);
    } else if (cfg().get('autoPush') && !browserDirty) { /* no se envía nada solo al conectar: evita pisar el navegador */ }
  });
  s.on('disconnect', () => { log('navegador desconectado'); updateStatus(); });
  s.on('changed', () => { if (Date.now() - lastPush > 4000) { browserDirty = true; updateStatus(); } });
  log(`servidor en ws://127.0.0.1:${s.port}`);
  updateStatus();
}
async function stopServer() { if (server) { await server.stop(); server = null; log('servidor detenido'); } updateStatus(); }

// ---------- diagnósticos ----------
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
  } catch (e) { log('diagnóstico: ' + e.message); }
}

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
    log(`declaradas en ${rel(f)}: ${[...dec.vars, ...dec.lists].map(x => x.name).join(', ')}`);
  }
}
async function push(only, quiet) {
  if (!root) return vscode.window.showWarningMessage('No hay proyecto .srth abierto (falta stage.srth).');
  if (!server || !server.connected) return quiet ? null : vscode.window.showWarningMessage('No hay navegador conectado.');
  let p;
  try { p = buildApplyPayload(core.readFolder(root), only); }
  catch (e) { if (e.details) { publish(e.details, true); vscode.window.showErrorMessage(`No se envió: ${e.details.length} error(es) de sintaxis (ver Problemas).`); } else vscode.window.showErrorMessage(e.message); return; }
  diag.clear();
  try {
    lastPush = Date.now();
    const r = await server.apply(p.targets);
    lastPush = Date.now();
    declaredToDisk(p.targets);
    log(`enviado: ${(r.applied || []).join(', ')}${r.skipped && r.skipped.length ? ' | no existen en el navegador: ' + r.skipped.join(', ') : ''}`);
    if (r.skipped && r.skipped.length) vscode.window.showWarningMessage(`Objetos que no existen en el navegador: ${r.skipped.join(', ')}. Usa "Push Full Project" para crearlos.`);
    else vscode.window.setStatusBarMessage('$(check) Enviado a Scratch', 2500);
  } catch (e) { vscode.window.showErrorMessage('Error al enviar: ' + e.message); }
}
async function pushFull() {
  if (!root) return; if (!server || !server.connected) return vscode.window.showWarningMessage('No hay navegador conectado.');
  const ok = await vscode.window.showWarningMessage('Esto recarga TODO el proyecto del navegador con el de las carpetas (se pierde el estado en ejecución).', { modal: true }, 'Recargar');
  if (ok !== 'Recargar') return;
  try { const { sb3 } = core.packFolder(core.readFolder(root)); lastPush = Date.now(); await server.loadProject(sb3); lastPush = Date.now(); assetsDirty = false; updateStatus(); vscode.window.showInformationMessage('Proyecto recargado en el navegador (disfraces y sonidos detectados en las carpetas).'); }
  catch (e) { if (e.details) publish(e.details, true); vscode.window.showErrorMessage(e.message.split('\n')[0]); }
}
async function pull(askFolder) {
  if (!server || !server.connected) return vscode.window.showWarningMessage('No hay navegador conectado.');
  let target = root;
  if (!target || askFolder) {
    const pick = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Carpeta del proyecto' });
    if (!pick) return; target = pick[0].fsPath;
  } else {
    const ok = await vscode.window.showWarningMessage('Traer el proyecto del navegador actualizará los archivos locales (el código equivalente conserva tus comentarios).', { modal: true }, 'Traer');
    if (ok !== 'Traer') return;
  }
  try {
    const { files, warnings } = core.unpackSb3(await server.pullSb3());
    const old = fs.existsSync(path.join(target, 'data.json')) ? core.readFolder(target) : new Map();
    const { write, kept } = core.mergePull(old, files);
    core.writeFolder(target, write);
    warnings.forEach(w => log('aviso: ' + w));
    browserDirty = false; updateStatus();
    log(`pull: ${write.size} archivo(s) escritos, ${kept.length} de código sin cambios`);
    if (!root && target) { root = target; await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(target)); }
    vscode.window.showInformationMessage(`Proyecto traído: ${write.size} archivo(s) actualizados.`);
  } catch (e) { vscode.window.showErrorMessage('No se pudo traer el proyecto: ' + e.message); }
}

// ---------- otros comandos ----------
async function newProject() {
  const pick = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Carpeta destino (vacía)' });
  if (!pick) return;
  const dir = pick[0].fsPath;
  if (fs.readdirSync(dir).length) return vscode.window.showErrorMessage('La carpeta debe estar vacía.');
  core.writeFolder(dir, core.template.newProject());
  await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(dir));
}
async function importSb3() {
  const f = await vscode.window.showOpenDialog({ filters: { Scratch: ['sb3'] }, canSelectMany: false }); if (!f) return;
  const d = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Carpeta destino (vacía)' }); if (!d) return;
  if (fs.readdirSync(d[0].fsPath).length) return vscode.window.showErrorMessage('La carpeta destino debe estar vacía.');
  try { const { files, warnings } = core.unpackSb3(fs.readFileSync(f[0].fsPath)); core.writeFolder(d[0].fsPath, files); warnings.forEach(w => log('aviso: ' + w)); await vscode.commands.executeCommand('vscode.openFolder', d[0]); }
  catch (e) { vscode.window.showErrorMessage(e.message); }
}
async function exportSb3() {
  if (!root) return vscode.window.showWarningMessage('No hay proyecto .srth abierto.');
  const u = await vscode.window.showSaveDialog({ filters: { Scratch: ['sb3'] }, defaultUri: vscode.Uri.file(path.join(path.dirname(root), path.basename(root) + '.sb3')) }); if (!u) return;
  try { const { sb3 } = core.packFolder(core.readFolder(root)); fs.writeFileSync(u.fsPath, sb3); vscode.window.showInformationMessage(`Exportado: ${u.fsPath}`); }
  catch (e) { if (e.details) publish(e.details, true); vscode.window.showErrorMessage(e.message.split('\n')[0]); }
}
function checkProject() {
  if (!root) return vscode.window.showWarningMessage('No hay proyecto .srth abierto.');
  const cp = core.compileProject(core.readFolder(root), { autoDeclare: true });
  publish(cp.errors, true);
  vscode.window.showInformationMessage(cp.errors.length ? `${cp.errors.length} error(es). Revisa el panel Problemas.` : `Sin errores (${cp.results.length} objetos).`);
}
async function menu() {
  const items = [['Start Server', 'srth.startServer'], ['Stop Server', 'srth.stopServer'], ['Push to Browser', 'srth.push'], ['Pull from Browser', 'srth.pull'], ['Green Flag', 'srth.greenFlag'], ['Stop All', 'srth.stopAll'], ['Check Project', 'srth.check'], ['Export .sb3', 'srth.exportSb3']];
  const p = await vscode.window.showQuickPick(items.map(i => i[0]), { placeHolder: 'Scratch SRTH' });
  if (p) vscode.commands.executeCommand(items.find(i => i[0] === p)[1]);
}

// ---------- autocompletado ----------
function snippetOf(d) {
  let i = 1;
  return d.parts.map(p => p.slot ? `${p.br}\${${i++}:${p.name.toLowerCase()}}${p.br === '(' ? ')' : ']'}` : p.s.replace(/[$}\\]/g, '\\$&')).join('');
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
          for (const d of src) for (const n of Object.keys(isList ? d.lists || {} : d.variables || {})) items.push(mk(n, vscode.CompletionItemKind.Variable, /^[A-Za-z_]\w*$/.test(n) ? n : JSON.stringify(n), isList ? 'lista' : 'variable'));
        } catch {}
        return items;
      }
      for (const d of B.DEFS) {
        if (d.special) continue;
        const kind = d.kind === 'hat' ? vscode.CompletionItemKind.Event : d.kind === 'reporter' || d.kind === 'bool' ? vscode.CompletionItemKind.Value : vscode.CompletionItemKind.Function;
        const it = mk(d.pat.replace(/\(([A-Z_0-9]+):[@$\w]+\)/g, '($1)').replace(/\[([A-Z_0-9]+):[@$\w]+\]/g, '[$1]'), kind, new vscode.SnippetString(snippetOf(d)), `${d.cat} · ${d.kind}`);
        it.filterText = d.pat.split(/[(\[]/)[0]; items.push(it);
      }
      for (const [l, t] of [['if', 'if ${1:condición}:\n\t$0'], ['else', 'else:\n\t$0'], ['repeat_until', 'repeat_until ${1:condición}:\n\t$0'], ['wait_until', 'wait_until ${1:condición}'], ['def', 'def ${1:nombre}(${2:a: str}):\n\t$0']])
        items.push(mk(l, vscode.CompletionItemKind.Keyword, new vscode.SnippetString(t), 'control'));
      return items;
    },
  };
}

function activate(ctx) {
  out = vscode.window.createOutputChannel('Scratch SRTH');
  diag = vscode.languages.createDiagnosticCollection('srth');
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.command = 'srth.menu';
  root = findRoot();
  const reg = (id, fn) => ctx.subscriptions.push(vscode.commands.registerCommand(id, fn));
  reg('srth.startServer', () => startServer(false)); reg('srth.stopServer', stopServer);
  reg('srth.push', () => push()); reg('srth.pushFull', pushFull); reg('srth.pull', () => pull(false));
  reg('srth.greenFlag', async () => { try { await server.greenFlag(); } catch (e) { vscode.window.showWarningMessage(e.message); } });
  reg('srth.stopAll', async () => { try { await server.stopAll(); } catch (e) { vscode.window.showWarningMessage(e.message); } });
  reg('srth.check', checkProject); reg('srth.newProject', newProject); reg('srth.importSb3', importSb3); reg('srth.exportSb3', exportSb3); reg('srth.menu', menu);
  ctx.subscriptions.push(status, diag, out,
    vscode.languages.registerCompletionItemProvider('srth', completion(), '.', '_'),
    vscode.workspace.onDidSaveTextDocument(doc => {
      if (!root || !inProject(doc.uri.fsPath)) return;
      const r = rel(doc.uri.fsPath);
      if (!/\.srth$|(^|\/)data\.json$/.test(r)) return;
      checkDocument(doc);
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
      // disfraces/sonidos se detectan en la carpeta: avisar cuando cambian (el Push de código no los envía)
      const w = vscode.workspace.createFileSystemWatcher('**/*.{svg,png,jpg,jpeg,wav,mp3}');
      const w2 = vscode.workspace.createFileSystemWatcher('**/assets.json');
      let t;
      const h = uri => {
        if (!root || !inProject(uri.fsPath) || !server || !server.connected) return;
        clearTimeout(t);
        t = setTimeout(async () => {
          if (assetsDirty) return;
          assetsDirty = true; updateStatus();
          const a = await vscode.window.showInformationMessage('Cambiaron disfraces/sonidos en las carpetas. El Push normal solo envía código.', 'Push Full Project', 'Después');
          if (a === 'Push Full Project') vscode.commands.executeCommand('srth.pushFull');
        }, 600);
      };
      return [w, w2, w.onDidCreate(h), w.onDidChange(h), w.onDidDelete(h), w2.onDidCreate(h), w2.onDidChange(h), w2.onDidDelete(h)];
    })(),
    vscode.workspace.onDidChangeTextDocument(e => { clearTimeout(checkDocument._t); checkDocument._t = setTimeout(() => checkDocument(e.document), 350); }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => { root = findRoot(); updateStatus(); }));
  updateStatus();
  if ((root && cfg().get('autoStart')) ) startServer(true);
  vscode.workspace.textDocuments.forEach(checkDocument);
}
function deactivate() { return stopServer(); }
module.exports = { activate, deactivate };
