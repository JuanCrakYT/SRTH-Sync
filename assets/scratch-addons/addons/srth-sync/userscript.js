import { applyTargets } from "./protocol.js";
import { createDebuggerBridge } from "./debugger-bridge.js";

export default async function ({ addon, console, msg }) {
  const VERSION = "1.0.0";
  let vm;
  // The VM only exists in the editor; wait until it is ready.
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
      state === "on"
        ? msg("connected", { port: addon.settings.get("port") })
        : state === "connecting"
          ? msg("connecting")
          : msg("disconnected");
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

  // ---- Actualizaciones de GitHub (el servidor de VS Code consulta GitHub y avisa) ----
  const rpcs = new Map();
  let rpcSeq = 1;
  const rpc = (method, args) =>
    new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== 1) return reject(new Error(msg("disconnected")));
      const cid = rpcSeq++;
      const t = setTimeout(() => {
        rpcs.delete(cid);
        reject(new Error(msg("pullTimeout")));
      }, 180000);
      rpcs.set(cid, { resolve, reject, t });
      send({ type: "rpc", cid, method, args });
    });
  const actionToast = (text, actions) => {
    const el = document.createElement("div");
    el.style.cssText =
      "position:fixed;right:16px;bottom:16px;z-index:99999;max-width:380px;padding:12px 14px;border-radius:8px;color:#fff;font:600 13px sans-serif;box-shadow:0 2px 10px #0006;background:#4c97ff";
    const t = document.createElement("div");
    t.textContent = text;
    t.style.cssText = "white-space:pre-wrap;margin-bottom:8px";
    el.appendChild(t);
    for (const a of actions.concat([{ label: msg("close"), fn: () => {} }])) {
      const b = document.createElement("button");
      b.textContent = a.label;
      b.style.cssText =
        "margin-right:6px;padding:4px 10px;border:0;border-radius:4px;cursor:pointer;font:600 12px sans-serif";
      b.onclick = () => {
        el.remove();
        a.fn();
      };
      el.appendChild(b);
    }
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 30000);
  };
  const installVersion = async (sha) => {
    try {
      toast(msg("installing"));
      const r = await rpc("install", { sha });
      toast(msg(r.programDir ? "installedOk" : "installedExtOnly", { label: r.label, changed: r.changed }));
    } catch (e) {
      toast(msg("installFailed", { error: String((e && e.message) || e) }), true);
    }
  };
  // ---- Collaboration: PCs connected to the VS Code of this computer (browsers cannot reach other PCs directly) ----
  let peersInfo = null;
  const openPeers = () => {
    const old = document.querySelector(".sa-srth-peers");
    if (old) old.remove();
    const box = document.createElement("div");
    box.className = "sa-srth-peers";
    box.style.cssText =
      "position:fixed;inset:0;z-index:99998;background:#0007;display:flex;align-items:center;justify-content:center;font:13px sans-serif";
    const card = document.createElement("div");
    card.style.cssText =
      "background:#fff;color:#575e75;border-radius:10px;width:min(520px,92vw);max-height:80vh;overflow:auto;padding:16px;box-shadow:0 4px 24px #0008";
    const title = document.createElement("div");
    title.textContent = msg("peersTitle");
    title.style.cssText = "font-weight:700;font-size:15px;margin-bottom:10px";
    card.appendChild(title);
    const line = (text, bold) => {
      const d = document.createElement("div");
      d.textContent = text;
      d.style.cssText = `margin:4px 0;${bold ? "font-weight:700" : ""}`;
      card.appendChild(d);
      return d;
    };
    if (!peersInfo || !peersInfo.enabled) line(msg("peersOff"));
    else {
      line(msg("peersSelf", { name: peersInfo.self }), true);
      if (!peersInfo.peers.length) line(msg("peersNone"));
      for (const p of peersInfo.peers) {
        const row = document.createElement("div");
        row.style.cssText = "border:1px solid #0002;border-radius:8px;padding:8px 10px;margin:8px 0";
        const h = document.createElement("div");
        h.textContent = `${p.machine} (${p.address})`;
        h.style.fontWeight = "700";
        const tabs = document.createElement("div");
        tabs.textContent = p.scratch.length ? msg("peersTabs", { tabs: p.scratch.join(", ") }) : msg("peersNoScratch");
        tabs.style.cssText = "margin:4px 0;font-size:12px";
        row.append(h, tabs);
        for (const [cmd, label] of [
          ["green-flag", msg("peersGreen")],
          ["stop-all", msg("peersStop")],
        ]) {
          const b = document.createElement("button");
          b.textContent = label;
          b.style.cssText =
            "margin-right:6px;padding:4px 10px;border:0;border-radius:4px;cursor:pointer;background:#4c97ff;color:#fff;font:600 12px sans-serif";
          b.onclick = () => send({ type: "peerCmd", peer: p.id, cmd });
          row.appendChild(b);
        }
        card.appendChild(row);
      }
    }
    const close = document.createElement("button");
    close.textContent = msg("close");
    close.style.cssText =
      "margin-top:8px;padding:5px 12px;border:0;border-radius:4px;cursor:pointer;font:600 12px sans-serif";
    close.onclick = () => box.remove();
    card.appendChild(close);
    box.appendChild(card);
    box.addEventListener("click", (e) => e.target === box && box.remove());
    document.body.appendChild(box);
  };
  const openVersions = async () => {
    let v;
    try {
      v = await rpc("versions", {});
    } catch (e) {
      return toast(msg("versionsFailed", { error: String((e && e.message) || e) }), true);
    }
    const old = document.querySelector(".sa-srth-versions");
    if (old) old.remove();
    const box = document.createElement("div");
    box.className = "sa-srth-versions";
    box.style.cssText =
      "position:fixed;inset:0;z-index:99998;background:#0007;display:flex;align-items:center;justify-content:center;font:13px sans-serif";
    const card = document.createElement("div");
    card.style.cssText =
      "background:#fff;color:#575e75;border-radius:10px;width:min(620px,92vw);max-height:80vh;display:flex;flex-direction:column;box-shadow:0 4px 24px #0008";
    const head = document.createElement("div");
    head.style.cssText = "padding:14px 16px;font-weight:700;font-size:15px;border-bottom:1px solid #ddd";
    head.textContent = msg("versionsTitle", { repo: v.repo });
    card.appendChild(head);
    const list = document.createElement("div");
    list.style.cssText = "overflow:auto;padding:6px 0";
    const curIdx = v.commits.findIndex((c) => c.sha === v.installed);
    v.commits.forEach((c, i) => {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;gap:10px;align-items:center;padding:8px 16px;border-bottom:1px solid #f0f0f0";
      const info = document.createElement("div");
      info.style.cssText = "flex:1;min-width:0";
      const l1 = document.createElement("div");
      l1.style.cssText = "font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
      l1.textContent = `${c.short}  ${c.message}`;
      const l2 = document.createElement("div");
      l2.style.cssText = "font-size:11px;opacity:.75";
      l2.textContent = `${(c.date || "").slice(0, 10)} · ${c.author}${i === 0 ? " · " + msg("latestMark") : ""}${c.sha === v.installed ? " · " + msg("installedMark") : ""}`;
      info.append(l1, l2);
      row.appendChild(info);
      if (c.sha !== v.installed) {
        const b = document.createElement("button");
        b.textContent = curIdx >= 0 && i > curIdx ? msg("rollbackBtn") : msg("installBtn");
        b.style.cssText =
          "padding:5px 12px;border:0;border-radius:4px;background:#4c97ff;color:#fff;cursor:pointer;font:600 12px sans-serif";
        b.onclick = () => {
          box.remove();
          installVersion(c.sha);
        };
        row.appendChild(b);
      }
      list.appendChild(row);
    });
    card.appendChild(list);
    const foot = document.createElement("div");
    foot.style.cssText = "padding:10px 16px;text-align:right;border-top:1px solid #ddd";
    const close = document.createElement("button");
    close.textContent = msg("close");
    close.style.cssText =
      "padding:5px 14px;border:1px solid #ccc;border-radius:4px;background:#fff;cursor:pointer;font:600 12px sans-serif";
    close.onclick = () => box.remove();
    foot.appendChild(close);
    card.appendChild(foot);
    box.appendChild(card);
    box.addEventListener("click", (e) => e.target === box && box.remove());
    document.body.appendChild(box);
  };
  // depurador de VS Code (datos del addon debugger)
  const dbgBridge = createDebuggerBridge({ addon, vm, send });
  const onNotice = (m) => {
    if (m.kind === "dbg") return dbgBridge.onNotice(m);
    if (m.kind === "commit" && m.commits && m.commits.length) {
      const c = m.commits[0];
      actionToast(
        msg("newCommit", {
          message: c.message,
          sha: c.short,
          more: m.commits.length > 1 ? msg("andMore", { n: m.commits.length - 1 }) : "",
        }),
        [
          { label: msg("viewVersions"), fn: openVersions },
          { label: msg("updateNow"), fn: () => installVersion(m.latest.sha) },
        ],
      );
    } else if (m.kind === "status" && m.latest && m.installed && m.installed !== m.latest.sha) {
      actionToast(msg("updateAvailable", { message: m.latest.message, sha: m.latest.short }), [
        { label: msg("viewVersions"), fn: openVersions },
      ]);
    }
  };
  // debugging / testing helper: window.__srthSyncPull("code" | "full")
  globalThis.__srthSyncPull = doPull;
  globalThis.__srthSyncVersions = { rpc, installVersion, openVersions };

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
    if (m.type === "peers") {
      peersInfo = m;
      const open = document.querySelector(".sa-srth-peers");
      if (open) openPeers();
      return;
    }
    if (m.type === "notice") return onNotice(m);
    if (m.type === "rpcResult") {
      const p = rpcs.get(m.cid);
      if (p) {
        clearTimeout(p.t);
        rpcs.delete(m.cid);
        m.ok ? p.resolve(m.result) : p.reject(new Error(m.error || "error"));
      }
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
        case "runScript": {
          // start a single script (by its hat block id) as if it had been clicked
          const target =
            m.target === "Stage" ? vm.runtime.getTargetForStage() : vm.runtime.getSpriteTargetByName(m.target);
          if (!target || !target.blocks.getBlock(m.blockId))
            throw new Error("That script is not in the editor yet. Save the file so it is pushed first.");
          vm.runtime._pushThread(m.blockId, target, { stackClick: true });
          reply(m.id, {});
          break;
        }
        default:
          fail(m.id, new Error("unknown message: " + m.type));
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
      if (!manualOff && !addon.self.disabled && addon.settings.get("autoconnect"))
        retryTimer = setTimeout(connect, 3000);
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

  // tell the server the project changed in the browser (debounced)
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
    root.style.cssText =
      "display:flex;align-items:center;gap:6px;padding:0 10px;cursor:pointer;color:#fff;font-weight:bold;font-size:0.85rem;order:1";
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
      item(msg("menuPeers"), openPeers);
      item(msg("menuVersions"), openVersions);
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
