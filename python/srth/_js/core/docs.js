'use strict';
// The program's docs/ files (README.md + LOGIC.md) are copied LOOSE into the root of each project (no docs/ folder).
const fs = require('fs');
const path = require('path');

// In the repo: src/core -> ../../docs ; in the packaged extension: core -> ../docs
function docsDir() {
  for (const c of [path.join(__dirname, '..', 'docs'), path.join(__dirname, '..', '..', 'docs')]) {
    try { if (fs.statSync(path.join(c, 'README.md')).isFile()) return c; } catch { /* next */ }
  }
  return null;
}
const MARK = '<!-- srth-docs -->';
/** Map<'file', Buffer> with the program's documents, ready to be copied LOOSE into the project root */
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
/** Adds the documents to a Map of project files (never overwrites a user's own file) */
function addDocs(files, overwrite) {
  for (const [k, v] of docsFiles()) { const cur = files.get(k); if (!cur || (overwrite && owned(Buffer.from(cur)))) files.set(k, v); }
  return files;
}
/** Updates the loose documents of a project folder. Only touches files that carry the program's marker. */
const LEGACY = ['LOGICA.md'];   // renamed docs: removed from projects when they still carry the marker
function syncDocs(dir) {
  let n = 0;
  for (const k of LEGACY) {
    const p = path.join(dir, k);
    let cur = null; try { cur = fs.readFileSync(p); } catch { /* does not exist */ }
    if (cur && owned(cur)) { try { fs.unlinkSync(p); n++; } catch { /* ignore */ } }
  }
  for (const [k, v] of docsFiles()) {
    const p = path.join(dir, k);
    let cur = null; try { cur = fs.readFileSync(p); } catch { /* does not exist */ }
    if (cur && (cur.equals(v) || !owned(cur))) continue;
    fs.writeFileSync(p, v); n++;
  }
  return n;
}
module.exports = { docsDir, docsFiles, addDocs, syncDocs, MARK };
