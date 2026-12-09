#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const core = require('./core');
const { newProject } = require('./core/template');

const { readFolder, writeFolder } = require('./core/fsutil');
const die = m => { console.error('error: ' + m); process.exit(1); };

const USAGE = `SRTH Sync (.srth)
  unpack <file.sb3> [folder]       Convert a .sb3 into a project folder (.srth + assets)
  pack   <folder> [out.sb3]        Compile the folder and produce a .sb3
  check  <folder>                 Compile and report syntax errors (writes nothing)
  new    <folder>                 Create a new project with the standard structure
  run [file [line]] [--port N] [--hold]
                                   No arguments: start the linked Scratch project and keep running until this
                                   command is stopped (Ctrl+C / Code Runner's Stop button), which stops the project.
                                   With a file and a line on an event block (e.g. when_green_flag_clicked): run just
                                   that script. With only a file: run its green-flag scripts. (--hold keeps it attached.)
  green-flag [--port N]            Start the project in Scratch (requires a running serve)
  stop-all   [--port N]            Stop all scripts in Scratch (requires a running serve)
  check-updates                   Check whether a newer version is available
  versions                         List the latest GitHub commits (versions) and mark the installed one
  update [sha|latest]              Install a version (no argument = latest; an older commit = roll back)
  serve  <folder> [--port N] [--watch] [--pull]
                                   Localhost server for the browser addon
                                     --pull   on connect, pull the project from the browser into the folder
                                     --watch  on file save, send the change to the browser
Developer commands (inside the project checkout, from its root or any subfolder):
  release [--version X] [--installer] [--publish] [--pypi] [--no-vm] [--skip-tests] [--no-installer]
                                   Build dist/ (zip + .vsix with the Python wheel + wheel); same as tools/release.py
  root                             Print the project's source folder
  cd [--install|--uninstall]       Jump to it (needs a small shell function: run "scratch cd --install" once)
  sync                             Copy src/ into the VS Code extension and the Python package
  test                             Run the project's test suites
  addon-pr <ScratchAddons checkout>
                                   Apply the addon to a Scratch Addons checkout (ready for a PR)`;

/**
 * POST /control to the local server. With `hold`, the request stays open: the returned object has `done` (a promise
 * that settles when the connection closes) and `close()`; if this process dies, the server stops everything by itself.
 */
function sendControl(port, command, args = {}, hold = false) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ command, ...args, ...(hold ? { hold: true } : {}) });
    const req = http.request({
      hostname: '127.0.0.1', port, path: '/control', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      let settled = false;
      const fail = e => { if (!settled) { settled = true; reject(e); } };
      res.on('data', chunk => {
        data += chunk;
        if (hold && !settled && res.statusCode === 200) {
          try { const r = JSON.parse(data.split('\n')[0]); settled = true; resolve({ close: () => req.destroy(), done: new Promise(d => res.on('close', d)) }); return r; } catch { /* wait for the full line */ }
        }
      });
      res.on('end', () => {
        if (hold && settled) return;
        let result;
        try { result = JSON.parse(data); } catch { return fail(new Error(`Invalid response from the server (${res.statusCode})`)); }
        if (res.statusCode !== 200 || !result.ok) return fail(new Error(result.error || `The server answered ${res.statusCode}`));
        settled = true; resolve();
      });
    });
    req.on('error', e => reject(new Error(`Could not reach the local server: ${e.message}. Is VS Code running with the Scratch server started (or "scratch serve")?`)));
    req.end(body);
  });
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  const flags = {}, pos = [];
  for (let i = 0; i < rest.length; i++) { if (rest[i].startsWith('--')) { const k = rest[i].slice(2); flags[k] = k === 'port' && /^\d+$/.test(rest[i + 1] || '') ? rest[++i] : true; } else pos.push(rest[i]); }
  const nav = require('./dev').navigation(cmd, rest);
  if (nav !== null) process.exit(nav);
  const devCode = require('./dev').dev(cmd, rest);
  if (devCode !== null) process.exit(devCode);
  switch (cmd) {
    case 'unpack': {
      if (!pos[0]) die('missing .sb3 file');
      const out = pos[1] || path.basename(pos[0]).replace(/\.sb3$/i, '');
      if (fs.existsSync(out) && fs.readdirSync(out).length) die(`folder "${out}" already exists and is not empty`);
      const { files, warnings } = core.unpackSb3(fs.readFileSync(pos[0]));
      core.addDocs(files);
      writeFolder(out, files);
      warnings.forEach(w => console.warn('warning: ' + w));
      console.log(`✔ ${files.size} files written to ${out}/`);
      break;
    }
    case 'pack': {
      if (!pos[0]) die('missing project folder');
      const out = pos[1] || path.basename(path.resolve(pos[0])) + '.sb3';
      try { const { sb3 } = core.packFolder(readFolder(pos[0])); fs.writeFileSync(out, sb3); console.log(`✔ ${out} (${(sb3.length / 1e6).toFixed(2)} MB)`); }
      catch (e) { die(e.message); }
      break;
    }
    case 'check': {
      if (!pos[0]) die('missing project folder');
      const cp = core.compileProject(readFolder(pos[0]), { autoDeclare: false });
      cp.errors.forEach(e => console.log(`${e.file}:${e.line}: ${e.msg}`));
      console.log(cp.errors.length ? `✖ ${cp.errors.length} error(s)` : `✔ no errors (${cp.results.length} objects)`);
      process.exit(cp.errors.length ? 1 : 0);
      break;
    }
    case 'new': {
      if (!pos[0]) die('missing folder name');
      if (fs.existsSync(pos[0]) && fs.readdirSync(pos[0]).length) die('folder already exists and is not empty');
      writeFolder(pos[0], core.addDocs(newProject()));
      console.log(`✔ project created in ${pos[0]}/`);
      break;
    }
    case 'run': {
      const port = Number(flags.port) || 8765;
      if (!pos[0]) { // attached run: the project runs until this process ends
        const h = await sendControl(port, 'run', {}, true);
        console.log('▶ Running in Scratch. Stop this command (Ctrl+C / Stop button) to stop the project.');
        let stopping = false;
        const stop = async () => { if (stopping) return; stopping = true; try { await sendControl(port, 'stop-all'); } catch { /* the server also stops on disconnect */ } h.close(); console.log('■ Stopped'); process.exit(0); };
        for (const sg of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) { try { process.on(sg, stop); } catch { /* not available on this platform */ } }
        await h.done;
        console.log('The connection to the server was closed.');
        break;
      }
      const file = path.resolve(pos[0]);
      if (!fs.existsSync(file)) die(`file not found: ${pos[0]}`);
      let dir = path.dirname(file);
      while (!fs.existsSync(path.join(dir, 'stage.srth'))) { const up = path.dirname(dir); if (up === dir) die('no project found (no stage.srth in any parent folder)'); dir = up; }
      const line = pos[1] ? Number(pos[1]) : null;
      if (pos[1] && !(line >= 1)) die(`invalid line number: ${pos[1]}`);
      let plan;
      try { plan = core.run.planRun(readFolder(dir), path.relative(dir, file), line); } catch (e) { die(e.message); }
      let h = null;
      for (const id of plan.scripts) {
        if (flags.hold && !h) h = await sendControl(port, 'run-script', { target: plan.target, blockId: id }, true);
        else await sendControl(port, 'run-script', { target: plan.target, blockId: id });
      }
      console.log(`▶ ${plan.scripts.length} script(s) started in ${plan.target}` + (line ? ` (line ${line})` : ''));
      if (h) {
        const stop = async () => { try { await sendControl(port, 'stop-all'); } catch { /* ignore */ } h.close(); process.exit(0); };
        for (const sg of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) { try { process.on(sg, stop); } catch { /* ignore */ } }
        await h.done;
      }
      break;
    }
    case 'green-flag': case 'stop-all': {
      await sendControl(Number(flags.port) || 8765, cmd);
      console.log(cmd === 'green-flag' ? '✔ Green Flag sent' : '✔ Stop All sent');
      break;
    }
    case 'check-updates': {
      const U = core.updater, root = path.join(__dirname, '..');
      const repo = process.env.SRTH_REPO || U.DEFAULT_REPO, api = process.env.SRTH_API || U.DEFAULT_API;
      const stateFile = path.join(root, '.srth-state.json');
      const { commits } = await U.listCommits(repo, { api });
      if (!commits.length) die('no versions found on GitHub');
      const latest = commits[0], cur = U.installedSha(stateFile);
      if (cur === latest.sha) console.log(`✔ You already have the latest version (${latest.short})`);
      else if (!cur) console.log(`A version is available: ${latest.short} ${latest.message}\nNo installed version is recorded; use "versions" to list versions.`);
      else if (commits.some(c => c.sha === cur)) console.log(`An update is available: ${latest.short} ${latest.message}\nInstalled version: ${cur.slice(0, 7)}. Run "update" to install it.`);
      else console.log(`Latest published version: ${latest.short} ${latest.message}\nCould not confirm whether it is newer than the installed one (${cur.slice(0, 7)}), because that one is not among the latest commits.`);
      break;
    }
    case 'versions': case 'update': {
      const U = core.updater, root = path.join(__dirname, '..');
      const repo = process.env.SRTH_REPO || U.DEFAULT_REPO, api = process.env.SRTH_API || U.DEFAULT_API;
      const stateFile = path.join(root, '.srth-state.json');
      const { commits } = await U.listCommits(repo, { api });
      const cur = U.installedSha(stateFile);
      if (cmd === 'versions') {
        for (const c of commits) console.log(`${c.sha === cur ? '*' : ' '} ${c.short}  ${(c.date || '').slice(0, 10)}  ${c.message}`);
        console.log(cur ? `(* = installed)` : '(no installed version recorded)');
        break;
      }
      const want = !pos[0] || pos[0] === 'latest' ? commits[0] : commits.find(c => c.sha.startsWith(pos[0]));
      if (!want) die(`version "${pos[0]}" not found among the latest commits (use "versions")`);
      const r = await U.install(repo, want.sha, { api, programDir: root, extensionDir: path.join(root, 'vscode-extension'), backupDir: path.join(root, '.srth-backups'), stateFile, message: want.message });
      console.log(`✔ version ${want.short} "${want.message}" installed: ${r.changed} files changed, ${r.removed} removed${r.backup ? '\n  backup: ' + r.backup : ''}`);
      break;
    }
    case 'serve': {
      if (!pos[0]) die('missing project folder');
      const { LinkServer } = require('./server/link');
      const { buildApplyPayload } = require('./core/livepayload');
      const srv = new LinkServer({ port: Number(flags.port) || 8765, provider: {
        code: async () => buildApplyPayload(readFolder(pos[0])),
        full: async () => core.packFolder(readFolder(pos[0])).sb3,
      } });
      srv.on('pull', m => console.log(`← browser requested Pull (${m})`));
      const port = await srv.start();
      console.log(`Server on ws://127.0.0.1:${port}  (Ctrl+C to quit)`);
      const push = async only => {
        try { const { buildApplyPayload } = require('./core/livepayload'); const p = buildApplyPayload(readFolder(pos[0]), only); const r = await srv.apply(p.targets); console.log(`→ sent${only ? ' ' + only : ''} (${r.applied || p.targets.length} object(s))`); }
        catch (e) { console.error('✖ ' + (e.details ? e.details.map(x => `${x.file}:${x.line}: ${x.msg}`).join('\n') : e.message)); }
      };
      srv.on('hello', async h => {
        console.log(`✔ browser connected (${h.client || '?'} v${h.version || '?'})`);
        if (flags.pull) { try { const { files } = core.unpackSb3(await srv.pullSb3()); writeFolder(pos[0], files); core.syncDocs(pos[0]); console.log('← project pulled from the browser'); } catch (e) { console.error('✖ ' + e.message); } }
      });
      srv.on('disconnect', () => console.log('browser disconnected'));
      if (flags.watch) {
        let t; fs.watch(pos[0], { recursive: true }, (ev, f) => { if (!f || !/\.srth$|data\.json$/.test(f)) return; clearTimeout(t); t = setTimeout(() => push(), 250); });
      }
      await new Promise(() => {});
      break;
    }
    default: console.log(USAGE); process.exit(cmd ? 1 : 0);
  }
}
main(process.argv.slice(2)).catch(e => die(e.message));
