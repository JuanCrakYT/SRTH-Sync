"""srth - run SRTH Sync projects (folders of .srth code) inside pygame.

    import pygame
    import srth

    pygame.init()
    screen = pygame.display.set_mode((960, 720))
    srth.open("MyScratchProject")             # choose the project folder
    clock = pygame.time.Clock()
    while True:
        for e in pygame.event.get():
            if e.type == pygame.QUIT: raise SystemExit
        screen.fill((30, 30, 30))
        srth.render(screen, center=(480, 360), scale=2)   # (0, 0) of Scratch = this point of the screen
        pygame.display.flip(); clock.tick(60)

``import pygame`` must happen before ``import srth`` (srth checks for it).
"""
import sys

_PYGAME_FIRST = "pygame" in sys.modules   # srth needs `import pygame` first; checked in open() so the CLI still works

from .project import Project, SrthError, run_cli, js_cli  # noqa: E402
from .vm import STAGE_W, STAGE_H  # noqa: E402

__version__ = "1.1.1"
_current = None


def open(folder, autostart=True):
    """Choose the SRTH Sync folder. The green flag is sent on the first ``render`` (unless autostart=False)."""
    global _current
    if not _PYGAME_FIRST:
        raise ImportError("Import pygame before srth:  import pygame; import srth")
    _current = Project(folder, autostart)
    return _current


def project():
    if _current is None:
        raise SrthError("Call srth.open(folder) first.")
    return _current


def render(surface, center=None, scale=1.0):
    project().render(surface, center, scale)


def _forward(name):
    def f(*a, **k):
        return getattr(project(), name)(*a, **k)
    f.__name__ = name
    f.__doc__ = getattr(Project, name).__doc__
    return f


for _n in ("green_flag", "stop", "broadcast", "press_key", "step", "run_until_idle", "on_ask", "screenshot", "reload",
           "check", "export_sb3", "targets", "sprites", "sprite", "variables", "get_variable", "set_variable", "lists",
           "get_list", "set_list", "costumes", "sounds", "extract_costumes", "extract_sounds", "costume_bytes",
           "sound_bytes", "get_code", "set_code", "append_code", "replace_code", "code_path", "data", "set_data",
           "set_initial_variable", "get_fps"):
    globals()[_n] = _forward(_n)
del _n


def fps(kind="render"):
    """Measured frames per second over the last second. ``"render"`` = calls to ``srth.render`` (what the player sees),
    ``"vm"`` = project ticks (30 at best)."""
    return project().get_fps(kind)
