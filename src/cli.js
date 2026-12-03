#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const core = require('./core');
const { newProject } = require('./core/template');

const { readFolder, writeFolder } = require('./core/fsutil');
const die = m => { console.error('error: ' + m); process.exit(1); };

const USAGE = `Scratch Conversor (.srth)
  unpack <archivo.sb3> [carpeta]   Convierte un .sb3 en una carpeta de proyecto (.srth + assets)
  pack   <carpeta> [salida.sb3]    Compila la carpeta y genera un .sb3
  check  <carpeta>                 Compila y muestra errores de sintaxis (sin generar nada)
  new    <carpeta>                 Crea un proyecto nuevo con la estructura estándar
  green-flag [--port N]            Inicia el proyecto en Scratch (servidor serve activo)
  stop-all   [--port N]            Detiene todos los scripts en Scratch (servidor serve activo)
  check-updates                   Comprueba si hay una versión más reciente
  versions                         Lista los últimos commits de GitHub (versiones) y marca la instalada
  update [sha|latest]              Instala una versión (sin argumento = la última; un commit anterior = retroceder)
  serve  <carpeta> [--port N] [--watch] [--pull]
                                   Servidor localhost para el addon del navegador
                                     --pull   al conectar, trae el proyecto del navegador a la carpeta
                                     --watch  al guardar un archivo, lo envía al navegador`;

function sendControl(port, command) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ command });
    const req = http.request({
      hostname: '127.0.0.1', port, path: '/control', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let result;
        try { result = JSON.parse(data); } catch { return reject(new Error(`Respuesta inválida del servidor (${res.statusCode})`)); }
        if (res.statusCode !== 200 || !result.ok) return reject(new Error(result.error || `El servidor respondió ${res.statusCode}`));
        resolve();
      });
    });
    req.on('error', e => reject(new Error(`No se pudo conectar al servidor local: ${e.message}`)));
    req.end(body);
  });
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  const flags = {}, pos = [];
  for (let i = 0; i < rest.length; i++) { if (rest[i].startsWith('--')) { const k = rest[i].slice(2); flags[k] = /^\d+$/.test(rest[i + 1] || '') ? rest[++i] : true; } else pos.push(rest[i]); }
  switch (cmd) {
    case 'unpack': {
      if (!pos[0]) die('falta el archivo .sb3');
      const out = pos[1] || path.basename(pos[0]).replace(/\.sb3$/i, '');
      if (fs.existsSync(out) && fs.readdirSync(out).length) die(`la carpeta "${out}" ya existe y no está vacía`);
      const { files, warnings } = core.unpackSb3(fs.readFileSync(pos[0]));
      core.addDocs(files);
      writeFolder(out, files);
      warnings.forEach(w => console.warn('aviso: ' + w));
      console.log(`✔ ${files.size} archivos escritos en ${out}/`);
      break;
    }
    case 'pack': {
      if (!pos[0]) die('falta la carpeta del proyecto');
      const out = pos[1] || path.basename(path.resolve(pos[0])) + '.sb3';
      try { const { sb3 } = core.packFolder(readFolder(pos[0])); fs.writeFileSync(out, sb3); console.log(`✔ ${out} (${(sb3.length / 1e6).toFixed(2)} MB)`); }
      catch (e) { die(e.message); }
      break;
    }
    case 'check': {
      if (!pos[0]) die('falta la carpeta del proyecto');
      const cp = core.compileProject(readFolder(pos[0]), { autoDeclare: false });
      cp.errors.forEach(e => console.log(`${e.file}:${e.line}: ${e.msg}`));
      console.log(cp.errors.length ? `✖ ${cp.errors.length} error(es)` : `✔ sin errores (${cp.results.length} objetos)`);
      process.exit(cp.errors.length ? 1 : 0);
      break;
    }
    case 'new': {
      if (!pos[0]) die('falta el nombre de la carpeta');
      if (fs.existsSync(pos[0]) && fs.readdirSync(pos[0]).length) die('la carpeta ya existe y no está vacía');
      writeFolder(pos[0], core.addDocs(newProject()));
      console.log(`✔ proyecto creado en ${pos[0]}/`);
      break;
    }
    case 'green-flag': case 'stop-all': {
      await sendControl(Number(flags.port) || 8765, cmd);
      console.log(cmd === 'green-flag' ? '✔ Green Flag enviado' : '✔ Stop All enviado');
      break;
    }
    case 'check-updates': {
      const U = core.updater, root = path.join(__dirname, '..');
      const repo = process.env.SRTH_REPO || U.DEFAULT_REPO, api = process.env.SRTH_API || U.DEFAULT_API;
      const stateFile = path.join(root, '.srth-state.json');
      const { commits } = await U.listCommits(repo, { api });
      if (!commits.length) die('no se encontraron versiones en GitHub');
      const latest = commits[0], cur = U.installedSha(stateFile);
      if (cur === latest.sha) console.log(`✔ Ya tienes la última versión (${latest.short})`);
      else if (!cur) console.log(`Hay una versión disponible: ${latest.short} ${latest.message}\nNo hay una versión instalada registrada; usa "versions" para consultar las versiones.`);
      else if (commits.some(c => c.sha === cur)) console.log(`Hay una actualización disponible: ${latest.short} ${latest.message}\nVersión instalada: ${cur.slice(0, 7)}. Ejecuta "update" para instalarla.`);
      else console.log(`Última versión publicada: ${latest.short} ${latest.message}\nNo se pudo confirmar si es posterior a la instalada (${cur.slice(0, 7)}), porque no aparece entre los últimos commits.`);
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
        console.log(cur ? `(* = instalada)` : '(no hay versión instalada registrada)');
        break;
      }
      const want = !pos[0] || pos[0] === 'latest' ? commits[0] : commits.find(c => c.sha.startsWith(pos[0]));
      if (!want) die(`no encuentro la versión "${pos[0]}" entre los últimos commits (usa "versions")`);
      const r = await U.install(repo, want.sha, { api, programDir: root, extensionDir: path.join(root, 'vscode-extension'), backupDir: path.join(root, '.srth-backups'), stateFile, message: want.message });
      console.log(`✔ versión ${want.short} "${want.message}" instalada: ${r.changed} archivos cambiados, ${r.removed} borrados${r.backup ? '\n  copia de seguridad: ' + r.backup : ''}`);
      break;
    }
    case 'serve': {
      if (!pos[0]) die('falta la carpeta del proyecto');
      const { LinkServer } = require('./server/link');
      const { buildApplyPayload } = require('./core/livepayload');
      const srv = new LinkServer({ port: Number(flags.port) || 8765, provider: {
        code: async () => buildApplyPayload(readFolder(pos[0])),
        full: async () => core.packFolder(readFolder(pos[0])).sb3,
      } });
      srv.on('pull', m => console.log(`← el navegador pidió Pull (${m})`));
      const port = await srv.start();
      console.log(`Servidor en ws://127.0.0.1:${port}  (Ctrl+C para salir)`);
      const push = async only => {
        try { const { buildApplyPayload } = require('./core/livepayload'); const p = buildApplyPayload(readFolder(pos[0]), only); const r = await srv.apply(p.targets); console.log(`→ enviado${only ? ' ' + only : ''} (${r.applied || p.targets.length} objeto/s)`); }
        catch (e) { console.error('✖ ' + (e.details ? e.details.map(x => `${x.file}:${x.line}: ${x.msg}`).join('\n') : e.message)); }
      };
      srv.on('hello', async h => {
        console.log(`✔ navegador conectado (${h.client || '?'} v${h.version || '?'})`);
        if (flags.pull) { try { const { files } = core.unpackSb3(await srv.pullSb3()); writeFolder(pos[0], files); core.syncDocs(pos[0]); console.log('← proyecto traído del navegador'); } catch (e) { console.error('✖ ' + e.message); } }
      });
      srv.on('disconnect', () => console.log('navegador desconectado'));
      if (flags.watch) {
        let t; fs.watch(pos[0], { recursive: true }, (ev, f) => { if (!f || !/\.srth$|data\.json$/.test(f)) return; clearTimeout(t); t = setTimeout(() => push(), 250); });
      }
      await new Promise(() => {});
      break;
    }
    default: console.log(USAGE); process.exit(cmd ? 1 : 0);
  }
}
main(process.argv.slice(2)).catch(e => die(e.stack || e.message));
