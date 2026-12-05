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
    const o = {};
    if (mode === 'full' || mode === 'bar') { o.isWholeLine = true; o.borderStyle = 'solid'; o.borderColor = DARK[c]; o.borderWidth = '0 0 0 4px'; }
    if (mode === 'full') o.backgroundColor = P[c] + '30';
    if (mode === 'text') o.color = P[c];
    if (mode === 'bar') o.overviewRulerColor = P[c];
    t[c] = vscode.window.createTextEditorDecorationType(o);
  }
  t.__var = vscode.window.createTextEditorDecorationType({ color: P.data, fontWeight: 'bold' });
  t.__list = vscode.window.createTextEditorDecorationType({ color: P.list, fontWeight: 'bold' });
  t.__arg = vscode.window.createTextEditorDecorationType({ color: P.more, fontWeight: 'bold' });
  t.__op = vscode.window.createTextEditorDecorationType({ color: P.operators, fontWeight: 'bold' });
  return t;
}
function disposeTypes() { if (types) { for (const k of Object.keys(types)) types[k].dispose(); types = null; } }

/** lineOps: {line(1-based): opcode} from the compiler (may be partial when the file has errors) */
function apply(editor, core, lineOps) {
  const cfg = vscode.workspace.getConfiguration('srth');
  const mode = cfg.get('blockColors') || 'full';
  if (mode === 'off') { disposeTypes(); return; }
  if (!types || types.__mode !== mode) { disposeTypes(); types = makeTypes(mode); types.__mode = mode; }
  buildWordMap(core);
  const ranges = {};
  const add = (k, r) => (ranges[k] = ranges[k] || []).push(r);
  const doc = editor.document;
  for (let i = 0; i < doc.lineCount; i++) {
    const text = doc.lineAt(i).text;
    const code = text.replace(/(^|\s)(#|\/\/).*$/, '');
    if (!code.trim()) continue;
    const m = code.match(/^\s*(?:[A-Za-z_0-9]+\s*;\s*)?([A-Za-z_0-9]+)/);
    let cat = (lineOps && categoryOfOpcode(lineOps[i + 1])) || (m && WORD_CAT.get(m[1])) || null;
    const lead = code.match(/^(\s*)/)[1].length;
    if (cat) add(cat, new vscode.Range(i, lead, i, code.replace(/\s+$/, '').length));
    const rx = /\b(var|variables|list|lis|arg|param)\.("[^"]*"|[A-Za-z0-9_#]+)|(?<![A-Za-z0-9_])(\+|-|\*|\/|%|==|!=|<=|>=|<|>)(?![A-Za-z0-9_])|\b(and|or|not)\b/g;
    let x;
    while ((x = rx.exec(code))) {
      const r = new vscode.Range(i, x.index, i, x.index + x[0].length);
      if (x[1]) add(/^(list|lis)$/.test(x[1]) ? '__list' : /^(arg|param)$/.test(x[1]) ? '__arg' : '__var', r);
      else if (mode !== 'bar') add('__op', r);
    }
  }
  for (const k of Object.keys(types)) if (k !== '__mode') editor.setDecorations(types[k], ranges[k] || []);
}
module.exports = { apply, disposeTypes, P, categoryOfOpcode };
