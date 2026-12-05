'use strict';
// VS Code extension (mocked vscode) <-> WebSocket <-> REAL addon userscript <-> REAL scratch-vm
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module');
const VM_PATH = process.env.VM_PATH || require('path').join(__dirname, '..', 'vendor', 'scratch-vm', 'src', 'index.js');
if (!fs.existsSync(VM_PATH) || (!process.env.VM_PATH && !fs.existsSync(require('path').join(__dirname, '..', 'vendor', 'scratch-vm', 'node_modules')))) { console.log('SKIP: scratch-vm dependencies not installed (cd vendor/scratch-vm && npm install --omit=dev --ignore-scripts, or set VM_PATH)'); process.exit(0); }
const VirtualMachine = require(VM_PATH);
const { start: startGithub, commits: ghCommits, SHA1: GH1, SHA3: GH3 } = require('./fakegithub');
const core = require('../src/core');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = 18900;

(async () => {
  let bad = 0; const chk = (c, m) => { console.log((c ? '  ✔ ' : '  ✖ ') + m); if (!c) bad++; };
  // ---- project on disk
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srth-int-'));
  const files = core.template.newProject();
  files.set('Sprite1/data.json', files.get('Sprite1/data.json').toString().replace('"variables": {}', '"variables": {"pasos": 0}'));
  files.set('Sprite1/code.srth', '# my comment\nwhen_green_flag_clicked\n    go_to_x(0)y(0)\n');
  core.writeFolder(dir, files);

  // ---- mocked GitHub (2 commits at start; the 3rd appears later)
  const gh = await startGithub(0, ghCommits.slice(1));
  process.env.SRTH_API = gh.url;
  const extTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srth-ext-')), progTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srth-prog-')), storeTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srth-store-'));
  const gstate = new Map();

  // ---- mocked vscode
  const cmds = {}, msgs = [], saveHandlers = [], diagStore = new Map();
  const vscode = {
    workspace: { workspaceFolders: [{ uri: { fsPath: dir } }], getConfiguration: () => ({ get: k => ({ port: PORT, autoStart: true, autoPush: true, allowedOrigins: ['https://scratch.mit.edu'], repo: 'JuanCrakYT/Scratch-Conversor', branch: 'main', programFolder: progTmp, checkUpdates: false })[k] }),
      onDidSaveTextDocument: f => { saveHandlers.push(f); return { dispose() {} }; }, onDidOpenTextDocument: () => ({}), onDidChangeTextDocument: () => ({}), onDidChangeWorkspaceFolders: () => ({}), onDidChangeConfiguration: () => ({}), textDocuments: [],
      createFileSystemWatcher: () => ({ onDidCreate: () => ({}), onDidChange: () => ({}), onDidDelete: () => ({}), dispose() {} }) },
    window: { createOutputChannel: () => ({ appendLine: m => process.env.V && console.log('   [ext]', m), dispose() {} }), createStatusBarItem: () => ({ show() {}, dispose() {} }),
      showInformationMessage: async m => { msgs.push(['info', m]); }, showErrorMessage: async m => { msgs.push(['error', m]); },
      showWarningMessage: async (m, ...a) => { msgs.push(['warn', m]); return a.find(x => typeof x === 'string'); }, setStatusBarMessage() {}, registerTreeDataProvider: () => ({ dispose() {} }), registerWebviewViewProvider: () => ({ dispose() {} }), withProgress: async (o, fn) => fn(), },
    ProgressLocation: { Notification: 15 },
    EventEmitter: class { constructor() { this.event = () => ({ dispose() {} }); } fire() {} }, TreeItem: class { constructor(l) { this.label = l; } }, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 }, ThemeIcon: class {},
    languages: { createDiagnosticCollection: () => ({ clear: () => diagStore.clear(), set: (u, l) => diagStore.set(u.toString(), l), delete: u => diagStore.delete(u.toString()), dispose() {} }), registerCompletionItemProvider: () => ({}), registerCodeActionsProvider: () => ({}), registerCodeLensProvider: () => ({}) },
    commands: { registerCommand: (id, fn) => { cmds[id] = fn; return { dispose() {} }; }, executeCommand: async () => {} },
    Uri: { file: p => ({ fsPath: p, toString: () => 'file://' + p }) }, Range: class { constructor(...a) { this.a = a; } },
    Diagnostic: class { constructor(r, m, s) { this.range = r; this.message = m; this.severity = s; } }, DiagnosticSeverity: { Error: 0, Information: 2 },
    StatusBarAlignment: { Left: 1 }, CodeActionKind: { QuickFix: "quickfix" }, CodeAction: class {}, CodeLens: class {}, ThemeColor: class {}, CompletionItemKind: {}, CompletionItem: class {}, SnippetString: class {},
  };
  const orig = Module._load;
  Module._load = function (req, ...r) { return req === 'vscode' ? vscode : orig.call(this, req, ...r); };
  const ext = require('../vscode-extension/extension.js');
  ext.activate({ subscriptions: [], extensionPath: extTmp, globalStorageUri: { fsPath: storeTmp }, globalState: { get: k => gstate.get(k), update: async (k, v) => gstate.set(k, v) } });
  await sleep(300);

  // ---- mocked browser: real VM + real addon userscript
  const aDir = path.join(__dirname, '../assets/scratch-addons/addons/srth-sync');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srth-addon-'));
  fs.writeFileSync(path.join(tmp, 'protocol.mjs'), fs.readFileSync(path.join(aDir, 'protocol.js')));
  fs.writeFileSync(path.join(tmp, 'debugger-bridge.mjs'), fs.readFileSync(path.join(aDir, 'debugger-bridge.js')));
  fs.writeFileSync(path.join(tmp, 'userscript.mjs'), fs.readFileSync(path.join(aDir, 'userscript.js'), 'utf8').replace('./protocol.js', './protocol.mjs').replace('./debugger-bridge.js', './debugger-bridge.mjs'));
  const vm = new VirtualMachine();
  await vm.loadProject(core.packFolder(core.readFolder(dir)).sb3);
  // a VM without a browser has no storage: hydrate the assets the way the real editor would
  { const zip = core.zip.readZip(core.packFolder(core.readFolder(dir)).sb3);
    for (const t of vm.runtime.targets) for (const a of [...t.sprite.costumes_, ...t.sprite.sounds]) {
      const name = a.md5 || `${a.assetId}.${a.dataFormat}`; a.asset = { assetId: a.assetId, dataFormat: a.dataFormat, data: zip.get(name) }; } }
  vm.start();
  const toasts = [];
  const flat = e => (e.textContent || '') + (e.children || []).map(flat).join('|');
  const mk = () => ({ style: {}, children: [], textContent: '', append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); return c; }, addEventListener() {}, remove() {} });
  global.document = { title: 'Scratch', body: { appendChild: e => toasts.push(flat(e)) }, createElement: mk, querySelector: () => null };
  const addon = { tab: { editorMode: 'editor', traps: { vm }, waitForElement: () => new Promise(() => {}), displayNoneWhileDisabled() {} },
    settings: { get: k => ({ port: PORT, autoconnect: true })[k], addEventListener() {} }, self: { disabled: false, addEventListener() {} } };
  const mod = await import(path.join(tmp, 'userscript.mjs'));
  mod.default({ addon, console, msg: k => k });
  for (let i = 0; i < 40 && !(await tryConn()); i++) await sleep(150);
  async function tryConn() { return cmdsReady(); }
  function cmdsReady() { return serverConnected(); }
  function serverConnected() { try { return global.__srv && global.__srv.connected; } catch { return false; } }
  await sleep(800);
  const sprite = () => vm.runtime.targets.find(t => t.sprite && t.sprite.name === 'Sprite1');

  console.log('1) saving a .srth -> it is sent to the browser automatically');
  fs.writeFileSync(path.join(dir, 'Sprite1/code.srth'), '# my comment\nwhen_green_flag_clicked\n    go_to_x(0)y(0)\n    repeat(4):\n        change_x_by(10)\n        change[pasos]by(1)\n');
  const doc = p => ({ uri: vscode.Uri.file(path.join(dir, p)), languageId: 'srth', getText: () => fs.readFileSync(path.join(dir, p), 'utf8') });
  saveHandlers.forEach(h => h(doc('Sprite1/code.srth')));
  await sleep(1200);
  vm.greenFlag(); await sleep(1500); vm.stopAll();
  chk(sprite().x === 40, `the new code runs in the VM (x=${sprite().x}, expected 40)`);
  chk(Object.values(sprite().variables).find(v => v.name === 'pasos').value === 4, 'variable pasos = 4');

  console.log('2) syntax error -> diagnostic, NOT sent');
  fs.writeFileSync(path.join(dir, 'Sprite1/code.srth'), 'when_green_flag_clicked\n    mover_fantasma(3)\n');
  saveHandlers.forEach(h => h(doc('Sprite1/code.srth')));
  await sleep(1000);
  const d = [...diagStore.values()].flat();
  chk(d.length > 0 && /Unrecognized block/.test(d[0].message), `diagnostic: "${d[0] && d[0].message}"`);
  chk(Object.keys(sprite().blocks._blocks).length > 5 && !Object.values(sprite().blocks._blocks).some(b => b.opcode === 'motion_xx'), 'the browser keeps the previous code');

  console.log('3) new variable used without declaring -> auto-declared in data.json');
  fs.writeFileSync(path.join(dir, 'Sprite1/code.srth'), '# my comment\nwhen_green_flag_clicked\n    set[vidas]to(3)  # vidas\n');
  saveHandlers.forEach(h => h(doc('Sprite1/code.srth')));
  await sleep(1000);
  chk(JSON.parse(fs.readFileSync(path.join(dir, 'Sprite1/data.json'))).variables.vidas === 0, 'data.json ahora declara "vidas"');
  chk(!!Object.values(sprite().variables).find(v => v.name === 'vidas'), 'variable "vidas" existe en el VM');

  console.log('4) Pull: browser changes come back to the files (comments are preserved)');
  fs.writeFileSync(path.join(dir, 'Sprite1/code.srth'), '# my comment\nwhen_green_flag_clicked\n    set[vidas]to(3)  # vidas\n');
  sprite().setXY(120, 55);
  await cmds['srth.pull']();
  const dj = JSON.parse(fs.readFileSync(path.join(dir, 'Sprite1/data.json')));
  chk(dj.position.x === 120 && dj.position.y === 55, `data.json has the browser position (${JSON.stringify(dj.position)})`);
  chk(fs.readFileSync(path.join(dir, 'Sprite1/code.srth'), 'utf8').startsWith('# my comment'), 'the .srth comment was kept (equivalent code)');

  console.log('5) Green Flag / Stop desde VS Code');
  fs.writeFileSync(path.join(dir, 'Sprite1/code.srth'), 'when_green_flag_clicked\n    set_y_to(77)\n');
  saveHandlers.forEach(h => h(doc('Sprite1/code.srth'))); await sleep(900);
  await cmds['srth.greenFlag'](); await sleep(500);
  chk(sprite().y === 77, `remote greenFlag ran the script (y=${sprite().y})`);
  await cmds['srth.stopAll']();

  console.log('7) Comments: trailing line -> block comment; own line -> note block');
  fs.writeFileSync(path.join(dir, 'Sprite1/code.srth'), '# loose\nwhen_green_flag_clicked\n    switch_costume_to("costume2")  # changes to costume2\\n- several lines\n    # own note\n    set_y_to(5)\n');
  saveHandlers.forEach(h => h(doc('Sprite1/code.srth'))); await sleep(1000);
  { const bl = Object.values(sprite().blocks._blocks), cm = Object.values(sprite().comments);
    const sw = bl.find(b => b.opcode === 'looks_switchcostumeto'), note = bl.find(b => b.opcode === 'procedures_call' && b.mutation.proccode === 'note');
    chk(sw && sw.comment && sprite().comments[sw.comment].text === 'changes to costume2\n- several lines', 'block comment with line breaks');
    chk(note && note.comment && sprite().comments[note.comment].text === 'own note', '"note" block with its comment');
    chk(cm.some(c => !c.blockId && c.text === 'loose'), 'loose comment without a block');
    chk(!bl.some(b => b.opcode === 'procedures_definition' && b.mutation && b.mutation.proccode === 'note'), '"note" is not defined (does nothing)'); }

  console.log('8) Pull from VS Code started from the browser');
  fs.writeFileSync(path.join(dir, 'Sprite1/code.srth'), 'when_green_flag_clicked  # VS Code version\n    set_y_to(33)\n');
  { const s = sprite(); for (const id of s.blocks.getScripts().slice()) s.blocks.deleteBlock(id); }
  await globalThis.__srthSyncPull('code'); await sleep(300);
  { const bl = Object.values(sprite().blocks._blocks), hat = bl.find(b => b.opcode === 'event_whenflagclicked');
    chk(bl.some(b => b.opcode === 'motion_sety'), 'Pull (code): the VS Code blocks reach the browser');
    chk(hat && hat.comment && sprite().comments[hat.comment].text === 'VS Code version', 'Pull (code): the comment too');
    chk(toasts.some(t => /pulledCode/.test(t)), 'the addon notifies with a toast'); }
  fs.writeFileSync(path.join(dir, 'Sprite1/costume3.svg'), fs.readFileSync(path.join(dir, 'Sprite1/costume1.svg')));
  await globalThis.__srthSyncPull('full'); await sleep(500);
  chk(sprite().sprite.costumes_.length === 3, `Pull (full): the new costume was auto-detected in the folder (${sprite().sprite.costumes_.length} costumes)`);
  chk(!/costumes/.test(fs.readFileSync(path.join(dir, 'Sprite1/data.json'), 'utf8')), 'data.json does not store costumes');
  // hydrate again so it can be exported
  chk(toasts.some(t => /pulledFull/.test(t)), 'toast for the full project');

  console.log('9) GitHub updates: commit notice, versions, install and roll back');
  await cmds['srth.checkUpdates'](); await sleep(200);
  chk(!toasts.some(t => /newCommit/.test(t)), 'first check: no notice (it only records the latest seen version)');
  gh.state.commits.unshift(ghCommits[0]);
  await cmds['srth.checkUpdates'](); await sleep(500);
  chk(toasts.some(t => /newCommit/.test(t)), 'new commit on GitHub -> notice in the browser');
  chk(msgs.some(m => /New commit/.test(m[1])), 'new commit -> notice in VS Code');
  const V = globalThis.__srthSyncVersions;
  const vi = await V.rpc('versions', {});
  chk(vi.commits.length === 3 && vi.latest.sha === GH3 && vi.installed === null, 'the browser asks for the version list');
  await V.installVersion(GH1); await sleep(300);
  chk(fs.readFileSync(path.join(extTmp, 'extension.js'), 'utf8') === '// v1' && fs.existsSync(path.join(progTmp, 'src/core/old.js')), 'installing from the browser (VS Code confirms) updates extension and program');
  chk(toasts.some(t => /installedOk/.test(t)), 'the browser reports the result');
  await V.installVersion(GH3); await sleep(300);
  const vi2 = await V.rpc('versions', {});
  chk(vi2.installed === GH3 && fs.readFileSync(path.join(extTmp, 'extension.js'), 'utf8') === '// v3', 'updates to the latest');
  await V.installVersion(GH1); await sleep(300);
  chk(fs.readFileSync(path.join(extTmp, 'extension.js'), 'utf8') === '// v1' && !fs.existsSync(path.join(progTmp, 'src/core/new.js')), 'roll back to an earlier version');
  chk(fs.existsSync(path.join(storeTmp, 'backups')) && fs.readdirSync(path.join(storeTmp, 'backups')).length >= 2, 'backups are kept');
  gh.close();

  console.log('6) Export .sb3 from the folder');
  chk(!!core.packFolder(core.readFolder(dir)).sb3.length, 'packFolder works after all the changes');
  console.log(bad ? `\n${bad} failure(s)` : '\nExtension ↔ addon ↔ real VM integration: ALL OK ✔');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
