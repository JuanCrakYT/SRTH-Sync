'use strict';
const assert = require('assert');
const Module = require('module');
const fs = require('fs'), os = require('os'), path = require('path');
const calls = [];
const vscode = {
  window: { createTextEditorDecorationType: o => ({ o, dispose() {} }) },
  workspace: { getConfiguration: () => ({ get: () => 'full' }) },
  Range: class { constructor(a, b, c, d) { this.l = a; this.s = b; this.e = d; } },
};
const orig = Module._load; Module._load = function (r, ...a) { return r === 'vscode' ? vscode : orig.call(this, r, ...a); };
const core = require('../src/core');
const colors = require('../vscode-extension/colors');
const src = 'when_green_flag_clicked\n    move(10)steps\n    set[total]to(var.total + 1)\n    say("hi")\n';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'col-'));
core.newProject ? 0 : 0;
const lines = src.split('\n');
const doc = { lineCount: lines.length, lineAt: i => ({ text: lines[i] }) };
const got = {};
const editor = { document: doc, setDecorations: (t, r) => { for (const k of Object.keys(colors.__types || {})) {} got[t.o.color || t.o.borderColor + (t.o.backgroundColor || '')] = r.length; } };
colors.apply(editor, core, { 1: 'event_whenflagclicked', 2: 'motion_movesteps', 3: 'data_setvariableto' });
assert(got['#CC9900#FFBF0030'] === 1, 'event line'); assert(got['#3373CC#4C97FF30'] === 1, 'motion line');
assert(got['#DB6E00#FF8C1A30'] === 1, 'data line'); assert(got['#9966FF'.replace('#9966FF', '#774DCB') + '#9966FF30'] === 1, 'looks line (keyword fallback)');
console.log('✔ block colours (Scratch palette)');
