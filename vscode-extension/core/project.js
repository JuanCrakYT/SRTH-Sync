'use strict';
// .sb3  <->  carpeta de proyecto (Map<ruta, Buffer|string>)  y  compilación del proyecto completo.
const crypto = require('crypto');
const { readZip, writeZip } = require('./zip');
const sb3 = require('./sb3');
const { decompile } = require('./decompiler');
const { compileTarget } = require('./compiler');
const { detectAssets, embedCostume, fileNames, encodeName, SIDECAR } = require('./assets');

const md5 = b => crypto.createHash('md5').update(b).digest('hex');
const hashId = (...a) => 'v_' + crypto.createHash('sha1').update(a.join('\u0001')).digest('hex').slice(0, 16);
const RS = { 'all around': 'all_around', 'left-right': 'left-right', "don't rotate": 'dont_rotate' };
const RS_INV = { all_around: 'all around', 'left-right': 'left-right', dont_rotate: "don't rotate" };
const json = o => JSON.stringify(o, null, 4) + '\n';

function sanitize(n) {
  let s = String(n).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
  if (!s) s = '_';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s)) s = '_' + s;
  return s;
}
function uniq(used, base, ext) {
  let f = base + ext, i = 2;
  while (used.has(f.toLowerCase())) f = `${base} (${i++})${ext}`;
  used.add(f.toLowerCase());
  return f;
}

// ---------------------------------------------------------------- sb3 -> carpeta
function unpackSb3(buf) {
  const zip = readZip(buf);
  const pj = zip.get('project.json');
  if (!pj) throw new Error('El .sb3 no contiene project.json');
  return unpackProject(JSON.parse(pj.toString('utf8')), md5ext => zip.get(md5ext));
}

function unpackProject(proj, getAsset) {
  const files = new Map();
  const warnings = [];
  const stage = proj.targets.find(t => t.isStage);
  const idToVar = new Map();   // id -> {name, target|null}
  const reg = (t) => {
    for (const [id, v] of Object.entries(t.variables || {})) idToVar.set(id, { name: v[0], target: t.isStage ? null : t.name });
    for (const [id, v] of Object.entries(t.lists || {})) idToVar.set(id, { name: v[0], target: t.isStage ? null : t.name });
  };
  proj.targets.forEach(reg);
  const dirs = new Set(['stage']);
  for (const t of proj.targets) {
    const prefix = t.isStage ? '' : uniq(dirs, sanitize(t.name), '') + '/';
    const exp = sb3.expandBlocks(t.blocks || {});
    const dec = decompile(exp, { isStage: t.isStage, comments: t.comments || {} });
    dec.warnings.forEach(w => warnings.push(`${t.name}: ${w}`));
    files.set(prefix + (t.isStage ? 'stage.srth' : 'code.srth'), dec.text);
    const used = new Set(['code.srth', 'data.json', 'stage.srth', SIDECAR]);
    // los archivos se detectan solos al leer la carpeta: nombre = archivo, orden natural (o prefijo `[n] `),
    // centro de rotación / resolución dentro del propio archivo. No se escribe ningún JSON para ellos.
    const place = (items, isCostume) => {
      const stems = new Set(), names = items.map(c => { let n = sanitize(encodeName(c.name)), k = 2; const b = n; while (stems.has(n.toLowerCase())) { n = `${b} (${k++})`; warnings.push(`${t.name}: "${c.name}" choca con otro nombre sin distinguir mayúsculas; el archivo se llamará "${n}" y el nombre cambiará al volver a empaquetar`); } stems.add(n.toLowerCase()); return n; });
      const files2 = fileNames(names);
      items.forEach((c, i) => {
        const ext = c.dataFormat;
        let data = getAsset(c.md5ext || `${c.assetId}.${c.dataFormat}`);
        const file = uniq(used, files2[i].replace(/\.+$/, ''), '.' + ext);
        if (!data) { warnings.push(`${t.name}: falta el asset ${isCostume ? 'del disfraz' : 'del sonido'} "${c.name}"`); return; }
        if (isCostume) data = embedCostume(data, ext, c.rotationCenterX, c.rotationCenterY, c.bitmapResolution);
        files.set(prefix + file, data);
      });
    };
    place(t.costumes || [], true); place(t.sounds || [], false);
    const vars = {}, cloud = [];
    for (const v of Object.values(t.variables || {})) { vars[v[0]] = v[1]; if (v[2]) cloud.push(v[0]); }
    const lists = {};
    for (const v of Object.values(t.lists || {})) lists[v[0]] = v[1];
    let d;
    if (t.isStage) {
      d = { type: 'stage', name: t.name, volume: t.volume, current_costume: t.currentCostume, tempo: t.tempo, video_transparency: t.videoTransparency,
        video_state: t.videoState, text_to_speech_language: t.textToSpeechLanguage === undefined ? null : t.textToSpeechLanguage };
    } else {
      d = { type: 'sprite', name: t.name, position: { x: t.x, y: t.y }, size: t.size, direction: t.direction,
        rotation_style: RS[t.rotationStyle] || t.rotationStyle, show: t.visible, draggable: t.draggable, layer: t.layerOrder, volume: t.volume, current_costume: t.currentCostume };
    }
    d.variables = vars; if (cloud.length) d.cloud_variables = cloud;
    d.lists = lists;
    if (t.isStage) {
      d.broadcasts = Object.values(t.broadcasts || {});
      d.extensions = proj.extensions || [];
      d.monitors = (proj.monitors || []).map(m => {
        const m2 = { ...m };
        const ref = idToVar.get(m.id);
        if (ref) { m2.id = { var: ref.name, target: ref.target }; }
        return m2;
      });
      if (proj.meta) d.meta = proj.meta;
    }
    files.set(prefix + 'data.json', json(d));
  }
  return { files, warnings };
}

// ---------------------------------------------------------------- carpeta -> modelo compilado
function listTargets(files) {
  const rootData = files.get('data.json');
  if (!rootData) throw new Error('Falta data.json en la raíz del proyecto (datos del Stage)');
  // disfraces y sonidos: se detectan en la carpeta (data.json antiguo con costumes/sounds sigue funcionando)
  const withAssets = (dir, data) => { const a = detectAssets(files, dir); if (!data.costumes) data.costumes = a.costumes; if (!data.sounds) data.sounds = a.sounds; return data; };
  const out = [{ dir: '', data: withAssets('', JSON.parse(rootData.toString())), codePath: 'stage.srth', isStage: true }];
  const seen = new Set();
  for (const p of files.keys()) {
    const m = /^([^/]+)\/data\.json$/.exec(p);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ dir: m[1], data: withAssets(m[1], JSON.parse(files.get(p).toString())), codePath: `${m[1]}/code.srth`, isStage: false });
  }
  return out;
}

function sbComments(map) {
  const o = {};
  for (const c of Object.values(map || {})) o[c.id] = { blockId: c.blockId, x: c.x, y: c.y, width: c.width, height: c.height, minimized: !!c.minimized, text: c.text };
  return o;
}
function scalarId(t, name, type) { return hashId(t, name, type); }

function compileProject(files, opts = {}) {
  const targets = listTargets(files);
  const stageT = targets[0];
  const idFor = (target, scope, name, type) => hashId(scope === 'global' ? 'Stage' : target, name, type === 'list' ? 'list' : type === 'broadcast_msg' ? 'bc' : 'var');
  const gVars = {}, gLists = {};
  for (const n of Object.keys(stageT.data.variables || {})) gVars[n] = { id: idFor('Stage', 'global', n, 'var') };
  for (const n of Object.keys(stageT.data.lists || {})) gLists[n] = { id: idFor('Stage', 'global', n, 'list') };
  const broadcasts = {};
  for (const n of stageT.data.broadcasts || []) broadcasts[n] = idFor('Stage', 'broadcast', n, 'broadcast_msg');
  const errors = [], warnings = [];
  const results = [];
  const only = opts.only; // nombre de target a compilar (opcional)
  for (const t of targets) {
    const name = t.data.name || t.dir || 'Stage';
    if (only && name !== only) continue;
    const src = (files.get(t.codePath) || '').toString();
    const lv = {}, ll = {};
    if (!t.isStage) {
      for (const n of Object.keys(t.data.variables || {})) lv[n] = { id: idFor(name, 'local', n, 'var') };
      for (const n of Object.keys(t.data.lists || {})) ll[n] = { id: idFor(name, 'local', n, 'list') };
    }
    const res = compileTarget(src, {
      name, isStage: t.isStage, vars: t.isStage ? gVars : lv, lists: t.isStage ? gLists : ll,
      globalVars: t.isStage ? gVars : gVars, globalLists: t.isStage ? gLists : gLists, broadcasts, idFor, autoDeclare: opts.autoDeclare !== false, unofficial: !!(t.data && (t.data.unofficial_functions || t.data.ignore_unknown_blocks)), salt: 't' + results.length + '_',
    });
    // compileTarget para Stage: vars === globalVars (mismo objeto); para sprites, lookups caen a globales
    res.errors.forEach(e => errors.push({ target: name, file: t.codePath, ...e }));
    res.warnings.forEach(e => warnings.push({ target: name, file: t.codePath, ...e }));
    results.push({ t, name, res, lv, ll });
  }
  return { targets, results, errors, warnings, gVars, gLists, broadcasts, idFor };
}

// ---------------------------------------------------------------- carpeta -> sb3
function packFolder(files) {
  const cp = compileProject(files);
  if (cp.errors.length) {
    const e = new Error('Errores de compilación:\n' + cp.errors.map(x => `  ${x.file}:${x.line}: ${x.msg}`).join('\n'));
    e.details = cp.errors; throw e;
  }
  const assets = new Map();
  const addAsset = (buf, ext) => { const h = md5(buf); const n = `${h}.${ext}`; assets.set(n, buf); return { h, n }; };
  const stageT = cp.targets[0];
  const varName = new Map();
  const targetsJson = [];
  const idByRef = new Map();  // `${target|''}\0${name}` -> id
  const usedOps = new Set();
  const stageBroadcasts = {};
  for (const [n, id] of Object.entries(cp.broadcasts)) stageBroadcasts[id] = n;
  const sorted = cp.results.slice().sort((a, b) => (a.t.isStage ? -1 : b.t.isStage ? 1 : (a.t.data.layer || 0) - (b.t.data.layer || 0)));
  for (const { t, name, res } of sorted) {
    const d = t.data;
    const expanded = res.blocks;
    for (const b of Object.values(expanded)) usedOps.add(b.opcode.split('_')[0]);
    const variables = {}, lists = {};
    const vt = (name2, scope) => hashId(scope === 'global' ? 'Stage' : name, name2, 'var');
    const lt = (name2, scope) => hashId(scope === 'global' ? 'Stage' : name, name2, 'list');
    const cloud = new Set(d.cloud_variables || []);
    for (const [n, v] of Object.entries(d.variables || {})) { const id = vt(n, t.isStage ? 'global' : 'local'); variables[id] = cloud.has(n) ? [n, v, true] : [n, v]; idByRef.set(`${t.isStage ? '' : name}\u0000${n}`, id); }
    for (const [n, v] of Object.entries(d.lists || {})) { lists[lt(n, t.isStage ? 'global' : 'local')] = [n, v]; idByRef.set(`${t.isStage ? '' : name}\u0000${n}`, lt(n, t.isStage ? 'global' : 'local')); }
    // variables declaradas automáticamente durante la compilación
    for (const x of res.declared.vars) { const id = x.id; variables[id] = [x.name, 0]; }
    for (const x of res.declared.lists) { lists[x.id] = [x.name, []]; }
    const costumes = (d.costumes || []).map(c => {
      const f = files.get((t.dir ? t.dir + '/' : '') + c.file);
      if (!f) throw new Error(`Falta el archivo de disfraz "${c.file}" en ${t.dir || 'raíz'}`);
      const ext = c.file.split('.').pop().toLowerCase();
      const { h, n } = addAsset(Buffer.from(f), ext);
      const o = { assetId: h, name: c.name, md5ext: n, dataFormat: ext };
      if (c.bitmapResolution !== undefined) o.bitmapResolution = c.bitmapResolution; else if (ext !== 'svg') o.bitmapResolution = 1;
      o.rotationCenterX = c.rotationCenterX || 0; o.rotationCenterY = c.rotationCenterY || 0;
      return o;
    });
    const sounds = (d.sounds || []).map(s => {
      const f = files.get((t.dir ? t.dir + '/' : '') + s.file);
      if (!f) throw new Error(`Falta el archivo de sonido "${s.file}" en ${t.dir || 'raíz'}`);
      const ext = s.file.split('.').pop().toLowerCase();
      const { h, n } = addAsset(Buffer.from(f), ext);
      return { assetId: h, name: s.name, dataFormat: ext, rate: s.rate, sampleCount: s.sampleCount, md5ext: n };
    });
    const tj = { isStage: t.isStage, name, variables, lists, broadcasts: t.isStage ? stageBroadcasts : {}, blocks: sb3.compressBlocks(expanded), comments: sbComments(res.comments),
      currentCostume: d.current_costume || 0, costumes, sounds, volume: d.volume === undefined ? 100 : d.volume };
    if (t.isStage) {
      tj.layerOrder = 0; tj.tempo = d.tempo === undefined ? 60 : d.tempo; tj.videoTransparency = d.video_transparency === undefined ? 50 : d.video_transparency;
      tj.videoState = d.video_state || 'on'; tj.textToSpeechLanguage = d.text_to_speech_language === undefined ? null : d.text_to_speech_language;
    } else {
      tj.layerOrder = d.layer === undefined ? targetsJson.length : d.layer;
      tj.visible = d.show !== false; tj.x = d.position ? d.position.x : 0; tj.y = d.position ? d.position.y : 0; tj.size = d.size === undefined ? 100 : d.size;
      tj.direction = d.direction === undefined ? 90 : d.direction; tj.draggable = !!d.draggable; tj.rotationStyle = RS_INV[d.rotation_style] || d.rotation_style || 'all around';
    }
    targetsJson.push(tj);
  }
  const sd = stageT.data;
  const monitors = (sd.monitors || []).map(m => {
    const m2 = { ...m };
    if (m.id && typeof m.id === 'object') {
      const id = idByRef.get(`${m.id.target || ''}\u0000${m.id.var}`);
      m2.id = id || (m.id.var);
    }
    return m2;
  });
  const exts = new Set(sd.extensions || []);
  if (usedOps.has('pen')) exts.add('pen');
  const pj = { targets: targetsJson, monitors, extensions: [...exts], meta: sd.meta || { semver: '3.0.0', vm: '0.2.0', agent: 'srth' } };
  const entries = [['project.json', Buffer.from(JSON.stringify(pj))]];
  for (const [n, b] of assets) entries.push([n, b]);
  return { sb3: writeZip(entries), project: pj };
}

module.exports = { detectAssets, unpackSb3, unpackProject, packFolder, compileProject, listTargets, sanitize, md5, hashId };
