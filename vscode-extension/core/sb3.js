'use strict';
// Conversión entre el formato comprimido de project.json (sb3) y el formato "expandido"
// que usa scratch-vm en memoria (target.blocks._blocks).
const PRIM = { 4: ['math_number', 'NUM'], 5: ['math_positive_number', 'NUM'], 6: ['math_whole_number', 'NUM'], 7: ['math_integer', 'NUM'],
  8: ['math_angle', 'NUM'], 9: ['colour_picker', 'COLOUR'], 10: ['text', 'TEXT'], 11: ['event_broadcast_menu', 'BROADCAST_OPTION'],
  12: ['data_variable', 'VARIABLE'], 13: ['data_listcontents', 'LIST'] };
const PRIM_OP = {};
for (const [k, v] of Object.entries(PRIM)) PRIM_OP[v[0]] = [Number(k), v[1]];

function expandBlocks(comp) {
  const out = {};
  let n = 0;
  const newId = () => 'x' + (n++) + '_' + Math.random().toString(36).slice(2, 8);
  const prim = (arr, parent) => {
    const [t, val, id] = arr;
    const [opcode, fname] = PRIM[t];
    const f = { name: fname, value: val };
    if (t === 11) { f.id = id; f.variableType = 'broadcast_msg'; }
    if (t === 12) { f.id = id; f.variableType = ''; }
    if (t === 13) { f.id = id; f.variableType = 'list'; }
    const bid = newId();
    const b = { id: bid, opcode, inputs: {}, fields: { [fname]: f }, next: null, topLevel: false, parent, shadow: t < 12 };
    if ((t === 12 || t === 13) && arr.length > 3) { b.topLevel = true; b.x = arr[3]; b.y = arr[4]; b.parent = null; }
    out[bid] = b;
    return bid;
  };
  for (const [id, blk] of Object.entries(comp)) {
    if (Array.isArray(blk)) { // primitivo de nivel superior
      const bid = prim(blk, null); out[id] = out[bid]; out[id].id = id; delete out[bid]; continue;
    }
    const b = { id, opcode: blk.opcode, inputs: {}, fields: {}, next: blk.next || null, topLevel: !!blk.topLevel, parent: blk.parent || null, shadow: !!blk.shadow };
    if (blk.x !== undefined) { b.x = blk.x; b.y = blk.y; }
    if (blk.mutation) b.mutation = JSON.parse(JSON.stringify(blk.mutation));
    if (blk.comment) b.comment = blk.comment;
    for (const [fn, f] of Object.entries(blk.fields || {})) {
      const o = { name: fn, value: f[0] };
      if (f.length > 1 && f[1] !== null && f[1] !== undefined) o.id = f[1];
      b.fields[fn] = o;
    }
    out[id] = b;
  }
  // inputs (segunda pasada: necesitan ids de padre ya existentes)
  for (const [id, blk] of Object.entries(comp)) {
    if (Array.isArray(blk)) continue;
    const b = out[id];
    for (const [inName, inp] of Object.entries(blk.inputs || {})) {
      const kind = inp[0];
      const res = { name: inName, block: null, shadow: null };
      const toId = v => Array.isArray(v) ? prim(v, id) : v;
      if (kind === 1) { res.block = res.shadow = toId(inp[1]); }
      else if (kind === 2) { res.block = toId(inp[1]); }
      else { res.block = toId(inp[1]); res.shadow = inp[2] === undefined ? null : toId(inp[2]); }
      b.inputs[inName] = res;
      for (const rid of [res.block, res.shadow]) if (rid && out[rid] && Array.isArray(inp[1]) === false) { /* parent ya fijado por sb3 */ }
    }
  }
  // fijar parent de primitivos de input = su bloque padre (ya hecho en prim)
  return out;
}

function compressBlocks(exp) {
  const blocks = JSON.parse(JSON.stringify(exp));
  const out = {};
  const primDesc = b => {
    const info = PRIM_OP[b.opcode];
    if (!info) return null;
    const f = b.fields[info[1]];
    if (!f) return null;
    const d = [info[0], f.value];
    if (info[0] === 11) d.push(f.id);
    else if (info[0] === 12 || info[0] === 13) {
      d.push(f.id);
      if (b.topLevel) { d.push(b.x ? Math.round(b.x) : 0); d.push(b.y ? Math.round(b.y) : 0); }
    }
    return d;
  };
  const consumed = new Set();
  const ser = {};
  for (const [id, b] of Object.entries(blocks)) {
    const o = { opcode: b.opcode, next: b.next || null, parent: b.parent || null, inputs: {}, fields: {}, shadow: !!b.shadow, topLevel: !!b.topLevel };
    for (const [n, inp] of Object.entries(b.inputs || {})) {
      const ref = x => {
        if (!x) return x;
        const t = blocks[x];
        const d = t && primDesc(t);
        if (d && !t.next) { consumed.add(x); return d; }
        return x;
      };
      if (inp.block === inp.shadow) o.inputs[n] = [1, ref(inp.block)];
      else if (inp.shadow === null || inp.shadow === undefined) o.inputs[n] = [2, ref(inp.block)];
      else o.inputs[n] = [3, ref(inp.block), ref(inp.shadow)];
    }
    for (const [n, f] of Object.entries(b.fields || {})) {
      o.fields[n] = f.id !== undefined ? [f.value, f.id] : [f.value, null];
    }
    if (b.mutation) o.mutation = b.mutation;
    if (b.comment) o.comment = b.comment;
    if (b.topLevel) { o.x = b.x || 0; o.y = b.y || 0; }
    ser[id] = o;
  }
  for (const [id, b] of Object.entries(blocks)) {
    if (consumed.has(id)) continue;
    const d = primDesc(b);
    if (d && b.topLevel && !b.next && (b.opcode === 'data_variable' || b.opcode === 'data_listcontents')) { out[id] = d; continue; }
    out[id] = ser[id];
  }
  return out;
}

module.exports = { expandBlocks, compressBlocks, PRIM, PRIM_OP };
