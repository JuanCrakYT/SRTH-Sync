// Regenera el catálogo de bloques dentro de docs/LOGICA.md (entre BLOCKS:START y BLOCKS:END) a partir de src/core/blocks.js
const fs = require('fs'), path = require('path');
const B = require('../src/core/blocks');
const file = path.join(__dirname, '..', 'docs', 'LOGICA.md');
const KIND = { hat: 'sombrero', stack: 'bloque', c: 'bloque en C', ccap: 'bloque en C (final)', cap: 'final', reporter: 'reportero', bool: 'booleano' };
const clean = p => p.replace(/\(([A-Z_0-9]+):[@$\w]+\)/g, '($1)').replace(/\[([A-Z_0-9]+):[@$\w]+\]/g, '[$1]');
let out = '';
const cats = [...new Set(B.DEFS.map(d => d.cat))];
for (const c of cats) {
  out += `\n### ${c}\n\n| Escribes | Tipo | Opcode Scratch |\n|---|---|---|\n`;
  for (const d of B.DEFS.filter(x => x.cat === c && !x.special)) out += `| \`${clean(d.pat)}\` | ${KIND[d.kind] || d.kind} | \`${d.op}\` |\n`;
}
out += '\n### Valores de los desplegables `[ ]`\n\n';
for (const [k, v] of Object.entries(B.ENUMS)) { const vals = Array.isArray(v) ? v : Object.keys(v); out += `* **${k}**: ${vals.slice(0, 100).map(x => '`' + x + '`').join(', ')}\n`; }
out += '\nOperadores y estructuras especiales: `if` / `else`, `repeat_until`, `wait_until`, `def`, operadores `+ - * / % == < > != <= >= and or not`, `note()`.\n';
let s = fs.readFileSync(file, 'utf8');
s = s.replace(/<!-- BLOCKS:START -->[\s\S]*<!-- BLOCKS:END -->/, `<!-- BLOCKS:START -->${out}<!-- BLOCKS:END -->`);
fs.writeFileSync(file, s);
console.log('✔ catálogo de bloques actualizado');
