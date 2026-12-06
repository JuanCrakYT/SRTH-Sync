'use strict';
const assert = require('assert');
const Module = require('module');
const vscode = {
  window: { createTextEditorDecorationType: o => ({ o, dispose() {} }) },
  workspace: { getConfiguration: () => ({ get: () => 'token' }) },
  Range: class { constructor(a, b, c, d) { this.l = a; this.s = b; this.e = d; } },
};
const orig = Module._load; Module._load = function (r, ...a) { return r === 'vscode' ? vscode : orig.call(this, r, ...a); };
const core = require('../src/core');
const colors = require('../vscode-extension/colors');

// call apply() on a tiny document and read back which characters got which colour
function paint(src, lineOps) {
  const lines = src.split('\n');
  const got = [];
  const editor = { document: { lineCount: lines.length, lineAt: i => ({ text: lines[i] }) }, setDecorations: (t, r) => { for (const x of r) got.push({ color: t.o.color || 'line', l: x.l, text: lines[x.l].slice(x.s, x.e) }); } };
  colors.disposeTypes(); colors.apply(editor, core, lineOps);
  return got;
}
const P = colors.P;
const has = (got, text, cat, line) => got.some(g => g.text === text && g.color === P[cat] && (line === undefined || g.l === line));

let g = paint('when_green_flag_clicked\n    move(10)steps\n    set[total]to(var.total + 1)\n    say("hi")\n    turn_right(sensing.timer)degrees', { 1: 'event_whenflagclicked', 2: 'motion_movesteps', 3: 'data_setvariableto' });
assert(has(g, 'when_green_flag_clicked', 'event', 0), 'hat');
assert(has(g, 'move', 'motion', 1) && has(g, 'steps', 'motion', 1) && has(g, '(', 'motion', 1), 'motion line parts');
assert(!g.some(g2 => g2.text === '10'), 'numbers are not painted (theme colour)');
assert(has(g, 'set', 'data', 2) && has(g, 'to', 'data', 2) && has(g, 'var.total', 'data', 2) && has(g, '+', 'operators', 2), 'variable line');
assert(has(g, 'say', 'looks', 3) && !g.some(x => x.text === '"hi"'), 'strings untouched');
assert(has(g, 'sensing.timer', 'sensing', 4) && has(g, 'turn_right', 'motion', 4) && has(g, 'degrees', 'motion', 4), 'nested reporter in its own colour');
// a nested block inside parentheses gets its own category while the outer label words keep the outer one
g = paint('set[x]to(join("a")(letter_1_of("b")))', { 1: 'data_setvariableto' });
assert(has(g, 'join', 'operators') && has(g, 'to', 'data'), 'nested head vs outer label');
// custom blocks
g = paint('def hop(n: str):\n    hop(3)\n', {});
assert(has(g, 'def', 'more', 0) && has(g, 'hop', 'more', 1), 'my blocks');
console.log('✔ token colours (Scratch palette)');
