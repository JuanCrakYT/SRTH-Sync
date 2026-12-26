// Logic that applies projects to the VM, kept separate so it can be tested without a browser.
// `vm` es la instancia de scratch-vm (addon.tab.traps.vm).

/** Applies the compiled blocks (expanded format) to the VM targets. */
export function applyTargets(vm, targets) {
  const runtime = vm.runtime;
  const stage = runtime.getTargetForStage();
  const applied = [];
  const skipped = [];
  const ensureBroadcast = (name, id) => {
    let v = stage.lookupBroadcastByInputValue ? stage.lookupBroadcastByInputValue(name) : null;
    if (!v) {
      stage.createVariable(id, name, "broadcast_msg");
      v = stage.variables[id];
    }
    return v.id;
  };
  for (const p of targets) {
    const target = p.isStage
      ? stage
      : runtime.targets.find((t) => !t.isStage && t.isOriginal && t.sprite.name === p.name);
    if (!target) {
      skipped.push(p.name);
      continue;
    }
    const remap = new Map(); // id del compilador -> id real en el VM
    const ensureVar = (v, type) => {
      let found = null;
      if (target.lookupVariableByNameAndType) found = target.lookupVariableByNameAndType(v.name, type);
      if (found) {
        remap.set(v.id, found.id);
        return;
      }
      // Los globales viven en el Stage; los locales en el sprite
      target.createVariable(v.id, v.name, type, !!v.cloud);
      const created = target.variables[v.id];
      if (created) created.value = v.value;
      remap.set(v.id, v.id);
    };
    for (const v of p.variables || []) ensureVar(v, "");
    for (const v of p.lists || []) ensureVar(v, "list");
    const bcast = new Map();
    for (const b of p.broadcasts || []) bcast.set(b.id, ensureBroadcast(b.name, b.id));
    // reasignar ids de variables / listas / mensajes en los campos
    const blocks = JSON.parse(JSON.stringify(p.blocks));
    for (const b of Object.values(blocks)) {
      for (const f of Object.values(b.fields || {})) {
        if (!f.id) continue;
        if (f.variableType === "broadcast_msg") f.id = bcast.get(f.id) || ensureBroadcast(f.value, f.id);
        else if (remap.has(f.id)) f.id = remap.get(f.id);
      }
    }
    // clear and recreate the target's blocks
    const bl = target.blocks;
    for (const id of bl.getScripts().slice()) bl.deleteBlock(id);
    for (const id of Object.keys(bl._blocks)) delete bl._blocks[id];
    bl._scripts = [];
    for (const b of Object.values(blocks)) bl.createBlock(b);
    // comments: recreated along with the blocks (block comments are linked via block.comment)
    for (const id of Object.keys(target.comments || {})) delete target.comments[id];
    for (const c of Object.values(p.comments || {}))
      target.createComment(c.id, c.blockId, c.text, c.x, c.y, c.width, c.height, c.minimized);
    if (bl.updateTargetSpecificBlocks) bl.updateTargetSpecificBlocks(target.isStage);
    bl.resetCache();
    applied.push(p.name);
  }
  if (vm.emitWorkspaceUpdate) vm.emitWorkspaceUpdate();
  if (runtime.requestBlocksUpdate) runtime.requestBlocksUpdate();
  return { applied, skipped };
}
