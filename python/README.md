# srth (Python library)

```
pip install srth
```

Runs a **SRTH Sync** project folder inside **pygame** and lets you read / edit it from Python. Everything needed
(the .srth compiler and a Node.js runtime) comes with the package. Import `pygame` before `srth`.

```python
import pygame
import srth

pygame.init()
screen = pygame.display.set_mode((960, 720))
srth.open("MyScratchProject")                  # choose the folder
clock = pygame.time.Clock()
while True:
    for e in pygame.event.get():
        if e.type == pygame.QUIT:
            raise SystemExit
    screen.fill((20, 20, 20))
    # Scratch's (0, 0) is the CENTRE of the stage: say where that point is on the pygame screen
    srth.render(screen, center=(480, 360), scale=2)
    pygame.display.flip()
    clock.tick(60)
```

On the first `render` the green flag is sent and the built-in Scratch VM runs the project (30 Hz); `render` steps it and
draws the stage at `center` (pygame coordinates, y down) with `scale`. Keyboard and mouse are read from pygame.
Quick try: `python -m srth play MyScratchProject`.

## Functions
Required: `srth.open(folder)` and `srth.render(surface, center, scale)`.

| Area | Functions |
|---|---|
| Run | `green_flag()`, `stop()`, `broadcast(msg)`, `press_key(name)`, `step(n)`, `run_until_idle()`, `on_ask(fn)`, `screenshot(path)` |
| Variables / lists (live) | `variables(target=None)`, `get_variable(name)`, `set_variable(name, v)`, `lists()`, `get_list(name)`, `set_list(name, items)` — `target` is a sprite name or `"Stage"`; `None` = global |
| Sprites | `targets()`, `sprite(name)` (live: `x`, `y`, `direction`, `size`, `visible`, `costume`…) |
| Costumes / sounds | `costumes(target)`, `sounds(target)`, `extract_costumes(target, dest)`, `extract_sounds(target, dest)`, `costume_bytes()`, `sound_bytes()` |
| Code | `get_code(target)`, `set_code(target, text)`, `append_code()`, `replace_code(target, old, new)`, `check()` — new code is compiled first; on errors nothing changes |
| data.json | `data(target)`, `set_data(target, data=None, **fields)`, `set_initial_variable(name, value)` |
| Project | `reload()`, `export_sb3(path)`, `code_path(target)` |

`srth.open()` returns a `Project` object with the same methods if you need several projects.
Extension blocks (music, text to speech, hardware…) are ignored by this VM. Use `SRTH_NODE=/path/to/node` to force a Node.

## FPS

`srth.fps()` returns the measured render frames per second (last second); `srth.fps("vm")` returns the project tick rate (30 at best).

## pygame / pygame-ce

`srth` does not depend on a specific pygame package: install `pygame` or `pygame-ce` yourself (or `pip install "srth[pygame-ce]"`). Updating `srth` never replaces it; the VS Code extension updates the library with `pip install --no-deps`.
