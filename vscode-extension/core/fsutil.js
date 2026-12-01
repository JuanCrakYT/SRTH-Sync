'use strict';
const fs = require('fs');
const path = require('path');
function readFolder(dir, overrides) {
  const files = new Map();
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(p, r); else files.set(r, fs.readFileSync(p));
    }
  };
  walk(dir, '');
  if (overrides) for (const [k, v] of overrides) files.set(k, v);
  return files;
}
function writeFolder(dir, files) {
  for (const [rel, data] of files) {
    const p = path.join(dir, ...rel.split('/'));
    if (!path.resolve(p).startsWith(path.resolve(dir) + path.sep)) throw new Error('Ruta insegura: ' + rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, data);
  }
}
module.exports = { readFolder, writeFolder };
