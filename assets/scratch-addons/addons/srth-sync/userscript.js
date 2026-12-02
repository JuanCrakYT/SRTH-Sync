import { applyTargets } from "./protocol.js";

export default async function ({ addon, console, msg }) {
  const VERSION = "1.0.0";
  let vm;
  // El VM solo existe en el editor; esperamos a que esté listo.
  for (let i = 0; i < 120; i++) {
    try {
      if (addon.tab.editorMode === "editor") {
        vm = addon.tab.traps.vm;
        if (vm && vm.runtime) break;
      } else if (addon.tab.editorMode) return;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!vm) return;

  let ws = null;
  let state = "off"; // off | connecting | on
  let manualOff = false;
  let retryTimer = null;
  let expectBinary = null;
  let indicator = null;

  const render = () => {
    if (!indicator) return;
    const colors = { off: "#9a9a9a", connecting: "#e6a100", on: "#33c15e" };
    indicator.dot.style.background = colors[state];
    indicator.root.title =
      state === "on" ? msg("connected", { port: addon.settings.get("port") }) : state === "connecting" ? msg("connecting") : msg("disconnected");
  };
  const setState = (s) => {
    state = s;
    render();
  };

  const send = (obj) => ws && ws.readyState === 1 && ws.send(JSON.stringify(obj));
  const reply = (id, extra) => send({ id, ok: true, ...extra });
  const fail = (id, e) => {
    console.error(e);
    send({ id, ok: false, error: String((e && e.message) || e) });
  };

  // ---- Pull from VS Code (el navegador pide el proyecto al servidor) ----
  const pulls = new Map();
  let pullSeq = 1;
  const toast = (text, isError) => {
    const el = document.createElement("div");
    el.textContent = text;
    el.style.cssText = `position:fixed;right:16px;bottom:16px;z-index:99999;max-width:360px;padding:10px 14px;border-radius:8px;color:#fff;font:600 13px sans-serif;white-space:pre-wrap;box-shadow:0 2px 10px #0006;background:${isError ? "#d9534f" : "#33c15e"}`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), isError ? 7000 : 3500);
  };
  const pullFromVsCode = (mode) =>
    new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== 1) return reject(new Error(msg("disconnected")));
      const cid = pullSeq++;
      const t = setTimeout(() => {
        pulls.delete(cid);
        reject(new Error(msg("pullTimeout")));
      }, 60000);
      pulls.set(cid, { resolve, reject, t });
      send({ type: "pull", cid, mode });
    });
  const settlePull = (cid, err, val) => {
    const p = pulls.get(cid);
    if (!p) return;
    clearTimeout(p.t);
    pulls.delete(cid);
    err ? p.reject(err) : p.resolve(val);
  };
  const doPull = async (mode) => {
    try {
      const r = await pullFromVsCode(mode);
      toast(msg(mode === "full" ? "pulledFull" : "pulledCode", { count: r.count }));
    } catch (e) {
      console.error(e);
      toast(msg("pullFailed", { error: String((e && e.message) || e) }), true);
    }
  };

  // utilidad de depuración / pruebas: window.__srthSyncPull("code" | "full")
  globalThis.__srthSyncPull = doPull;

  const onMessage = async (ev) => {
    if (typeof ev.data !== "string") {
      const h = expectBinary;
      expectBinary = null;
      if (h && h.type === "pullResult") {
        try {
          await vm.loadProject(ev.data);
          settlePull(h.cid, null, { count: 0 });
        } catch (e) {
          settlePull(h.cid, e);
        }
        return;
      }
      if (h && h.type === "loadProject") {
        try {
          await vm.loadProject(ev.data);
          reply(h.id, {});
        } catch (e) {
          fail(h.id, e);
        }
      }
      return;
    }
    let m;
    try {
      m = JSON.parse(ev.data);
    } catch (_) {
      return;
    }
    if (m.binary) {
      expectBinary = m;
      return;
    }
    if (m.type === "pullResult") {
      if (!m.ok) return settlePull(m.cid, new Error(m.error || "error"));
      try {
        const r = applyTargets(vm, m.targets || []);
        settlePull(m.cid, null, { count: r.applied.length, skipped: r.skipped });
      } catch (e) {
        settlePull(m.cid, e);
      }
      return;
    }
    try {
      switch (m.type) {
        case "requestSb3": {
          const buf = await vm.saveProjectSb3("arraybuffer");
          send({ id: m.id, binary: true, type: "sb3", size: buf.byteLength });
          ws.send(buf);
          break;
        }
        case "apply": {
          const r = applyTargets(vm, m.targets);
          reply(m.id, r);
          break;
        }
        case "greenFlag":
          vm.greenFlag();
          reply(m.id, {});
          break;
        case "stopAll":
          vm.stopAll();
          reply(m.id, {});
          break;
        default:
          fail(m.id, new Error("mensaje desconocido: " + m.type));
      }
    } catch (e) {
      fail(m.id, e);
    }
  };

  const connect = () => {
    if (addon.self.disabled || ws) return;
    clearTimeout(retryTimer);
    setState("connecting");
    let sock;
    try {
      sock = new WebSocket(`ws://127.0.0.1:${addon.settings.get("port")}`);
    } catch (e) {
      setState("off");
      return;
    }
    sock.binaryType = "arraybuffer";
    ws = sock;
    sock.onopen = () => {
      setState("on");
      send({ type: "hello", client: "scratch-addons/srth-sync", version: VERSION, title: document.title });
    };
    sock.onmessage = onMessage;
    const closed = () => {
      if (ws !== sock) return;
      ws = null;
      setState("off");
      if (!manualOff && !addon.self.disabled && addon.settings.get("autoconnect")) retryTimer = setTimeout(connect, 3000);
    };
    sock.onclose = closed;
    sock.onerror = () => {};
  };
  const disconnect = () => {
    clearTimeout(retryTimer);
    if (ws) {
      const s = ws;
      ws = null;
      s.close();
    }
    setState("off");
  };

  // avisar al servidor de que el proyecto cambió en el navegador (con rebote)
  let deb;
  vm.on("PROJECT_CHANGED", () => {
    clearTimeout(deb);
    deb = setTimeout(() => send({ type: "changed" }), 1500);
  });

  addon.self.addEventListener("disabled", disconnect);
  addon.self.addEventListener("reenabled", () => {
    manualOff = false;
    connect();
  });
  addon.settings.addEventListener("change", () => {
    disconnect();
    if (addon.settings.get("autoconnect")) {
      manualOff = false;
      connect();
    }
  });

  if (addon.settings.get("autoconnect")) connect();

  // Indicador en la barra superior del editor: clic = conectar / desconectar
  while (true) {
    const bar = await addon.tab.waitForElement("[class*='menu-bar_main-menu_']", {
      markAsSeen: true,
      reduxEvents: ["scratch-gui/mode/SET_PLAYER", "fontsLoaded/SET_FONTS_LOADED", "scratch-gui/locales/SELECT_LOCALE"],
      reduxCondition: (s) => !s.scratchGui.mode.isPlayerOnly,
    });
    const root = document.createElement("span");
    root.className = "sa-srth-sync";
    root.style.cssText = "display:flex;align-items:center;gap:6px;padding:0 10px;cursor:pointer;color:#fff;font-weight:bold;font-size:0.85rem;order:1";
    const dot = document.createElement("span");
    dot.style.cssText = "width:10px;height:10px;border-radius:50%;background:#9a9a9a;display:inline-block";
    const label = document.createElement("span");
    label.textContent = "SRTH";
    root.append(dot, label);
    const closeMenu = () => {
      const old = document.querySelector(".sa-srth-menu");
      if (old) old.remove();
    };
    const openMenu = () => {
      closeMenu();
      const r = root.getBoundingClientRect();
      const menu = document.createElement("div");
      menu.className = "sa-srth-menu";
      menu.style.cssText = `position:fixed;left:${Math.max(4, r.left)}px;top:${r.bottom + 2}px;z-index:99999;background:#fff;color:#575e75;border-radius:6px;box-shadow:0 2px 12px #0005;padding:4px 0;font:600 13px sans-serif;min-width:230px`;
      const item = (text, fn) => {
        const it = document.createElement("div");
        it.textContent = text;
        it.style.cssText = "padding:8px 14px;cursor:pointer";
        it.onmouseenter = () => (it.style.background = "#e9f1fc");
        it.onmouseleave = () => (it.style.background = "");
        it.onclick = () => {
          closeMenu();
          fn();
        };
        menu.appendChild(it);
      };
      item(msg("menuPullCode"), () => doPull("code"));
      item(msg("menuPullFull"), () => {
        if (confirm(msg("confirmPullFull"))) doPull("full");
      });
      item(msg("menuDisconnect"), () => {
        manualOff = true;
        disconnect();
      });
      document.body.appendChild(menu);
      setTimeout(() => document.addEventListener("click", closeMenu, { once: true }), 0);
    };
    root.addEventListener("click", () => {
      if (ws && state === "on") {
        openMenu();
      } else if (ws) {
        manualOff = true;
        disconnect();
      } else {
        manualOff = false;
        connect();
      }
    });
    addon.tab.displayNoneWhileDisabled(root);
    bar.appendChild(root);
    indicator = { root, dot };
    render();
  }
}
