'use strict';
// Forma canónica (sin ids/posiciones) de un conjunto de bloques expandidos, para comparar.
const EXTOP = /^(music|pen|videoSensing|faceSensing|text2speech|translate|makeymakey|microbit|gdxfor|ev3|boost|wedo2)_/;
function canonical(blocks, comments) {
  comments = comments || {};
  const get = id => blocks[id];
  const val = id => {
    const b = get(id);
    if (!b) return null;
    // menús de extensión (shadow xxx_menu_yyy, note, matrix) == texto literal con el mismo valor
    if (b.shadow && (/_menu_/.test(b.opcode) || b.opcode === 'note' || b.opcode === 'matrix') && Object.keys(b.fields || {}).length === 1) return { op: 'text', f: { TEXT: String(Object.values(b.fields)[0].value) } };
    const o = { op: b.opcode };
    if (b.comment && comments[b.comment] && String(comments[b.comment].text).trim() !== '') o.c = String(comments[b.comment].text).trim();
    const f = {};
    for (const [k, v] of Object.entries(b.fields || {})) f[k] = String(v.value);
    if (Object.keys(f).length) o.f = Object.fromEntries(Object.entries(f).sort(([a], [b]) => (a < b ? -1 : 1)));
    if (b.mutation && b.opcode !== 'control_stop') { const m = { ...b.mutation }; delete m.children; delete m.tagName; if (b.opcode === 'procedures_call') delete m.warp; if (b.opcode === 'procedures_prototype' && m.proccode && m.argumentdefaults) { const bools = (m.proccode.match(/%[sbn]/g) || []); try { m.argumentdefaults = JSON.stringify(JSON.parse(m.argumentdefaults).map((d, k) => (bools[k] === '%b' && d === '' ? 'false' : String(d)))); } catch (e) { /* ignorar */ } } if (m.argumentids) { const n = JSON.parse(m.argumentids).length; m.argumentids = '#' + n; if (m.argumentdefaults) m.argumentdefaults = JSON.stringify(JSON.parse(m.argumentdefaults).slice(0, n).map(String)); } o.m = m; }
    const i = {};
    const ids = b.mutation && b.mutation.argumentids ? null : null;
    const callIds = b.opcode === 'procedures_call' && b.mutation && b.mutation.argumentids ? JSON.parse(b.mutation.argumentids) : null;
    for (const [k, v] of Object.entries(b.opcode === 'procedures_prototype' ? {} : (b.inputs || {}))) {
      if (callIds && !callIds.includes(k)) continue;   // entradas sobrantes que no pertenecen a ningún argumento
      const key = b.opcode === 'procedures_call' || b.opcode === 'procedures_prototype' ? 'arg' + (callIds ? callIds.indexOf(k) : Object.keys(b.inputs).indexOf(k)) : k;
      const blk = v.block ? get(v.block) : null;
      if (blk && !blk.shadow) i[key] = chain(v.block, true);
      else if (v.shadow || v.block) {
        i[key] = val(v.shadow || v.block);
        // en bloques de extensión un literal numérico o de texto es lo mismo (los menús son texto)
        if ((EXTOP.test(b.opcode) || b.opcode === "procedures_call") && i[key] && /^(math_(number|integer|whole_number|positive_number|angle)|text)$/.test(i[key].op) && i[key].f) i[key] = { op: 'text', f: { TEXT: String(Object.values(i[key].f)[0]) } };
      }
    }
    if (Object.keys(i).length) o.i = Object.fromEntries(Object.entries(i).sort(([a], [b]) => (a < b ? -1 : 1)));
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
