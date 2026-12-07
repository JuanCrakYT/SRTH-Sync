"""Scratch value semantics (casting and comparison), mirroring scratch-vm's Cast."""
import math
import re

_NUM = re.compile(r"^\s*[-+]?(\d+\.?\d*([eE][-+]?\d+)?|\.\d+([eE][-+]?\d+)?|Infinity)\s*$")


def to_num(v):
    t = type(v)
    if t is float:
        return v if v == v else 0.0
    if t is int:
        return float(v)
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return 0.0 if v != v else float(v)
    if isinstance(v, str):
        if v.strip() == "":
            return 0.0
        s = v.strip()
        try:
            if s.lower().startswith(("0x", "-0x")):
                return float(int(s, 16))
            if s.lower().startswith("0b"):
                return float(int(s, 2))
            f = float(s)
            return 0.0 if f != f else f
        except ValueError:
            return 0.0
    return 0.0


def to_str(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float):
        if v != v:
            return "NaN"
        if v == math.inf:
            return "Infinity"
        if v == -math.inf:
            return "-Infinity"
        if v == int(v) and abs(v) < 1e21:
            return str(int(v))
        return repr(v)
    if v is None:
        return ""
    return str(v)


def to_bool(v):
    if isinstance(v, str):
        return not (v == "" or v == "0" or v.lower() == "false")
    return bool(v)


def is_numeric(v):
    if isinstance(v, bool):
        return False
    if isinstance(v, (int, float)):
        return True
    if not (isinstance(v, str) and v.strip() != ""):
        return False
    t = v.strip().lower()
    return bool(_NUM.match(v)) or bool(re.match(r"^[-+]?0x[0-9a-f]+$|^0b[01]+$|^0o[0-7]+$", t))


def compare(a, b):
    """Scratch comparison: numeric when both look like numbers, else case-insensitive text."""
    if isinstance(a, bool): a = 1.0 if a else 0.0   # JS Number(true) === 1
    if isinstance(b, bool): b = 1.0 if b else 0.0
    if is_numeric(a) and is_numeric(b):
        x, y = to_num(a), to_num(b)
        return (x > y) - (x < y)
    x, y = to_str(a).lower(), to_str(b).lower()
    return (x > y) - (x < y)


def wrap_clamp_direction(d):
    d = (d + 180.0) % 360.0 - 180.0
    return 180.0 if d == -180.0 else d
