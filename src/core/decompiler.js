'use strict';
const B = require('./blocks');
const { labelsOfProccode, proccodeFromLabels } = require('./compiler');
const { escapeComment } = require('./parser');

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const NUMRE = /^-?(\d+(\.\d+)?|\d+)([eE][+-]?\d+)?$/;
const RESERVED = new Set(['if', 'else', 'def', 'pass', 'and', 'or', 'not', 'true', 'false', 'repeat_until', 'wait_until']);
const FIRST_WORDS = new Set(Object.keys(B.BY_SIG).map(s => s.split('|')[0]));
['if', 'repeat_until', 'wait_until'].forEach(w => FIRST_WORDS.add(w));

const q = s => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + '"';
const name = s => (IDENT.test(s) ? s : q(s));
const lit = (v, type) => {
  v = v === undefined || v === null ? '' : String(v);
  if (type === 'matrix') return q(v);
  if (type === 'color' && /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(v)) return v;
  if (NUMRE.test(v)) return v;
  return q(v);
};
const firstLabel = l => (IDENT.test(l) && !RESERVED.has(l) && !B.CATS[l.toLowerCase()] && !FIRST_WORDS.has(B.trimU(l).toLowerCase()) && !['arg', 'param', 'fun', 'func', 'function', 'raw'].includes(l.toLowerCase())) ? l : q(l);
const otherLabel = l => (IDENT.test(l) ? l : q(l));

class Decompiler {
  constructor(blocks, opts) {
    this.b = blocks; this.o = opts || {}; this.warnings = [];
    this.comments = (opts && opts.comments) || {};
    this.procs = new Map();
    this.cur = null;
  }
  get(id) { return this.b[id]; }
  commentText(b) {
    const c = b.comment && this.comments[b.comment];
    return c && String(c.text).trim() !== '' ? String(c.text).trim() : null;
  }
  trail(b) { const t = this.commentText(b); return t === null ? '' : ' # ' + escapeComment(t); }
  fnInfo(pc, names, ids) {
    const dbg = B.EXT.DEBUGGER.find(f => f.proccode === pc);
    if (dbg) return { labels: dbg.labels.slice(), params: dbg.params.map(p => ({ ...p })), proccode: pc };
    const { labels, bools } = labelsOfProccode(pc);
    const ps = bools.map((bool, i) => ({ name: names && names[i] !== undefined ? names[i] : `arg${i + 1}`, bool }));
    return { labels, params: ps, proccode: pc };
  }
  paramRef(n) {
    const cur = this.cur;
    const nm = IDENT.test(n) ? n : q(n);
    if (cur && cur.useName) return `${cur.labels[0]}.${nm}`;
    return `arg.${nm}`;
  }
  // ----- expresiones -----
  inputStr(b, nameIn, slotType, minPrec = 0, menu) {
    const inp = b.inputs && b.inputs[nameIn];
    if (!inp) return slotType === 'bool' ? '()' : '""';
    const blk = inp.block ? this.get(inp.block) : null;
    if (blk && !blk.shadow) return this.ex(blk, minPrec);
    const sh = blk || (inp.shadow ? this.get(inp.shadow) : null);
    if (!sh) return slotType === 'bool' ? '()' : '""';
    if (menu) return this.menuLit(menu, sh);
    const f = Object.values(sh.fields)[0];
    return lit(f ? f.value : '', slotType);
  }
  menuLit(menu, sh) {
    const f = sh.fields[menu.field] || Object.values(sh.fields)[0];
    const v = f ? String(f.value) : '';
    return this.menuName(menu, v);
  }
  menuName(menu, v) {
    for (const [k, iv] of Object.entries(menu.vals)) if (iv === v && (menu.name !== 'keyopt' || true)) return IDENT.test(k) && !RESERVED.has(k) ? canonKey(menu, k, v) : q(k);
    if (menu.strict && v !== '') this.warnings.push(`Opción no estándar "${v}" en el menú ${menu.name} (activa "unofficial_functions" en data.json si la necesitas)`);
    return q(v);
  }
  fieldStr(sl, f) {
    const v = f ? String(f.value) : '';
    const t = sl.type;
    if (t.startsWith('$')) {
      const en = t.slice(1);
      const k = B.ENUM_CANON[en] && B.ENUM_CANON[en][v];
      if (k !== undefined) return k;
      this.warnings.push(`Valor de campo no estándar "${v}" (${sl.name})`);
      return q(v);
    }
    return IDENT.test(v) ? v : q(v);
  }
  prec(b) {
    if (b.opcode === 'operator_not') return 3;
    const o = B.OP_TO_BIN[b.opcode]; return o ? o.prec : 99;
  }
  ex(b, minPrec = 0) {
    let s;
    const op = b.opcode;
    const bin = B.OP_TO_BIN[op];
    if (bin) {
      const t = B.OPSLOT[op];
      const isLogic = bin.sym === 'and' || bin.sym === 'or';
      const lp = isLogic ? 99 : bin.prec === 4 ? 5 : bin.prec;       // hijos de and/or: siempre con paréntesis si son operadores
      const rp = isLogic ? 99 : bin.prec === 4 ? 5 : bin.prec + 1;
      s = `${this.inputStr(b, bin.a, t, lp)} ${bin.sym} ${this.inputStr(b, bin.b, t, rp)}`;
      return this.prec(b) < minPrec ? `(${s})` : s;
    }
    if (op === 'operator_not') {
      s = 'not ' + this.inputStr(b, 'OPERAND', 'bool', 99);
      return 3 < minPrec ? `(${s})` : s;
    }
    if (op === 'data_variable') return 'var.' + name(b.fields.VARIABLE.value);
    if (op === 'data_listcontents') return 'list.' + name(b.fields.LIST.value);
    if (op === 'argument_reporter_string_number' || op === 'argument_reporter_boolean') return this.paramRef(b.fields.VALUE.value);
    const d = B.BY_OP[op];
    if (d) return this.pattern(d, b);
    return this.raw(b);
  }
  pattern(d, b) {
    let out = d.ambig ? (B.EXT.EXT_DISPLAY[d.cat] || d.cat) + ';' : '';
    for (const p of d.parts) {
      if (!p.slot) { out += p.s; continue; }
      if (p.type.startsWith('@')) {
        const menu = B.MENUS[p.type.slice(1)];
        const inp = b.inputs[p.name];
        const blk = inp && inp.block ? this.get(inp.block) : null;
        if (blk && !blk.shadow) out += '(' + this.ex(blk) + ')';
        else {
          let sh = blk || (inp && inp.shadow ? this.get(inp.shadow) : null);
          let txt;
          if (!sh) txt = q('');
          else if (menu.broadcast) txt = bname(sh.fields.BROADCAST_OPTION.value);
          else txt = this.menuLit(menu, sh);
          out += p.br === '[' ? '[' + txt + ']' : '(' + txt + ')';
        }
      } else if (p.br === '[') {
        out += '[' + this.fieldStr(p, b.fields[p.name]) + ']';
      } else {
        out += '(' + this.inputStr(b, p.name, p.type) + ')';
      }
    }
    return out;
  }
  raw(b) {
    this.warnings.push(`Bloque sin soporte nativo: ${b.opcode} (se emite como raw.)`);
    const parts = [];
    for (const [n, i] of Object.entries(b.inputs)) {
      if (/^SUBSTACK/.test(n)) { this.warnings.push(`raw.${b.opcode}: el cuerpo (${n}) no se puede representar`); continue; }
      parts.push(`${n}=${this.inputStr(b, n, 'text')}`);
    }
    for (const [n, f] of Object.entries(b.fields)) parts.push(`${n}:${q(f.value)}`);
    return `raw.${b.opcode}(${parts.join(', ')})`;
  }
  // ----- sentencias -----
  call(b) {
    const m = b.mutation;
    const ids = JSON.parse(m.argumentids || '[]');
    const info = this.procs.get(m.proccode) || this.fnInfo(m.proccode, null);
    const labels = info.labels;
    const args = ids.map((id, i) => {
      const bool = info.params[i] ? info.params[i].bool : false;
      return this.inputStr(b, id, bool ? 'bool' : 'text');
    });
    return this.callText(labels, args);
  }
  callText(labels, args) {
    if (labels.slice(1).every(l => l === '')) return `${firstLabel(labels[0])}(${args.join(', ')})`;
    let s = labels[0] === '' ? '' : firstLabel(labels[0]);
    args.forEach((a, i) => { s += `(${a})`; if (labels[i + 1]) s += otherLabel(labels[i + 1]); });
    return s;
  }
  chain(id, indent, out) {
    const pad = '    '.repeat(indent);
    const seen = new Set();
    while (id && !seen.has(id)) {
      seen.add(id);
      const b = this.get(id);
      if (!b) break;
      this.stmt(b, indent, out);
      id = b.next;
    }
  }
  body(b, inName, indent, out) {
    const i = b.inputs && b.inputs[inName];
    if (i && i.block) this.chain(i.block, indent + 1, out);
  }
  stmt(b, indent, out) {
    const pad = '    '.repeat(indent);
    const op = b.opcode;
    switch (op) {
      case 'control_if': out.push(`${pad}if ${this.inputStr(b, 'CONDITION', 'bool')}:${this.trail(b)}`); this.body(b, 'SUBSTACK', indent, out); return;
      case 'control_if_else':
        out.push(`${pad}if ${this.inputStr(b, 'CONDITION', 'bool')}:${this.trail(b)}`); this.body(b, 'SUBSTACK', indent, out);
        out.push(`${pad}else:`); this.body(b, 'SUBSTACK2', indent, out); return;
      case 'control_repeat_until': out.push(`${pad}repeat_until ${this.inputStr(b, 'CONDITION', 'bool')}:${this.trail(b)}`); this.body(b, 'SUBSTACK', indent, out); return;
      case 'control_wait_until': out.push(`${pad}wait_until ${this.inputStr(b, 'CONDITION', 'bool')}${this.trail(b)}`); return;
      case 'procedures_call': {
        // bloque "note": llamada sin definición cuyo único contenido es su comentario -> línea de comentario
        const ct = this.commentText(b);
        if (b.mutation.proccode === 'note' && ct !== null && !this.procs.has('note')) { out.push(`${pad}# ${escapeComment(ct)}`); return; }
        out.push(pad + this.call(b) + this.trail(b)); return;
      }
    }
    const d = B.BY_OP[op];
    if (!d) {
      const hasSub = Object.keys(b.inputs).some(n => /^SUBSTACK/.test(n));
      out.push(pad + this.raw(b) + this.trail(b));
      return;
    }
    const text = this.pattern(d, b);
    if (d.kind === 'c' || d.kind === 'ccap') { out.push(`${pad}${text}:${this.trail(b)}`); this.body(b, 'SUBSTACK', indent, out); }
    else out.push(pad + text + this.trail(b));
  }
  // ----- programa -----
  run() {
    const tops = Object.values(this.b).filter(b => !b.shadow && (b.topLevel || (!b.parent)));
    // registrar funciones
    for (const b of tops) if (b.opcode === 'procedures_definition') {
      const proto = this.get(b.inputs.custom_block.block);
      const m = proto.mutation;
      const names = JSON.parse(m.argumentnames || '[]');
      const info = this.fnInfo(m.proccode, names);
      const ids = JSON.parse(m.argumentids || '[]');
      info.params.forEach((p, i) => { const rb = proto.inputs[ids[i]] && this.get(proto.inputs[ids[i]].block); if (rb) p.bool = rb.opcode === 'argument_reporter_boolean'; });
      info.defaults = JSON.parse(m.argumentdefaults || '[]');
      info.warp = m.warp === 'true' || m.warp === true;
      this.procs.set(m.proccode, info);
    }
    // comentarios sueltos (sin bloque) -> líneas de comentario en la columna 0
    for (const c of Object.values(this.comments)) {
      const tb = c.blockId ? this.get(c.blockId) : null;
      if (tb && tb.shadow) { this.warnings.push('Comentario sobre un bloque interno (no representable) omitido'); continue; }
      if (!tb && String(c.text).trim() !== '') tops.push({ isComment: true, text: String(c.text).trim(), x: c.x || 0, y: c.y || 0 });
    }
    tops.sort((a, b) => (Math.round((a.x || 0) / 540) - Math.round((b.x || 0) / 540)) || ((a.y || 0) - (b.y || 0)));
    const scripts = [];
    for (const t of tops) {
      const out = [];
      if (t.isComment) out.push('# ' + escapeComment(t.text));
      else if (t.opcode === 'procedures_definition') this.defScript(t, out);
      else if (B.OP_TO_BIN[t.opcode] || ['data_variable', 'data_listcontents', 'operator_not'].includes(t.opcode) || (B.BY_OP[t.opcode] && ['reporter', 'bool'].includes(B.BY_OP[t.opcode].kind)) || t.opcode.startsWith('argument_reporter')) out.push(this.ex(t) + this.trail(t));
      else {
        const d = B.BY_OP[t.opcode];
        if (d && d.kind === 'hat') { out.push(this.pattern(d, t) + this.trail(t)); this.chain(t.next, 1, out); }
        else if (t.opcode === 'control_if' || t.opcode === 'control_if_else' || d || t.opcode === 'procedures_call' || t.opcode === 'control_repeat_until' || t.opcode === 'control_wait_until') this.chain(t.id, 0, out);
        else { out.push(this.raw(t) + this.trail(t)); this.chain(t.next, 0, out); }
      }
      scripts.push(out.join('\n'));
    }
    return scripts.join('\n\n') + (scripts.length ? '\n' : '');
  }
  defScript(t, out) {
    const proto = this.get(t.inputs.custom_block.block);
    const m = proto.mutation;
    const info = this.procs.get(m.proccode);
    const dflt = info.defaults || [];
    const rebuilt = proccodeFromLabels(info.labels, info.params);
    if (info.warp) out.push('@warp');
    if (rebuilt !== m.proccode) out.push(`@proc(${q(m.proccode)})`);
    const ptxt = info.params.map((p, i) => {
      let s = `${name(p.name)}: ${p.bool ? 'boolean' : 'str'}`;
      const d = dflt[i];
      if (d !== undefined && d !== '' && !(p.bool && d === 'false')) s += ` = ${p.bool ? d : lit(d)}`;
      return s;
    });
    let head;
    if (info.labels.slice(1).every(l => l === '')) head = `def ${firstLabel(info.labels[0])}(${ptxt.join(', ')}):`;
    else { head = 'def ' + (info.labels[0] === '' ? '' : firstLabel(info.labels[0])); ptxt.forEach((p, i) => { head += `(${p})`; if (info.labels[i + 1]) head += otherLabel(info.labels[i + 1]); }); head += ':'; }
    out.push(head + this.trail(t));
    const nameOk = info.labels.slice(1).every(l => l === '') && IDENT.test(info.labels[0]) && firstLabel(info.labels[0]) === info.labels[0];
    this.cur = { labels: info.labels, useName: nameOk };
    this.chain(t.next, 1, out);
    this.cur = null;
  }
}

function bname(v) { return IDENT.test(v) ? v : q(v); }
function canonKey(menu, k, v) { return k; }

function decompile(blocks, opts) {
  const d = new Decompiler(blocks, opts);
  const text = d.run();
  return { text, warnings: d.warnings };
}

module.exports = { decompile };
