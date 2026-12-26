"""A SRTH Sync project folder: compile (via the bundled JS core), run in the Python VM, inspect and edit."""
import collections
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

from .vm import VM, STAGE_W, STAGE_H

_HERE = os.path.dirname(os.path.abspath(__file__))


class SrthError(Exception):
    pass


def _node():
    env = os.environ.get("SRTH_NODE")
    if env:
        return env
    try:
        import nodejs_wheel.executable as ex
        root = ex.ROOT_DIR
        for cand in (os.path.join(root, "bin", "node"), os.path.join(root, "node.exe"), os.path.join(root, "node")):
            if os.path.exists(cand):
                return cand
    except Exception:
        pass
    n = shutil.which("node")
    if n:
        return n
    raise SrthError("Node.js was not found. Run `pip install nodejs-wheel-binaries` or install Node.js >= 18.")


def js_cli():
    """Path of the bundled JS command line (cli.js)."""
    for p in (os.path.join(_HERE, "_js", "cli.js"), os.path.join(_HERE, "..", "..", "src", "cli.js")):
        if os.path.exists(p):
            return os.path.abspath(p)
    raise SrthError("The bundled SRTH Sync core (_js/cli.js) is missing.")


def run_cli(*args, check=True):
    r = subprocess.run([_node(), js_cli(), *map(str, args)], capture_output=True, text=True, encoding="utf-8")
    if check and r.returncode != 0:
        raise SrthError((r.stderr or r.stdout).strip() or "scratch command failed")
    return r


def _read_sb3(path):
    with zipfile.ZipFile(path) as z:
        pj = json.loads(z.read("project.json").decode("utf-8"))
        assets = {n: z.read(n) for n in z.namelist() if n != "project.json"}
    return pj, assets


class Project:
    def __init__(self, folder, autostart=True):
        self.folder = os.path.abspath(folder)
        if not os.path.isdir(self.folder) or not os.path.exists(os.path.join(self.folder, "data.json")):
            raise SrthError(f"{folder!r} is not a SRTH Sync folder (data.json not found).")
        self.autostart = autostart
        self.vm = None
        self.renderer = None
        self.assets = {}
        self.project_json = None
        self._started = False
        self._last = None
        self._acc = 0.0
        self._frames = collections.deque()
        self._ticks = collections.deque()
        self._prev_keys = set()
        self._prev_mouse = False
        self.fps = 30
        self.reload()

    # ------------------------------------------------------------ build
    def reload(self, keep_state=False):
        """Recompile the folder and replace the running VM (variables are reset unless ``keep_state``)."""
        from .renderer import Renderer
        old = self.vm
        saved = None
        if keep_state and old:
            saved = {(t.name, v[0]): v[1] for t in old.targets if not t.is_clone for v in t.vars.values()}
        tmp = tempfile.mkdtemp(prefix="srth_")
        try:
            out = os.path.join(tmp, "p.sb3")
            run_cli("pack", self.folder, out)
            self.project_json, self.assets = _read_sb3(out)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        self.vm = VM(self.project_json)
        self.renderer = Renderer(self.vm, self.assets)
        if saved:
            for t in self.vm.targets:
                for v in t.vars.values():
                    if (t.name, v[0]) in saved:
                        v[1] = saved[(t.name, v[0])]
        self._started = not self.autostart or (keep_state and old is not None and old.running)
        return self

    def check(self):
        """Compile without writing anything; returns the textual report (empty when there are no errors)."""
        r = run_cli("check", self.folder, check=False)
        return (r.stdout + r.stderr).strip() if r.returncode else ""

    def export_sb3(self, path):
        run_cli("pack", self.folder, path)
        return path

    # ------------------------------------------------------------ run
    def green_flag(self):
        self._started = True
        return self.vm.green_flag()

    def stop(self):
        self.vm.stop_all()

    def broadcast(self, message):
        return self.vm.broadcast(message)

    def press_key(self, name, down=True):
        (self.vm.keys.add if down else self.vm.keys.discard)(name)
        if down:
            self.vm.start_hats("event_whenkeypressed", "KEY_OPTION", name)

    def step(self, frames=1):
        for _ in range(frames):
            self.vm.step()

    def run_until_idle(self, timeout=10.0, max_frames=100000):
        end = time.time() + timeout
        n = 0
        while not self.vm.idle and time.time() < end and n < max_frames:
            self.vm.step(); n += 1
        return n

    def get_fps(self, kind="render"):
        """Measured frames per second over the last second: ``"render"`` (calls to render) or ``"vm"`` (project ticks,
        30 at best)."""
        q = self._ticks if kind == "vm" else self._frames
        if len(q) < 2:
            return 0.0
        span = q[-1] - q[0]
        return (len(q) - 1) / span if span > 0 else 0.0

    def render(self, surface, center=None, scale=1.0):
        """Step the VM (30 Hz) and draw the stage on ``surface``. ``center`` is where Scratch's (0, 0) goes in pygame
        coordinates (default: the middle of the surface)."""
        import pygame
        w, h = surface.get_size()
        center = center or (w // 2, h // 2)
        r = self.renderer
        r.center, r.scale = (center[0], center[1]), float(scale)
        if not self._started:
            self.green_flag()
        now = time.time()
        self._acc += (now - self._last) if self._last else 1.0 / self.fps
        self._last = now
        self._poll_input(center, scale, pygame)
        self._frames.append(now)
        while self._frames and now - self._frames[0] > 1.0:
            self._frames.popleft()
        n = 0
        while self._acc >= 1.0 / self.fps and n < 3:
            self.vm.step(); self._acc -= 1.0 / self.fps; n += 1
            self._ticks.append(now)
        while self._ticks and now - self._ticks[0] > 1.0:
            self._ticks.popleft()
        if self._acc > 0.25:
            self._acc = 0.0
        r.draw(surface)

    def _poll_input(self, center, scale, pygame):
        from .renderer import key_name
        vm = self.vm
        try:
            pressed = pygame.key.get_pressed()
            keys = {key_name(k) for k in _TRACKED if pressed[k]}
        except Exception:
            keys = set()
        for k in keys - self._prev_keys:
            vm.start_hats("event_whenkeypressed", "KEY_OPTION", k)
        self._prev_keys = keys
        vm.keys = keys | ({"any"} if keys else set())
        try:
            mx, my = pygame.mouse.get_pos()
            vm.mouse = ((mx - center[0]) / scale, (center[1] - my) / scale)
            down = bool(pygame.mouse.get_pressed()[0])
        except Exception:
            down = False
        vm.mouse_down = down
        if down and not self._prev_mouse:
            self._click()
        self._prev_mouse = down

    def _click(self):
        vm, r = self.vm, self.renderer
        hit = None
        for t in reversed(vm.all_targets()):
            if t.is_stage or not t.visible:
                continue
            if r.touching(t, "_mouse_"):
                hit = t
                break
        if hit is not None:
            vm.start_hats("event_whenthisspriteclicked", only=hit)
        else:
            vm.start_hats("event_whenstageclicked")

    def on_ask(self, fn):
        """Register ``fn(question) -> answer`` for ``ask and wait`` blocks (default: ``input()`` in the console)."""
        self.vm.ask_handler = fn

    def screenshot(self, path, center=None, scale=1.0):
        import pygame
        surf = pygame.Surface((int(STAGE_W * scale), int(STAGE_H * scale)))
        surf.fill((255, 255, 255))
        self.renderer.center, self.renderer.scale = (surf.get_width() // 2, surf.get_height() // 2), float(scale)
        self.renderer.draw(surf)
        pygame.image.save(surf, path)
        return path

    # ------------------------------------------------------------ targets
    def targets(self):
        return ["Stage"] + [t.name for t in self.vm.targets if not t.is_stage and not t.is_clone]

    sprites = targets

    def sprite(self, name):
        """The live (running) sprite object: x, y, direction, size, visible, costume, ..."""
        t = self.vm.stage if name == "Stage" else self.vm.sprite(name)
        if t is None:
            raise SrthError(f"No sprite called {name!r}.")
        return t

    # ------------------------------------------------------------ variables & lists (live)
    def variables(self, target=None):
        """{name: value} of the global variables, or of ``target``'s own variables (a sprite name or "Stage")."""
        t = self.vm.stage if target in (None, "Stage") else self.sprite(target)
        return {v[0]: v[1] for v in t.vars.values()}

    def get_variable(self, name, target=None):
        v = self.variables(target)
        if name not in v and target is not None:
            v = self.variables(None)
        if name not in v:
            raise SrthError(f"No variable {name!r}.")
        return v[name]

    def set_variable(self, name, value, target=None):
        for t in ([self.sprite(target)] if target and target != "Stage" else []) + [self.vm.stage]:
            for v in t.vars.values():
                if v[0] == name:
                    v[1] = value
                    return
        raise SrthError(f"No variable {name!r}.")

    def lists(self, target=None):
        t = self.vm.stage if target in (None, "Stage") else self.sprite(target)
        return {l[0]: l[1] for l in t.lists.values()}

    def get_list(self, name, target=None):
        l = self.lists(target)
        if name not in l and target is not None:
            l = self.lists(None)
        if name not in l:
            raise SrthError(f"No list {name!r}.")
        return l[name]

    def set_list(self, name, items, target=None):
        l = self.get_list(name, target)
        l[:] = list(items)

    # ------------------------------------------------------------ assets
    def costumes(self, target="Stage"):
        t = self.sprite(target)
        return [{"name": c.name, "format": c.data.get("dataFormat"), "file": c.data.get("md5ext"),
                 "center": (c.cx, c.cy), "resolution": c.res} for c in t.costumes]

    def sounds(self, target="Stage"):
        return [{"name": s.get("name"), "format": s.get("dataFormat"), "file": s.get("md5ext"), "rate": s.get("rate"),
                 "samples": s.get("sampleCount")} for s in self.sprite(target).sounds]

    def _extract(self, items, dest, names):
        os.makedirs(dest, exist_ok=True)
        out = []
        for it in items:
            if names and it["name"] not in names:
                continue
            data = self.assets.get(it["file"])
            if data is None:
                continue
            safe = "".join(ch if ch not in '<>:"/\\|?*' else "_" for ch in it["name"])
            p = os.path.join(dest, f"{safe}.{it['format']}")
            with open(p, "wb") as f:
                f.write(data)
            out.append(p)
        return out

    def extract_costumes(self, target, dest, names=None):
        """Write a sprite's (or the Stage's) costumes as .svg/.png files into ``dest``; returns the paths."""
        return self._extract(self.costumes(target), dest, names)

    def extract_sounds(self, target, dest, names=None):
        return self._extract(self.sounds(target), dest, names)

    def costume_bytes(self, target, name):
        for c in self.costumes(target):
            if c["name"] == name:
                return self.assets[c["file"]]
        raise SrthError(f"No costume {name!r} in {target}.")

    def sound_bytes(self, target, name):
        for c in self.sounds(target):
            if c["name"] == name:
                return self.assets[c["file"]]
        raise SrthError(f"No sound {name!r} in {target}.")

    # ------------------------------------------------------------ code (the .srth files)
    def _dir(self, target):
        if target in (None, "Stage"):
            return self.folder
        for root, _dirs, files in os.walk(self.folder):
            if "data.json" in files and root != self.folder:
                try:
                    with open(os.path.join(root, "data.json"), encoding="utf-8") as f:
                        if json.load(f).get("name") == target:
                            return root
                except (OSError, ValueError):
                    pass
        raise SrthError(f"No sprite called {target!r} in the folder.")

    def code_path(self, target="Stage"):
        d = self._dir(target)
        return os.path.join(d, "stage.srth" if d == self.folder else "code.srth")

    def get_code(self, target="Stage"):
        with open(self.code_path(target), encoding="utf-8") as f:
            return f.read()

    def set_code(self, target, code, reload=True):
        """Replace the whole .srth source of a sprite / the Stage (checked first; raises on syntax errors)."""
        p = self.code_path(target)
        with open(p, encoding="utf-8") as f:
            old = f.read()
        with open(p, "w", encoding="utf-8", newline="\n") as f:
            f.write(code)
        err = self.check()
        if err:
            with open(p, "w", encoding="utf-8", newline="\n") as f:
                f.write(old)
            raise SrthError("The new code has errors, nothing was changed:\n" + err)
        if reload:
            self.reload(keep_state=True)

    def append_code(self, target, code, reload=True):
        cur = self.get_code(target)
        self.set_code(target, cur.rstrip("\n") + "\n\n" + code.strip("\n") + "\n", reload)

    def replace_code(self, target, old, new, reload=True):
        cur = self.get_code(target)
        if old not in cur:
            raise SrthError("The text to replace was not found.")
        self.set_code(target, cur.replace(old, new, 1), reload)

    # ------------------------------------------------------------ data.json
    def _data_path(self, target):
        return os.path.join(self._dir(target), "data.json")

    def data(self, target="Stage"):
        with open(self._data_path(target), encoding="utf-8") as f:
            return json.load(f)

    def set_data(self, target, data=None, reload=True, **fields):
        """Replace data.json of a target, or merge ``fields`` into it (e.g. ``set_data("Cat", x=10)``)."""
        d = dict(data) if data is not None else self.data(target)
        d.update(fields)
        with open(self._data_path(target), "w", encoding="utf-8", newline="\n") as f:
            json.dump(d, f, indent=4, ensure_ascii=False)
        if reload:
            self.reload()

    def set_initial_variable(self, name, value, target="Stage", reload=True):
        d = self.data(target)
        d.setdefault("variables", {})[name] = value
        self.set_data(target, d, reload)


def _tracked():
    import pygame
    codes = [pygame.K_SPACE, pygame.K_UP, pygame.K_DOWN, pygame.K_LEFT, pygame.K_RIGHT, pygame.K_RETURN]
    codes += [getattr(pygame, f"K_{c}") for c in "abcdefghijklmnopqrstuvwxyz0123456789"]
    return codes


class _Lazy:
    def __iter__(self):
        return iter(_tracked())


_TRACKED = _Lazy()
