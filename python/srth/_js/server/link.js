'use strict';
// Link server between the browser addon and the project on disk.
const { EventEmitter } = require('events');
const { createWsServer } = require('./ws');
const { PeerHub } = require('./peers');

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
    // provider: { code(): Promise<targets|{targets}>, full(): Promise<Buffer sb3> } -> serves the browser's "Pull from VS Code" requests
    this.provider = opts.provider || null;
    this.hub = null;           // PeerHub (collaboration), created by enableCollaboration()
    this.peerOpts = opts.peer || {};
    this.cseq = 1;
  }
  /** Start collaboration: other PCs can ask to connect (askApproval decides) and this PC can connect to others. */
  async enableCollaboration(opts = {}) {
    if (this.hub) return this.hub;
    const hub = new PeerHub({ ...this.peerOpts, ...opts });
    await hub.start();
    this.hub = hub;
    hub.on('change', () => this.broadcastPeers());
    hub.on('cmd', ({ cmd }) => {
      if (cmd === 'green-flag') this.greenFlag().catch(() => {});
      else if (cmd === 'stop-all') this.stopAll().catch(() => {});
    });
    for (const ev of ['file', 'snapshot', 'accepted', 'joined', 'left']) hub.on(ev, x => this.emit('peer-' + ev, x));
    this.updateLocalScratch();
    return hub;
  }
  async disableCollaboration() { if (this.hub) { await this.hub.stop(); this.hub = null; this.broadcastPeers(); } }
  /** Scratch tabs connected to this PC (what VS Code lists) */
  scratchClients() { return [...this.clients].map((c, i) => ({ id: c.cid, title: (c.state.info && c.state.info.title) || 'Scratch', active: false, index: i })); }
  updateLocalScratch() { if (this.hub) this.hub.setLocalScratch(this.scratchClients().map(c => c.title)); }
  peersPayload() {
    return { type: 'peers', self: this.hub ? this.hub.name : null, enabled: !!this.hub, peers: this.hub ? this.hub.list() : [] };
  }
  broadcastPeers() {
    const msg = JSON.stringify(this.peersPayload());
    for (const c of this.clients) { try { c.send(msg); } catch {} }
    this.emit('peers-changed');
  }
  async start() {
    this.http = await createWsServer({
      port: this.port,
      allowedOrigins: this.allowedOrigins,
      onConnection: c => this.onConn(c),
      onControl: (command, args) => {
        if (command === 'stop-all') return this.stopAll();
        if (command === 'run-script') return this.runScript(args.target, args.blockId);
        return this.greenFlag(); // 'green-flag' and 'run'
      },
    });
    return this.port;
  }
  stop() {
    if (this.hub) this.hub.stop();
    for (const c of this.clients) c.close();
    this.clients.clear();
    return new Promise(r => this.http ? this.http.close(() => r()) : r());
  }
  get connected() { return this.clients.size > 0; }
  onConn(c) {
    c.state = { expectBinary: null, info: null };
    c.cid = this.cseq++;
    this.clients.add(c);
    c.on('close', () => { this.clients.delete(c); this.updateLocalScratch(); this.emit('disconnect', c); });
    c.on('message', (data, isBin) => {
      if (isBin) {
        const h = c.state.expectBinary; c.state.expectBinary = null;
        if (h) this.settle(h.id, { ok: true, binary: data, header: h });
        return;
      }
      let m; try { m = JSON.parse(data); } catch { return; }
      if (m.type === 'hello') { c.state.info = m; this.updateLocalScratch(); try { c.send(JSON.stringify(this.peersPayload())); } catch {} this.emit('hello', m, c); return; }
      if (m.type === 'peerCmd') { if (this.hub && ['green-flag', 'stop-all'].includes(m.cmd)) this.hub.sendCmd(String(m.peer), m.cmd); return; }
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
  // browser calls to provider functions (allowed ones only): versions / install
  async onRpc(c, m) {
    const ALLOWED = ['versions', 'install'];
    const send = o => { try { c.send(JSON.stringify({ type: 'rpcResult', cid: m.cid, method: m.method, ...o })); } catch {} };
    if (!ALLOWED.includes(m.method) || !this.provider || typeof this.provider[m.method] !== 'function') return send({ ok: false, error: 'not available' });
    try { send({ ok: true, result: await this.provider[m.method](m.args || {}) }); }
    catch (e) { send({ ok: false, error: String(e.message || e) }); }
  }
  /** Send a notice (e.g. a new GitHub commit) to all connected browsers */
  notify(obj, only) {
    for (const c of only ? [only] : this.clients) { try { c.send(JSON.stringify({ type: 'notice', ...obj })); } catch {} }
  }
  async onPull(c, m) {
    const mode = m.mode === 'full' ? 'full' : 'code';
    const send = o => { try { c.send(JSON.stringify(o)); } catch {} };
    if (!this.provider) return send({ type: 'pullResult', cid: m.cid, ok: false, mode, error: 'VS Code has no open project to send' });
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
      send({ type: 'pullResult', cid: m.cid, ok: false, mode, error: det ? 'Syntax errors in VS Code:\n' + det : String(e.message || e) });
    }
  }
  settle(id, v) {
    const p = this.pending.get(id); if (!p) return;
    clearTimeout(p.t); this.pending.delete(id);
    if (v.ok === false) p.rej(new Error(v.error || 'browser error')); else p.res(v);
  }
  /** Choose which Scratch tab VS Code talks to (by `cid`); null = the most recent one */
  selectClient(cid) { this.selected = cid || null; this.emit('selected'); }
  client() {
    const c = [...this.clients]; if (!c.length) throw new Error('No browser connected (open Scratch with the addon enabled)');
    return c.find(x => x.cid === this.selected) || c[c.length - 1];
  }
  request(type, payload = {}, binary = null, timeout = 120000) {
    const c = this.client();
    const id = this.seq++;
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.pending.delete(id); rej(new Error(`Timed out waiting for "${type}" from the browser`)); }, timeout);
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
  runScript(target, blockId) { return this.request('runScript', { target, blockId }); }
}
module.exports = { LinkServer, DEFAULT_ORIGINS };
