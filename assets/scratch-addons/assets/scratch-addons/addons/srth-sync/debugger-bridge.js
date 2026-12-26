// Bridge to the VS Code debugger. It only sends data while the Scratch Addons "debugger" addon is active
// and VS Code has the panel open (subscription). It observes the same things as the addon: the log/warn/error/breakpoint/timer blocks
// (procedures_call with names wrapped in U+200B), the runtime steps (FPS, clones) and the running threads.
const Z = "​​";
const CODES = {
  log: `${Z}log${Z} %s`,
  warn: `${Z}warn${Z} %s`,
  error: `${Z}error${Z} %s`,
  breakpoint: `${Z}breakpoint${Z}`,
  start: `${Z}start timer${Z} %s`,
  stop: `${Z}stop timer${Z} %s`,
};
const CAT = [
  [/^motion_/, "motion"],
  [/^looks_/, "looks"],
  [/^sound_/, "sounds"],
  [/^event_/, "events"],
  [/^control_/, "control"],
  [/^sensing_/, "sensing"],
  [/^operator_/, "operators"],
  [/^data_.*list|^data_listcontents/, "list"],
  [/^data_/, "data"],
  [/^(procedures|argument)_/, "more"],
  [/^pen_/, "pen"],
];
const categoryOf = (op) => {
  for (const [re, c] of CAT) if (re.test(op)) return c;
  return "extension";
};
const pretty = (op) =>
  op
    .replace(/^[a-z0-9]+_/i, "")
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .toLowerCase();

export function createDebuggerBridge({ addon, vm, send }) {
  let subscribed = false,
    active = false,
    wrapped = false,
    paused = false;
  const emit = (o) => send({ type: "dbg", ...o });
  const isActive = () => {
    try {
      return !!(addon.tab.getCustomBlock && addon.tab.getCustomBlock(CODES.log));
    } catch (_) {
      return false;
    }
  };
  const targetInfo = (thread) => {
    const t = thread && thread.target;
    if (!t) return {};
    let name = t.getName();
    if (!t.isOriginal) name = `Clone of ${name}`;
    const orig = t.isOriginal ? t : (t.sprite && t.sprite.clones[0]) || t;
    return { sprite: name, targetId: orig.id, blockId: thread.peekStack && thread.peekStack() };
  };
  const str = (v) => (Object.is(v, -0) ? "-0" : String(v === undefined || v === null ? "" : v));

  const observe = (thread, proccode) => {
    if (!active || !subscribed) return;
    let kind = null;
    for (const [k, c] of Object.entries(CODES)) if (c === proccode) kind = k;
    if (!kind) return;
    const params = (thread.peekStackFrame() && thread.peekStackFrame().params) || {};
    const info = targetInfo(thread);
    if (kind === "log" || kind === "warn" || kind === "error")
      emit({ kind: "log", level: kind, text: str(params.content), ...info, ts: Date.now() });
    else if (kind === "breakpoint")
      emit({ kind: "log", level: "internal-warn", text: "Breakpoint", ...info, ts: Date.now() });
    else emit({ kind: "timer", op: kind, label: str(params.label), ...info, t: performance.now() });
  };
  const wrap = () => {
    if (wrapped) return;
    wrapped = true;
    const seq = vm.runtime.sequencer,
      old = seq.stepToProcedure;
    seq.stepToProcedure = function (thread, proccode) {
      try {
        observe(thread, proccode);
      } catch (_) {}
      return old.call(this, thread, proccode);
    };
    const og = vm.runtime.greenFlag;
    vm.runtime.greenFlag = function (...a) {
      if (active && subscribed) emit({ kind: "greenflag", ts: Date.now() });
      return og.apply(this, a);
    };
    const os = vm.runtime._step,
      times = [];
    let last = performance.now() + 3000;
    vm.runtime._step = function (...a) {
      const r = os.apply(this, a);
      if (!active || !subscribed || paused) return r;
      const t = performance.now();
      while (times.length && times[0] <= t - 1000) times.shift();
      times.push(t);
      if (t - last > 1000) {
        last = t;
        emit({
          kind: "perf",
          fps: Math.min(times.length, Math.round(1000 / vm.runtime.currentStepTime)),
          maxFps: Math.round(1000 / vm.runtime.currentStepTime),
          clones: vm.runtime._cloneCounter,
          threads: vm.runtime.threads.length,
          ts: Date.now(),
        });
      }
      return r;
    };
  };

  const blockText = (target, id) => {
    const b = target && (target.blocks.getBlock(id) || vm.runtime.flyoutBlocks.getBlock(id));
    if (!b || b.opcode === "text") return null;
    if (b.opcode === "procedures_call")
      return { text: String(b.mutation.proccode).replace(/%[nbs]/g, "()"), category: "more", shape: "stacked" };
    if (b.opcode === "procedures_definition") return { text: "define", category: "more", shape: "stacked" };
    return { text: pretty(b.opcode), category: categoryOf(b.opcode), shape: "stacked" };
  };
  const snapshotThreads = () => {
    const out = [],
      run = vm.runtime.sequencer.activeThread;
    vm.runtime.threads.slice(0, 100).forEach((th, i) => {
      if (!th.target) return;
      const stack = [];
      for (const id of th.stack.slice(-30)) {
        const p = blockText(th.target, id);
        if (p) stack.push({ ...p, blockId: id });
      }
      let name = th.target.getName();
      if (!th.target.isOriginal) name = `Clone of ${name}`;
      out.push({
        id: i + 1,
        name,
        targetId: th.target.isOriginal ? th.target.id : th.target.sprite.clones[0].id,
        running: th === run,
        stack,
      });
    });
    emit({ kind: "threads", threads: out, ts: Date.now() });
  };
  const pauseState = () => {
    const el = document.querySelector(".sa-debugger-unpause-container");
    return !!el && el.style.display !== "none";
  };

  const tick = setInterval(() => {
    const was = active;
    active = isActive();
    if (active !== was) emit({ kind: "state", active });
    if (active) wrap();
    if (!active || !subscribed) return;
    const p = pauseState();
    if (p !== paused) {
      paused = p;
      emit({ kind: "paused", paused });
    }
    snapshotThreads();
  }, 1000);

  const click = (sel) => {
    const el = document.querySelector(sel);
    if (el) el.click();
    return !!el;
  };
  return {
    // messages from VS Code (notice kind:'dbg')
    onNotice(m) {
      if (m.cmd === "subscribe") {
        subscribed = !!m.on;
        active = isActive();
        if (subscribed) {
          if (active) wrap();
          emit({ kind: "state", active, paused: pauseState() });
        }
      } else if (m.cmd === "ping") emit({ kind: "pong", t: m.t });
      else if (m.cmd === "unpause") click(".sa-debugger-unpause");
      else if (m.cmd === "step") {
        const tabs = document.querySelectorAll(".sa-debugger-tabs li");
        if (tabs[1]) tabs[1].click();
        const img = [...document.querySelectorAll(".sa-debugger-footer-buttons img")].find((i) =>
          /step\.svg/.test(i.src),
        );
        if (img) img.parentElement.click();
      }
    },
    dispose() {
      clearInterval(tick);
    },
  };
}
