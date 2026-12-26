'use strict';
// Collaboration with other PCs (VS Code side): approval prompt, lists of PCs and Scratch tabs, file sharing.
const vscode = require('vscode');
const { notify } = require('./notify');
const fs = require('fs');
const os = require('os');
const path = require('path');

let getServer, getRoot, core, log, tree = null;
const cfg = () => vscode.workspace.getConfiguration('srth');
const TEXT = /(\.srth|(^|\/)data\.json)$/;

function init(deps) { ({ getServer, getRoot, core, log } = deps); }

function readTextFiles(root) {
  const files = {};
  let total = 0;
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!/^(\.|node_modules$)/.test(e.name)) walk(p); continue; }
      const r = path.relative(root, p).split(path.sep).join('/');
      if (!TEXT.test(r)) continue;
      const t = fs.readFileSync(p, 'utf8'); total += t.length;
      if (total > 8 * 1024 * 1024) throw new Error('The project is too large to share');
      files[r] = t;
    }
  };
  walk(root);
  return files;
}
const safeTarget = (root, rel) => {
  if (!TEXT.test(rel) || rel.includes('\0') || path.isAbsolute(rel)) return null;
  const p = path.resolve(root, ...rel.split('/'));
  return p.startsWith(path.resolve(root) + path.sep) ? p : null;
};

/** (re)start collaboration according to the settings */
async function apply(server) {
  if (!server) return;
  if (!cfg().get('collaboration.enabled')) { await server.disableCollaboration(); return; }
  await enable(server);
}
async function enable(server) {
  if (server.hub) return server.hub;
  const hub = await server.enableCollaboration({
    name: cfg().get('collaboration.name') || os.hostname(),
    port: cfg().get('collaboration.port'),
    askApproval: async info => {
      const sc = info.scratch.length ? `\nIts Scratch tabs: ${info.scratch.join(', ')}` : '';
      notify('SRTH Sync: connection request', `The PC "${info.machine}" (${info.address}) wants to connect. Open VS Code to answer.`);
      const a = await vscode.window.showWarningMessage(`The PC "${info.machine}" (${info.address}) wants to connect and collaborate on this project.${sc}`, { modal: true }, 'Allow', 'Deny');
      return a === 'Allow';
    },
  });
  server.on('peer-accepted', info => {
    log(`PC "${info.machine}" (${info.address}) connected`);
    const root = getRoot();
    if (root) { try { server.hub.send(info.id, { type: 'peer-snapshot', files: readTextFiles(root) }); } catch (e) { log('snapshot: ' + e.message); } }
    notify('SRTH Sync', `"${info.machine}" is now connected.`);
    vscode.window.showInformationMessage(`"${info.machine}" is now connected.`);
  });
  server.on('peer-snapshot', async ({ files, from }) => {
    const root = getRoot(); const names = Object.keys(files);
    if (!root || !names.length) return;
    notify('SRTH Sync', `"${from.machine}" shares ${names.length} project files. Open VS Code to apply them.`);
    const a = await vscode.window.showInformationMessage(`"${from.machine}" shares ${names.length} project files. Write them into ${root}? (existing files with the same name are replaced; costumes/sounds are not shared)`, { modal: true }, 'Apply');
    if (a !== 'Apply') return;
    for (const n of names) writeShared(root, n, files[n]);
    vscode.window.showInformationMessage('Project files received.');
  });
  server.on('peer-file', ({ path: rel, content, from }) => {
    const root = getRoot(); if (!root) return;
    writeShared(root, rel, content); log(`${rel} ${content === null ? 'deleted' : 'updated'} by ${from.machine}`);
  });
  server.on('peer-joined', () => refresh());
  server.on('peer-left', info => { log(`PC "${info.machine}" disconnected`); refresh(); });
  server.on('peers-changed', refresh);
  return hub;
}
function writeShared(root, rel, content) {
  const p = safeTarget(root, rel); if (!p) return;
  if (content === null) { try { fs.unlinkSync(p); } catch {} return; }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content, 'utf8');
}
/** call after a local save so other PCs get the file */
function onSaved(rel, text) {
  const s = getServer();
  if (s && s.hub && TEXT.test(rel)) s.hub.shareFile(rel, text);
}

// ------------------------------------------------------------------ commands
async function connect() {
  const s = getServer(); if (!s) return vscode.window.showWarningMessage('Start the server first (SRTH: Start Server).');
  const v = await vscode.window.showInputBox({ prompt: 'Address of the other PC (host or host:port, default port 8766)', placeHolder: '192.168.1.20', ignoreFocusOut: true });
  if (!v) return;
  const m = v.trim().match(/^(.+?)(?::(\d+))?$/);
  try {
    await enable(s);
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Waiting for ${m[1]} to allow the connection...` }, async () => {
      const info = await s.hub.connect(m[1], m[2] ? Number(m[2]) : s.hub.port);
      vscode.window.showInformationMessage(`Connected to "${info.machine}".`);
    });
  } catch (e) { vscode.window.showErrorMessage('Could not connect: ' + e.message); }
}
async function peersPicker() {
  const s = getServer(); if (!s || !s.hub || !s.hub.list().length) return vscode.window.showInformationMessage('No other PC is connected. Use "SRTH: Connect to PC".');
  const items = s.hub.list().map(p => ({ label: `$(device-desktop) ${p.machine}`, description: p.address, detail: p.scratch.length ? 'SRTH: ' + p.scratch.join(', ') : 'No Scratch tab open', peer: p }));
  const sel = await vscode.window.showQuickPick(items, { placeHolder: 'Active PCs' });
  if (!sel) return;
  const act = await vscode.window.showQuickPick(['Green flag on that PC', 'Stop all on that PC', 'Disconnect'], { placeHolder: sel.peer.machine });
  if (act === 'Green flag on that PC') s.hub.sendCmd(sel.peer.id, 'green-flag');
  else if (act === 'Stop all on that PC') s.hub.sendCmd(sel.peer.id, 'stop-all');
  else if (act === 'Disconnect') { const p = s.hub.peers.get(sel.peer.id); if (p) p.conn.close(); }
}
async function scratchPicker() {
  const s = getServer(); const list = s ? s.scratchClients() : [];
  if (!list.length) return vscode.window.showInformationMessage('No Scratch tab is connected (open Scratch with the srth-sync addon).');
  const items = list.map(c => ({ label: `$(browser) ${c.title}`, description: s.client().cid === c.cid ? 'target of Push / Green Flag' : '', c }));
  const sel = await vscode.window.showQuickPick(items, { placeHolder: 'Scratch tabs connected to this PC — choose the target' });
  if (sel) { s.selectClient(sel.c.cid); refresh(); }
}

// ------------------------------------------------------------------ sidebar tree: connections
class ConnTree {
  constructor() { this._e = new vscode.EventEmitter(); this.onDidChangeTreeData = this._e.event; }
  fire() { this._e.fire(); }
  getTreeItem(n) { return n; }
  getChildren(n) {
    const s = getServer();
    if (!n) {
      if (!s) return [Object.assign(new vscode.TreeItem('Server stopped — click to start'), { command: { command: 'srth.startServer', title: 'Start' } })];
      const a = new vscode.TreeItem('This PC — Scratch tabs', vscode.TreeItemCollapsibleState.Expanded); a.kind = 'local'; a.iconPath = new vscode.ThemeIcon('browser');
      const b = new vscode.TreeItem('Other PCs', vscode.TreeItemCollapsibleState.Expanded); b.kind = 'peers'; b.iconPath = new vscode.ThemeIcon('remote');
      return [a, b];
    }
    if (n.kind === 'local') {
      const list = s.scratchClients(); if (!list.length) return [new vscode.TreeItem('No Scratch connected')];
      const cur = (() => { try { return s.client().cid; } catch { return null; } })();
      return list.map(c => { const t = new vscode.TreeItem(c.title); t.iconPath = new vscode.ThemeIcon(c.id === cur ? 'target' : 'circle-outline'); t.description = c.id === cur ? 'target' : ''; t.command = { command: 'srth.selectScratch', title: 'Select', arguments: [c.id] }; return t; });
    }
    if (n.kind === 'peers') {
      if (!s.hub) return [Object.assign(new vscode.TreeItem('Collaboration is off — click to connect to a PC'), { command: { command: 'srth.collabConnect', title: 'Connect' } })];
      const l = s.hub.list(); if (!l.length) return [Object.assign(new vscode.TreeItem('No PC connected — click to connect'), { command: { command: 'srth.collabConnect', title: 'Connect' } })];
      return l.map(p => { const t = new vscode.TreeItem(p.machine, p.scratch.length ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None); t.description = p.address; t.iconPath = new vscode.ThemeIcon('device-desktop'); t.kind = 'peer'; t.scratch = p.scratch; return t; });
    }
    if (n.kind === 'peer') return n.scratch.map(x => { const t = new vscode.TreeItem(x); t.iconPath = new vscode.ThemeIcon('browser'); return t; });
    return [];
  }
}
function refresh() { if (tree) tree.fire(); }
function register(ctx) {
  tree = new ConnTree();
  ctx.subscriptions.push(
    vscode.window.registerTreeDataProvider('srthConnections', tree),
    vscode.commands.registerCommand('srth.collabConnect', connect),
    vscode.commands.registerCommand('srth.collabPeers', peersPicker),
    vscode.commands.registerCommand('srth.scratchClients', scratchPicker),
    vscode.commands.registerCommand('srth.selectScratch', cid => { const s = getServer(); if (s) { s.selectClient(cid); refresh(); } }),
  );
}
module.exports = { init, register, apply, onSaved, refresh };
