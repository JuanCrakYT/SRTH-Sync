"""A small Scratch 3 virtual machine in pure Python (rendering lives in render.py).

It runs the ``project.json`` produced by the .srth compiler: sprites, clones, threads (generators), procedures,
variables, lists, broadcasts, pen, sensing, and the core sound/looks/motion blocks. Extension blocks (music,
text-to-speech, ...) are accepted and ignored.
"""
import inspect
import types
import math
import random
import time
import datetime

from .values import to_num, to_str, to_bool, compare, wrap_clamp_direction

STAGE_W, STAGE_H = 480, 360
MAX_CLONES = 300


class ThreadStop(Exception):
    """Raised inside a thread generator to end the script."""


class Costume:
    def __init__(self, data, surface=None):
        self.name = data.get("name", "")
        self.data = data
        self.surface = surface            # pygame surface (loaded lazily by the renderer)
        self.res = data.get("bitmapResolution", 1) or 1
        self.cx = data.get("rotationCenterX", 0)
        self.cy = data.get("rotationCenterY", 0)


class Target:
    def __init__(self, vm, data, is_stage=False):
        self.vm = vm
        self.is_stage = is_stage
        self.name = "Stage" if is_stage else data.get("name", "Sprite")
        self.blocks = data.get("blocks", {})
        self.data = data
        self.vars = {}      # id -> [name, value]
        self.lists = {}     # id -> [name, list]
        for vid, v in (data.get("variables") or {}).items():
            self.vars[vid] = [v[0], v[1]]
        for lid, l in (data.get("lists") or {}).items():
            self.lists[lid] = [l[0], list(l[1])]
        self.costumes = [Costume(c) for c in data.get("costumes", [])]
        self.sounds = data.get("sounds", [])
        self.costume = int(data.get("currentCostume", 0) or 0)
        self.x = float(data.get("x", 0) or 0)
        self.y = float(data.get("y", 0) or 0)
        self.direction = float(data.get("direction", 90) if data.get("direction") is not None else 90)
        self.size = float(data.get("size", 100) if data.get("size") is not None else 100)
        self.visible = bool(data.get("visible", not is_stage))
        self.rotation_style = data.get("rotationStyle", "all around")
        self.layer = data.get("layerOrder", 0)
        self.volume = float(data.get("volume", 100) if data.get("volume") is not None else 100)
        self.effects = {"ghost": 0.0, "brightness": 0.0, "color": 0.0, "fisheye": 0.0, "whirl": 0.0, "pixelate": 0.0,
                        "mosaic": 0.0}
        self.say = None     # (text, is_think)
        self.is_clone = False
        self.original = self
        self.deleted = False
        self.pen = {"down": False, "size": 1.0, "h": 66.66, "s": 100.0, "v": 100.0, "a": 0.0}
        self.procs = {}
        self.hats = []
        self.playing = []
        self._index()

    # ---- indexing ----
    def _index(self):
        self.procs, self.hats = {}, []
        for bid, b in self.blocks.items():
            if not isinstance(b, dict):
                continue
            if b.get("opcode") == "procedures_definition":
                proto = self.blocks.get((b.get("inputs", {}).get("custom_block") or [0, None])[1])
                if proto and proto.get("mutation"):
                    m = proto["mutation"]
                    names = _jl(m.get("argumentnames"))
                    ids = _jl(m.get("argumentids"))
                    self.procs[m.get("proccode")] = (bid, names, ids, str(m.get("warp")).lower() == "true")
            if b.get("topLevel") and b.get("opcode", "").split("_")[0] in ("event", "control", "faceSensing", "videoSensing", "makeymakey", "microbit", "boost", "ev3", "wedo2", "gdxfor", "music", "translate", "text2speech", "pen") and b.get("opcode") != "procedures_definition":
                if _is_hat(b["opcode"]):
                    self.hats.append(bid)

    def clone_of(self):
        c = Target.__new__(Target)
        c.__dict__.update(self.__dict__)
        c.vars = {k: [v[0], v[1]] for k, v in self.vars.items()}
        c.lists = {k: [v[0], list(v[1])] for k, v in self.lists.items()}
        c.effects = dict(self.effects)
        c.pen = dict(self.pen)
        c.playing = []
        c.say = None
        c.is_clone = True
        c.original = self.original
        c.deleted = False
        return c

    # ---- variables ----
    def find_var(self, vid, name):
        t = self
        if vid in t.vars:
            return t.vars[vid]
        stage = self.vm.stage
        if vid in stage.vars:
            return stage.vars[vid]
        for src in (t, stage):
            for v in src.vars.values():
                if v[0] == name:
                    return v
        return None

    def find_list(self, lid, name):
        if lid in self.lists:
            return self.lists[lid]
        stage = self.vm.stage
        if lid in stage.lists:
            return stage.lists[lid]
        for src in (self, stage):
            for l in src.lists.values():
                if l[0] == name:
                    return l
        return None


def _jl(s):
    import json
    try:
        return json.loads(s) if isinstance(s, str) else (s or [])
    except ValueError:
        return []


_HATS = {"event_whenflagclicked", "event_whenkeypressed", "event_whenthisspriteclicked", "event_whenstageclicked",
         "event_whenbackdropswitchesto", "event_whengreaterthan", "event_whenbroadcastreceived",
         "control_start_as_clone", "event_whentouchingobject"}


def _is_hat(op):
    return op in _HATS or op.split("_", 1)[-1].startswith("when")


class Thread:
    def __init__(self, target, hat_id, gen):
        self.target = target
        self.hat = hat_id
        self.gen = gen
        self.args = {}
        self.warp = False
        self.done = False
        self.broadcast_waiters = 0


class VM:
    def __init__(self, project_json, hooks=None):
        self._cc = {}
        self._stk = {}
        self._keep = []
        self.hooks = hooks or Hooks()
        self.targets = []
        self.stage = None
        self.threads = []
        self.timer_start = time.time()
        self.answer = ""
        self.keys = set()
        self.mouse = (0.0, 0.0)
        self.mouse_down = False
        self.running = False
        self.clone_count = 0
        self.broadcast_names = {}
        self._gt_state = {}
        self._rand = random.Random()
        self.ask_handler = None
        self.counter = 0
        self.monitors = project_json.get("monitors", [])
        for td in sorted(project_json["targets"], key=lambda t: (not t.get("isStage"), t.get("layerOrder", 0))):
            t = Target(self, td, is_stage=bool(td.get("isStage")))
            self.targets.append(t)
            if t.is_stage:
                self.stage = t
        for bid, name in (self.stage.data.get("broadcasts") or {}).items():
            self.broadcast_names[bid] = name
        self.targets.sort(key=lambda t: (not t.is_stage, t.layer))

    # ---- targets ----
    def sprite(self, name):
        for t in self.targets:
            if t.name == name and not t.is_clone:
                return t
        return None

    def all_targets(self):
        return [t for t in self.targets if not t.deleted]

    # ---- threads ----
    def start_hat(self, target, hat_id, restart=True):
        for th in self.threads:
            if th.target is target and th.hat == hat_id and not th.done:
                if not restart:
                    return th
                th.done = True
        th = Thread(target, hat_id, None)
        th.gen = self._run_stack(th, target, target.blocks[hat_id].get("next"))
        self.threads.append(th)
        return th

    def start_hats(self, opcode, field=None, value=None, only=None):
        started = []
        for t in list(self.all_targets()):
            if only is not None and t is not only:
                continue
            for hid in t.hats:
                b = t.blocks[hid]
                if b.get("opcode") != opcode:
                    continue
                if field is not None:
                    fv = (b.get("fields", {}).get(field) or [None])[0]
                    if fv is None or str(fv).lower() != str(value).lower():
                        if not (field == "KEY_OPTION" and str(fv).lower() == "any"):
                            continue
                started.append(self.start_hat(t, hid))
        return started

    def green_flag(self):
        self.stop_all(keep_clones=False)
        self.timer_start = time.time()
        self.running = True
        return self.start_hats("event_whenflagclicked")

    def stop_all(self, keep_clones=False):
        for th in self.threads:
            th.done = True
        self.threads = []
        for t in list(self.targets):
            if t.is_clone:
                t.deleted = True
        self.targets = [t for t in self.targets if not t.deleted]
        self.clone_count = 0
        for t in self.targets:
            t.say = None
            for s in t.playing:
                try:
                    s.stop()
                except Exception:
                    pass
            t.playing = []
        self.running = False

    def broadcast(self, name, wait=False):
        started = []
        low = str(name).lower()
        for t in list(self.all_targets()):
            for hid in t.hats:
                b = t.blocks[hid]
                if b.get("opcode") == "event_whenbroadcastreceived":
                    fv = (b.get("fields", {}).get("BROADCAST_OPTION") or [None])[0]
                    if fv is not None and str(fv).lower() == low:
                        started.append(self.start_hat(t, hid))
        return started

    # ---- frame ----
    def step(self):
        """Run every thread until its next yield (one Scratch frame)."""
        self._poll_triggers()
        for th in list(self.threads):
            if th.done or th.target.deleted:
                th.done = True
                continue
            try:
                next(th.gen)
            except StopIteration:
                th.done = True
            except ThreadStop:
                th.done = True
        self.threads = [th for th in self.threads if not th.done]
        if not self.threads:
            self.running = bool(self.threads)

    def _poll_triggers(self):
        # "when timer > x" / loudness hats
        for t in self.all_targets():
            for hid in t.hats:
                b = t.blocks[hid]
                if b.get("opcode") != "event_whengreaterthan":
                    continue
                kind = (b.get("fields", {}).get("WHENGREATERTHANMENU") or ["TIMER"])[0]
                val = to_num(self.eval_input(t, b, "VALUE", None))
                cur = (time.time() - self.timer_start) if str(kind).upper() == "TIMER" else 0.0
                state = cur > val
                key = (id(t), hid)
                if state and not self._gt_state.get(key, False):
                    self.start_hat(t, hid, restart=False)
                self._gt_state[key] = state

    @property
    def idle(self):
        return not self.threads

    # ---- evaluation ----
    def eval_input(self, t, b, name, th):
        ent = self._cc.get(id(b))
        if ent is None:
            ent = self._cc[id(b)] = (b, {})        # keeps ``b`` alive so its id is never reused
        f = ent[1].get(name)
        if f is None:
            f = ent[1][name] = _cslot(self, t.blocks, (b.get("inputs") or {}).get(name))
        return f(t, th)

    def _eval_slot(self, t, inp, th):
        v = inp[1] if len(inp) > 1 else None
        if isinstance(v, str):
            blk = t.blocks.get(v)
            if blk is None:
                return ""
            return self.eval_block(t, blk, th)
        if isinstance(v, list):
            kind = v[0]
            if kind in (4, 5, 6, 7, 8, 9, 10):
                return v[1]
            if kind == 11:
                return v[1]
            if kind == 12:
                var = t.find_var(v[2] if len(v) > 2 else None, v[1])
                return var[1] if var else 0
            if kind == 13:
                lst = t.find_list(v[2] if len(v) > 2 else None, v[1])
                return " ".join(to_str(x) for x in lst[1]) if lst else ""
            return v[1] if len(v) > 1 else ""
        return ""

    def field(self, b, name, default=None):
        f = (b.get("fields") or {}).get(name)
        return f[0] if f else default

    def eval_block(self, t, b, th):
        op = b.get("opcode", "")
        fn = _REPORTERS.get(op)
        if fn is not None:
            return fn(self, t, b, th)
        flds = b.get("fields") or {}
        if len(flds) == 1:                       # menus / shadows
            return next(iter(flds.values()))[0]
        return 0 if op.startswith(("music_", "translate_", "faceSensing_", "videoSensing_", "ev3_", "boost_", "wedo2_", "gdxfor_", "microbit_", "makeymakey_")) else ""

    # ---- stack execution ----
    def _chain(self, t, bid):
        """Statements of the stack starting at ``bid`` as a list of (block, callable, is_fast), built once."""
        key = (id(t.blocks), bid)
        ch = self._stk.get(key)
        if ch is None:
            ch = []
            cur = bid
            while cur:
                b = t.blocks.get(cur)
                if b is None or not isinstance(b, dict):
                    break
                fast = _cstmt(self, t.blocks, b)
                ch.append((b, fast or _STATEMENTS.get(b.get("opcode")), fast is not None))
                cur = b.get("next")
            self._stk[key] = ch
            self._keep.append(t.blocks)                 # keep the dict alive so its id is not reused
        return ch

    def _run_stack(self, th, t, bid):
        for b, fn, fast in (self._stk.get((id(t.blocks), bid)) or self._chain(t, bid)):
            if fn is not None:
                r = fn(t, th) if fast else fn(self, t, b, th)
                if type(r) is _GEN:
                    yield from r

    def run_substack(self, th, t, b, name="SUBSTACK"):
        inp = (b.get("inputs") or {}).get(name)
        if not inp or not isinstance(inp[1], str):
            return
        yield from self._run_stack(th, t, inp[1])

    def frame_end(self, th):
        """Loops yield after every iteration unless running in warp mode."""
        if not th.warp:
            yield

    # ---- helpers used by blocks ----
    def key_down(self, name):
        return name in self.keys or (name == "any" and bool(self.keys))

    def sound_by(self, t, v):
        sounds = t.sounds
        if isinstance(v, (int, float)) or (isinstance(v, str) and v.strip().lstrip("-").isdigit()):
            if not sounds:
                return None
            i = int(to_num(v)) - 1
            return sounds[i % len(sounds)]
        for s in sounds:
            if s.get("name") == v:
                return s
        return None

    def costume_index(self, t, v):
        n = len(t.costumes)
        if n == 0:
            return 0
        if isinstance(v, bool):
            return t.costume
        if isinstance(v, (int, float)):
            return int(v - 1) % n if v == v else 0
        for i, c in enumerate(t.costumes):
            if c.name == v:
                return i
        low = to_str(v).lower()
        if low == "next costume":
            return (t.costume + 1) % n
        if low == "previous costume":
            return (t.costume - 1) % n
        s = to_str(v).strip()
        if s != "" and s.lstrip("-").replace(".", "", 1).isdigit():
            return int(float(s) - 1) % n
        return t.costume


class Hooks:
    """Callbacks the renderer / host app can override."""
    def play_sound(self, target, sound):
        return 0.0

    def stop_sounds(self, target):
        pass

    def ask(self, question):
        return ""

    def touching(self, target, other):
        return False

    def touching_color(self, target, color):
        return False

    def draw_line(self, target, x0, y0, x1, y1):
        pass

    def stamp(self, target):
        pass

    def clear_pen(self):
        pass

    def size_of(self, target):
        return (0.0, 0.0)

    def say(self, target, text, think):
        pass


# ======================================================================================= reporters
_GEN = types.GeneratorType
_REPORTERS = {}
_STATEMENTS = {}


def reporter(*ops):
    def d(fn):
        for o in ops:
            _REPORTERS[o] = fn
        return fn
    return d


def statement(*ops):
    def d(fn):
        for o in ops:
            _STATEMENTS[o] = fn
        return fn
    return d


def N(vm, t, b, th, name):
    return to_num(vm.eval_input(t, b, name, th))


def S(vm, t, b, th, name):
    return to_str(vm.eval_input(t, b, name, th))


@reporter("operator_add")
def _(vm, t, b, th): return N(vm, t, b, th, "NUM1") + N(vm, t, b, th, "NUM2")
@reporter("operator_subtract")
def _(vm, t, b, th): return N(vm, t, b, th, "NUM1") - N(vm, t, b, th, "NUM2")
@reporter("operator_multiply")
def _(vm, t, b, th): return N(vm, t, b, th, "NUM1") * N(vm, t, b, th, "NUM2")


@reporter("operator_divide")
def _(vm, t, b, th):
    a, c = N(vm, t, b, th, "NUM1"), N(vm, t, b, th, "NUM2")
    if c == 0:
        return math.nan if a == 0 else (math.inf if a > 0 else -math.inf)
    return a / c


@reporter("operator_mod")
def _(vm, t, b, th):
    a, c = N(vm, t, b, th, "NUM1"), N(vm, t, b, th, "NUM2")
    if c == 0:
        return math.nan
    r = math.fmod(a, c)
    if r / c < 0:
        r += c
    return r


@reporter("operator_random")
def _(vm, t, b, th):
    lo, hi = vm.eval_input(t, b, "FROM", th), vm.eval_input(t, b, "TO", th)
    a, c = to_num(lo), to_num(hi)
    if a > c:
        a, c = c, a
    if float(a).is_integer() and float(c).is_integer() and "." not in to_str(lo) and "." not in to_str(hi):
        return float(vm._rand.randint(int(a), int(c)))
    return a + vm._rand.random() * (c - a)


@reporter("operator_lt")
def _(vm, t, b, th): return compare(vm.eval_input(t, b, "OPERAND1", th), vm.eval_input(t, b, "OPERAND2", th)) < 0
@reporter("operator_gt")
def _(vm, t, b, th): return compare(vm.eval_input(t, b, "OPERAND1", th), vm.eval_input(t, b, "OPERAND2", th)) > 0
@reporter("operator_equals")
def _(vm, t, b, th): return compare(vm.eval_input(t, b, "OPERAND1", th), vm.eval_input(t, b, "OPERAND2", th)) == 0
@reporter("operator_and")
def _(vm, t, b, th): return to_bool(vm.eval_input(t, b, "OPERAND1", th)) and to_bool(vm.eval_input(t, b, "OPERAND2", th))
@reporter("operator_or")
def _(vm, t, b, th): return to_bool(vm.eval_input(t, b, "OPERAND1", th)) or to_bool(vm.eval_input(t, b, "OPERAND2", th))
@reporter("operator_not")
def _(vm, t, b, th): return not to_bool(vm.eval_input(t, b, "OPERAND", th))
@reporter("operator_join")
def _(vm, t, b, th): return S(vm, t, b, th, "STRING1") + S(vm, t, b, th, "STRING2")


@reporter("operator_letter_of")
def _(vm, t, b, th):
    i, s = int(N(vm, t, b, th, "LETTER")), S(vm, t, b, th, "STRING")
    return s[i - 1] if 1 <= i <= len(s) else ""


@reporter("operator_length")
def _(vm, t, b, th): return float(len(S(vm, t, b, th, "STRING")))
@reporter("operator_contains")
def _(vm, t, b, th): return S(vm, t, b, th, "STRING2").lower() in S(vm, t, b, th, "STRING1").lower()


@reporter("operator_round")
def _(vm, t, b, th): return float(math.floor(N(vm, t, b, th, "NUM") + 0.5))


@reporter("operator_mathop")
def _(vm, t, b, th):
    op, x = str(vm.field(b, "OPERATOR", "abs")).lower(), N(vm, t, b, th, "NUM")
    try:
        if op == "abs": return abs(x)
        if op == "floor": return float(math.floor(x))
        if op == "ceiling": return float(math.ceil(x))
        if op == "sqrt": return math.sqrt(x) if x >= 0 else math.nan
        if op == "sin": return round(math.sin(math.radians(x)), 10)
        if op == "cos": return round(math.cos(math.radians(x)), 10)
        if op == "tan":
            return math.nan if x % 180 == 90 else round(math.tan(math.radians(x)), 10)
        if op == "asin": return math.degrees(math.asin(x))
        if op == "acos": return math.degrees(math.acos(x))
        if op == "atan": return math.degrees(math.atan(x))
        if op == "ln": return math.log(x) if x > 0 else (-math.inf if x == 0 else math.nan)
        if op == "log": return math.log10(x) if x > 0 else (-math.inf if x == 0 else math.nan)
        if op == "e ^": return math.exp(x)
        if op == "10 ^": return 10.0 ** x
    except (ValueError, OverflowError):
        return math.nan
    return 0.0


@reporter("data_variable")
def _(vm, t, b, th):
    f = (b.get("fields") or {}).get("VARIABLE") or ["", None]
    v = t.find_var(f[1] if len(f) > 1 else None, f[0])
    return v[1] if v else 0


@reporter("data_listcontents")
def _(vm, t, b, th):
    f = (b.get("fields") or {}).get("LIST") or ["", None]
    l = t.find_list(f[1] if len(f) > 1 else None, f[0])
    if not l:
        return ""
    items = l[1]
    if all(len(to_str(i)) == 1 for i in items):
        return "".join(to_str(i) for i in items)
    return " ".join(to_str(i) for i in items)


def _list(vm, t, b):
    f = (b.get("fields") or {}).get("LIST") or ["", None]
    return t.find_list(f[1] if len(f) > 1 else None, f[0])


def _index(vm, t, b, th, lst, name="INDEX", allow_end=False):
    raw = vm.eval_input(t, b, name, th)
    s = to_str(raw).lower()
    n = len(lst)
    if s == "last":
        return n if n else 0
    if s == "random" or s == "any":
        return vm._rand.randint(1, n) if n else 0
    i = int(to_num(raw))
    return i


@reporter("data_itemoflist")
def _(vm, t, b, th):
    l = _list(vm, t, b)
    if not l: return ""
    i = _index(vm, t, b, th, l[1])
    return l[1][i - 1] if 1 <= i <= len(l[1]) else ""


@reporter("data_itemnumoflist")
def _(vm, t, b, th):
    l = _list(vm, t, b)
    item = vm.eval_input(t, b, "ITEM", th)
    if l:
        for i, x in enumerate(l[1]):
            if compare(x, item) == 0:
                return float(i + 1)
    return 0.0


@reporter("data_lengthoflist")
def _(vm, t, b, th):
    l = _list(vm, t, b)
    return float(len(l[1])) if l else 0.0


@reporter("data_listcontainsitem")
def _(vm, t, b, th):
    l = _list(vm, t, b)
    item = vm.eval_input(t, b, "ITEM", th)
    return bool(l) and any(compare(x, item) == 0 for x in l[1])


@reporter("argument_reporter_string_number")
def _(vm, t, b, th): return (th.args.get(vm.field(b, "VALUE")) if th else None) if th and vm.field(b, "VALUE") in th.args else 0
@reporter("argument_reporter_boolean")
def _(vm, t, b, th): return to_bool(th.args.get(vm.field(b, "VALUE"), False)) if th else False


# ---- motion / looks reporters
@reporter("motion_xposition")
def _(vm, t, b, th): return t.x
@reporter("motion_yposition")
def _(vm, t, b, th): return t.y
@reporter("motion_direction")
def _(vm, t, b, th): return t.direction
@reporter("looks_size")
def _(vm, t, b, th): return float(round(t.size))


@reporter("looks_costumenumbername")
def _(vm, t, b, th):
    if vm.field(b, "NUMBER_NAME", "number") == "name":
        return t.costumes[t.costume].name if t.costumes else ""
    return float(t.costume + 1)


@reporter("looks_backdropnumbername")
def _(vm, t, b, th):
    s = vm.stage
    if vm.field(b, "NUMBER_NAME", "number") == "name":
        return s.costumes[s.costume].name if s.costumes else ""
    return float(s.costume + 1)


@reporter("sound_volume")
def _(vm, t, b, th): return t.volume


# ---- sensing reporters
@reporter("sensing_timer")
def _(vm, t, b, th): return time.time() - vm.timer_start
@reporter("sensing_mousex")
def _(vm, t, b, th): return float(round(vm.mouse[0]))
@reporter("sensing_mousey")
def _(vm, t, b, th): return float(round(vm.mouse[1]))
@reporter("sensing_mousedown")
def _(vm, t, b, th): return vm.mouse_down
@reporter("sensing_answer")
def _(vm, t, b, th): return vm.answer
@reporter("sensing_loudness")
def _(vm, t, b, th): return 0.0
@reporter("sensing_username")
def _(vm, t, b, th): return ""


@reporter("sensing_keypressed")
def _(vm, t, b, th):
    return vm.key_down(str(vm.eval_input(t, b, "KEY_OPTION", th)))


@reporter("sensing_touchingobject")
def _(vm, t, b, th):
    return bool(vm.hooks.touching(t, str(vm.eval_input(t, b, "TOUCHINGOBJECTMENU", th))))


@reporter("sensing_touchingcolor", "sensing_coloristouchingcolor")
def _(vm, t, b, th):
    return bool(vm.hooks.touching_color(t, vm.eval_input(t, b, "COLOR", th)))


def _target_by_menu(vm, t, name):
    if name in ("_mouse_", "_random_"):
        return None
    if name == "_stage_":
        return vm.stage
    return vm.sprite(name)


@reporter("sensing_distanceto")
def _(vm, t, b, th):
    m = str(vm.eval_input(t, b, "DISTANCETOMENU", th))
    if m == "_mouse_":
        tx, ty = vm.mouse
    else:
        o = vm.sprite(m)
        if not o:
            return 10000.0
        tx, ty = o.x, o.y
    return math.hypot(t.x - tx, t.y - ty)


@reporter("sensing_of")
def _(vm, t, b, th):
    prop = str(vm.field(b, "PROPERTY", ""))
    obj = str(vm.eval_input(t, b, "OBJECT", th))
    o = vm.stage if obj == "_stage_" else vm.sprite(obj)
    if o is None:
        return 0
    if prop == "x position": return o.x
    if prop == "y position": return o.y
    if prop == "direction": return o.direction
    if prop == "costume #" or prop == "backdrop #": return float(o.costume + 1)
    if prop == "costume name" or prop == "backdrop name": return o.costumes[o.costume].name if o.costumes else ""
    if prop == "size": return o.size
    if prop == "volume": return o.volume
    for v in o.vars.values():
        if v[0] == prop:
            return v[1]
    return 0


@reporter("sensing_current")
def _(vm, t, b, th):
    now = datetime.datetime.now()
    m = str(vm.field(b, "CURRENTMENU", "YEAR")).lower()
    return float({"year": now.year, "month": now.month, "date": now.day, "dayofweek": (now.weekday() + 1) % 7 + 1,
                  "hour": now.hour, "minute": now.minute, "second": now.second}.get(m, 0))


@reporter("sensing_dayssince2000")
def _(vm, t, b, th):
    return (time.time() - datetime.datetime(2000, 1, 1, tzinfo=datetime.timezone.utc).timestamp()) / 86400.0


# ======================================================================================= statements
@statement("motion_movesteps")
def _(vm, t, b, th):
    d = N(vm, t, b, th, "STEPS")
    r = math.radians(t.direction)
    _goto(vm, t, t.x + d * math.sin(r), t.y + d * math.cos(r))


@statement("motion_turnright")
def _(vm, t, b, th): t.direction = wrap_clamp_direction(t.direction + N(vm, t, b, th, "DEGREES"))
@statement("motion_turnleft")
def _(vm, t, b, th): t.direction = wrap_clamp_direction(t.direction - N(vm, t, b, th, "DEGREES"))
@statement("motion_pointindirection")
def _(vm, t, b, th): t.direction = wrap_clamp_direction(N(vm, t, b, th, "DIRECTION"))


def _fence(vm, t, x, y):
    """Like scratch-vm's keepInFence: a sprite always keeps min(15, half its size) pixels inside the stage."""
    w, h = vm.hooks.size_of(t)
    if w <= 0 or h <= 0 or t.is_stage:
        return x, y
    m = min(15, math.floor(min(w, h) / 2))
    x = min(max(x, -STAGE_W / 2 - w / 2 + m), STAGE_W / 2 + w / 2 - m)
    y = min(max(y, -STAGE_H / 2 - h / 2 + m), STAGE_H / 2 + h / 2 - m)
    return x, y


def _goto(vm, t, x, y):
    ox, oy = t.x, t.y
    x, y = _fence(vm, t, x, y)
    t.x, t.y = x, y
    if t.pen["down"] and not t.is_stage:
        vm.hooks.draw_line(t, ox, oy, x, y)


@statement("motion_gotoxy")
def _(vm, t, b, th): _goto(vm, t, N(vm, t, b, th, "X"), N(vm, t, b, th, "Y"))
@statement("motion_changexby")
def _(vm, t, b, th): _goto(vm, t, t.x + N(vm, t, b, th, "DX"), t.y)
@statement("motion_changeyby")
def _(vm, t, b, th): _goto(vm, t, t.x, t.y + N(vm, t, b, th, "DY"))
@statement("motion_setx")
def _(vm, t, b, th): _goto(vm, t, N(vm, t, b, th, "X"), t.y)
@statement("motion_sety")
def _(vm, t, b, th): _goto(vm, t, t.x, N(vm, t, b, th, "Y"))


def _menu_pos(vm, t, m):
    if m == "_mouse_":
        return vm.mouse
    if m == "_random_":
        return (vm._rand.randint(-240, 240), vm._rand.randint(-180, 180))
    o = vm.sprite(m)
    return (o.x, o.y) if o else None


@statement("motion_goto")
def _(vm, t, b, th):
    p = _menu_pos(vm, t, str(vm.eval_input(t, b, "TO", th)))
    if p:
        _goto(vm, t, p[0], p[1])


@statement("motion_pointtowards")
def _(vm, t, b, th):
    p = _menu_pos(vm, t, str(vm.eval_input(t, b, "TOWARDS", th)))
    if p:
        dx, dy = p[0] - t.x, p[1] - t.y
        t.direction = wrap_clamp_direction(90 - math.degrees(math.atan2(dy, dx)))


def _glide(vm, t, th, secs, x, y):
    start = time.time()
    sx, sy = t.x, t.y
    if secs <= 0:
        _goto(vm, t, x, y)
        return
    while True:
        f = (time.time() - start) / secs
        if f >= 1:
            _goto(vm, t, x, y)
            return
        _goto(vm, t, sx + (x - sx) * f, sy + (y - sy) * f)
        yield


@statement("motion_glidesecstoxy")
def _(vm, t, b, th): return _glide(vm, t, th, N(vm, t, b, th, "SECS"), N(vm, t, b, th, "X"), N(vm, t, b, th, "Y"))


@statement("motion_glideto")
def _(vm, t, b, th):
    p = _menu_pos(vm, t, str(vm.eval_input(t, b, "TO", th)))
    return _glide(vm, t, th, N(vm, t, b, th, "SECS"), *(p or (t.x, t.y)))


@statement("motion_ifonedgebounce")
def _(vm, t, b, th):
    w, h = vm.hooks.size_of(t)
    hw, hh = w / 2, h / 2
    d = math.radians(t.direction)
    dx, dy = math.sin(d), math.cos(d)
    bounced = False
    if t.x - hw < -240 and dx < 0: t.x = -240 + hw; dx = -dx; bounced = True
    if t.x + hw > 240 and dx > 0: t.x = 240 - hw; dx = -dx; bounced = True
    if t.y + hh > 180 and dy > 0: t.y = 180 - hh; dy = -dy; bounced = True
    if t.y - hh < -180 and dy < 0: t.y = -180 + hh; dy = -dy; bounced = True
    if bounced:
        t.direction = wrap_clamp_direction(math.degrees(math.atan2(dx, dy)))


@statement("motion_setrotationstyle")
def _(vm, t, b, th): t.rotation_style = str(vm.field(b, "STYLE", "all around"))


# ---- looks
@statement("looks_say", "looks_think")
def _(vm, t, b, th):
    text = vm.eval_input(t, b, "MESSAGE", th)
    t.say = (to_str(text), b["opcode"] == "looks_think") if to_str(text) != "" else None


def _say_for(vm, t, b, th, think):
    text = to_str(vm.eval_input(t, b, "MESSAGE", th))
    secs = N(vm, t, b, th, "SECS")
    t.say = (text, think) if text != "" else None
    mine = t.say
    end = time.time() + secs
    while time.time() < end:
        yield
    if t.say is mine:
        t.say = None


@statement("looks_sayforsecs")
def _(vm, t, b, th): return _say_for(vm, t, b, th, False)
@statement("looks_thinkforsecs")
def _(vm, t, b, th): return _say_for(vm, t, b, th, True)


@statement("looks_switchcostumeto")
def _(vm, t, b, th): t.costume = vm.costume_index(t, vm.eval_input(t, b, "COSTUME", th))
@statement("looks_nextcostume")
def _(vm, t, b, th): t.costume = (t.costume + 1) % max(1, len(t.costumes))


def _set_backdrop(vm, v):
    s = vm.stage
    s.costume = vm.costume_index(s, v)
    name = s.costumes[s.costume].name if s.costumes else ""
    return vm.start_hats("event_whenbackdropswitchesto", "BACKDROP", name)


@statement("looks_switchbackdropto")
def _(vm, t, b, th): _set_backdrop(vm, vm.eval_input(t, b, "BACKDROP", th))


@statement("looks_switchbackdroptoandwait")
def _(vm, t, b, th):
    started = _set_backdrop(vm, vm.eval_input(t, b, "BACKDROP", th))
    while any(not s.done for s in started):
        yield


@statement("looks_nextbackdrop")
def _(vm, t, b, th): _set_backdrop(vm, "next backdrop" and (vm.stage.costume + 2))
@statement("looks_setsizeto")
def _(vm, t, b, th): t.size = max(5.0, N(vm, t, b, th, "SIZE"))
@statement("looks_changesizeby")
def _(vm, t, b, th): t.size = max(5.0, t.size + N(vm, t, b, th, "CHANGE"))
@statement("looks_show")
def _(vm, t, b, th): t.visible = True
@statement("looks_hide")
def _(vm, t, b, th): t.visible = False


@statement("looks_seteffectto")
def _(vm, t, b, th): t.effects[str(vm.field(b, "EFFECT", "ghost")).lower()] = N(vm, t, b, th, "VALUE")
@statement("looks_changeeffectby")
def _(vm, t, b, th):
    k = str(vm.field(b, "EFFECT", "ghost")).lower()
    t.effects[k] = t.effects.get(k, 0.0) + N(vm, t, b, th, "CHANGE")
@statement("looks_cleargraphiceffects")
def _(vm, t, b, th):
    for k in t.effects: t.effects[k] = 0.0


@statement("looks_gotofrontback")
def _(vm, t, b, th):
    ts = [x for x in vm.targets if not x.is_stage]
    if t in ts: ts.remove(t)
    ts = ts + [t] if vm.field(b, "FRONT_BACK", "front") == "front" else [t] + ts
    vm.targets = [vm.stage] + ts


@statement("looks_goforwardbackwardlayers")
def _(vm, t, b, th):
    ts = [x for x in vm.targets if not x.is_stage]
    if t not in ts: return
    i = ts.index(t)
    n = int(N(vm, t, b, th, "NUM")) * (1 if vm.field(b, "FORWARD_BACKWARD", "forward") == "forward" else -1)
    ts.remove(t)
    ts.insert(max(0, min(len(ts), i + n)), t)
    vm.targets = [vm.stage] + ts


# ---- sound
@statement("sound_play")
def _(vm, t, b, th): vm.hooks.play_sound(t, vm.sound_by(t, vm.eval_input(t, b, "SOUND_MENU", th)))


@statement("sound_playuntildone")
def _(vm, t, b, th):
    secs = vm.hooks.play_sound(t, vm.sound_by(t, vm.eval_input(t, b, "SOUND_MENU", th))) or 0.0
    end = time.time() + secs
    while time.time() < end:
        yield


@statement("sound_stopallsounds")
def _(vm, t, b, th):
    for x in vm.all_targets(): vm.hooks.stop_sounds(x)


@statement("sound_setvolumeto")
def _(vm, t, b, th): t.volume = max(0.0, min(100.0, N(vm, t, b, th, "VOLUME")))
@statement("sound_changevolumeby")
def _(vm, t, b, th): t.volume = max(0.0, min(100.0, t.volume + N(vm, t, b, th, "VOLUME")))


# ---- events
@statement("event_broadcast")
def _(vm, t, b, th): vm.broadcast(vm.eval_input(t, b, "BROADCAST_INPUT", th))


@statement("event_broadcastandwait")
def _(vm, t, b, th):
    started = vm.broadcast(vm.eval_input(t, b, "BROADCAST_INPUT", th))
    while any(not s.done for s in started):
        yield


# ---- control
@statement("control_wait")
def _(vm, t, b, th):
    end = time.time() + N(vm, t, b, th, "DURATION")
    while time.time() < end:
        yield
    yield


@statement("control_repeat")
def _(vm, t, b, th):
    for _i in range(int(max(0, round(N(vm, t, b, th, "TIMES"))))):
        yield from vm.run_substack(th, t, b)
        yield from vm.frame_end(th)


@statement("control_forever")
def _(vm, t, b, th):
    while True:
        yield from vm.run_substack(th, t, b)
        yield from vm.frame_end(th) if not th.warp else iter(())
        if th.warp:
            yield


@statement("control_if")
def _(vm, t, b, th):
    if to_bool(vm.eval_input(t, b, "CONDITION", th)):
        yield from vm.run_substack(th, t, b)


@statement("control_if_else")
def _(vm, t, b, th):
    yield from vm.run_substack(th, t, b, "SUBSTACK" if to_bool(vm.eval_input(t, b, "CONDITION", th)) else "SUBSTACK2")


@statement("control_wait_until")
def _(vm, t, b, th):
    while not to_bool(vm.eval_input(t, b, "CONDITION", th)):
        yield


@statement("control_repeat_until")
def _(vm, t, b, th):
    while not to_bool(vm.eval_input(t, b, "CONDITION", th)):
        yield from vm.run_substack(th, t, b)
        yield from vm.frame_end(th)


@statement("control_while")
def _(vm, t, b, th):
    while to_bool(vm.eval_input(t, b, "CONDITION", th)):
        yield from vm.run_substack(th, t, b)
        yield from vm.frame_end(th)


@statement("control_for_each")
def _(vm, t, b, th):
    f = (b.get("fields") or {}).get("VARIABLE") or ["", None]
    var = t.find_var(f[1] if len(f) > 1 else None, f[0])
    for i in range(int(max(0, N(vm, t, b, th, "VALUE")))):
        if var is not None:
            var[1] = float(i + 1)
        yield from vm.run_substack(th, t, b)
        yield from vm.frame_end(th)


@statement("control_stop")
def _(vm, t, b, th):
    opt = str(vm.field(b, "STOP_OPTION", "all"))
    if opt == "all":
        vm.stop_all()
        raise ThreadStop()
    if opt == "this script":
        raise ThreadStop()
    for x in vm.threads:
        if x.target is t and x is not th:
            x.done = True


@statement("control_create_clone_of")
def _(vm, t, b, th):
    m = str(vm.eval_input(t, b, "CLONE_OPTION", th))
    src = t if m == "_myself_" else vm.sprite(m)
    if src is None or src.is_stage or vm.clone_count >= MAX_CLONES:
        return
    c = src.clone_of()
    vm.targets.insert(vm.targets.index(src.original if src.original in vm.targets else src) + 1, c)
    vm.clone_count += 1
    c.deleted = False
    for hid in c.hats:
        if c.blocks[hid].get("opcode") == "control_start_as_clone":
            vm.start_hat(c, hid)


@statement("control_delete_this_clone")
def _(vm, t, b, th):
    if t.is_clone:
        t.deleted = True
        vm.clone_count = max(0, vm.clone_count - 1)
        for x in vm.threads:
            if x.target is t:
                x.done = True
        raise ThreadStop()


# ---- sensing statements
@statement("sensing_askandwait")
def _(vm, t, b, th):
    q = S(vm, t, b, th, "QUESTION")
    h = vm.ask_handler or vm.hooks.ask
    vm.answer = to_str(h(q))


@statement("sensing_resettimer")
def _(vm, t, b, th): vm.timer_start = time.time()
@statement("sensing_setdragmode")
def _(vm, t, b, th): pass


# ---- variables & lists
def _var(vm, t, b):
    f = b["fields"].get("VARIABLE") if b.get("fields") else None
    if not f:
        f = ["", None]
    vid = f[1] if len(f) > 1 else None
    r = t.vars.get(vid)
    return r if r is not None else t.find_var(vid, f[0])


@statement("data_setvariableto")
def _(vm, t, b, th):
    v = _var(vm, t, b)
    if v is not None: v[1] = vm.eval_input(t, b, "VALUE", th)


@statement("data_changevariableby")
def _(vm, t, b, th):
    v = _var(vm, t, b)
    if v is not None: v[1] = to_num(v[1]) + N(vm, t, b, th, "VALUE")


@statement("data_showvariable", "data_hidevariable", "data_showlist", "data_hidelist")
def _(vm, t, b, th):
    vm.set_monitor_visible(b, b["opcode"].startswith("data_show"))


@statement("data_addtolist")
def _(vm, t, b, th):
    l = _list(vm, t, b)
    if l is not None: l[1].append(vm.eval_input(t, b, "ITEM", th))


@statement("data_deleteoflist")
def _(vm, t, b, th):
    l = _list(vm, t, b)
    if l is None: return
    raw = to_str(vm.eval_input(t, b, "INDEX", th)).lower()
    if raw == "all":
        l[1].clear(); return
    i = _index(vm, t, b, th, l[1])
    if 1 <= i <= len(l[1]): del l[1][i - 1]


@statement("data_deletealloflist")
def _(vm, t, b, th):
    l = _list(vm, t, b)
    if l is not None: l[1].clear()


@statement("data_insertatlist")
def _(vm, t, b, th):
    l = _list(vm, t, b)
    if l is None: return
    i = _index(vm, t, b, th, l[1])
    if str(to_str(vm.eval_input(t, b, "INDEX", th))).lower() == "last": i = len(l[1]) + 1
    if 1 <= i <= len(l[1]) + 1: l[1].insert(i - 1, vm.eval_input(t, b, "ITEM", th))


@statement("data_replaceitemoflist")
def _(vm, t, b, th):
    l = _list(vm, t, b)
    if l is None: return
    i = _index(vm, t, b, th, l[1])
    if 1 <= i <= len(l[1]): l[1][i - 1] = vm.eval_input(t, b, "ITEM", th)


def _set_monitor_visible(self, b, visible):
    f = (b.get("fields") or {}).get("VARIABLE") or (b.get("fields") or {}).get("LIST")
    if not f: return
    for m in self.monitors:
        if m.get("id") == (f[1] if len(f) > 1 else None):
            m["visible"] = visible


VM.set_monitor_visible = _set_monitor_visible


# ---- procedures
@statement("procedures_call")
def _(vm, t, b, th):
    m = b.get("mutation") or {}
    proc = t.procs.get(m.get("proccode"))
    if not proc:
        return
    def_id, names, ids, warp = proc
    args = {}
    for name, aid in zip(names, ids):
        args[name] = vm.eval_input(t, b, aid, th)
    saved_args, saved_warp = th.args, th.warp
    th.args = args
    th.warp = th.warp or warp
    try:
        yield from vm._run_stack(th, t, t.blocks[def_id].get("next"))
    finally:
        th.args, th.warp = saved_args, saved_warp


# ---- pen (state only; drawing is done by the renderer through hooks)
@statement("pen_clear")
def _(vm, t, b, th): vm.hooks.clear_pen()
@statement("pen_stamp")
def _(vm, t, b, th): vm.hooks.stamp(t)
@statement("pen_penDown")
def _(vm, t, b, th):
    t.pen["down"] = True
    vm.hooks.draw_line(t, t.x, t.y, t.x, t.y)
@statement("pen_penUp")
def _(vm, t, b, th): t.pen["down"] = False
@statement("pen_setPenSizeTo")
def _(vm, t, b, th): t.pen["size"] = max(1.0, min(1200.0, N(vm, t, b, th, "SIZE")))
@statement("pen_changePenSizeBy")
def _(vm, t, b, th): t.pen["size"] = max(1.0, min(1200.0, t.pen["size"] + N(vm, t, b, th, "SIZE")))


def _rgba_of(c):
    """Cast.toRgbColorObject: "#rgb", "#rrggbb", "#rrggbbaa" or a number (0xRRGGBB / 0xAARRGGBB). -> (r, g, b, a|None)"""
    if isinstance(c, (int, float)) and not isinstance(c, bool):
        n = int(c) & 0xFFFFFFFF
        return (n >> 16) & 255, (n >> 8) & 255, n & 255, ((n >> 24) & 255) if n > 0xFFFFFF else None
    s = to_str(c).strip()
    if s.startswith("#"):
        s = s[1:]
        if len(s) == 3:
            s = "".join(ch * 2 for ch in s)
        if len(s) in (6, 8):
            try:
                n = int(s, 16)
            except ValueError:
                return 0, 0, 0, None
            return ((n >> 16) & 255, (n >> 8) & 255, n & 255, None) if len(s) == 6 else ((n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255)
        return 0, 0, 0, None
    try:
        return _rgba_of(int(float(s)))
    except ValueError:
        return 0, 0, 0, None


def _clamp100(x):
    return max(0.0, min(100.0, x))


@statement("pen_setPenColorToColor")
def _(vm, t, b, th):
    import colorsys
    r, g, bl, a = _rgba_of(vm.eval_input(t, b, "COLOR", th))
    h, s, val = colorsys.rgb_to_hsv(r / 255, g / 255, bl / 255)
    p = t.pen
    p["h"], p["s"], p["v"] = h * 100, s * 100, val * 100
    p["a"] = 100 * (1 - a / 255.0) if a is not None else 0.0
    p["shade"] = p["v"] / 2


_PARAM = {"color": "h", "saturation": "s", "brightness": "v", "transparency": "a"}


def _pen_param(t, key, value, change):
    p = t.pen
    if key == "h":
        p["h"] = (value + (p["h"] if change else 0)) % 100.0       # wrapClamp(0, 100)
    else:
        p[key] = _clamp100(value + (p[key] if change else 0))


@statement("pen_setPenColorParamTo")
def _(vm, t, b, th):
    k = _PARAM.get(to_str(vm.eval_input(t, b, "COLOR_PARAM", th)).lower())
    if k: _pen_param(t, k, N(vm, t, b, th, "VALUE"), False)


@statement("pen_changePenColorParamBy")
def _(vm, t, b, th):
    k = _PARAM.get(to_str(vm.eval_input(t, b, "COLOR_PARAM", th)).lower())
    if k: _pen_param(t, k, N(vm, t, b, th, "VALUE"), True)


# ---- legacy Scratch 2 hue / shade blocks (same maths as scratch-vm's _legacyUpdatePenColor)
def _legacy_color(t):
    import colorsys
    p = t.pen
    r, g, bl = colorsys.hsv_to_rgb((p["h"] % 100) / 100.0, 1.0, 1.0)
    shade = p.get("shade", 50.0)
    shade = 200 - shade if shade > 100 else shade
    if shade < 50:
        k = (10 + shade) / 60.0
        r, g, bl = r * k, g * k, bl * k
    else:
        k = (shade - 50) / 60.0
        r, g, bl = r + (1 - r) * k, g + (1 - g) * k, bl + (1 - bl) * k
    h, s, val = colorsys.rgb_to_hsv(r, g, bl)
    p["h"], p["s"], p["v"] = h * 100, s * 100, val * 100


@statement("pen_setPenHueToNumber")
def _(vm, t, b, th):
    _pen_param(t, "h", N(vm, t, b, th, "HUE") / 2, False); _pen_param(t, "a", 0, False); _legacy_color(t)


@statement("pen_changePenHueBy")
def _(vm, t, b, th):
    _pen_param(t, "h", N(vm, t, b, th, "HUE") / 2, True); _legacy_color(t)


@statement("pen_setPenShadeToNumber")
def _(vm, t, b, th):
    t.pen["shade"] = N(vm, t, b, th, "SHADE") % 200.0; _legacy_color(t)


@statement("pen_changePenShadeBy")
def _(vm, t, b, th):
    t.pen["shade"] = (t.pen.get("shade", 50.0) + N(vm, t, b, th, "SHADE")) % 200.0; _legacy_color(t)


# ---- legacy / rarely used blocks present in scratch-vm
@reporter("control_get_counter")
def _(vm, t, b, th): return float(vm.counter)
@statement("control_incr_counter")
def _(vm, t, b, th): vm.counter += 1
@statement("control_clear_counter")
def _(vm, t, b, th): vm.counter = 0
@statement("control_all_at_once")
def _(vm, t, b, th):
    saved = th.warp
    th.warp = True
    try:
        yield from vm.run_substack(th, t, b)
    finally:
        th.warp = saved
@statement("sound_seteffectto", "sound_changeeffectby", "sound_cleareffects")
def _(vm, t, b, th): pass
@reporter("sensing_loud")
def _(vm, t, b, th): return False


# ======================================================================================= input compiler
# Every input slot is turned once into a closure ``f(target, thread)``; nested reporters become nested closures, so
# evaluating ``a * (b + c)`` costs three small calls instead of a dozen dictionary lookups and generic dispatches.
def _cslot(vm, blocks, inp):
    if inp is None:
        return lambda t, th: ""
    v = inp[1] if len(inp) > 1 else None
    if isinstance(v, str):
        blk = blocks.get(v)
        if blk is None:
            return lambda t, th: ""
        return _cblock(vm, blocks, blk)
    if isinstance(v, list):
        kind = v[0]
        if kind in (4, 5, 6, 7, 8, 9, 10, 11):
            c = v[1]
            return lambda t, th: c
        if kind == 12:
            vid, nm = (v[2] if len(v) > 2 else None), v[1]

            def var(t, th):
                r = t.vars.get(vid)
                if r is None:
                    r = t.find_var(vid, nm)
                return r[1] if r else 0
            return var
        return lambda t, th, inp=inp: vm._eval_slot(t, inp, th)
    return lambda t, th: ""


def _cnum(vm, blocks, b, name):
    """Closure returning ``to_num`` of input ``name`` of block ``b``."""
    inp = (b.get("inputs") or {}).get(name)
    if inp is not None and len(inp) > 1 and isinstance(inp[1], list) and inp[1][0] in (4, 5, 6, 7, 8, 9, 10, 11):
        c = to_num(inp[1][1])
        return lambda t, th: c
    if inp is not None and len(inp) > 1 and isinstance(inp[1], str):
        blk = blocks.get(inp[1])
        if blk is not None and blk.get("opcode") in _NUMERIC_OPS:
            return _cblock(vm, blocks, blk)       # already returns a float
    f = _cslot(vm, blocks, inp)
    return lambda t, th: to_num(f(t, th))


_MATH = {
    "abs": abs, "floor": lambda x: float(math.floor(x)), "ceiling": lambda x: float(math.ceil(x)),
    "sin": lambda x: round(math.sin(math.radians(x)), 10), "cos": lambda x: round(math.cos(math.radians(x)), 10),
}


def _cblock(vm, blocks, b):
    op = b.get("opcode", "")
    try:
        f = _cblock_fast(vm, blocks, b, op)
    except Exception:
        f = None
    if f is not None:
        return f
    fn = _REPORTERS.get(op)
    if fn is not None:
        return lambda t, th: fn(vm, t, b, th)
    return lambda t, th: vm.eval_block(t, b, th)


_NUMERIC_OPS = {"operator_add", "operator_subtract", "operator_multiply", "operator_divide", "operator_mod"}


def _cblock_fast(vm, blocks, b, op):
    if op in _NUMERIC_OPS:
        fa, fb = _cnum(vm, blocks, b, "NUM1"), _cnum(vm, blocks, b, "NUM2")
        if op == "operator_add":
            return lambda t, th: fa(t, th) + fb(t, th)
        if op == "operator_subtract":
            return lambda t, th: fa(t, th) - fb(t, th)
        if op == "operator_multiply":
            return lambda t, th: fa(t, th) * fb(t, th)
        if op == "operator_divide":
            def div(t, th):
                a, c = fa(t, th), fb(t, th)
                if c == 0:
                    return math.nan if a == 0 else (math.inf if a > 0 else -math.inf)
                return a / c
            return div

        def mod(t, th):
            a, c = fa(t, th), fb(t, th)
            if c == 0:
                return math.nan
            r = math.fmod(a, c)
            if r / c < 0:
                r += c
            return r
        return mod
    if op in ("operator_lt", "operator_gt", "operator_equals"):
        fa, fb = _cslot(vm, blocks, (b.get("inputs") or {}).get("OPERAND1")), _cslot(vm, blocks, (b.get("inputs") or {}).get("OPERAND2"))
        if op == "operator_lt":
            def lt(t, th):
                a, c = fa(t, th), fb(t, th)
                if type(a) is float and type(c) is float and a == a and c == c:
                    return a < c
                return compare(a, c) < 0
            return lt
        if op == "operator_gt":
            def gt(t, th):
                a, c = fa(t, th), fb(t, th)
                if type(a) is float and type(c) is float and a == a and c == c:
                    return a > c
                return compare(a, c) > 0
            return gt

        def eq(t, th):
            a, c = fa(t, th), fb(t, th)
            if type(a) is float and type(c) is float and a == a and c == c:
                return a == c
            return compare(a, c) == 0
        return eq
    if op in ("operator_and", "operator_or"):
        fa = _cslot(vm, blocks, (b.get("inputs") or {}).get("OPERAND1"))
        fb = _cslot(vm, blocks, (b.get("inputs") or {}).get("OPERAND2"))
        if op == "operator_and":
            return lambda t, th: to_bool(fa(t, th)) and to_bool(fb(t, th))
        return lambda t, th: to_bool(fa(t, th)) or to_bool(fb(t, th))
    if op == "operator_not":
        fa = _cslot(vm, blocks, (b.get("inputs") or {}).get("OPERAND"))
        return lambda t, th: not to_bool(fa(t, th))
    if op == "operator_mathop":
        name = str((b.get("fields") or {}).get("OPERATOR", ["abs"])[0]).lower()
        fx = _cnum(vm, blocks, b, "NUM")
        g = _MATH.get(name)
        if g is not None:
            return lambda t, th: g(fx(t, th))
        gen = _REPORTERS["operator_mathop"]
        return lambda t, th: gen(vm, t, b, th)
    if op == "data_variable":
        f = (b.get("fields") or {}).get("VARIABLE") or ["", None]
        vid, nm = (f[1] if len(f) > 1 else None), f[0]

        def var(t, th):
            r = t.vars.get(vid)
            if r is None:
                r = t.find_var(vid, nm)
            return r[1] if r else 0
        return var
    if op == "data_lengthoflist":
        f = (b.get("fields") or {}).get("LIST") or ["", None]
        lid, nm = (f[1] if len(f) > 1 else None), f[0]

        def ln(t, th):
            l = t.lists.get(lid) or t.find_list(lid, nm)
            return float(len(l[1])) if l else 0.0
        return ln
    if op == "data_itemoflist":
        f = (b.get("fields") or {}).get("LIST") or ["", None]
        lid, nm = (f[1] if len(f) > 1 else None), f[0]
        fi = _cslot(vm, blocks, (b.get("inputs") or {}).get("INDEX"))

        def item(t, th):
            l = t.lists.get(lid) or t.find_list(lid, nm)
            if not l:
                return ""
            raw = fi(t, th)
            items = l[1]
            if type(raw) is float and raw == raw and -1e15 < raw < 1e15:
                i = int(raw)
            else:
                i = _index_of(vm, raw, items)
            return items[i - 1] if 1 <= i <= len(items) else ""
        return item
    return None


def _index_of(vm, raw, items):
    s = to_str(raw).lower()
    n = len(items)
    if s == "last":
        return n
    if s in ("random", "any"):
        return vm._rand.randint(1, n) if n else 0
    return int(to_num(raw))


def _cstmt(vm, blocks, b):
    """Fast closures ``_fs(t, th)`` for the most frequent statements (others use the generic implementation)."""
    op = b.get("opcode")
    if op == "data_setvariableto" or op == "data_changevariableby":
        f = (b.get("fields") or {}).get("VARIABLE") or ["", None]
        vid, nm = (f[1] if len(f) > 1 else None), f[0]
        inp = (b.get("inputs") or {}).get("VALUE")
        if op == "data_setvariableto":
            fv = _cslot(vm, blocks, inp)

            def _fs(t, th):
                r = t.vars.get(vid)
                if r is None:
                    r = t.find_var(vid, nm)
                    if r is None:
                        return
                r[1] = fv(t, th)
            return _fs
        fn = _cnum(vm, blocks, b, "VALUE")

        def _fs(t, th):
            r = t.vars.get(vid)
            if r is None:
                r = t.find_var(vid, nm)
                if r is None:
                    return
            r[1] = to_num(r[1]) + fn(t, th)
        return _fs
    return None
