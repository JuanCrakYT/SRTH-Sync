'use strict';
// Detección automática de disfraces y sonidos a partir de los archivos de la carpeta de un objetivo.
// data.json ya no los guarda. Opcionalmente existe `assets.json` (sidecar) con SOLO las diferencias
// respecto a lo detectable: orden, nombre distinto al del archivo, centro de rotación, resolución, rate/sampleCount.
const COSTUME_EXT = ['svg', 'png', 'jpg', 'jpeg'];
const SOUND_EXT = ['wav', 'mp3'];
const SIDECAR = 'assets.json';
const natural = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0);
const stem = f => f.replace(/\.[^.]+$/, '');
const extOf = f => (f.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();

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
const defCostume = (file, buf) => {
  const ext = extOf(file), { w, h } = imageInfo(buf, ext);
  const o = { name: stem(file), file };
  if (ext !== 'svg') o.bitmapResolution = 1;
  o.rotationCenterX = w / 2; o.rotationCenterY = h / 2;
  return o;
};
const defSound = (file, buf) => Object.assign({ name: stem(file), file }, (({ rate, sampleCount }) => ({ rate, sampleCount }))(soundInfo(buf, extOf(file))));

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
  for (const n of names.slice().sort(natural)) if (!seen.has(n)) out.push(byFile.get(n));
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
// Genera el contenido de assets.json (o null si todo es detectable) para una lista de disfraces/sonidos con archivo ya asignado
function makeSidecar(costumes, sounds, getBuf) {
  const same = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 0.01);
  const diffs = (items, defOf) => {
    const order = items.map(i => i.file), natOrder = order.slice().sort(natural);
    const reorder = order.some((f, i) => f !== natOrder[i]);
    const list = [];
    for (const it of items) {
      const d = defOf(it.file, getBuf(it.file)), e = { file: it.file };
      for (const k of Object.keys(d)) if (k !== 'file' && it[k] !== undefined && !same(it[k], d[k])) e[k] = it[k];
      if (reorder || Object.keys(e).length > 1) list.push(e);
    }
    return list;
  };
  const c = diffs(costumes, defCostume), s = diffs(sounds, defSound);
  if (!c.length && !s.length) return null;
  const o = {}; if (c.length) o.costumes = c; if (s.length) o.sounds = s;
  return o;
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
module.exports = { detectAssets, makeSidecar, assetSignature, SIDECAR, COSTUME_EXT, SOUND_EXT, natural };
