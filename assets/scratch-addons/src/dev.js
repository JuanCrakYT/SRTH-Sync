'use strict';
// Developer commands (`scratch release`, `scratch sync`, `scratch test`, `scratch addon-pr`). They need a source checkout
// of the project; they work from the root folder or from any subfolder of it.
const fs = require('fs');
const path = require('path');
const os = require('os');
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

// ---- `scratch cd`: a program cannot change its parent terminal's folder, so a tiny shell function does it.
const BEGIN = '# >>> srth-sync cd >>>', END = '# <<< srth-sync cd <<<';
const PS_FN = `${BEGIN}
function scratch {
  $app = Get-Command scratch -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $app) { Write-Error 'scratch was not found in PATH'; return }
  if ($args.Count -ge 1 -and $args[0] -eq 'cd' -and -not ($args -contains '--install' -or $args -contains '--uninstall')) {
    $p = & $app.Source root
    if ($LASTEXITCODE -eq 0 -and $p) { Set-Location -LiteralPath $p } else { Write-Error 'scratch cd: not inside (or linked to) the project source' }
  } else { & $app.Source @args }
}
${END}
`;
const SH_FN = `${BEGIN}
scratch() {
  if [ "$1" = "cd" ] && [ "$2" != "--install" ] && [ "$2" != "--uninstall" ]; then
    local p; p="$(command scratch root)" && cd "$p"
  else
    command scratch "$@"
  fi
}
${END}
`;
const strip = t => t.replace(new RegExp(`\\n?${BEGIN}[\\s\\S]*?${END}\\n?`, 'g'), '\n');

function profiles() {
  const home = os.homedir(), out = [];
  if (process.platform === 'win32') {
    const docs = path.join(home, 'Documents');
    for (const d of ['PowerShell', 'WindowsPowerShell']) out.push({ file: path.join(docs, d, 'Microsoft.PowerShell_profile.ps1'), fn: PS_FN });
  } else {
    for (const f of ['.bashrc', '.zshrc']) if (f === '.bashrc' || fs.existsSync(path.join(home, f))) out.push({ file: path.join(home, f), fn: SH_FN });
    out.push({ file: path.join(home, '.config', 'powershell', 'Microsoft.PowerShell_profile.ps1'), fn: PS_FN, onlyIfDir: true });
  }
  return out;
}

function installShell(remove) {
  for (const { file, fn, onlyIfDir } of profiles()) {
    if (onlyIfDir && !fs.existsSync(path.dirname(file))) continue;
    let cur = '';
    try { cur = fs.readFileSync(file, 'utf8'); } catch (e) { if (remove) continue; }
    const next = strip(cur).replace(/\s+$/, '') + (remove ? '' : '\n\n' + fn);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, next.replace(/^\s+/, '') + (remove ? '\n' : ''));
    console.log(`${remove ? 'removed from' : 'installed in'} ${file}`);
  }
  console.log(remove ? 'Open a new terminal.' : 'Done. Open a new terminal, then `scratch cd` jumps to the project folder.');
  return 0;
}

/** `scratch root` / `scratch cd [--install|--uninstall]`; returns an exit code or null. */
function navigation(cmd, args) {
  if (cmd !== 'root' && cmd !== 'cd') return null;
  if (cmd === 'cd' && (args.includes('--install') || args.includes('--uninstall'))) return installShell(args.includes('--uninstall'));
  const root = findRoot(process.cwd(), __dirname);
  if (!root) { console.error('error: the project source code was not found (no folder with tools/release.py above here).'); return 1; }
  console.log(root);
  if (cmd === 'cd') console.error('(a program cannot change your terminal\'s folder: run `scratch cd --install` once and open a new terminal, then `scratch cd` will jump there)');
  return 0;
}

module.exports = { dev, findRoot, navigation };
