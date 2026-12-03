'use strict';
// Parser sintáctico de .srth: líneas con indentación -> árbol de sentencias; expresiones -> AST.
// Los "chunks" (bloques/variables/llamadas) se resuelven luego en el compilador.

class SrthError extends Error {
  constructor(msg, line, col) { super(msg); this.line = line; this.col = col || 0; }
}

const isWord = c => /[A-Za-z0-9_#.]/.test(c);

// Separa código y comentario. `#` = comentario sincronizado con Scratch; `//` = comentario privado (se descarta).
function splitComment(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '/' && s[i + 1] === '/') return { code: s.slice(0, i), comment: null };
    if (c === '#') {
      // color literal: #abc / #aabbcc seguido de no-palabra, y NO pegado a una palabra
      const m = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![A-Za-z0-9_])/.exec(s.slice(i));
      if (m && !(i > 0 && /[A-Za-z0-9_]/.test(s[i - 1]))) continue;
      if (i > 0 && /[A-Za-z0-9_]/.test(s[i - 1])) continue; // '#' dentro de palabra: item_#_of
      return { code: s.slice(0, i), comment: s.slice(i + 1) };
    }
  }
  return { code: s, comment: null };
}
const stripComment = s => splitComment(s).code;
// \n -> salto de línea, \\ -> barra invertida (cualquier otra secuencia se deja tal cual)
const unescapeComment = t => t.trim().replace(/\\(\\|n)/g, (m, c) => (c === 'n' ? '\n' : '\\'));
const escapeComment = t => String(t).replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n');

function readString(s, i, line) {
  const q = s[i]; let out = ''; i++;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      const n = s[++i];
      out += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n;
    } else if (c === q) return { value: out, end: i + 1 };
    else out += c;
  }
  throw new SrthError('Cadena sin cerrar', line);
}

// Consume un grupo balanceado desde s[i] (que es ( o [) y devuelve índice tras el cierre
function readGroup(s, i, line) {
  const open = s[i], close = open === '(' ? ')' : ']';
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'") { j = readString(s, j, line).end - 1; continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') { depth--; if (depth === 0) return j + 1; }
  }
  throw new SrthError(`Falta cerrar "${open}"`, line);
}

// Divide por comas de nivel superior
function splitTop(s, line) {
  const parts = []; let cur = '', depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { const e = readString(s, i, line).end; cur += s.slice(i, e); i = e - 1; continue; }
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (c === ',' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

// ---- tokenizador de expresiones ----
function tokenize(s, line) {
  const t = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    // número
    let m;
    if ((m = /^\d+(\.\d+)?([eE][+-]?\d+)?/.exec(s.slice(i))) || (m = /^\.\d+([eE][+-]?\d+)?/.exec(s.slice(i)))) {
      // si pega con letras es una palabra (p.ej. 10_x) -> chunk
      const after = s[i + m[0].length];
      if (!(after && /[A-Za-z_]/.test(after))) { t.push({ t: 'num', v: m[0] }); i += m[0].length; continue; }
    }
    if (c === '#' ) {
      m = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![A-Za-z0-9_])/.exec(s.slice(i));
      if (m) { t.push({ t: 'color', v: m[0] }); i += m[0].length; continue; }
    }
    if (c === '"' || c === "'" || /[A-Za-z_\[]/.test(c) || (/\d/.test(c))) {
      // ¿es una cadena suelta o un chunk (nombre entre comillas seguido de ( o .)?
      let j = i; const segs = [];
      while (j < s.length) {
        const d = s[j];
        if (d === '"' || d === "'") {
          const r = readString(s, j, line);
          // cadena sola (primer elemento, sin nada pegado detrás) => literal
          if (segs.length === 0 && !/[(\[A-Za-z0-9_]/.test(s[r.end] || ' ')) { t.push({ t: 'str', v: r.value }); j = r.end; segs.push(null); break; }
          segs.push({ t: 's', s: r.value }); j = r.end;
        } else if (d === '(' || d === '[') {
          const e = readGroup(s, j, line);
          segs.push({ t: 'g', br: d, s: s.slice(j + 1, e - 1) }); j = e;
        } else if (isWord(d) || ((d === '>' || d === '<') && s[j - 1] === '_') || d === '-' && false) {
          let k = j;
          while (k < s.length && (isWord(s[k]) || ((s[k] === '>' || s[k] === '<') && s[k - 1] === '_'))) k++;
          segs.push({ t: 'w', s: s.slice(j, k) }); j = k;
        } else break;
      }
      if (segs.length === 1 && segs[0] === null) { i = j; continue; }
      if (segs.length === 0) throw new SrthError(`Carácter inesperado "${c}"`, line);
      const w = segs.length === 1 && segs[0].t === 'w' ? segs[0].s : null;
      if (w && (w === 'and' || w === 'or' || w === 'not')) t.push({ t: 'op', v: w });
      else if (w === 'true' || w === 'false') t.push({ t: 'bool', v: w === 'true' });
      else t.push({ t: 'chunk', segs, line });
      i = j; continue;
    }
    const two = s.slice(i, i + 2);
    if (['==', '!=', '<=', '>='].includes(two)) { t.push({ t: 'op', v: two }); i += 2; continue; }
    if ('+-*/%<>'.includes(c)) { t.push({ t: 'op', v: c }); i++; continue; }
    if (c === '(') {
      const e = readGroup(s, i, line);
      t.push({ t: 'paren', s: s.slice(i + 1, e - 1) }); i = e; continue;
    }
    throw new SrthError(`Carácter inesperado "${c}"`, line);
  }
  return t;
}

// ---- parser de expresiones (precedencia estilo Python) ----
function parseExpr(s, line) {
  const toks = tokenize(s, line);
  let p = 0;
  const peek = () => toks[p];
  const isOp = v => toks[p] && toks[p].t === 'op' && toks[p].v === v;
  const bin = (op, l, r) => ({ k: 'bin', op, l, r, line });
  const orE = () => { let l = andE(); while (isOp('or')) { p++; l = bin('or', l, andE()); } return l; };
  const andE = () => { let l = notE(); while (isOp('and')) { p++; l = bin('and', l, notE()); } return l; };
  const notE = () => { if (isOp('not')) { p++; return { k: 'not', e: notE(), line }; } return cmpE(); };
  const cmpE = () => {
    const l = addE();
    const t = peek();
    if (t && t.t === 'op' && ['==', '!=', '<=', '>=', '<', '>'].includes(t.v)) { p++; return bin(t.v, l, addE()); }
    return l;
  };
  const addE = () => { let l = mulE(); while (isOp('+') || isOp('-')) { const o = toks[p++].v; l = bin(o, l, mulE()); } return l; };
  const mulE = () => { let l = unE(); while (isOp('*') || isOp('/') || isOp('%')) { const o = toks[p++].v; l = bin(o, l, unE()); } return l; };
  const unE = () => {
    if (isOp('-')) {
      p++;
      const t = peek();
      if (t && t.t === 'num') { p++; return { k: 'num', raw: '-' + t.v, line }; }
      return bin('-', { k: 'num', raw: '0', line }, unE());
    }
    if (isOp('+')) { p++; return unE(); }
    return prim();
  };
  const prim = () => {
    const t = toks[p++];
    if (!t) throw new SrthError('Expresión incompleta', line);
    switch (t.t) {
      case 'num': return { k: 'num', raw: t.v, line };
      case 'str': return { k: 'str', s: t.v, line };
      case 'color': return { k: 'color', raw: t.v, line };
      case 'bool': return { k: 'bool', v: t.v, line };
      case 'chunk': return { k: 'chunk', segs: t.segs, line };
      case 'paren': return t.s.trim() === '' ? { k: 'empty', line } : parseExpr(t.s, line);
      default: throw new SrthError(`No se esperaba "${t.v}"`, line);
    }
  };
  if (toks.length === 0) return { k: 'empty', line };
  const e = orE();
  if (p < toks.length) throw new SrthError(`Sobra "${toks[p].v || toks[p].t}" en la expresión`, line);
  return e;
}

// ---- líneas e indentación ----
// Normaliza nombres de extensión con ":" y el prefijo "categoria;" fuera de las cadenas:
//   micro:bit.xxx -> micro_bit.xxx ; wedo_2:0.xxx -> wedo_2_0.xxx ; var;set(i)to(0) -> var.set(i)to(0)
function fixExt(code) {
  if (!/[:;]/.test(code)) return code;
  let out = '', i = 0;
  while (i < code.length) {
    const c = code[i];
    if (c === '"' || c === "'") { let j = i + 1; while (j < code.length && code[j] !== c) j += code[j] === '\\' ? 2 : 1; out += code.slice(i, j + 1); i = j + 1; continue; }
    let j = i; while (j < code.length && code[j] !== '"' && code[j] !== "'") j++;
    out += code.slice(i, j).replace(/(^|[^A-Za-z0-9_])micro:bit(?=[.;])/g, '$1micro_bit').replace(/(^|[^A-Za-z0-9_])wedo_2:0(?=[.;])/g, '$1wedo_2_0')
      .replace(/(^|[^A-Za-z0-9_.])([A-Za-z][A-Za-z0-9_]*);(?=[A-Za-z_\[(])/g, '$1$2.');
    i = j;
  }
  return out;
}
function readLines(src) {
  const lines = [];
  src.replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    const noTab = raw.replace(/^[ \t]*/, m => m.replace(/\t/g, '    '));
    const sc = splitComment(noTab);
    const indent = /^ */.exec(noTab)[0].length;
    const text = fixExt(sc.code.trim());
    const comment = sc.comment !== null ? unescapeComment(sc.comment) : null;
    lines.push({ indent, text, comment, line: i + 1, blank: text === '' && comment === null, commentOnly: text === '' && comment !== null });
  });
  return lines;
}

function parseHeader(text, line) {
  let t = text;
  if (t.endsWith(':')) t = t.slice(0, -1).trimEnd();
  let m;
  if ((m = /^if\s+([\s\S]+)$/.exec(t))) {
    let c = m[1]; c = c.replace(/\s+then$/, '');
    return { kind: 'if', cond: parseExpr(c, line) };
  }
  if ((m = /^(repeat_until|wait_until)\s+([\s\S]+)$/.exec(t))) return { kind: m[1], cond: parseExpr(m[2], line) };
  if (t === 'else') return { kind: 'else' };
  if (t === 'pass') return { kind: 'pass' };
  if ((m = /^def\s+([\s\S]+)$/.exec(t))) return { kind: 'def', head: parseDef(m[1], line) };
  if ((m = /^@(\w+)\s*(?:\(([\s\S]*)\))?$/.exec(t))) return { kind: 'decor', name: m[1], arg: m[2] };
  return { kind: 'expr', expr: parseExpr(t, line) };
}

// def NAME(a: str, b: boolean)  |  def "go to:"(a: str)(b: str)costume(c: str)
function parseDef(s, line) {
  const labels = [''], params = [];
  let i = 0;
  s = s.trim();
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'") { const r = readString(s, i, line); labels[labels.length - 1] += r.value; i = r.end; }
    else if (c === '(') {
      const e = readGroup(s, i, line);
      const inner = s.slice(i + 1, e - 1);
      const items = inner.trim() === '' ? [] : splitTop(inner, line);
      items.forEach((it, idx) => {
        if (idx > 0) labels.push('');
        params.push(parseParam(it, line));
        if (idx === 0) labels.push('');
      });
      if (items.length === 0 && labels.length === 1 && params.length === 0) { /* sin args */ }
      i = e;
    } else if (isWord(c)) { let k = i; while (k < s.length && isWord(s[k])) k++; labels[labels.length - 1] += s.slice(i, k); i = k; }
    else if (/\s/.test(c)) i++;
    else throw new SrthError(`Carácter inesperado "${c}" en def`, line);
  }
  // reconstruir: labels[i] antecede al param i; labels tiene params+1 entradas
  while (labels.length < params.length + 1) labels.push('');
  return { labels: labels.slice(0, params.length + 1), params };
}

function parseParam(it, line) {
  it = it.trim();
  let name, rest;
  if (it[0] === '"' || it[0] === "'") { const r = readString(it, 0, line); name = r.value; rest = it.slice(r.end).trim(); }
  else { const m = /^([A-Za-z0-9_#.\-]+)\s*([\s\S]*)$/.exec(it); if (!m) throw new SrthError(`Parámetro inválido "${it}"`, line); name = m[1]; rest = m[2]; }
  let type = 'str', def = null;
  const m2 = /^:\s*([A-Za-z]+)\s*(?:=\s*([\s\S]+))?$/.exec(rest);
  if (rest && !m2) throw new SrthError(`Parámetro inválido "${it}"`, line);
  if (m2) { type = m2[1].toLowerCase(); if (m2[2] !== undefined) { const e = parseExpr(m2[2], line); def = e.k === 'str' ? e.s : e.k === 'num' ? e.raw : e.k === 'bool' ? String(e.v) : ''; } }
  const isBool = ['boolean', 'bool'].includes(type);
  if (!isBool && !['str', 'string', 'text', 'int', 'integer', 'float', 'number', 'num'].includes(type)) throw new SrthError(`Tipo de parámetro desconocido "${type}"`, line);
  return { name, bool: isBool, def };
}

// ---- árbol ----
// Devuelve { scripts: [ { line, stmts:[stmt], } ], }
// stmt = { line, h (header), body:[stmt], elseBody:[stmt]|null, decor:[...] }
function parse(src) {
  const lines = readLines(src);
  let pos = 0;
  const scripts = [];

  // junta líneas de comentario consecutivas (mismo nivel) en un solo comentario
  const takeComment = (L) => {
    let text = L.comment;
    while (pos < lines.length && lines[pos].commentOnly && lines[pos].indent === L.indent) { text += '\n' + lines[pos].comment; pos++; }
    return text;
  };
  const parseBlock = (indent, topLevel) => {
    const stmts = [];
    let pendingDecor = [];
    while (pos < lines.length) {
      const L = lines[pos];
      if (L.blank) {
        if (topLevel) { stmts.push({ blank: true }); pos++; continue; }
        const nx = nextNonBlank();
        if (!nx || (!nx.commentOnly && nx.indent < indent) || (nx.commentOnly && nx.indent < indent)) break; // la línea en blanco pertenece al nivel exterior
        pos++; continue;
      }
      if (L.commentOnly) {
        if (!topLevel && L.indent < indent) break;
        pos++;
        const text = takeComment(L);
        stmts.push({ line: L.line, h: { kind: 'comment' }, text, body: [], elseBody: null, decor: [] });
        continue;
      }
      if (L.indent < indent) break;
      if (L.indent > indent) throw new SrthError('Indentación inesperada', L.line);
      pos++;
      const h = parseHeader(L.text, L.line);
      if (h.kind === 'decor') { pendingDecor.push(h); continue; }
      if (h.kind === 'else') throw new SrthError('"else" sin "if"', L.line);
      const st = { line: L.line, h, body: [], elseBody: null, decor: pendingDecor, comment: L.comment && L.comment.trim() !== '' ? L.comment : null }; pendingDecor = [];
      if (h.kind !== 'pass') {
        // cuerpo (líneas con mayor indentación)
        const nxt = nextNonBlank();
        if (nxt && nxt.indent > indent) st.body = parseBlock(nxt.indent, false);
        // ¿sigue un else? (se permiten comentarios/blancos entre medias; esos comentarios se descartan)
        if (h.kind === 'if') {
          let k = pos;
          while (k < lines.length && (lines[k].blank || (lines[k].commentOnly && lines[k].indent === indent))) k++;
          const n2 = lines[k];
          if (n2 && n2.indent === indent && !n2.commentOnly && /^else\s*:?$/.test(n2.text)) {
            pos = k + 1;
            const n3 = nextNonBlank();
            st.elseBody = n3 && n3.indent > indent ? parseBlock(n3.indent, false) : [];
          }
        }
      }
      if (h.kind === 'pass') continue;
      stmts.push(st);
    }
    return stmts;
  };
  const nextNonBlank = () => { for (let i = pos; i < lines.length; i++) if (!lines[i].blank) return lines[i]; return null; };

  const top = parseBlock(0, true);
  // agrupar en scripts: hat/def comienza uno; sentencias sueltas consecutivas (sin línea en blanco) forman una pila
  let cur = null;
  for (const st of top) {
    if (st.blank) { cur = null; continue; }
    const startsScript = st.__hat; // se decide en el compilador (necesita la tabla); marcamos aquí candidatos
    scripts.push(st);
  }
  return { items: top.filter(s => !s.blank), withBlanks: top };
}

module.exports = { parse, parseExpr, parseDef, SrthError, tokenize, splitTop, readString, stripComment, splitComment, escapeComment, unescapeComment };
