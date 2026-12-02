'use strict';
// sb3 real -> carpeta -> sb3 -> comparar (código, variables, listas, assets, monitores)
const fs = require('fs');
const path = require('path');
const core = require('../src/core');
const { readZip } = core.zip;
const sbPath = process.argv[2];
if (!sbPath) { console.error('uso: node test/full-roundtrip.js archivo.sb3'); process.exit(2); }
const t0 = Date.now();
const orig = fs.readFileSync(sbPath);
const { files, warnings } = core.unpackSb3(orig);
console.log(`unpack: ${files.size} archivos, ${warnings.length} advertencias (${Date.now() - t0} ms)`);
const t1 = Date.now();
const { sb3, project } = core.packFolder(files);
console.log(`pack: ${(sb3.length / 1e6).toFixed(1)} MB (${Date.now() - t1} ms)`);
const a = JSON.parse(readZip(orig).get('project.json').toString());
const b = JSON.parse(readZip(sb3).get('project.json').toString());
let bad = 0;
const chk = (c, m) => { if (!c) { bad++; console.log('FALLO:', m); } };
chk(a.targets.length === b.targets.length, 'número de targets');
for (const ta of a.targets) {
  const tb = b.targets.find(t => t.name === ta.name);
  chk(tb, 'falta target ' + ta.name); if (!tb) continue;
  const ca = core.canonical(core.sb3.expandBlocks(ta.blocks), ta.comments), cb = core.canonical(core.sb3.expandBlocks(tb.blocks), tb.comments);
  chk(JSON.stringify(ca) === JSON.stringify(cb), `código de ${ta.name}`);
  const vs = o => JSON.stringify(Object.values(o).sort((x, y) => String(x[0]).localeCompare(String(y[0]))));
  chk(vs(ta.variables) === vs(tb.variables), `variables de ${ta.name}`);
  chk(vs(ta.lists) === vs(tb.lists), `listas de ${ta.name}`);
  chk(JSON.stringify(Object.values(ta.broadcasts).sort()) === JSON.stringify(Object.values(tb.broadcasts).sort()), `broadcasts de ${ta.name}`);
  chk(JSON.stringify(ta.costumes.map(c => [c.name, c.md5ext, c.rotationCenterX, c.rotationCenterY, c.bitmapResolution])) === JSON.stringify(tb.costumes.map(c => [c.name, c.md5ext, c.rotationCenterX, c.rotationCenterY, c.bitmapResolution])), `disfraces de ${ta.name}`);
  chk(JSON.stringify(ta.sounds.map(c => [c.name, c.md5ext, c.rate, c.sampleCount])) === JSON.stringify(tb.sounds.map(c => [c.name, c.md5ext, c.rate, c.sampleCount])), `sonidos de ${ta.name}`);
  for (const k of ['x', 'y', 'size', 'direction', 'visible', 'draggable', 'rotationStyle', 'currentCostume', 'volume', 'layerOrder', 'tempo', 'videoState', 'videoTransparency', 'textToSpeechLanguage'])
    chk(JSON.stringify(ta[k]) === JSON.stringify(tb[k]), `${ta.name}.${k}: ${ta[k]} vs ${tb[k]}`);
}
chk(JSON.stringify(a.extensions) === JSON.stringify(b.extensions), 'extensiones');
const norm = m => JSON.stringify(m.map(x => ({ ...x, id: undefined })));
chk(norm(a.monitors) === norm(b.monitors), 'monitores (sin ids)');
// ids de monitores deben apuntar a una variable existente
const allIds = new Set(); b.targets.forEach(t => { Object.keys(t.variables).forEach(i => allIds.add(i)); Object.keys(t.lists).forEach(i => allIds.add(i)); });
chk(b.monitors.filter(m => m.opcode === 'data_variable' || m.opcode === 'data_listcontents').every(m => allIds.has(m.id)), 'ids de monitores resueltos');
const za = readZip(orig), zb = readZip(sb3);
const assetsA = [...za.keys()].filter(k => k !== 'project.json').sort(), assetsB = [...zb.keys()].filter(k => k !== 'project.json').sort();
chk(JSON.stringify(assetsA) === JSON.stringify(assetsB), `assets ${assetsA.length} vs ${assetsB.length}`);
console.log(bad ? `\n${bad} fallo(s)` : '\nTODO IGUAL ✔');
if (process.env.OUT) { fs.writeFileSync(process.env.OUT + '.sb3', sb3); }
process.exit(bad ? 1 : 0);
