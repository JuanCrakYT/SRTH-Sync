'use strict';
// Servidor de enlace entre el addon del navegador y el proyecto en disco.
const { EventEmitter } = require('events');
const { createWsServer } = require('./ws');

const DEFAULT_ORIGINS = ['https://scratch.mit.edu', 'https://scratchfoundation.github.io', 'http://localhost:8601', 'http://127.0.0.1:8601', 'https://turbowarp.org'];

class LinkServer extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.port = opts.port || 8765;
    this.allowedOrigins = opts.allowedOrigins || DEFAULT_ORIGINS;
    this.clients = new Set();
    this.pending = new Map();
    this.seq = 1;
    this.http = null;
    // provider: { code(): Promise<targets|{targets}>, full(): Promise<Buffer sb3> } -> atiende "Pull from VS Code" pedido por el navegador
    this.provider = opts.provider || null;
  }
  async start() {
    this.http = await createWsServer({
      port: this.port,
      allowedOrigins: this.allowedOrigins,
      onConnection: c => this.onConn(c),
      onControl: command => command === 'green-flag' ? this.greenFlag() : this.stopAll(),
    });
    return this.port;
  }
  stop() {
    for (const c of this.clients) c.close();
    this.clients.clear();
    return new Promise(r => this.http ? this.http.close(() => r()) : r());
  }
  get connected() { return this.clients.size > 0; }
  onConn(c) {
    c.state = { expectBinary: null, info: null };
    this.clients.add(c);
    c.on('close', () => { this.clients.delete(c); this.emit('disconnect', c); });
    c.on('message', (data, isBin) => {
      if (isBin) {
        const h = c.state.expectBinary; c.state.expectBinary = null;
        if (h) this.settle(h.id, { ok: true, binary: data, header: h });
        return;
      }
      let m; try { m = JSON.parse(data); } catch { return; }
      if (m.type === 'hello') { c.state.info = m; this.emit('hello', m, c); return; }
      if (m.binary) { c.state.expectBinary = m; return; }
      if (m.type === 'changed') { this.emit('changed', m); return; }
      if (m.type === 'pull') { this.onPull(c, m); return; }
      if (m.type === 'rpc') { this.onRpc(c, m); return; }
      if (m.type === 'dbg') { this.emit('dbg', m, c); return; }
      if (m.id && this.pending.has(m.id)) { this.settle(m.id, m); return; }
      this.emit('message', m, c);
    });
    this.emit('connection', c);
  }
  // llamadas del navegador a funciones del provider (solo las permitidas): versiones / instalar
  async onRpc(c, m) {
    const ALLOWED = ['versions', 'install'];
    const send = o => { try { c.send(JSON.stringify({ type: 'rpcResult', cid: m.cid, method: m.method, ...o })); } catch {} };
    if (!ALLOWED.includes(m.method) || !this.provider || typeof this.provider[m.method] !== 'function') return send({ ok: false, error: 'no disponible' });
    try { send({ ok: true, result: await this.provider[m.method](m.args || {}) }); }
    catch (e) { send({ ok: false, error: String(e.message || e) }); }
  }
  /** Envía un aviso (p. ej. commit nuevo en GitHub) a todos los navegadores conectados */
  notify(obj, only) {
    for (const c of only ? [only] : this.clients) { try { c.send(JSON.stringify({ type: 'notice', ...obj })); } catch {} }
  }
  async onPull(c, m) {
    const mode = m.mode === 'full' ? 'full' : 'code';
    const send = o => { try { c.send(JSON.stringify(o)); } catch {} };
    if (!this.provider) return send({ type: 'pullResult', cid: m.cid, ok: false, mode, error: 'VS Code no tiene un proyecto abierto para enviar' });
    try {
      this.emit('pull', mode);
      if (mode === 'full') {
        const sb3 = await this.provider.full();
        send({ type: 'pullResult', cid: m.cid, ok: true, mode, binary: true, size: sb3.length });
        c.send(sb3);
      } else {
        const r = await this.provider.code();
        const targets = Array.isArray(r) ? r : r.targets;
        send({ type: 'pullResult', cid: m.cid, ok: true, mode, targets, warnings: (r && r.warnings) || [] });
      }
    } catch (e) {
      const det = e.details ? e.details.slice(0, 5).map(x => `${x.file}:${x.line}: ${x.msg}`).join('\n') : null;
      send({ type: 'pullResult', cid: m.cid, ok: false, mode, error: det ? 'Errores de sintaxis en VS Code:\n' + det : String(e.message || e) });
    }
  }
  settle(id, v) {
    const p = this.pending.get(id); if (!p) return;
    clearTimeout(p.t); this.pending.delete(id);
    if (v.ok === false) p.rej(new Error(v.error || 'error del navegador')); else p.res(v);
  }
  client() { const c = [...this.clients]; if (!c.length) throw new Error('No hay ningún navegador conectado (abre Scratch con el addon activado)'); return c[c.length - 1]; }
  request(type, payload = {}, binary = null, timeout = 120000) {
    const c = this.client();
    const id = this.seq++;
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.pending.delete(id); rej(new Error(`Tiempo agotado esperando "${type}" del navegador`)); }, timeout);
      this.pending.set(id, { res, rej, t });
      if (binary) { c.send(JSON.stringify({ type, id, binary: true, ...payload })); c.send(binary); }
      else c.send(JSON.stringify({ type, id, ...payload }));
    });
  }
  async pullSb3() { const r = await this.request('requestSb3'); return r.binary; }
  apply(targets) { return this.request('apply', { targets }); }
  loadProject(sb3) { return this.request('loadProject', {}, sb3); }
  greenFlag() { return this.request('greenFlag'); }
  stopAll() { return this.request('stopAll'); }
}
module.exports = { LinkServer, DEFAULT_ORIGINS };
