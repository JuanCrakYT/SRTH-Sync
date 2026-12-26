'use strict';
// Validation against the REAL scratch-vm: loads a project, applies the "apply" payload with the addon's own logic,
// and checks that the VM (a) accepts it, (b) serializes it identically and (c) runs it.
const fs = require('fs');
const path = require('path');
const os = require('os');
const VM_PATH = process.env.VM_PATH || require('path').join(__dirname, '..', 'vendor', 'scratch-vm', 'src', 'index.js');
if (!fs.existsSync(VM_PATH) || (!process.env.VM_PATH && !fs.existsSync(require('path').join(__dirname, '..', 'vendor', 'scratch-vm', 'node_modules')))) { console.log('SKIP: scratch-vm dependencies not installed (cd vendor/scratch-vm && npm install --omit=dev --ignore-scripts, or set VM_PATH)'); process.exit(0); }
const VirtualMachine = require(VM_PATH);
const core = require('../src/core');
const { buildApplyPayload } = require('../src/core/livepayload');

(async () => {
  // the addon is an ESM module inside an extension: copy it as .mjs to import it
  const src = fs.readFileSync(path.join(__dirname, '../assets/scratch-addons/addons/srth-sync/protocol.js'), 'utf8');
  const tmp = path.join(os.tmpdir(), 'srth-protocol-' + process.pid + '.mjs');
  fs.writeFileSync(tmp, src);
  const { applyTargets } = await import(tmp);
  let bad = 0; const chk = (c, m) => { console.log((c ? '  ✔ ' : '  ✖ ') + m); if (!c) bad++; };

  // ---- 1) small project: apply new code and run it
  console.log('1) new project + live code');
  const files = require('../src/core/template').newProject();
  const { sb3 } = core.packFolder(files);
  const vm = new VirtualMachine();
  await vm.loadProject(sb3);
  files.set('Sprite1/data.json', files.get('Sprite1/data.json').toString().replace('"variables": {}', '"variables": {"pasos": 0}'));
  files.set('Sprite1/code.srth', `when_green_flag_clicked
    go_to_x(0)y(0)
    set[pasos]to(0)
    repeat(5):
        change_x_by(10)
        change[pasos]by(1)
    broadcast(fin)

when_i_receive[fin]
    set_y_to(42)
`);
  const payload = buildApplyPayload(files);
  const res = applyTargets(vm, payload.targets);
  chk(res.applied.includes('Sprite1'), 'applyTargets applied Sprite1');
  const sprite = vm.runtime.targets.find(t => t.sprite && t.sprite.name === 'Sprite1');
  chk(Object.keys(sprite.blocks._blocks).length > 10, `the sprite has ${Object.keys(sprite.blocks._blocks).length} blocks`);
  chk(!!Object.values(sprite.variables).find(v => v.name === 'pasos'), 'variable "pasos" creada en el VM');
  vm.start();
  vm.greenFlag();
  await new Promise(r => setTimeout(r, 1200));
  vm.stopAll();
  chk(sprite.x === 50, `x = ${sprite.x} (esperado 50)`);
  chk(sprite.y === 42, `y = ${sprite.y} (expected 42, via broadcast)`);
  chk(Object.values(sprite.variables).find(v => v.name === 'pasos').value === 5, 'pasos = 5');

  // ---- 2) large real project: sb3 -> folder -> compile -> apply to the VM loaded with the original -> compare
  const big = process.argv[2];
  if (big && fs.existsSync(big)) {
    console.log('2) proyecto real: ' + path.basename(big));
    const orig = fs.readFileSync(big);
    const vm2 = new VirtualMachine();
    await vm2.loadProject(orig);
    const before = JSON.parse(vm2.toJSON());
    const { files: f2 } = core.unpackSb3(orig);
    const p2 = buildApplyPayload(f2);
    const r2 = applyTargets(vm2, p2.targets);
    chk(r2.skipped.length === 0, `all targets applied (${r2.applied.join(', ')})`);
    const after = JSON.parse(vm2.toJSON());
    for (const tb of before.targets) {
      const ta = after.targets.find(t => t.name === tb.name);
      const ca = core.canonical(core.sb3.expandBlocks(tb.blocks)), cb = core.canonical(core.sb3.expandBlocks(ta.blocks));
      chk(JSON.stringify(ca) === JSON.stringify(cb), `${tb.name}: identical code after going through the VM (${Object.keys(tb.blocks).length} bloques)`);
      const vs = o => JSON.stringify(Object.values(o).map(v => v[0]).sort());
      chk(vs(tb.variables) === vs(ta.variables) && vs(tb.lists) === vs(ta.lists), `${tb.name}: variables/lists intact (no duplicates)`);
    }
    chk(JSON.stringify(Object.values(before.targets[0].broadcasts).sort()) === JSON.stringify(Object.values(after.targets[0].broadcasts).sort()), 'broadcast messages intact');
  }
  fs.unlinkSync(tmp);
  console.log(bad ? `\n${bad} failure(s)` : '\nReal VM: ALL OK ✔');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
