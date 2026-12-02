'use strict';
// Prueba de ida y vuelta: sb3 -> bloques expandidos -> .srth -> compilar -> comparar estructuras canónicas
const fs = require('fs');
const path = require('path');
const sb3 = require('../src/core/sb3');
const { decompile } = require('../src/core/decompiler');
const { compileTarget } = require('../src/core/compiler');
const { canonical } = require('../src/core/canonical');

const file = process.argv[2];
if (!file) { console.error('uso: node tests/roundtrip.js project.json'); process.exit(2); }
const proj = JSON.parse(fs.readFileSync(file, 'utf8'));
let totalBad = 0;
for (const t of proj.targets) {
  const exp = sb3.expandBlocks(t.blocks);
  const { text, warnings } = decompile(exp, { isStage: t.isStage });
  const vars = {}, lists = {};
  for (const [id, v] of Object.entries(t.variables)) vars[v[0]] = { id };
  for (const [id, v] of Object.entries(t.lists)) lists[v[0]] = { id };
  const gv = {}, gl = {};
  if (!t.isStage) for (const [id, v] of Object.entries(proj.targets[0].variables)) gv[v[0]] = { id };
  if (!t.isStage) for (const [id, v] of Object.entries(proj.targets[0].lists)) gl[v[0]] = { id };
  const bc = {}; for (const [id, n] of Object.entries(proj.targets[0].broadcasts)) bc[n] = id;
  const res = compileTarget(text, { name: t.name, isStage: t.isStage, vars: t.isStage ? gv : vars, lists, globalVars: t.isStage ? vars : gv, globalLists: t.isStage ? lists : gl, broadcasts: bc, autoDeclare: false });
  const a = canonical(exp, t.comments), b = canonical(res.blocks, res.comments);
  const same = JSON.stringify(a) === JSON.stringify(b);
  console.log(`${t.name}: ${Object.keys(t.blocks).length} bloques, ${text.split('\n').length} líneas, errores=${res.errors.length}, advertencias=${warnings.length}, ${same ? 'IGUAL' : 'DIFERENTE'}`);
  if (res.errors.length) console.log(res.errors.slice(0, 5));
  if (!same) {
    totalBad++;
    const sa = new Set(a), sb = new Set(b);
    const onlyA = a.filter(x => !sb.has(x)), onlyB = b.filter(x => !sa.has(x));
    console.log(' scripts:', a.length, b.length, 'solo-orig:', onlyA.length, 'solo-nuevo:', onlyB.length);
    if (onlyA[0]) console.log(' A:', onlyA[0].slice(0, 400)); if (onlyB[0]) console.log(' B:', onlyB[0].slice(0, 400));
  }
  if (process.env.DUMP) fs.writeFileSync(path.join(process.env.DUMP, t.name + '.srth'), text);
}
process.exit(totalBad ? 1 : 0);
