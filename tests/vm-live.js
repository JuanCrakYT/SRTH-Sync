'use strict';
// Validación contra el scratch-vm REAL: carga un proyecto, aplica el payload "apply" con la misma lógica del addon,
// y comprueba que el VM (a) lo acepta, (b) lo serializa idéntico y (c) lo ejecuta.
const fs = require('fs');
const path = require('path');
const os = require('os');
const VM_PATH = process.env.VM_PATH || '/tmp/claude-0/vmtest/node_modules/scratch-vm';
if (!fs.existsSync(VM_PATH)) { console.log('SKIP: scratch-vm no instalado (npm i scratch-vm en otra carpeta y define VM_PATH)'); process.exit(0); }
const VirtualMachine = require(VM_PATH);
const core = require('../src/core');
const { buildApplyPayload } = require('../src/core/livepayload');

(async () => {
  // el addon es un módulo ESM dentro de una extensión: lo copiamos como .mjs para importarlo
  const src = fs.readFileSync(path.join(__dirname, '../assets/scratch-addons/addons/srth-sync/protocol.js'), 'utf8');
  const tmp = path.join(os.tmpdir(), 'srth-protocol-' + process.pid + '.mjs');
  fs.writeFileSync(tmp, src);
  const { applyTargets } = await import(tmp);
  let bad = 0; const chk = (c, m) => { console.log((c ? '  ✔ ' : '  ✖ ') + m); if (!c) bad++; };

  // ---- 1) proyecto pequeño: aplicar código nuevo y ejecutarlo
  console.log('1) proyecto nuevo + código en vivo');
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
  chk(res.applied.includes('Sprite1'), 'applyTargets aplicó Sprite1');
  const sprite = vm.runtime.targets.find(t => t.sprite && t.sprite.name === 'Sprite1');
  chk(Object.keys(sprite.blocks._blocks).length > 10, `el sprite tiene ${Object.keys(sprite.blocks._blocks).length} bloques`);
  chk(!!Object.values(sprite.variables).find(v => v.name === 'pasos'), 'variable "pasos" creada en el VM');
  vm.start();
  vm.greenFlag();
  await new Promise(r => setTimeout(r, 1200));
  vm.stopAll();
  chk(sprite.x === 50, `x = ${sprite.x} (esperado 50)`);
  chk(sprite.y === 42, `y = ${sprite.y} (esperado 42, vía broadcast)`);
  chk(Object.values(sprite.variables).find(v => v.name === 'pasos').value === 5, 'pasos = 5');

  // ---- 2) proyecto real grande: sb3 -> carpeta -> compilar -> aplicar al VM cargado con el original -> comparar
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
    chk(r2.skipped.length === 0, `todos los objetos aplicados (${r2.applied.join(', ')})`);
    const after = JSON.parse(vm2.toJSON());
    for (const tb of before.targets) {
      const ta = after.targets.find(t => t.name === tb.name);
      const ca = core.canonical(core.sb3.expandBlocks(tb.blocks)), cb = core.canonical(core.sb3.expandBlocks(ta.blocks));
      chk(JSON.stringify(ca) === JSON.stringify(cb), `${tb.name}: código idéntico tras pasar por el VM (${Object.keys(tb.blocks).length} bloques)`);
      const vs = o => JSON.stringify(Object.values(o).map(v => v[0]).sort());
      chk(vs(tb.variables) === vs(ta.variables) && vs(tb.lists) === vs(ta.lists), `${tb.name}: variables/listas intactas (sin duplicados)`);
    }
    chk(JSON.stringify(Object.values(before.targets[0].broadcasts).sort()) === JSON.stringify(Object.values(after.targets[0].broadcasts).sort()), 'mensajes broadcast intactos');
  }
  fs.unlinkSync(tmp);
  console.log(bad ? `\n${bad} fallo(s)` : '\nVM real: TODO OK ✔');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
