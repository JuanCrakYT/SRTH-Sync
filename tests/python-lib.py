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

when_i_start_as_a_clone
    change[clones]by(1)
    delete_this_clone
"""
tmp = tempfile.mkdtemp()
folder = os.path.join(tmp, "p")
subprocess.check_call(["node", os.path.join(HERE, "..", "src", "cli.js"), "new", folder], stdout=subprocess.DEVNULL)
import json
d = json.load(open(os.path.join(folder, "data.json")))
d.setdefault("variables", {}).update({"total": 0, "acc": 0, "result": "", "len": 0, "clones": 0}); d["lists"] = {"L": []}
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
shutil.rmtree(tmp)
print("✔ srth Python library")
