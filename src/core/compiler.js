'use strict';
const B = require('./blocks');
const { parse, parseExpr, splitTop, readString, SrthError } = require('./parser');

const norm = s => String(s).trim().toLowerCase().replace(/-/g, '_');
const trimU = B.trimU;

function unquote(s) {
  s = s.trim();
  if (s[0] === '"' || s[0] === "'") { const r = readString(s, 0, 0); return r.value; }
  return s;
}
function bracketValue(s) { return unquote(s); }

// labels <-> proccode ---------------------------------------------------------
function proccodeFromLabels(labels, params) {
  const toks = [];
  labels.forEach((l, i) => { if (l !== '') toks.push(l); if (i < params.length) toks.push(params[i].bool ? '%b' : '%s'); });
  return toks.join(' ');
}
function labelsOfProccode(pc) {
  const parts = pc.split(/(%[sbn])/);
  const labels = [], args = [];
  let cur = '';
  for (const p of parts) {
    if (/^%[sbn]$/.test(p)) { labels.push(cur.trim()); cur = ''; args.push(p === '%b'); }
    else cur += p;
  }
  labels.push(cur.trim());
  return { labels, bools: args };
}
const labelKey = labels => labels.map(l => l.trim()).join('\u0001');

// Spacing taken from the editor-cleanup-plus addon: 40-unit grid, each script goes down (height + 1 cell) rounded to the
// grid, each column advances (width + 1 cell) rounded. Here heights/widths are ESTIMATED (there is no renderer),
// so an extra margin cell is also left so scripts never overlap.
const GRID = 40;
const snap = v => v + GRID - ((v + GRID / 2) % GRID);
function layout(tops, sizeOf) {
  let x = GRID / 2, y = GRID / 2, colW = 0;
  const MAXY = 3000;
  for (const t of tops) {
    const { h, w } = sizeOf(t);
    if (y > GRID / 2 && y + h > MAXY) { x = snap(x + colW + GRID * 2); y = GRID / 2; colW = 0; }
    t.x = x; t.y = y;
    y = snap(y + h + GRID * 2);
    colW = Math.max(colW, w);
  }
}

const NOTE_FN = { labels: ['note'], params: [], proccode: 'note', warp: false, argIds: [], implicit: 'note' };
// "unofficial" functions that need no definition: note() and the Debugger addon blocks
const IMPLICIT = new Map([NOTE_FN, ...B.EXT.DEBUGGER].map(f => [labelKey(f.labels), f]));

class Compiler {
  constructor(opts) {
    this.o = opts;
    this.blocks = {};
    this.errors = [];
    this.warnings = [];
    this.n = 0;
    this.funcs = new Map();
    this.curDef = null;
    this.declared = { vars: [], lists: [], broadcasts: [] };
    this.comments = {};
    this.looseComments = [];
    this.salt = opts.salt || 'q';
    this.lineOps = {};   // line number -> opcode (used by the editor to colour lines like Scratch)
  }
  id() { return `${this.salt}${(this.n++).toString(36)}`; }
  err(msg, line) { throw new SrthError(msg, line); }
  mk(opcode, o = {}) {
    const id = this.id();
    const b = { id, opcode, inputs: o.inputs || {}, fields: o.fields || {}, next: null, topLevel: !!o.topLevel, parent: o.parent || null, shadow: !!o.shadow };
    if (o.mutation) b.mutation = o.mutation;
    this.blocks[id] = b;
    return b;
  }
  // ---------- variables ----------
  varRef(name, type, line) {
    const o = this.o;
    const tbl = type === 'list' ? 'lists' : 'vars';
    let r = (o[tbl] && o[tbl][name]) || (o['global' + (type === 'list' ? 'Lists' : 'Vars')] && o['global' + (type === 'list' ? 'Lists' : 'Vars')][name]);
    if (!r) {
      if (!o.autoDeclare) this.err(`${type === 'list' ? 'List' : 'Variable'} "${name}" is not declared (add it to data.json)`, line);
      const id = o.idFor(o.name, o.isStage ? 'global' : 'local', name, type);
      r = { id };
      (o.isStage ? o['global' + (type === 'list' ? 'Lists' : 'Vars')] : o[tbl])[name] = r;
      this.declared[tbl].push({ name, id, target: o.name, global: !!o.isStage });
      this.warnings.push({ line, msg: `${type === 'list' ? 'List' : 'Variable'} "${name}" declared automatically` });
    }
    return r.id;
  }
  broadcastId(name) {
    const m = this.o.broadcasts;
    if (!m[name]) { m[name] = this.o.idFor('Stage', 'broadcast', name, 'broadcast_msg'); this.declared.broadcasts.push({ name, id: m[name] }); }
    return m[name];
  }
  // ---------- chunk resolution ----------
  resolve(node) {
    if (node.k !== 'chunk') return node;
    if (node._r) return node._r;
    return (node._r = this.resolveChunk(node));
  }
  resolveChunk(node) {
    const line = node.line;
    let segs = node.segs.slice();
    let cat = null, prefix = null;
    const f = segs[0];
    if (f && f.t === 'w') {
      const m = /^([A-Za-z][A-Za-z0-9_]*)\.([\s\S]*)$/.exec(f.s);
      if (m) {
        const p = m[1].toLowerCase();
        const isParam = !!(this.curDef && this.curDef.names.includes(m[1]));
        // a parameter named like a category/extension is only a category if the block exists in it
        const catHit = B.CATS[p] && !(isParam && !(B.BY_SIG[norm(trimU(m[2]))] || []).some(d => d.cat === B.CATS[p]) && B.CATS[p] !== 'variables' && B.CATS[p] !== 'list' && B.CATS[p] !== 'debugger');
        if (catHit || ['arg', 'param', 'fun', 'func', 'function', 'raw'].includes(p) || isParam) {
          prefix = p;
          cat = catHit ? B.CATS[p] : null;
          if (cat && cat[0] === '?') this.err(`"${p}" could be ${cat.slice(1).split('/').join(' or ')}: write the full extension name`, line);
          if (isParam && !catHit) prefix = 'arg';
          if (m[2]) segs[0] = { t: 'w', s: m[2] }; else segs.shift();
        }
      }
    }
    const single = segs.length === 1 && (segs[0].t === 'w' || segs[0].t === 's') ? segs[0].s : (segs.length === 1 && segs[0].t === 's' ? segs[0].s : null);
    if (prefix === 'arg' || prefix === 'param') {
      if (single === null) this.err('Invalid argument reference', line);
      return { k: 'arg', name: single, line };
    }
    if (prefix === 'raw') return { k: 'raw', segs, line };
    if (cat === 'variables' && single !== null) return { k: 'var', name: single, line };
    if (cat === 'list' && single !== null && !B.BY_SIG[norm(trimU(single))]) return { k: 'list', name: single, line };
    // built-in block
    if (prefix !== 'fun' && prefix !== 'func' && prefix !== 'function') {
      const sig = segs.map(s => s.t === 'g' ? '@' : trimU(s.s).toLowerCase()).filter(s => s !== '').join('|');
      let cands = (B.BY_SIG[sig] || []).slice();
      if (cat) cands = cands.filter(d => d.cat === cat);
      cands = cands.filter(d => segs.filter(s => s.t === 'g').length === d.slots.length && !segs.some(s => s.t === 's'));
      if (cands.length > 1) {
        const gs = segs.filter(s => s.t === 'g');
        const score = d => d.slots.reduce((a, sl, i) => a + (sl.br === gs[i].br ? 1 : 0), 0);
        const max = Math.max(...cands.map(score));
        cands = cands.filter(d => score(d) === max);
      }
      if (cands.length > 1) {
        const gs = segs.filter(s => s.t === 'g');
        const ok = cands.filter(d => d.slots.every((sl, i) => {
          if (!sl.type.startsWith('$')) return true;
          return norm(bracketValue(gs[i].s)) in B.ENUMS[sl.type.slice(1)];
        }));
        if (ok.length) cands = ok;
      }
      if (cands.length > 1 && !cat) {
        // no prefix: use the dropdown value to decide; if still ambiguous, error
        this.err(`Ambiguous block "${sig}": use a category prefix (${cands.map(c => c.cat).join('/')}.)`, line);
      }
      if (cands.length >= 1) return { k: 'block', def: cands[0], args: segs.filter(s => s.t === 'g').map(g => ({ br: g.br, s: g.s })), line };
      if (single !== null && cat && !prefix) { /* nada */ }
      if (cat === 'debugger') { const f = this.matchFunc(segs, line, true); if (f) return f; }
      if (cat && cat !== 'variables' && cat !== 'list' && !this.o.unofficial) this.err(`Unrecognized block "${prefix}.${sig.replace(/\|/g, '_')}"` + this.suggest(cat, sig), line);
    }
    // custom function
    const fn = this.matchFunc(segs, line);
    if (fn) return fn;
    if (prefix === 'list' || prefix === 'lis') return { k: 'list', name: single, line };
    if (single !== null && !prefix) return { k: 'word', s: single, line };
    if (prefix === 'fun' || prefix === 'func' || prefix === 'function') this.err('Undefined function', line);
    if (this.o.unofficial) return this.unofficialCall(segs, line);
    this.err(`Unrecognized block "${segs.map(s => s.t === 'g' ? s.br + s.s + (s.br === '(' ? ')' : ']') : s.s).join('')}"`, line);
  }
  // suggestions for an unrecognized block in a category
  suggest(cat, sig) {
    const first = sig.split('|')[0];
    const near = B.DEFS.filter(d => d.cat === cat && !d.special).map(d => d.pat.replace(/\(([A-Z_0-9]+):[@$\w]+\)/g, '(…)').replace(/\[([A-Z_0-9]+):[@$\w]+\]/g, '[…]'));
    const pick = near.filter(p => p.toLowerCase().includes(first.slice(0, 4))).slice(0, 4);
    return pick.length ? `. Did you mean: ${pick.join(' · ')}?` : '';
  }
  // "unofficial" function (no definition): compiled as a call to a custom block
  unofficialCall(segs, line) {
    const L = [''], A = [];
    for (const s of segs) {
      if (s.t === 'g') { (s.s.trim() === '' ? [] : splitTop(s.s, line)).forEach(it => { A.push({ br: s.br, s: it }); L.push(''); }); }
      else L[L.length - 1] += s.s;
    }
    const params = A.map(() => ({ name: 'arg', bool: false }));
    const fn = { labels: L.map(x => x.trim()), params, proccode: proccodeFromLabels(L.map(x => x.trim()), params), warp: false, argIds: A.map(() => this.id()), unofficial: true };
    return { k: 'call', fn, args: A, line };
  }
  matchFunc(segs, line, onlyImplicit) {
    // rebuild labels with the correct sequence
    const L = [''], A = [];
    for (const s of segs) {
      if (s.t === 'g') {
        const items = s.s.trim() === '' ? [] : splitTop(s.s, line);
        items.forEach(it => { A.push({ br: s.br, s: it }); L.push(''); });
      } else L[L.length - 1] += s.s;
    }
    let fn = onlyImplicit ? null : this.funcs.get(labelKey(L));
    if (!fn) fn = IMPLICIT.get(labelKey(L)) || null;
    if (!fn) return null;
    return { k: 'call', fn, args: A, line };
  }
  // ---------- literals and shadows ----------
  shadowPrim(slotType, value, parent) {
    const [op, fname] = B.NUMTYPE[slotType] || B.NUMTYPE.text;
    return this.mk(op, { shadow: true, parent, fields: { [fname]: { name: fname, value: String(value) } } });
  }
  menuShadow(menu, value, parent) {
    const fld = { name: menu.field, value };
    if (menu.broadcast) { fld.id = this.broadcastId(value); fld.variableType = 'broadcast_msg'; }
    return this.mk(menu.op, { shadow: true, parent, fields: { [menu.field]: fld } });
  }
  // strict extension menus: accepts the exact label, the internal value or a variant (case, _ for space)
  menuMatch(menu, raw) {
    const s = String(raw);
    if (Object.prototype.hasOwnProperty.call(menu.vals, s)) return menu.vals[s];
    const nk = x => String(x).trim().toLowerCase().replace(/[\s_-]+/g, '_');
    for (const [k, v] of Object.entries(menu.vals)) if (nk(k) === nk(s)) return v;
    for (const v of Object.values(menu.vals)) if (String(v) === s || nk(v) === nk(s)) return v;
    return undefined;
  }
  menuValue(menu, raw, quoted, line) {
    if (menu.strict) {
      const v = this.menuMatch(menu, raw);
      if (v !== undefined) return v;
      if (this.o.unofficial) return raw;
      const opts = Object.keys(menu.vals);
      this.err(`Invalid option "${raw}" for ${menu.name}. Options: ${opts.slice(0, 30).map(o => /^[A-Za-z_][A-Za-z0-9_]*$/.test(o) ? o : JSON.stringify(o)).join(', ')}${opts.length > 30 ? ', …' : ''}`, line);
    }
    if (quoted) return raw;
    const k = norm(raw);
    if (menu.vals && Object.prototype.hasOwnProperty.call(menu.vals, k)) return menu.vals[k];
    return raw;
  }
  // returns {block, shadow} for an input slot
  input(slot, arg, parent, line) {
    const type = slot.type;
    if (type === 'bool') {
      let node = this.argNode(arg, line);
      if (node.k === 'empty') return null;
      const bid = this.expr(node, 'bool', parent);
      return { name: slot.name, block: bid, shadow: null };
    }
    if (type.startsWith('@')) return this.menuInput(slot, B.MENUS[type.slice(1)], arg, parent, line);
    let node = this.argNode(arg, line);
    const lit = this.literal(node, type);
    if (lit !== undefined && (type === 'note' || type === 'matrix')) this.checkSpecial(type, lit, line);
    if (lit !== undefined) { const sh = this.shadowPrim(type, lit, parent); return { name: slot.name, block: sh.id, shadow: sh.id }; }
    const bid = this.expr(node, type, parent);
    const sh = this.shadowPrim(type, type === 'color' ? '#000000' : '', parent);
    return { name: slot.name, block: bid, shadow: sh.id };
  }
  checkSpecial(type, lit, line) {
    if (type === 'note') {
      const n = Number(lit);
      if (lit === '' || !Number.isFinite(n)) this.err(`The note must be a number between 0 and 132 (got "${lit}")`, line);
      if (n < 0 || n > 132) this.err(`Note ${lit} out of range: Scratch's piano goes from 0 to 132`, line);
    } else if (type === 'matrix') {
      if (!/^[01]{25}$/.test(String(lit).replace(/\s+/g, ''))) this.err('The micro:bit display is 5x5: write 25 digits of 0/1 (for example "0101011111111110111000100")', line);
    }
  }
  argNode(arg, line) {
    if (arg.br === '[') { const v = unquote(arg.s); return { k: 'str', s: v, line, bare: true }; }
    return arg.node || (arg.node = this.resolveDeep(parseExpr(arg.s, line)));
  }
  resolveDeep(n) { return n; }
  literal(node, slotType) {
    node = this.resolve(node);
    switch (node.k) {
      case 'num': return node.raw;
      case 'str': return node.s;
      case 'bool': return String(node.v);
      case 'color': return node.raw;
      case 'empty': return '';
      case 'word': this.err(`"${node.s}" is not a value; use quotes for text or var./arg. for variables`, node.line);
    }
    return undefined;
  }
  menuInput(slot, menu, arg, parent, line) {
    let node;
    if (arg.br === '[') node = { k: 'str', s: unquote(arg.s), quoted: /^["']/.test(arg.s.trim()), line };
    else if (menu.strict && /^[A-Za-z_]\w*$/.test(arg.s.trim()) && this.menuMatch(menu, arg.s.trim()) !== undefined) node = { k: 'str', s: arg.s.trim(), quoted: false, line };
    else {
      node = this.resolve(this.argNode(arg, line));
      if (node.k === 'word') node = { k: 'str', s: node.s, quoted: false, line };
      else if (node.k === 'str') node.quoted = true;
    }
    if (['str', 'num', 'empty', 'bool'].includes(node.k)) {
      let v = node.k === 'str' ? node.s : node.k === 'num' ? node.raw : node.k === 'bool' ? String(node.v) : '';
      v = this.menuValue(menu, v, node.k === 'str' && node.quoted, line);
      const sh = this.menuShadow(menu, v, parent);
      return { name: slot.name, block: sh.id, shadow: sh.id };
    }
    const bid = this.expr(node, 'text', parent);
    const sh = this.menuShadow(menu, menu.broadcast ? 'message1' : menu.def, parent);
    return { name: slot.name, block: bid, shadow: sh.id };
  }
  // creates a block for a non-literal expression; returns its id
  expr(node, slotType, parent) {
    node = this.resolve(node);
    switch (node.k) {
      case 'block': return this.block(node, parent).id;
      case 'bin': return this.binop(node, parent);
      case 'not': {
        const b = this.mk('operator_not', { parent });
        const inp = this.boolIn('OPERAND', node.e, b.id); if (inp) b.inputs.OPERAND = inp;
        return b.id;
      }
      case 'var': { const id = this.varRef(node.name, 'var', node.line); return this.mk('data_variable', { parent, fields: { VARIABLE: { name: 'VARIABLE', value: node.name, id, variableType: '' } } }).id; }
      case 'list': { const id = this.varRef(node.name, 'list', node.line); return this.mk('data_listcontents', { parent, fields: { LIST: { name: 'LIST', value: node.name, id, variableType: 'list' } } }).id; }
      case 'arg': {
        if (!this.curDef) this.err(`"arg.${node.name}" outside a function`, node.line);
        const p = this.curDef.params.find(q => q.name === node.name);
        if (!p) this.err(`The function has no parameter "${node.name}"`, node.line);
        return this.mk(p.bool ? 'argument_reporter_boolean' : 'argument_reporter_string_number', { parent, fields: { VALUE: { name: 'VALUE', value: node.name } } }).id;
      }
      case 'bool': { // true/false as a condition
        const b = this.mk('operator_equals', { parent });
        const a = this.shadowPrim('text', '1', b.id), c = this.shadowPrim('text', node.v ? '1' : '0', b.id);
        b.inputs.OPERAND1 = { name: 'OPERAND1', block: a.id, shadow: a.id }; b.inputs.OPERAND2 = { name: 'OPERAND2', block: c.id, shadow: c.id };
        return b.id;
      }
      case 'call': this.err(`"${node.fn.labels.join(' ')}" is a command-type function; it does not return a value`, node.line);
      case 'raw': return this.rawBlock(node, parent).id;
      case 'num': case 'str': case 'color': case 'empty':
        this.err('Expected a condition (boolean), not a literal value', node.line);
      case 'word': this.err(`"${node.s}" is not valid here`, node.line);
    }
    this.err('Unsupported expression', node.line);
  }
  boolIn(name, node, parent) {
    node = this.resolve(node);
    if (node.k === 'empty') return null;
    const id = this.expr(node, 'bool', parent);
    return { name, block: id, shadow: null };
  }
  valIn(name, node, parent, type) {
    node = this.resolve(node);
    const lit = this.literal(node, type);
    if (lit !== undefined) { const sh = this.shadowPrim(type, lit, parent); return { name, block: sh.id, shadow: sh.id }; }
    const bid = this.expr(node, type, parent);
    const sh = this.shadowPrim(type, type === 'color' ? '#000000' : '', parent);
    return { name, block: bid, shadow: sh.id };
  }
  binop(node, parent) {
    let op = node.op, l = node.l, r = node.r;
    let wrapNot = null;
    if (op === '!=') { op = '=='; wrapNot = 1; }
    if (op === '<=') { op = '>'; wrapNot = 1; }
    if (op === '>=') { op = '<'; wrapNot = 1; }
    let outer = null;
    if (wrapNot) outer = this.mk('operator_not', { parent });
    const [opcode, a, b2] = B.BINOPS[op];
    const blk = this.mk(opcode, { parent: outer ? outer.id : parent });
    const t = B.OPSLOT[opcode];
    if (t === 'bool') {
      const i1 = this.boolIn(a, l, blk.id), i2 = this.boolIn(b2, r, blk.id);
      if (i1) blk.inputs[a] = i1; if (i2) blk.inputs[b2] = i2;
    } else {
      blk.inputs[a] = this.valIn(a, l, blk.id, t); blk.inputs[b2] = this.valIn(b2, r, blk.id, t);
    }
    if (outer) { outer.inputs.OPERAND = { name: 'OPERAND', block: blk.id, shadow: null }; return outer.id; }
    return blk.id;
  }
  rawBlock(node, parent) {
    // raw.opcode(IN=expr, FIELD:"value")
    const segs = node.segs;
    const op = segs[0] && segs[0].t === 'w' ? segs[0].s : null;
    if (!op) this.err('raw requires an opcode: raw.opcode(...)', node.line);
    const b = this.mk(op, { parent });
    const g = segs[1];
    if (g) for (const part of splitTop(g.s, node.line)) {
      if (!part.trim()) continue;
      let m = /^\s*([A-Za-z0-9_]+)\s*:\s*([\s\S]+)$/.exec(part);
      if (m) { b.fields[m[1]] = { name: m[1], value: unquote(m[2]) }; continue; }
      m = /^\s*([A-Za-z0-9_]+)\s*=\s*([\s\S]+)$/.exec(part);
      if (!m) this.err(`Invalid raw argument "${part.trim()}"`, node.line);
      b.inputs[m[1]] = this.valIn(m[1], parseExpr(m[2], node.line), b.id, 'text');
    }
    return b;
  }
  // ---------- built-in blocks ----------
  block(node, parent) {
    const d = node.def, line = node.line;
    const b = this.mk(d.op, { parent });
    d.slots.forEach((sl, i) => {
      const arg = node.args[i];
      if (sl.type.startsWith('$') || sl.type === 'var' || sl.type === 'list' || sl.type === 'message' || sl.type === 'free') {
        const raw = arg.br === '[' ? bracketValue(arg.s) : (() => { const n = parseExpr(arg.s, line); return n.k === 'str' ? n.s : arg.s.trim(); })();
        this.field(b, sl, raw, line);
      } else {
        const inp = this.input(sl, arg, b.id, line);
        if (inp) b.inputs[sl.name] = inp;
      }
    });
    if (d.op === 'control_stop') b.mutation = { tagName: 'mutation', children: [], hasnext: b.fields.STOP_OPTION.value === 'other scripts in sprite' ? 'true' : 'false' };
    return b;
  }
  field(b, sl, raw, line) {
    const t = sl.type;
    if (t.startsWith('$')) {
      const map = B.ENUMS[t.slice(1)];
      const k = norm(raw);
      if (!Object.prototype.hasOwnProperty.call(map, k)) {
        if (t === '$prop') { b.fields[sl.name] = { name: sl.name, value: raw }; return; }
        this.err(`Invalid value "${raw}"; options: ${Object.keys(B.ENUM_CANON[t.slice(1)] ? Object.values(B.ENUM_CANON[t.slice(1)]) : []).slice(0, 12).join(', ')}`, line);
      }
      b.fields[sl.name] = { name: sl.name, value: map[k] };
    } else if (t === 'var') b.fields[sl.name] = { name: sl.name, value: raw, id: this.varRef(raw, 'var', line), variableType: '' };
    else if (t === 'list') b.fields[sl.name] = { name: sl.name, value: raw, id: this.varRef(raw, 'list', line), variableType: 'list' };
    else if (t === 'message') b.fields[sl.name] = { name: sl.name, value: raw, id: this.broadcastId(raw), variableType: 'broadcast_msg' };
    else b.fields[sl.name] = { name: sl.name, value: raw };
  }
  // ---------- comments ----------
  newComment(text, blockId) {
    const id = this.id();
    const lines = String(text).split('\n').length;
    this.comments[id] = { id, blockId: blockId || null, x: null, y: null, width: 200, height: Math.min(500, 60 + 18 * lines), minimized: false, text: String(text) };
    return this.comments[id];
  }
  attach(b, text) {
    if (!b || text === null || text === undefined || String(text).trim() === '') return;
    if (b.comment) { const c = this.comments[b.comment]; c.text += '\n' + text; return; }
    const c = this.newComment(text, b.id);
    b.comment = c.id;
  }
  noteBlock(st, parent) {
    const b = this.mk('procedures_call', { parent, mutation: { tagName: 'mutation', children: [], proccode: 'note', argumentids: '[]', warp: 'false' } });
    this.attach(b, st.text);
    return b;
  }
  // ---------- statements ----------
  kindOf(st) {
    // returns {kind, def|node}
    const h = st.h;
    if (h.kind === 'if') return { kind: 'c', special: st.elseBody ? 'control_if_else' : 'control_if' };
    if (h.kind === 'repeat_until') return { kind: 'c', special: 'control_repeat_until' };
    if (h.kind === 'wait_until') return { kind: 'stack', special: 'control_wait_until' };
    if (h.kind === 'def') return { kind: 'def' };
    if (h.kind === 'comment') return { kind: 'comment' };
    let node = this.resolve(h.expr);
    if (this.o.unofficial && node.k === 'word') node = this.unofficialCall([{ t: 'w', s: node.s }], st.line);
    st.node = node;
    if (node.k === 'block') return { kind: node.def.kind, node };
    if (node.k === 'call') return { kind: 'stack', node };
    if (node.k === 'raw') return { kind: 'stack', node };
    return { kind: 'reporter', node };
  }
  stmtChain(stmts, parent, opts = {}) {
    let first = null, prev = null, capped = false;
    for (const st of stmts) {
      try {
        if (capped) this.err('Nothing can be placed after a block that ends the script (forever / stop / delete_this_clone)', st.line);
        const k = this.kindOf(st);
        if (k.kind === 'comment') { const nb = this.noteBlock(st, prev ? prev.id : parent); if (!first) first = nb; if (prev) prev.next = nb.id; prev = nb; continue; }
        if (k.kind === 'hat' || k.kind === 'def') this.err('An event/def block can only be at the start of a script (column 0)', st.line);
        if (k.kind === 'reporter' || k.kind === 'bool') this.err('A reporter cannot be used as a statement inside a script', st.line);
        const blk = this.stmt(st, k, prev ? prev.id : parent, prev);
        this.attach(blk, st.comment);
        if (!first) first = blk;
        if (prev) prev.next = blk.id;
        prev = blk;
        if (blk._cap) capped = true;
      } catch (e) { if (e instanceof SrthError) this.errors.push({ line: e.line, msg: e.message }); else throw e; }
    }
    return first;
  }
  stmt(st, k, parent) {
    const b = this.stmt0(st, k, parent);
    if (b && st.line != null && b.opcode) this.markLines(st, b.opcode);
    return b;
  }
  stmt0(st, k, parent) {
    let b;
    const line = st.line;
    if (k.special) {
      b = this.mk(k.special, { parent });
      const cond = st.h.cond;
      if (k.special === 'control_if' || k.special === 'control_if_else' || k.special === 'control_repeat_until' || k.special === 'control_wait_until') {
        const inp = this.boolIn('CONDITION', cond, b.id);
        if (inp) b.inputs.CONDITION = inp;
      }
      if (k.kind === 'c') {
        const f = this.stmtChain(st.body, b.id);
        if (f) b.inputs.SUBSTACK = { name: 'SUBSTACK', block: f.id, shadow: null };
        if (k.special === 'control_if_else') {
          const f2 = this.stmtChain(st.elseBody, b.id);
          if (f2) b.inputs.SUBSTACK2 = { name: 'SUBSTACK2', block: f2.id, shadow: null };
        }
      } else if (st.body.length) this.err('This block does not accept a body', line);
      return b;
    }
    const node = k.node;
    if (node.k === 'call') { b = this.call(node, parent); if (st.body.length) this.err('A function call does not accept a body', line); return b; }
    if (node.k === 'raw') { b = this.rawBlock(node, parent); return b; }
    const d = node.def;
    b = this.block(node, parent);
    if (d.kind === 'c' || d.kind === 'ccap') {
      const f = this.stmtChain(st.body, b.id);
      if (f) b.inputs.SUBSTACK = { name: 'SUBSTACK', block: f.id, shadow: null };
    } else if (st.body.length) this.err(`"${d.pat.split(/[(\[]/)[0]}" does not accept an indented body`, line);
    if (d.kind === 'ccap' || d.kind === 'cap') {
      if (!(d.op === 'control_stop' && b.fields.STOP_OPTION.value === 'other scripts in sprite')) b._cap = true;
    }
    return b;
  }
  call(node, parent) {
    const fn = node.fn;
    if (node.args.length !== fn.params.length) this.err(`The function expects ${fn.params.length} argument(s) but got ${node.args.length}`, node.line);
    const b = this.mk('procedures_call', { parent, mutation: { tagName: 'mutation', children: [], proccode: fn.proccode, argumentids: JSON.stringify(fn.argIds), warp: String(!!fn.warp) } });
    fn.params.forEach((p, i) => {
      const arg = node.args[i];
      const slot = { name: fn.argIds[i], type: p.bool ? 'bool' : 'text' };
      const inp = this.input(slot, arg, b.id, node.line);
      if (inp) b.inputs[fn.argIds[i]] = inp;
    });
    return b;
  }
  // ---------- script ----------
  compileProgram(src) {
    let ast;
    try { ast = parse(src); } catch (e) { if (e instanceof SrthError) { this.errors.push({ line: e.line, msg: e.message }); return this.result(); } throw e; }
    // pre-registration of functions
    for (const st of ast.items) {
      if (st.h.kind !== 'def') continue;
      try {
        const head = st.h.head;
        let proccode = proccodeFromLabels(head.labels, head.params);
        const warp = st.decor.some(d => d.name === 'warp');
        const pd = st.decor.find(d => d.name === 'proc');
        if (pd) proccode = unquote(pd.arg || '""');
        const fn = { labels: head.labels, params: head.params, proccode, warp, argIds: head.params.map(() => this.id()), line: st.line };
        const key = labelKey(head.labels);
        if (this.funcs.has(key)) this.err(`Duplicate function "${head.labels.join(' ')}"`, st.line);
        this.funcs.set(key, fn);
        st.fn = fn;
      } catch (e) { if (e instanceof SrthError) this.errors.push({ line: e.line, msg: e.message }); else throw e; }
    }
    const tops = [];
    let loose = null; // loose stack in progress
    for (const st of ast.withBlanks) {
      if (st.blank) { loose = null; continue; }
      try {
        const k = this.kindOf(st);
        if (k.kind === 'comment') { loose = null; const pc = { isComment: true, text: st.text, id: '#c' + this.n++ }; tops.push(pc); this.looseComments.push(pc); continue; }
        if (k.kind === 'def') {
          loose = null;
          if (!st.fn) continue;
          { const d = this.defScript(st); this.attach(d, st.comment); tops.push(d); }
        } else if (k.kind === 'hat') {
          loose = null;
          const hb = this.block(k.node, null);
          hb.topLevel = true; hb._st = st; this.markLines(st, hb.opcode); this.attach(hb, st.comment);
          const f = this.stmtChain(st.body, hb.id);
          if (f) hb.next = f.id;
          tops.push(hb);
        } else if (k.kind === 'reporter' || k.kind === 'bool') {
          loose = null;
          const bid = this.expr(k.node, 'text', null);
          const b = this.blocks[bid]; b.topLevel = true; b._st = st; this.attach(b, st.comment); tops.push(b);
        } else {
          // loose statement: forms a stack with the following ones with no blank line
          if (loose) { // continue stack
            const blk = this.stmt(st, k, loose.last.id);
            this.attach(blk, st.comment);
            if (loose.last._cap) this.err('Nothing can be placed after a block that ends the script', st.line);
            loose.last.next = blk.id; loose.last = blk;
          } else {
            const blk = this.stmt(st, k, null);
            this.attach(blk, st.comment);
            blk.topLevel = true; blk._st = st; tops.push(blk);
            loose = { last: blk };
          }
        }
      } catch (e) { if (e instanceof SrthError) this.errors.push({ line: e.line, msg: e.message }); else throw e; }
    }
    return this.finish(tops);
  }
  defScript(st) {
    const fn = st.fn;
    const protoMut = { tagName: 'mutation', children: [], proccode: fn.proccode, argumentids: JSON.stringify(fn.argIds), argumentnames: JSON.stringify(fn.params.map(p => p.name)),
      argumentdefaults: JSON.stringify(fn.params.map(p => p.def !== null && p.def !== undefined ? p.def : (p.bool ? 'false' : ''))), warp: String(!!fn.warp) };
    const def = this.mk('procedures_definition', { topLevel: true });
    const proto = this.mk('procedures_prototype', { shadow: true, parent: def.id, mutation: protoMut });
    fn.params.forEach((p, i) => {
      const r = this.mk(p.bool ? 'argument_reporter_boolean' : 'argument_reporter_string_number', { shadow: true, parent: proto.id, fields: { VALUE: { name: 'VALUE', value: p.name } } });
      proto.inputs[fn.argIds[i]] = { name: fn.argIds[i], block: r.id, shadow: r.id };
    });
    def.inputs.custom_block = { name: 'custom_block', block: proto.id, shadow: proto.id };
    def._st = st; this.markLines(st, 'procedures_definition');
    const names = [];
    if (fn.labels.length && /^[A-Za-z_][A-Za-z0-9_]*$/.test(fn.labels[0])) names.push(fn.labels[0]);
    this.curDef = { params: fn.params, names };
    const f = this.stmtChain(st.body, def.id);
    this.curDef = null;
    if (f) def.next = f.id;
    return def;
  }
  // estimated size of a script (workspace units): statements of 48, C arms of 24, inline shadows/reporters
  estimate(id) {
    const seen = new Set();
    let maxDepth = 0, maxText = 0, hasComment = false;
    const inlineText = b => { let n = 0; const w = x => { if (!x) return; for (const f of Object.values(x.fields || {})) n += String(f.value === undefined ? '' : f.value).length + 2; for (const i of Object.values(x.inputs || {})) { for (const k of [i.shadow, i.block]) if (k && this.blocks[k] && this.blocks[k] !== x) w(this.blocks[k]); } }; w(b); return n; };
    const chain = (bid, depth) => {
      let h = 0;
      while (bid && this.blocks[bid] && !seen.has(bid)) {
        const b = this.blocks[bid]; seen.add(bid);
        maxDepth = Math.max(maxDepth, depth); maxText = Math.max(maxText, inlineText(b) * 7 + depth * 32);
        if (b.comment) hasComment = true;
        h += /^(event_when|control_start_as_clone|procedures_definition|.*_when[A-Z]|.*_whenGesture)/.test(b.opcode) ? 72 : 48;
        for (const [k, i] of Object.entries(b.inputs || {})) if (/^SUBSTACK2?$/.test(k) && i.block && this.blocks[i.block] && !this.blocks[i.block].shadow) h += 24 + chain(i.block, depth + 1);
        bid = b.next;
      }
      return h;
    };
    const h = chain(id, 0);
    return { h: Math.max(h, 48), w: Math.max(360, 240 + maxText) + (hasComment ? 260 : 0) };
  }
  finish(tops) {
    layout(tops, t => t.isComment ? { h: 40 + String(t.text).split('\n').length * 20, w: 240 } : this.estimate(t.id));
    for (const pc of this.looseComments) { const c = this.newComment(pc.text, null); c.x = pc.x; c.y = pc.y; }
    // top-level scripts with their source line (used by `scratch run <file> <line>`)
    this.scripts = tops.filter(t => !t.isComment && t._st).map(t => ({ id: t.id, line: t._st.line, opcode: t.opcode }));
    for (const b of Object.values(this.blocks)) { delete b._cap; delete b._st; }
    return this.result();
  }
  markLines(st, op) { for (let l = st.line; l <= (st.endLine || st.line); l++) this.lineOps[l] = op; }
  result() { return { blocks: this.blocks, comments: this.comments, errors: this.errors, warnings: this.warnings, declared: this.declared, funcs: [...this.funcs.values()], scripts: this.scripts || [], lineOps: this.lineOps }; }
}

/**
 * opts: { name, isStage, vars:{name:{id}}, lists, globalVars, globalLists, broadcasts:{name:id}, idFor(target,scope,name,type), autoDeclare }
 */
function compileTarget(src, opts) {
  const c = new Compiler(Object.assign({ vars: {}, lists: {}, globalVars: {}, globalLists: {}, broadcasts: {}, autoDeclare: true,
    idFor: (t, s, n, ty) => 'v_' + require('crypto').createHash('sha1').update([t, s, n, ty].join('\u0001')).digest('hex').slice(0, 16) }, opts));
  return c.compileProgram(src);
}

module.exports = { compileTarget, proccodeFromLabels, labelsOfProccode, labelKey, unquote };
