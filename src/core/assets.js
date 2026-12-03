'use strict';
// Detección automática de disfraces y sonidos a partir de los archivos de la carpeta de un objetivo.
// Ningún JSON los describe: el nombre es el nombre del archivo, el orden es el natural (o un prefijo `[n] ` si es otro),
// y el centro de rotación / resolución viajan DENTRO del propio archivo (SVG: <!--rotationCenter:x:y-->, PNG: chunk tEXt, JPG: comentario).
// (Un `assets.json` antiguo, si existe, todavía se lee.)
const COSTUME_EXT = ['svg', 'png', 'jpg', 'jpeg'];
const SOUND_EXT = ['wav', 'mp3'];
const SIDECAR = 'assets.json';
const natural = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0);
const stem = f => f.replace(/\.[^.]+$/, '');
const extOf = f => (f.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();

const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const SVG_RE = /<!--\s*rotationCenter:\s*(-?[\d.eE+-]+)\s*:\s*(-?[\d.eE+-]+)\s*-->/;
/** Lee el centro de rotación / resolución incrustados en el archivo: {cx, cy, res} o null */
function readMeta(buf, ext) {
  try {
    if (ext === 'svg') { const m = Buffer.from(buf).toString('utf8').match(SVG_RE); return m ? { cx: parseFloat(m[1]), cy: parseFloat(m[2]), res: 1 } : null; }
    if (ext === 'png') {
      let p = 8;
      while (p + 12 <= buf.length) {
        const len = buf.readUInt32BE(p), id = buf.toString('latin1', p + 4, p + 8);
        if (id === 'tEXt' && buf.toString('latin1', p + 8, p + 13) === 'srth\0') { const [cx, cy, res] = buf.toString('latin1', p + 13, p + 8 + len).split(':').map(Number); return { cx, cy, res: res || 1 }; }
        if (id === 'IDAT') break;
        p += 12 + len;
      }
      return null;
    }
    if (ext === 'jpg' || ext === 'jpeg') {
      let i = 2;
      while (i + 4 < buf.length && buf[i] === 0xff) {
        const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
        if (m === 0xfe && buf.toString('latin1', i + 4, i + 9) === 'srth:') { const [cx, cy, res] = buf.toString('latin1', i + 9, i + 2 + len).split(':').map(Number); return { cx, cy, res: res || 1 }; }
        if (m === 0xda) break;
        i += 2 + len;
      }
    }
  } catch (e) { /* sin metadatos */ }
  return null;
}
/** Devuelve el archivo con el centro/resolución incrustados (reemplaza los anteriores) */
function writeMeta(buf, ext, cx, cy, res) {
  buf = Buffer.from(buf);
  if (ext === 'svg') {
    let s = buf.toString('utf8').replace(new RegExp(SVG_RE.source, 'g'), '');
    return Buffer.from(s.replace(/\s*$/, '') + `<!--rotationCenter:${cx}:${cy}-->`, 'utf8');
  }
  if (ext === 'png' && buf.length > 33) {
    const parts = []; let p = 8; parts.push(buf.subarray(0, 8));
    while (p + 12 <= buf.length) {
      const len = buf.readUInt32BE(p), id = buf.toString('latin1', p + 4, p + 8), end = p + 12 + len;
      if (!(id === 'tEXt' && buf.toString('latin1', p + 8, p + 13) === 'srth\0')) parts.push(buf.subarray(p, end));
      if (id === 'IHDR') {
        const data = Buffer.concat([Buffer.from('tEXt', 'latin1'), Buffer.from(`srth\0${cx}:${cy}:${res}`, 'latin1')]);
        const head = Buffer.alloc(4); head.writeUInt32BE(data.length - 4);
        const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(data));
        parts.push(head, data, crc);
      }
      p = end;
    }
    return Buffer.concat(parts);
  }
  if ((ext === 'jpg' || ext === 'jpeg') && buf.length > 4) {
    const body = Buffer.from(`srth:${cx}:${cy}:${res}`, 'latin1');
    const seg = Buffer.alloc(4 + body.length); seg[0] = 0xff; seg[1] = 0xfe; seg.writeUInt16BE(body.length + 2, 2); body.copy(seg, 4);
    return Buffer.concat([buf.subarray(0, 2), seg, buf.subarray(2)]);
  }
  return buf;
}
/** ¿hay que incrustar metadatos para que el archivo describa este disfraz? */
function needsMeta(buf, ext, cx, cy, res) {
  const { w, h } = imageInfo(Buffer.from(buf), ext);
  return !(cx === w / 2 && cy === h / 2 && (res || 1) === 1);
}
/** Prepara los bytes de un disfraz para escribirlos en la carpeta */
function embedCostume(buf, ext, cx, cy, res) {
  if (!['svg', 'png', 'jpg', 'jpeg'].includes(ext) || cx === undefined || cy === undefined) return Buffer.from(buf);
  const cur = readMeta(buf, ext);
  if (cur && cur.cx === cx && cur.cy === cy && cur.res === (res || 1)) return Buffer.from(buf);
  if (!cur && !needsMeta(buf, ext, cx, cy, res)) return Buffer.from(buf);
  return writeMeta(buf, ext, cx, cy, res || 1);
}
function imageInfo(buf, ext) {
  try {
    if (ext === 'svg') {
      const s = Buffer.from(buf).toString('utf8');
      const tag = (s.match(/<svg\b[^>]*>/i) || [''])[0];
      const num = re => { const m = tag.match(re); return m ? parseFloat(m[1]) : NaN; };
      const vb = tag.match(/viewBox\s*=\s*["']\s*([-\d.eE+]+)[\s,]+([-\d.eE+]+)[\s,]+([-\d.eE+]+)[\s,]+([-\d.eE+]+)/i);
      let w = vb ? parseFloat(vb[3]) : num(/\swidth\s*=\s*["']([\d.]+)/i), h = vb ? parseFloat(vb[4]) : num(/\sheight\s*=\s*["']([\d.]+)/i);
      if (!(w >= 0)) w = 0; if (!(h >= 0)) h = 0;
      return { w, h };
    }
    if (ext === 'png') return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (ext === 'jpg' || ext === 'jpeg') {
      let i = 2;
      while (i < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        i += 2 + buf.readUInt16BE(i + 2);
      }
    }
  } catch (e) { /* tamaño desconocido */ }
  return { w: 0, h: 0 };
}
function soundInfo(buf, ext) {
  try {
    if (ext === 'wav' && buf.toString('latin1', 0, 4) === 'RIFF') {
      let p = 12, rate = 0, align = 0, size = 0;
      while (p + 8 <= buf.length) {
        const id = buf.toString('latin1', p, p + 4), len = buf.readUInt32LE(p + 4);
        if (id === 'fmt ') { rate = buf.readUInt32LE(p + 12); align = buf.readUInt16LE(p + 20); }
        else if (id === 'data') { size = Math.min(len, buf.length - p - 8); break; }
        p += 8 + len + (len & 1);
      }
      return { rate: rate || 44100, sampleCount: align ? Math.floor(size / align) : 0 };
    }
  } catch (e) { /* cabecera desconocida */ }
  return { rate: 44100, sampleCount: 0 };
}
// prefijo de orden: `[3] nombre.ext`
const ORD = /^\[(\d+)\]\s*/;
const decodeName = n => n.replace(/%([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
// caracteres que un sistema de archivos no admite viajan como %XX en el nombre del archivo (y un `%XX` literal como %25XX)
const encodeName = n => String(n).replace(/%(?=[0-9A-Fa-f]{2})|[<>:"/\\|?*\u0000-\u001f]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
const nameOf = f => decodeName(stem(f).replace(ORD, ''));
const ordOf = f => { const m = stem(f).match(ORD); return m ? parseInt(m[1], 10) : null; };
const defCostume = (file, buf) => {
  const ext = extOf(file), { w, h } = imageInfo(buf, ext), meta = readMeta(buf, ext);
  const o = { name: nameOf(file), file };
  if (ext !== 'svg') o.bitmapResolution = meta ? meta.res : 1;
  o.rotationCenterX = meta ? meta.cx : w / 2; o.rotationCenterY = meta ? meta.cy : h / 2;
  return o;
};
const defSound = (file, buf) => Object.assign({ name: nameOf(file), file }, (({ rate, sampleCount }) => ({ rate, sampleCount }))(soundInfo(buf, extOf(file))));

function readSidecar(files, dir) {
  const raw = files.get((dir ? dir + '/' : '') + SIDECAR);
  if (!raw) return { costumes: [], sounds: [] };
  try { const j = JSON.parse(Buffer.from(raw).toString('utf8')); return { costumes: Array.isArray(j.costumes) ? j.costumes : [], sounds: Array.isArray(j.sounds) ? j.sounds : [] }; }
  catch (e) { throw new Error(`${dir ? dir + '/' : ''}${SIDECAR}: JSON inválido (${e.message})`); }
}
function build(names, exts, side, defOf) {
  const byFile = new Map(names.map(n => [n, defOf(n)]));
  const out = [], seen = new Set();
  for (const s of side) {
    const d = byFile.get(s.file);
    if (!d || seen.has(s.file)) continue;
    seen.add(s.file); out.push(Object.assign(d, s));
  }
  const rest = names.filter(n => !seen.has(n)).sort((a, b) => {
    const x = ordOf(a), y = ordOf(b);
    if (x !== null && y !== null && x !== y) return x - y;
    if (x !== null && y === null) return -1;
    if (x === null && y !== null) return 1;
    return natural(nameOf(a), nameOf(b));
  });
  for (const n of rest) out.push(byFile.get(n));
  return out;
}
// Devuelve { costumes, sounds } con la misma forma que antes tenía data.json
function detectAssets(files, dir) {
  const pre = dir ? dir + '/' : '';
  const direct = [];
  for (const k of files.keys()) if (k.startsWith(pre) && !k.slice(pre.length).includes('/')) direct.push(k.slice(pre.length));
  const side = readSidecar(files, dir);
  const get = f => Buffer.from(files.get(pre + f));
  const cn = direct.filter(f => COSTUME_EXT.includes(extOf(f))), sn = direct.filter(f => SOUND_EXT.includes(extOf(f)));
  return {
    costumes: build(cn, COSTUME_EXT, side.costumes, f => defCostume(f, get(f))),
    sounds: build(sn, SOUND_EXT, side.sounds, f => defSound(f, get(f))),
  };
}
/** Nombres de archivo para una lista ordenada de nombres: añade `[n] ` solo si el orden no es el natural */
function fileNames(names) {
  const nat = names.slice().sort(natural);
  const same = names.every((n, i) => n === nat[i]);
  const w = String(names.length).length;
  return names.map((n, i) => same ? n : `[${String(i + 1).padStart(w, '0')}] ${n}`);
}
// Firma de los assets de una carpeta (para detectar cambios que un Push de código no envía)
function assetSignature(files, dir) {
  const a = detectAssets(files, dir);
  const crypto = require('crypto');
  const pre = dir ? dir + '/' : '';
  const h = crypto.createHash('md5');
  for (const it of [...a.costumes, ...a.sounds]) { h.update(JSON.stringify(it)); h.update(crypto.createHash('md5').update(Buffer.from(files.get(pre + it.file))).digest()); }
  return h.digest('hex');
}
module.exports = { encodeName, detectAssets, embedCostume, fileNames, assetSignature, SIDECAR, COSTUME_EXT, SOUND_EXT, natural };
