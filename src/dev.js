'use strict';
// Developer commands (`scratch release`, `scratch sync`, `scratch test`, `scratch addon-pr`). They need a source checkout
// of the project; they work from the root folder or from any subfolder of it.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function findRoot(...starts) {
  for (const s of starts) {
    let d = path.resolve(s);
    for (;;) {
      if (fs.existsSync(path.join(d, 'tools', 'release.py')) && fs.existsSync(path.join(d, 'vscode-extension', 'package.json'))) return d;
      const up = path.dirname(d);
      if (up === d) break;
      d = up;
    }
  }
  return null;
}

function python() {
  const tries = process.platform === 'win32' ? [['py', ['-3']], ['python', []]] : [['python3', []], ['python', []]];
  for (const [cmd, pre] of tries) {
    const r = spawnSync(cmd, [...pre, '-c', 'import sys'], { stdio: 'ignore' });
    if (!r.error && r.status === 0) return [cmd, pre];
  }
  return null;
}

function run(cmd, args, cwd) {
  console.log(`> ${[cmd, ...args].join(' ')}   (in ${cwd})`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: false });
  if (r.error) { console.error('error: ' + r.error.message); return 1; }
  return r.status || 0;
}

/** Returns an exit code, or null if `cmd` is not a developer command. */
function dev(cmd, args) {
  if (!['release', 'sync', 'test', 'addon-pr'].includes(cmd)) return null;
  const root = findRoot(process.cwd(), __dirname);
  if (!root) { console.error(`error: "scratch ${cmd}" needs a checkout of the project (a folder with tools/release.py). Run it inside the project folder.`); return 1; }
  const node = process.execPath;
  if (cmd === 'sync') {
    return run(node, [path.join('tools', 'sync-extension.js')], root) || run(node, [path.join('tools', 'sync-python.js')], root);
  }
  if (cmd === 'test') {
    let code = 0;
    for (const t of ['language', 'link-control', 'run-plan', 'peers', 'updater', 'colors']) {
      if (fs.existsSync(path.join(root, 'tests', t + '.js'))) code = run(node, [path.join('tests', t + '.js')], root) || code;
    }
    const py = python();
    if (py) code = run(py[0], [...py[1], path.join('tests', 'python-lib.py')], root) || code;
    return code;
  }
  const py = python();
  if (!py) { console.error('error: Python 3 was not found in PATH.'); return 1; }
  if (cmd === 'release') return run(py[0], [...py[1], path.join('tools', 'release.py'), ...args], root);
  return run(py[0], [...py[1], path.join('tools', 'make-addon-pr.py'), ...args], root);   // addon-pr <ScratchAddons checkout>
}

module.exports = { dev, findRoot };
