'use strict';
const assert = require('assert');
const { PeerHub } = require('../src/server/peers');
(async () => {
  const a = new PeerHub({ name: 'PC-A', port: 18766, host: '127.0.0.1', askApproval: async info => { a.asked = info; return info.machine === 'PC-B'; } });
  const b = new PeerHub({ name: 'PC-B', port: 18767, host: '127.0.0.1' });
  const c = new PeerHub({ name: 'PC-C', port: 18768, host: '127.0.0.1' });
  await a.start();
  b.localScratch = ['Project B'];
  const info = await b.connect('127.0.0.1', 18766);
  assert.strictEqual(info.machine, 'PC-A'); assert.strictEqual(a.asked.machine, 'PC-B'); assert.deepStrictEqual(a.asked.scratch, ['Project B']);
  assert.strictEqual(a.list().length, 1); assert.strictEqual(b.list().length, 1);
  // denied
  await assert.rejects(c.connect('127.0.0.1', 18766), /denied/);
  // state + file + cmd
  const got = {};
  a.on('file', f => { got.file = f; }); b.on('cmd', c2 => { got.cmd = c2.cmd; });
  b.setLocalScratch(['X', 'Y']); b.shareFile('Sprite1/code.srth', 'hi');
  a.sendCmd(a.list()[0].id, 'green-flag');
  await new Promise(r => setTimeout(r, 200));
  assert.deepStrictEqual(a.list()[0].scratch, ['X', 'Y']);
  assert.strictEqual(got.file.path, 'Sprite1/code.srth'); assert.strictEqual(got.file.content, 'hi'); assert.strictEqual(got.cmd, 'green-flag');
  await b.stop(); await a.stop();
  console.log('✔ peer collaboration (approval, lists, files, commands)');
})().catch(e => { console.error(e); process.exitCode = 1; });
// LinkServer integration: the addon receives the peers list and can send a command to another PC
(async () => {
  const net = require('net');
  const { LinkServer } = require('../src/server/link');
  const L = new LinkServer({ port: 18770 }); await L.start();
  await L.enableCollaboration({ name: 'PC-L', port: 18771, host: '127.0.0.1', askApproval: async () => true });
  const remote = new PeerHub({ name: 'PC-R', port: 18772, host: '127.0.0.1' });
  let cmd = null; remote.on('cmd', c => { cmd = c.cmd; });
  const sent = [];
  const fake = { send(x) { sent.push(JSON.parse(x)); }, close() {}, on() {}, state: {} };
  L.clients.add(Object.assign(fake, { cid: 99, state: { info: { title: 'My project' } } }));
  L.updateLocalScratch();
  await remote.connect('127.0.0.1', 18771);
  await new Promise(r => setTimeout(r, 100));
  const last = [...sent].reverse().find(m => m.type === 'peers');
  assert(last && last.peers[0].machine === 'PC-R' && last.self === 'PC-L');
  assert.deepStrictEqual(remote.list()[0].scratch, ['My project']);
  L.hub.sendCmd(last.peers[0].id, 'stop-all'); await new Promise(r => setTimeout(r, 100)); assert.strictEqual(cmd, 'stop-all');
  await remote.stop(); await L.stop();
  console.log('✔ LinkServer peers list'); setTimeout(() => process.exit(process.exitCode || 0), 800);
})().catch(e => { console.error(e); process.exitCode = 1; });
