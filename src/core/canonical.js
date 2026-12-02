'use strict';
// Forma canónica (sin ids/posiciones) de un conjunto de bloques expandidos, para comparar.
function canonical(blocks, comments) {
  comments = comments || {};
  const get = id => blocks[id];
  const val = id => {
    const b = get(id);
    if (!b) return null;
    const o = { op: b.opcode };
    if (b.comment && comments[b.comment] && String(comments[b.comment].text).trim() !== '') o.c = String(comments[b.comment].text).trim();
    const f = {};
    for (const [k, v] of Object.entries(b.fields || {})) f[k] = String(v.value);
    if (Object.keys(f).length) o.f = f;
    if (b.mutation) { const m = { ...b.mutation }; delete m.children; delete m.tagName; if (m.argumentids) { const n = JSON.parse(m.argumentids).length; m.argumentids = '#' + n; if (m.argumentdefaults) m.argumentdefaults = JSON.stringify(JSON.parse(m.argumentdefaults).slice(0, n)); } o.m = m; }
    const i = {};
    const ids = b.mutation && b.mutation.argumentids ? null : null;
    for (const [k, v] of Object.entries(b.opcode === 'procedures_prototype' ? {} : (b.inputs || {}))) {
      const key = b.opcode === 'procedures_call' || b.opcode === 'procedures_prototype' ? 'arg' + Object.keys(b.inputs).indexOf(k) : k;
      const blk = v.block ? get(v.block) : null;
      if (blk && !blk.shadow) i[key] = chain(v.block, true);
      else if (v.shadow || v.block) i[key] = val(v.shadow || v.block);
    }
    if (Object.keys(i).length) o.i = i;
    return o;
  };
  const chain = (id, single) => {
    const arr = []; const seen = new Set();
    while (id && !seen.has(id)) { seen.add(id); arr.push(val(id)); id = get(id) && get(id).next; }
    return single && arr.length === 1 ? arr[0] : arr;
  };
  const tops = Object.values(blocks).filter(b => !b.shadow && (b.topLevel || !b.parent));
  const out = tops.map(t => JSON.stringify(chain(t.id, false)));
  for (const c of Object.values(comments)) if ((!c.blockId || !blocks[c.blockId]) && String(c.text).trim() !== '') out.push(JSON.stringify({ loose: String(c.text).trim() }));
  return out.sort();
}
module.exports = { canonical };
