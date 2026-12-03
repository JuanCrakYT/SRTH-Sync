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
      forwarded.push(request.type);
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
    console.log('✔ comandos CLI Green Flag / Stop All');
  } finally {
    await server.stop();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
