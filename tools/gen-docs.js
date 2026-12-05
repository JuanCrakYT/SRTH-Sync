// Regenerates the block catalog inside docs/LOGIC.md (between BLOCKS:START and BLOCKS:END) from src/core/blocks.js
const fs = require('fs'), path = require('path');
const B = require('../src/core/blocks');
const file = path.join(__dirname, '..', 'docs', 'LOGIC.md');
const KIND = { hat: 'hat', stack: 'stack block', c: 'C block', ccap: 'C block (cap)', cap: 'cap', reporter: 'reporter', bool: 'boolean' };
const clean = p => p.replace(/\(([A-Z_0-9]+):[@$\w]+\)/g, '($1)').replace(/\[([A-Z_0-9]+):[@$\w]+\]/g, '[$1]');
let out = '';
const cats = [...new Set(B.DEFS.map(d => d.cat))];
for (const c of cats) {
  out += `\n### ${c}\n\n| You write | Kind | Scratch opcode |\n|---|---|---|\n`;
  for (const d of B.DEFS.filter(x => x.cat === c && !x.special)) out += `| \`${clean(d.pat)}\` | ${KIND[d.kind] || d.kind} | \`${d.op}\` |\n`;
}
out += '\n### Dropdown values `[ ]`\n\n';
for (const [k, v] of Object.entries(B.ENUMS)) { const vals = Array.isArray(v) ? v : Object.keys(v); out += `* **${k}**: ${vals.slice(0, 100).map(x => '`' + x + '`').join(', ')}\n`; }
out += '\nSpecial operators and structures: `if` / `else`, `repeat_until`, `wait_until`, `def`, the operators `+ - * / % == < > != <= >= and or not`, and `note()`.\n';
let s = fs.readFileSync(file, 'utf8');
s = s.replace(/<!-- BLOCKS:START -->[\s\S]*<!-- BLOCKS:END -->/, () => `<!-- BLOCKS:START -->${out}<!-- BLOCKS:END -->`);
fs.writeFileSync(file, s);
console.log('Block catalog updated');
