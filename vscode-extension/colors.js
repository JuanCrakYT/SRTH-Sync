'use strict';
// Colours the lines of .srth files like the Scratch editor (palette from scratch-blocks / scratch-gui).
const vscode = require('vscode');

const P = {
  motion: '#4C97FF', looks: '#9966FF', sound: '#CF63CF', event: '#FFBF00', control: '#FFAB19', sensing: '#5CB1D6',
  operators: '#59C059', data: '#FF8C1A', list: '#FF661A', more: '#FF6680', pen: '#0FBD8C', extension: '#0FBD8C',
};
const DARK = {   // the "tertiary" shade, used for the left bar
  motion: '#3373CC', looks: '#774DCB', sound: '#BD42BD', event: '#CC9900', control: '#CF8B17', sensing: '#2E8EB8',
  operators: '#389438', data: '#DB6E00', list: '#E64D00', more: '#FF3355', pen: '#0B8E69', extension: '#0B8E69',
};
const PREFIX = { motion: 'motion', looks: 'looks', sound: 'sound', event: 'event', control: 'control', sensing: 'sensing', operator: 'operators', pen: 'pen', procedures: 'more', argument: 'more' };

function categoryOfOpcode(op) {
  if (!op) return null;
  const pre = op.split('_')[0];
  if (pre === 'data') return /list/i.test(op) ? 'list' : 'data';
  if (PREFIX[pre]) return PREFIX[pre];
  return 'extension';
}

const WORD_CAT = new Map();
function buildWordMap(core) {
  if (WORD_CAT.size) return;
  const B = core.blocks;
  for (const d of B.DEFS) {
    const m = d.pat.match(/^[A-Za-z_0-9]+/);
    if (m && !WORD_CAT.has(m[0])) WORD_CAT.set(m[0], categoryOfOpcode(d.op));
  }
  for (const w of ['if', 'else', 'repeat', 'forever', 'repeat_until', 'wait_until']) WORD_CAT.set(w, 'control');
  WORD_CAT.set('def', 'more');
}

let types = null;
function makeTypes(mode) {
  const t = {};
  for (const c of Object.keys(P)) {
    if (mode === 'line') {
      t[c] = vscode.window.createTextEditorDecorationType({ isWholeLine: true, borderStyle: 'solid', borderColor: DARK[c], borderWidth: '0 0 0 4px', backgroundColor: P[c] + '30', overviewRulerColor: P[c] });
    } else {
      t[c] = vscode.window.createTextEditorDecorationType({ color: P[c] });
      t[c + '!'] = vscode.window.createTextEditorDecorationType({ color: P[c], fontWeight: 'bold' });
    }
  }
  return t;
}
function disposeTypes() { if (types) { for (const k of Object.keys(types)) if (k !== '__mode') types[k].dispose(); types = null; } }

// ------------------------------------------------------------------ tokenizer (one source line)
const REF = { var: 'data', variables: 'data', list: 'list', lis: 'list', arg: 'more', param: 'more' };
const CATPRE = { motion: 'motion', mot: 'motion', looks: 'looks', loo: 'looks', sound: 'sound', sou: 'sound', event: 'event', eve: 'event', control: 'control', con: 'control', sensing: 'sensing', sen: 'sensing', operators: 'operators', ope: 'operators', operator: 'operators', pen: 'pen' };
const OPS = ['==', '!=', '<=', '>=', '+', '-', '*', '/', '%', '<', '>'];

function tokenize(line) {
  const toks = [];
  let i = 0;
  const n = line.length;
  while (i < n) {
    const ch = line[i];
    if (ch === ' ' || ch === '\t') { i++; continue; }
    if (ch === '/' && line[i + 1] === '/') break;                       // private comment
    if (ch === '#') { if (/^#[0-9a-fA-F]{3,8}\b/.test(line.slice(i))) { const m = line.slice(i).match(/^#[0-9a-fA-F]+/)[0]; toks.push({ t: 'color', s: i, e: i + m.length }); i += m.length; continue; } break; }   // shared comment
    if (ch === '"') { let j = i + 1; while (j < n && line[j] !== '"') j += line[j] === '\\' ? 2 : 1; toks.push({ t: 'str', s: i, e: Math.min(n, j + 1) }); i = j + 1; continue; }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(line[i + 1] || ''))) { const m = line.slice(i).match(/^[0-9]*\.?[0-9]+(e[+-]?[0-9]+)?|^[0-9]+\./i)[0]; toks.push({ t: 'num', s: i, e: i + m.length }); i += m.length; continue; }
    if (/[A-Za-z_@]/.test(ch)) { const m = line.slice(i).match(/^[A-Za-z_@][A-Za-z0-9_]*/)[0]; toks.push({ t: 'id', s: i, e: i + m.length, x: m }); i += m.length; continue; }
    if (ch === '(' || ch === '[') { toks.push({ t: 'open', s: i, e: i + 1 }); i++; continue; }
    if (ch === ')' || ch === ']') { toks.push({ t: 'close', s: i, e: i + 1 }); i++; continue; }
    if (ch === '.') { toks.push({ t: 'dot', s: i, e: i + 1 }); i++; continue; }
    const op = OPS.find(o => line.startsWith(o, i));
    if (op) { toks.push({ t: 'op', s: i, e: i + op.length }); i += op.length; continue; }
    i++;
  }
  return toks;
}

/** returns [{s, e, cat, bold}] character ranges to colour in this line */
function colorLine(line, stmtCat, procs) {
  const toks = tokenize(line);
  const out = [];
  const add = (s, e, cat, bold) => { if (cat) out.push({ s, e, cat, bold: !!bold }); };
  const stack = [{ cat: stmtCat, open: null }];
  let prev = null;                    // previous significant token
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k], top = stack[stack.length - 1];
    if (tk.t === 'open') {
      stack.push({ cat: top.cat, open: tk });
      add(tk.s, tk.e, top.cat);
    } else if (tk.t === 'close') {
      const was = stack.length > 1 ? stack.pop() : top;
      add(tk.s, tk.e, was.cat);
    } else if (tk.t === 'op') {
      add(tk.s, tk.e, 'operators', true);
    } else if (tk.t === 'id') {
      const next = toks[k + 1], word = tk.x;
      const inField = top.open && line[top.open.s] === '[';
      const startsBlock = !inField && (!prev || prev.t === 'open' || prev.t === 'op' || (prev.t === 'id' && /^(and|or|not)$/.test(prev.x)));
      if (/^(and|or|not)$/.test(word)) { add(tk.s, tk.e, 'operators', true); }
      else if (/^(true|false)$/.test(word)) { /* leave to the grammar */ }
      else if (next && next.t === 'dot' && toks[k + 2] && (toks[k + 2].t === 'id' || toks[k + 2].t === 'str')) {
        const cat = REF[word] || CATPRE[word] || 'more';           // var.x / list.x / arg.x / function.param / motion.x_position
        add(tk.s, toks[k + 2].e, cat, true);
        k += 2;
        prev = toks[k];
        continue;
      } else if (/^[@]/.test(word) || word === 'def') { add(tk.s, tk.e, word === 'def' || word === '@proc' || word === '@warp' ? 'more' : 'control', true); }
      else if (startsBlock && WORD_CAT.has(word) && (!prev || stack.length > 1 || prev.t !== 'id')) {
        const cat = (!prev && stmtCat) ? stmtCat : WORD_CAT.get(word);
        top.cat = cat; add(tk.s, tk.e, cat, true);
      } else if (startsBlock && procs.has(word)) { top.cat = 'more'; add(tk.s, tk.e, 'more', true); }
      else add(tk.s, tk.e, top.cat);                               // label words: steps, to, by, of...
    } else if (tk.t === 'str' && !prev && toks[k + 1] && toks[k + 1].t === 'open') {
      add(tk.s, tk.e, 'more', true);                               // "custom block name"(...)
      stack[0].cat = 'more';
    }
    prev = tk;
  }
  return out;
}

/** lineOps: {line(1-based): opcode} from the compiler (may be partial when the file has errors) */
function apply(editor, core, lineOps) {
  const cfg = vscode.workspace.getConfiguration('srth');
  let mode = cfg.get('blockColors') || 'token';
  if (mode === 'full' || mode === 'bar' || mode === 'text') mode = mode === 'text' ? 'token' : 'line';
  if (mode === 'off') { disposeTypes(); return; }
  if (!types || types.__mode !== mode) { disposeTypes(); types = makeTypes(mode); types.__mode = mode; }
  buildWordMap(core);
  const doc = editor.document;
  const ranges = {};
  const add = (k, r) => (ranges[k] = ranges[k] || []).push(r);
  const procs = new Set();
  for (let i = 0; i < doc.lineCount; i++) {
    const m = doc.lineAt(i).text.match(/^\s*def\s+("([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))/);
    if (m) procs.add(m[2] || m[3]);
  }
  for (let i = 0; i < doc.lineCount; i++) {
    const text = doc.lineAt(i).text;
    const code = text.replace(/(^|\s)\/\/.*$/, '');
    if (!code.trim()) continue;
    const first = code.match(/^\s*(?:[A-Za-z_0-9]+\s*;\s*)?([A-Za-z_0-9]+)/);
    const cat = (lineOps && categoryOfOpcode(lineOps[i + 1])) || (first && (WORD_CAT.get(first[1]) || (procs.has(first[1]) ? 'more' : null))) || null;
    if (mode === 'line') {
      if (cat) add(cat, new vscode.Range(i, code.match(/^(\s*)/)[1].length, i, code.replace(/\s+$/, '').length));
      continue;
    }
    for (const r of colorLine(code, cat, procs)) add(r.cat + (r.bold ? '!' : ''), new vscode.Range(i, r.s, i, r.e));
  }
  for (const k of Object.keys(types)) if (k !== '__mode') editor.setDecorations(types[k], ranges[k] || []);
}
module.exports = { apply, disposeTypes, P, categoryOfOpcode, colorLine, tokenize };
