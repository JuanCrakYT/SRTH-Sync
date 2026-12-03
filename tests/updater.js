'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const U = require('../src/core/updater');
const { start, SHA1, SHA2, SHA3 } = require('./fakegithub');
(async () => {
  let bad = 0; const chk = (c, m) => { console.log((c ? '  ✔ ' : '  ✖ ') + m); if (!c) bad++; };
  const g = await start(); const api = g.url;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srth-upd-'));
  const prog = path.join(tmp, 'prog'), ext = path.join(tmp, 'ext'), bk = path.join(tmp, 'bk'), st = path.join(tmp, 'state.json');
  fs.mkdirSync(path.join(prog, 'test'), { recursive: true }); fs.writeFileSync(path.join(prog, 'test/proyecto.txt'), 'MIO');
  const o = { api, programDir: prog, extensionDir: ext, backupDir: bk, stateFile: st };
  const rd = f => fs.readFileSync(f, 'utf8'), ex = f => fs.existsSync(f);

  const l = await U.listCommits('JuanCrakYT/Scratch-Conversor', { api });
  chk(l.commits.length === 3 && l.commits[0].sha === SHA3 && l.commits[0].message === 'Cambio 3' && l.commits[0].body === 'cuerpo 3' && l.commits[0].short === '3333333', 'lista de commits (mensaje, cuerpo, sha corto)');
  const l2 = await U.listCommits('JuanCrakYT/Scratch-Conversor', { api, etag: l.etag });
  chk(l2.notModified, 'ETag: sin cambios -> 304');
  let e1; try { await U.listCommits('mal repo', { api }); } catch (e) { e1 = e; } chk(!!e1, 'repositorio inválido rechazado');
  let e2; try { await U.install('a/b', 'zzz', o); } catch (e) { e2 = e; } chk(!!e2, 'sha inválido rechazado');

  let r = await U.install('JuanCrakYT/Scratch-Conversor', SHA1, { ...o, message: 'v1' });
  chk(rd(path.join(ext, 'extension.js')) === '// v1' && rd(path.join(prog, 'src/core/old.js')) === 'old' && rd(path.join(prog, 'docs/README.md')) === 'doc v1', 'instala v1 (extensión y programa)');
  chk(rd(path.join(prog, 'vscode-extension/extension.js')) === '// v1', 'el programa también recibe vscode-extension/');
  chk(rd(path.join(prog, 'test/proyecto.txt')) === 'MIO' && !ex(path.join(prog, '.gitignore')), 'no toca test/ ni dotfiles');
  chk(U.installedSha(st) === SHA1, 'registra la versión instalada');

  r = await U.install('JuanCrakYT/Scratch-Conversor', SHA2, o);
  chk(rd(path.join(ext, 'extension.js')) === '// v2' && rd(path.join(prog, 'src/core/new.js')) === 'new', 'actualiza a v2');
  chk(!ex(path.join(prog, 'src/core/old.js')), 'borra los archivos que ya no existen en v2');
  chk(r.backup && ex(r.backup), 'crea copia de seguridad');
  const man = JSON.parse(require('../src/core/zip').readZip(fs.readFileSync(r.backup)).get('manifest.json'));
  chk(man.from === SHA1 && man.to === SHA2 && man.files.some(f => f.endsWith('old.js')), 'la copia incluye lo reemplazado y lo borrado');
  chk(r.changed > 0 && U.installedSha(st) === SHA2, 'solo escribe lo que cambió');

  r = await U.install('JuanCrakYT/Scratch-Conversor', SHA1, o);
  chk(rd(path.join(ext, 'extension.js')) === '// v1' && ex(path.join(prog, 'src/core/old.js')) && !ex(path.join(prog, 'src/core/new.js')), 'retrocede a v1 (restaura y borra lo nuevo)');
  r = await U.install('JuanCrakYT/Scratch-Conversor', SHA2, o);
  const r2 = await U.install('JuanCrakYT/Scratch-Conversor', SHA2, o);
  chk(r2.changed === 0 && !r2.backup, 'reinstalar la misma versión no cambia nada');

  // solo extensión (sin carpeta del programa)
  const ext2 = path.join(tmp, 'ext2'); const r3 = await U.install('JuanCrakYT/Scratch-Conversor', SHA3, { api, extensionDir: ext2, backupDir: bk, stateFile: path.join(tmp, 's2.json') });
  chk(rd(path.join(ext2, 'extension.js')) === '// v3' && !ex(path.join(ext2, 'src')), 'solo extensión: no escribe el programa');
  let e3; try { await U.install('JuanCrakYT/Scratch-Conversor', '9'.repeat(40), o); } catch (e) { e3 = e; } chk(!!e3, 'versión inexistente -> error claro');
  g.close(); console.log(bad ? `✖ ${bad} fallos` : '✔ actualizador OK'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
