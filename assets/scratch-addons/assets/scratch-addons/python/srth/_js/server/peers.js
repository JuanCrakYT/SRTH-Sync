'use strict';
// Collaboration between PCs: server-to-server links (browsers can only talk to their own localhost server, because
// pages on https cannot open ws:// connections to other machines).
//   * the PC that RECEIVES a connection asks its user to approve it (showing the other PC's name and address);
//   * every PC shares its list of Scratch tabs, so VS Code and the addon can list the active PCs / Scratches;
//   * text files (.srth, data.json) are synchronised and green flag / stop can be sent to another PC.
const os = require('os');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { createWsServer, connectWs } = require('./ws');

const DEFAULT_PEER_PORT = 8766;

class PeerHub extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.id = crypto.randomBytes(6).toString('hex');
    this.name = opts.name || os.hostname();
    this.port = opts.port || DEFAULT_PEER_PORT;
    this.host = opts.host || '0.0.0.0';
    this.askApproval = opts.askApproval || (async () => false);   // (info) => Promise<boolean>
    this.peers = new Map();
    this.localScratch = [];
    this.seen = new Set();
    this.http = null;
  }
  async start() {
    this.http = await createWsServer({ port: this.port, host: this.host, allowedOrigins: [], onConnection: c => this.incoming(c) });
    return this.port;
  }
  stop() {
    for (const p of this.peers.values()) { try { p.conn.close(); } catch {} }
    this.peers.clear(); this.emit('change');
    return new Promise(r => this.http ? this.http.close(() => r()) : r());
  }
  hello() { return { type: 'peer-hello', id: this.id, machine: this.name, scratch: this.localScratch }; }
  setLocalScratch(list) {
    this.localScratch = list;
    this.sendAll({ type: 'peer-state', scratch: list });
  }
  list() {
    return [...this.peers.values()].map(p => ({ id: p.id, machine: p.machine, address: p.address, direction: p.dir, scratch: p.scratch }));
  }
  sendAll(msg, exceptId) {
    for (const p of this.peers.values()) if (p.id !== exceptId) this.send(p.id, msg);
  }
  send(id, msg) {
    const p = this.peers.get(id);
    if (p) { try { p.conn.send(JSON.stringify(msg)); } catch {} }
  }

  // ---------------------------------------------------------------- incoming connection (needs approval here)
  incoming(conn) {
    const address = (conn.socket.remoteAddress || '').replace(/^::ffff:/, '');
    const timer = setTimeout(() => conn.close(1008), 15000);
    let handled = false;
    conn.on('message', async data => {
      if (handled) return;
      let m; try { m = JSON.parse(data); } catch { return; }
      if (m.type !== 'peer-hello' || typeof m.id !== 'string') return conn.close(1002);
      handled = true; clearTimeout(timer);
      const info = { id: m.id, machine: String(m.machine || 'unknown').slice(0, 80), address, scratch: Array.isArray(m.scratch) ? m.scratch : [] };
      let ok = false;
      try { ok = await this.askApproval(info); } catch { ok = false; }
      if (!ok) { try { conn.send(JSON.stringify({ type: 'peer-denied' })); } catch {} return conn.close(1000); }
      conn.send(JSON.stringify({ ...this.hello(), type: 'peer-accepted' }));
      this.register(conn, info, 'in');
      this.emit('accepted', info);
    });
    conn.on('close', () => clearTimeout(timer));
  }

  // ---------------------------------------------------------------- outgoing connection
  async connect(host, port = this.port) {
    const conn = await connectWs(host, port);
    conn.send(JSON.stringify(this.hello()));
    const info = await new Promise((resolve, reject) => {
      const t = setTimeout(() => { conn.close(); reject(new Error('The other PC did not answer (its user must allow the connection)')); }, 120000);
      conn.on('close', () => { clearTimeout(t); reject(new Error('Connection closed')); });
      conn.once('message', data => {
        clearTimeout(t);
        let m; try { m = JSON.parse(data); } catch { return reject(new Error('Invalid answer')); }
        if (m.type === 'peer-denied') return reject(new Error('The other PC denied the connection'));
        if (m.type !== 'peer-accepted') return reject(new Error('Unexpected answer'));
        resolve({ id: m.id, machine: String(m.machine || host).slice(0, 80), address: host, scratch: m.scratch || [] });
      });
    });
    if (this.peers.has(info.id)) { conn.close(); throw new Error('Already connected to that PC'); }
    this.register(conn, info, 'out');
    return info;
  }

  register(conn, info, dir) {
    const p = { ...info, conn, dir };
    this.peers.set(info.id, p);
    conn.removeAllListeners('message');
    conn.on('message', data => this.onMessage(p, data));
    conn.on('close', () => { if (this.peers.get(info.id) === p) { this.peers.delete(info.id); this.emit('left', info); this.emit('change'); } });
    this.emit('joined', info); this.emit('change');
  }

  onMessage(p, data) {
    let m; try { m = JSON.parse(data); } catch { return; }
    switch (m.type) {
      case 'peer-state': p.scratch = Array.isArray(m.scratch) ? m.scratch.slice(0, 50) : []; this.emit('change'); break;
      case 'peer-file':
        if (m.mid && this.seen.has(m.mid)) return;
        if (m.mid) { this.seen.add(m.mid); if (this.seen.size > 500) this.seen.clear(); }
        this.emit('file', { path: String(m.path || ''), content: m.deleted ? null : String(m.content || ''), from: p });
        this.sendAll(m, p.id);   // relay (star topology)
        break;
      case 'peer-snapshot': this.emit('snapshot', { files: m.files || {}, from: p }); break;
      case 'peer-cmd': this.emit('cmd', { cmd: String(m.cmd), from: p }); break;
      default: break;
    }
  }
  /** Share a changed text file with every connected PC. */
  shareFile(path, content) {
    this.sendAll({ type: 'peer-file', mid: crypto.randomBytes(6).toString('hex'), path, content, deleted: content === null });
  }
  sendCmd(id, cmd) { this.send(id, { type: 'peer-cmd', cmd }); }
}
module.exports = { PeerHub, DEFAULT_PEER_PORT };
