import os
import sys

def main():
    args = sys.argv[1:]
    if args and args[0] == "play" and len(args) >= 2:
        import pygame
        import srth
        pygame.init()
        scale = float(os.environ.get("SRTH_SCALE", "1.5"))
        screen = pygame.display.set_mode((int(480 * scale), int(360 * scale)))
        pygame.display.set_caption("Scratch SRTH - " + os.path.basename(os.path.abspath(args[1])))
        srth.open(args[1])
        clock = pygame.time.Clock()
        while True:
            for e in pygame.event.get():
                if e.type == pygame.QUIT:
                    raise SystemExit
            srth.render(screen, scale=scale)
            pygame.display.flip()
            clock.tick(60)
    from .project import run_cli
    if not args or args[0] in ("-h", "--help"):
        print("usage: srth play <folder>      run a project in a pygame window\n"
              "       srth <scratch command>   same as the `scratch` command (pack, unpack, check, new, ...)")
        sys.exit(0)
    r = run_cli(*args, check=False)
    sys.stdout.write(r.stdout); sys.stderr.write(r.stderr)
    sys.exit(r.returncode)


if __name__ == "__main__":
    main()
