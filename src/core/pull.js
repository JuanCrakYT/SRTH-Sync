'use strict';
// Fusiona un proyecto traído del navegador con los archivos locales conservando comentarios/formato
// del código .srth cuando el código es semánticamente idéntico.
const { compileProject } = require('./project');
const { canonical } = require('./canonical');

function canonByTarget(files) {
  const out = new Map();
  try {
    const cp = compileProject(files, { autoDeclare: true });
    if (cp.errors.length) return null;
    for (const r of cp.results) out.set(r.t.codePath, JSON.stringify(canonical(r.res.blocks, r.res.comments)));
  } catch { return null; }
  return out;
}

/** Devuelve { write: Map<ruta, Buffer|string>, kept: [rutas de código conservadas] } */
function mergePull(oldFiles, newFiles) {
  const write = new Map(), kept = [];
  const oc = oldFiles.has('data.json') ? canonByTarget(oldFiles) : null;
  const nc = canonByTarget(newFiles);
  for (const [p, data] of newFiles) {
    const old = oldFiles.get(p);
    if (/\.srth$/.test(p) && old !== undefined && oc && nc && oc.get(p) && oc.get(p) === nc.get(p)) { kept.push(p); continue; }
    if (old !== undefined && Buffer.from(old).equals(Buffer.from(data))) continue;
    write.set(p, data);
  }
  return { write, kept };
}
module.exports = { mergePull };
