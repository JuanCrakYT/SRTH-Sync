'use strict';
// Keeps the `srth` Python library in sync with the extension: the .vsix bundles the matching wheel (python-lib/*.whl) and,
// when the extension version changes, it is installed with `pip install --no-deps --force-reinstall` so pygame / pygame-ce
// (whichever the user has) is never touched or replaced.
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

function wheelPath(extDir) {
  const d = path.join(extDir, 'python-lib');
  try { return fs.readdirSync(d).filter(f => f.endsWith('.whl')).sort().map(f => path.join(d, f)).pop() || null; } catch (e) { return null; }
}

const run = (cmd, args) => new Promise(res => {
  cp.execFile(cmd, args, { timeout: 180000, windowsHide: true }, (err, stdout, stderr) => res({ ok: !err, out: ((stdout || '') + (stderr || '')).trim() }));
});

async function findPython(custom) {
  const list = custom ? [[custom, []]] : (process.platform === 'win32' ? [['py', ['-3']], ['python', []]] : [['python3', []], ['python', []]]);
  for (const [cmd, pre] of list) {
    const r = await run(cmd, [...pre, '-c', 'import sys;print(sys.executable)']);
    if (r.ok && r.out) return { cmd, pre };
  }
  return null;
}

/** Returns {status: 'skipped'|'nopython'|'nowheel'|'ok'|'failed', message}. */
async function update(extDir, { python, log }) {
  const wheel = wheelPath(extDir);
  if (!wheel) return { status: 'nowheel', message: 'No bundled Python wheel in this extension build.' };
  const py = await findPython(python);
  if (!py) return { status: 'nopython', message: 'Python was not found (set "srth.python.path").' };
  const base = [...py.pre, '-m', 'pip', 'install', '--disable-pip-version-check'];
  // only the srth package itself, never its pygame requirement
  let r = await run(py.cmd, [...base, '--upgrade', '--force-reinstall', '--no-deps', wheel]);
  if (!r.ok) return { status: 'failed', message: r.out.split('\n').slice(-3).join(' ') };
  // the bundled Node runtime is the only real dependency; install it only when missing
  const has = await run(py.cmd, [...py.pre, '-c', 'import nodejs_wheel']);
  if (!has.ok) {
    r = await run(py.cmd, [...base, 'nodejs-wheel-binaries>=18']);
    if (!r.ok) return { status: 'failed', message: 'nodejs-wheel-binaries: ' + r.out.split('\n').slice(-2).join(' ') };
  }
  log && log('Python library updated from ' + path.basename(wheel));
  return { status: 'ok', message: path.basename(wheel) };
}

module.exports = { update, wheelPath, findPython };
