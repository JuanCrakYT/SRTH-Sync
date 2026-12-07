"""Headless test of the srth Python library: python tests/python-lib.py"""
import os, sys, shutil, subprocess, tempfile
os.environ["SDL_VIDEODRIVER"] = "dummy"; os.environ["SDL_AUDIODRIVER"] = "dummy"
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "python"))
import pygame
import srth

CODE = """def sq(n: str):
    set[acc]to(sq.n * sq.n)

when_green_flag_clicked
    set[total]to(0)
    repeat(10):
        change[total]by(2)
    sq(7)
    delete_all_of[L]
    add("a")_to_[L]
    add("b")_to_[L]
    if (var.total == 20) and (var.acc == 49):
        set[result]to("ok")
    else:
        set[result]to("bad")
    create_clone_of[myself]
    go_to_x(10)y(20)
    pen_down
    move(10)steps
    set[len]to(list.length_of_[L])
    set[e1]to(("5" + 3) * 2)
    set[e2]to((7 % (0 - 3)) + (1 / 0))
    set[e3]to((("10" < 9) or (" " == 0)) and (not (var.total > 3)))
    set[e4]to([sqrt]of(16) + [floor]of(2.7) + [abs]of(-3) + list.item(2)_of_[L])
    set[e5]to(list.item(9)_of_[L])

when_i_start_as_a_clone
    change[clones]by(1)
    delete_this_clone
"""
tmp = tempfile.mkdtemp()
folder = os.path.join(tmp, "p")
subprocess.check_call(["node", os.path.join(HERE, "..", "src", "cli.js"), "new", folder], stdout=subprocess.DEVNULL)
import json
d = json.load(open(os.path.join(folder, "data.json")))
d.setdefault("variables", {}).update({"total": 0, "acc": 0, "result": "", "len": 0, "clones": 0, "e1": 0, "e2": 0, "e3": 0, "e4": 0, "e5": 0}); d["lists"] = {"L": []}
json.dump(d, open(os.path.join(folder, "data.json"), "w"))
open(os.path.join(folder, "Sprite1", "code.srth"), "w").write(CODE)

pygame.init(); screen = pygame.display.set_mode((960, 720))
p = srth.open(folder)
assert p.check() == ""
for _ in range(10):
    screen.fill((0, 0, 0)); srth.render(screen, center=(480, 360), scale=2)
p.run_until_idle()
v = srth.variables()
assert v["total"] == 20 and v["acc"] == 49 and v["result"] == "ok" and v["len"] == 2 and v["clones"] == 1, v
assert srth.get_list("L") == ["a", "b"]
assert v["e1"] == 16 and v["e2"] == float("inf") and v["e3"] is False and v["e4"] == 9, v
assert v["e5"] == "", v
assert srth.fps("vm") >= 0 and srth.fps() >= 0
s = srth.sprite("Sprite1"); assert (s.x, s.y) == (20, 20)
srth.set_variable("total", 5); assert srth.get_variable("total") == 5
srth.append_code("Sprite1", "when_green_flag_clicked\n    set[total]to(99)")
srth.green_flag(); srth.run_until_idle()
try:
    srth.set_code("Sprite1", "when_green_flag_clicked\n    bogus_block(("); raise SystemExit("bad code accepted")
except srth.SrthError:
    pass
assert "99" in srth.get_code("Sprite1")
assert srth.extract_costumes("Sprite1", os.path.join(tmp, "c")) and srth.sounds("Sprite1")
srth.set_data("Sprite1", size=50); assert srth.data("Sprite1")["size"] == 50 and srth.sprite("Sprite1").size == 50
srth.screenshot(os.path.join(tmp, "s.png")); srth.export_sb3(os.path.join(tmp, "o.sb3"))
# pen: transparency is blended (alpha 50%), colour params clamp like scratch-vm
sp = srth.sprite("Sprite1"); sp.pen.update({"down": True, "size": 10.0, "h": 0.0, "s": 100.0, "v": 100.0, "a": 50.0})
srth.project().renderer.center, srth.project().renderer.scale = (240, 180), 1.0
srth.project().renderer.clear_pen(); srth.project().renderer.draw_line(sp, -50, 0, 50, 0)
px = srth.project().renderer.pen.get_at((240, 180))
assert abs(px.a - 128) <= 2 and px.r > 250 and px.g < 5, px
from srth import vm as _vm
_vm._pen_param(sp, "v", 250, False); assert sp.pen["v"] == 100
_vm._pen_param(sp, "a", -20, True); assert sp.pen["a"] == 30
_vm._pen_param(sp, "h", 130, False); assert abs(sp.pen["h"] - 30) < 1e-9
assert _vm._rgba_of("#ff000080") == (255, 0, 0, 128) and _vm._rgba_of(16711680)[:3] == (255, 0, 0)
shutil.rmtree(tmp)
print("✔ srth Python library")
