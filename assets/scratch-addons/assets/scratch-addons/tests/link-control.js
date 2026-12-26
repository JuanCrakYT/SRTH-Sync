'use strict';
const assert = require('assert');
const net = require('net');
const http = require('http');
const { LinkServer } = require('../src/server/link');

async function availablePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

function controlWith(port, obj) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(obj);
    const req = http.request({ hostname: '127.0.0.1', port, path: '/control', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, res => {
      let data = ''; res.setEncoding('utf8'); res.on('data', c => { data += c; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    });
    req.on('error', reject); req.end(body);
  });
}

function control(port, command, origin) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ command });
    const req = http.request({
      hostname: '127.0.0.1', port, path: '/control', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...(origin ? { Origin: origin } : {}) },
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

(async () => {
  const server = new LinkServer({ port: await availablePort() });
  const forwarded = [];
  server.clients.add({
    send(raw) {
      const request = JSON.parse(raw);
      forwarded.push(request.type === 'runScript' ? `runScript:${request.target}:${request.blockId}` : request.type);
      setImmediate(() => server.settle(request.id, { ok: true }));
    },
    close() {},
  });
  const port = await server.start();
  try {
    assert.deepStrictEqual(await control(port, 'green-flag'), { status: 200, body: { ok: true } });
    assert.deepStrictEqual(await control(port, 'stop-all'), { status: 200, body: { ok: true } });
    assert.deepStrictEqual(forwarded, ['greenFlag', 'stopAll']);
    assert.strictEqual((await control(port, 'anything-else')).status, 400);
    assert.strictEqual((await control(port, 'green-flag', 'https://example.com')).status, 403);
    assert.deepStrictEqual(forwarded, ['greenFlag', 'stopAll']);
    // run-script forwards the target and block id
    forwarded.length = 0;
    assert.strictEqual((await controlWith(port, { command: 'run-script', target: 'Sprite1', blockId: 'abc' })).status, 200);
    assert.deepStrictEqual(forwarded, ['runScript:Sprite1:abc']);
    // `run` with hold: starts the project and stops it when the client disconnects
    forwarded.length = 0;
    await new Promise((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port, path: '/control', method: 'POST', headers: { 'Content-Type': 'application/json' } }, res => {
        res.once('data', () => { req.destroy(); });
        res.on('close', resolve);
      });
      req.on('error', () => {});
      req.end(JSON.stringify({ command: 'run', hold: true }));
    });
    await new Promise(r => setTimeout(r, 200));
    assert.deepStrictEqual(forwarded, ['greenFlag', 'stopAll'], 'a held run must stop the project when the client goes away');
    console.log('✔ CLI control commands (green-flag, stop-all, run, run-script)');
  } finally {
    await server.stop();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
