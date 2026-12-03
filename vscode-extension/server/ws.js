'use strict';
// Servidor WebSocket mínimo (RFC 6455) sobre http, sin dependencias.
const http = require('http');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX = 1024 * 1024 * 1024;

class Conn extends EventEmitter {
  constructor(socket, req) {
    super();
    this.socket = socket; this.req = req; this.buf = Buffer.alloc(0); this.frags = []; this.fragOp = 0; this.closed = false;
    socket.on('data', d => { this.buf = Buffer.concat([this.buf, d]); try { this.parse(); } catch (e) { this.close(1002); } });
    socket.on('close', () => { if (!this.closed) { this.closed = true; this.emit('close'); } });
    socket.on('error', () => {});
  }
  parse() {
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = !!(b[0] & 0x80), op = b[0] & 0x0f, masked = !!(b[1] & 0x80);
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; const big = b.readBigUInt64BE(2); if (big > BigInt(MAX)) throw new Error('too big'); len = Number(big); off = 10; }
      if (!masked) throw new Error('unmasked');
      if (b.length < off + 4 + len) return;
      const mask = b.subarray(off, off + 4);
      const payload = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      this.buf = b.subarray(off + 4 + len);
      if (op === 8) { this.close(1000); return; }
      if (op === 9) { this.frame(10, payload); continue; }
      if (op === 10) continue;
      if (op === 0) this.frags.push(payload);
      else { this.fragOp = op; this.frags = [payload]; }
      if (fin) {
        const data = Buffer.concat(this.frags); this.frags = [];
        this.emit('message', this.fragOp === 1 ? data.toString('utf8') : data, this.fragOp === 2);
      }
    }
  }
  frame(op, payload) {
    if (this.closed) return;
    const n = payload.length;
    let h;
    if (n < 126) { h = Buffer.alloc(2); h[1] = n; }
    else if (n < 65536) { h = Buffer.alloc(4); h[1] = 126; h.writeUInt16BE(n, 2); }
    else { h = Buffer.alloc(10); h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); }
    h[0] = 0x80 | op;
    this.socket.write(Buffer.concat([h, payload]));
  }
  send(data) { if (typeof data === 'string') this.frame(1, Buffer.from(data, 'utf8')); else this.frame(2, Buffer.from(data)); }
  close(code = 1000) {
    if (this.closed) return;
    const p = Buffer.alloc(2); p.writeUInt16BE(code); this.frame(8, p);
    this.closed = true; this.socket.end(); this.emit('close');
  }
}

function createWsServer({ port, host = '127.0.0.1', allowedOrigins = null, onConnection, onControl }) {
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/control' || !onControl) {
      res.writeHead(426, { 'Content-Type': 'text/plain' }); res.end('srth-link: usa WebSocket\n'); return;
    }
    if (req.headers.origin) {
      res.writeHead(403, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'Control reservado para la CLI local' })); return;
    }
    if (!(req.headers['content-type'] || '').startsWith('application/json')) {
      res.writeHead(415, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'Se requiere application/json' })); return;
    }
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (Buffer.byteLength(body) > 1024) {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Solicitud demasiado grande' }));
        req.destroy();
      }
    });
    req.on('end', async () => {
      let command;
      try { command = JSON.parse(body).command; } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'JSON inválido' })); return;
      }
      if (!['green-flag', 'stop-all'].includes(command)) {
        res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'Comando no permitido' })); return;
      }
      try {
        await onControl(command);
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(503, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
      }
    });
  });
  server.on('upgrade', (req, socket) => {
    const origin = req.headers.origin;
    // Protección: solo orígenes permitidos (los navegadores siempre envían Origin; clientes no-navegador pueden omitirlo)
    if (allowedOrigins && origin && !allowedOrigins.includes(origin)) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    const key = req.headers['sec-websocket-key'];
    if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.setNoDelay(true);
    onConnection(new Conn(socket, req));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}
module.exports = { createWsServer };
