'use strict';
// Los archivos de docs/ del programa (README.md + LOGICA.md) se copian SUELTOS a la raíz de cada proyecto (sin carpeta docs/).
const fs = require('fs');
const path = require('path');

// En el repo: src/core -> ../../docs ; en la extensión empaquetada: core -> ../docs
function docsDir() {
  for (const c of [path.join(__dirname, '..', 'docs'), path.join(__dirname, '..', '..', 'docs')]) {
    try { if (fs.statSync(path.join(c, 'README.md')).isFile()) return c; } catch { /* siguiente */ }
  }
  return null;
}
const MARK = '<!-- srth-docs -->';
/** Map<'archivo', Buffer> con los documentos del programa, listos para copiarse SUELTOS a la raíz del proyecto */
function docsFiles() {
  const m = new Map(), d = docsDir();
  if (!d) return m;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (!e.isFile()) continue;
    let t = fs.readFileSync(path.join(d, e.name), 'utf8');
    if (!t.startsWith(MARK)) t = MARK + '\n' + t;
    m.set(e.name, Buffer.from(t, 'utf8'));
  }
  return m;
}
const owned = (buf) => !!buf && buf.toString('utf8', 0, MARK.length) === MARK;
/** Añade los documentos a un Map de archivos de proyecto (nunca pisa un archivo propio del usuario) */
function addDocs(files, overwrite) {
  for (const [k, v] of docsFiles()) { const cur = files.get(k); if (!cur || (overwrite && owned(Buffer.from(cur)))) files.set(k, v); }
  return files;
}
/** Actualiza los documentos sueltos de una carpeta de proyecto. Solo toca archivos que lleven la marca del programa. */
function syncDocs(dir) {
  let n = 0;
  for (const [k, v] of docsFiles()) {
    const p = path.join(dir, k);
    let cur = null; try { cur = fs.readFileSync(p); } catch { /* no existe */ }
    if (cur && (cur.equals(v) || !owned(cur))) continue;
    fs.writeFileSync(p, v); n++;
  }
  return n;
}
module.exports = { docsDir, docsFiles, addDocs, syncDocs, MARK };
