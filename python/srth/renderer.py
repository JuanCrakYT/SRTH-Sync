"""pygame renderer for the Python Scratch VM. Scratch coordinates have their origin at the stage centre, so the
caller states where that centre is on the pygame surface (``center``) and an optional ``scale``."""
import colorsys
import io
import math
import time

import pygame

from .vm import Hooks, STAGE_W, STAGE_H
from .values import to_str

_KEYS = {"space": "space", "return": "enter", "up": "up arrow", "down": "down arrow", "left": "left arrow",
         "right": "right arrow"}


def key_name(code):
    n = pygame.key.name(code)
    return _KEYS.get(n, n if len(n) == 1 else n)


def _hsv_rgb(h, s, v):
    r, g, b = colorsys.hsv_to_rgb((h % 100) / 100.0, max(0, min(100, s)) / 100.0, max(0, min(100, v)) / 100.0)
    return int(r * 255), int(g * 255), int(b * 255)


class Renderer(Hooks):
    def __init__(self, vm, assets):
        self.vm = vm
        self.assets = assets            # {md5ext: bytes}
        self.center = (STAGE_W // 2, STAGE_H // 2)
        self.scale = 1.0
        self.pen = None
        self.pen_scale = None
        self._cache = {}
        self._size_cache = {}
        self._raw = {}
        self._sounds = {}
        self._font = None
        self._mixer_ok = None
        self.show_monitors = True
        vm.hooks = self

    # ---------------------------------------------------------------- assets
    def raw(self, costume):
        key = costume.data.get("md5ext") or costume.data.get("assetId", "") + "." + costume.data.get("dataFormat", "png")
        s = self._raw.get(key)
        if s is None:
            data = self.assets.get(key)
            s = False
            if data:
                try:
                    s = pygame.image.load(io.BytesIO(data), "x." + key.rsplit(".", 1)[-1]).convert_alpha()
                except Exception:
                    s = False
            self._raw[key] = s
        return s or None

    def invalidate(self):
        self._cache.clear(); self._raw.clear(); self._sounds.clear()

    def _placed(self, t):
        """(surface, (left, top)) of target ``t`` in screen coordinates, or None."""
        if not t.costumes:
            return None
        c = t.costumes[t.costume % len(t.costumes)]
        src = self.raw(c)
        if src is None:
            return None
        res = c.res if c.data.get("dataFormat") != "svg" else 1
        f = (1.0 if t.is_stage else t.size / 100.0) * self.scale / (res or 1)
        ang, flip = 0.0, False
        if not t.is_stage:
            if t.rotation_style == "all around":
                ang = t.direction - 90
            elif t.rotation_style == "left-right":
                flip = t.direction < 0
        key = (id(src), round(f, 3), round(ang, 1), flip, round(t.effects.get("ghost", 0)))
        surf = self._cache.get(key)
        if surf is None:
            surf = src
            if flip:
                surf = pygame.transform.flip(surf, True, False)
            surf = pygame.transform.rotozoom(surf, -ang, f) if (ang or f != 1.0) else surf
            g = t.effects.get("ghost", 0)
            if g:
                surf = surf.copy(); surf.set_alpha(int(255 * (1 - max(0, min(100, g)) / 100)))
            if len(self._cache) > 400:
                self._cache.clear()
            self._cache[key] = surf
        w0, h0 = src.get_size()
        rcx, rcy = c.cx, c.cy
        if flip:
            rcx = w0 - rcx
        vx, vy = (rcx - w0 / 2) * f, (rcy - h0 / 2) * f
        th = math.radians(-ang)
        # rotate the centre->rotation-centre vector by the (clockwise-on-screen) sprite angle
        rx = vx * math.cos(th) + vy * math.sin(th)
        ry = -vx * math.sin(th) + vy * math.cos(th)
        px = self.center[0] + t.x * self.scale if not t.is_stage else self.center[0]
        py = self.center[1] - t.y * self.scale if not t.is_stage else self.center[1]
        sw, sh = surf.get_size()
        if t.is_stage:
            return surf, (px - sw / 2, py - sh / 2)
        return surf, (px - rx - sw / 2, py - ry - sh / 2)

    # ---------------------------------------------------------------- drawing
    def draw(self, screen):
        vm = self.vm
        self._ensure_pen()
        stage = vm.stage
        pl = self._placed(stage)
        if pl:
            screen.blit(pl[0], pl[1])
        else:
            pygame.draw.rect(screen, (255, 255, 255), self._stage_rect())
        screen.blit(self.pen, self._stage_rect().topleft)
        for t in vm.all_targets():
            if t.is_stage or not t.visible:
                continue
            p = self._placed(t)
            if p:
                screen.blit(p[0], p[1])
        for t in vm.all_targets():
            if not t.is_stage and t.visible and t.say:
                self._bubble(screen, t)
        if self.show_monitors:
            self._monitors(screen)

    def _stage_rect(self):
        w, h = STAGE_W * self.scale, STAGE_H * self.scale
        return pygame.Rect(self.center[0] - w / 2, self.center[1] - h / 2, w, h)

    def _ensure_pen(self):
        size = (max(1, int(STAGE_W * self.scale)), max(1, int(STAGE_H * self.scale)))
        if self.pen is None or self.pen.get_size() != size:
            old = self.pen
            self.pen = pygame.Surface(size, pygame.SRCALPHA)
            if old is not None:
                self.pen.blit(pygame.transform.smoothscale(old, size), (0, 0))

    def _pen_xy(self, x, y):
        return ((x + STAGE_W / 2) * self.scale, (STAGE_H / 2 - y) * self.scale)

    def _bubble(self, screen, t):
        if self._font is None:
            pygame.font.init()
            self._font = pygame.font.Font(None, max(14, int(18 * self.scale)))
        text, think = t.say
        lines = [text[i:i + 24] for i in range(0, len(text), 24)] or [""]
        imgs = [self._font.render(l, True, (87, 94, 117)) for l in lines]
        w, h = max(i.get_width() for i in imgs) + 16, sum(i.get_height() for i in imgs) + 12
        p = self._placed(t)
        if not p:
            return
        r = pygame.Rect(p[1][0] + p[0].get_width() * 0.7, p[1][1] - h - 6, w, h)
        r.clamp_ip(self._stage_rect())
        pygame.draw.rect(screen, (255, 255, 255), r, border_radius=10)
        pygame.draw.rect(screen, (190, 190, 190), r, 2, border_radius=10)
        y = r.y + 6
        for i in imgs:
            screen.blit(i, (r.x + 8, y)); y += i.get_height()

    def _monitors(self, screen):
        vm = self.vm
        if self._font is None:
            pygame.font.init()
            self._font = pygame.font.Font(None, max(14, int(18 * self.scale)))
        sr = self._stage_rect()
        for m in vm.monitors:
            if not m.get("visible") or m.get("mode") == "list":
                continue
            val = None
            if m.get("opcode") == "data_variable":
                tgt = vm.stage if not m.get("spriteName") else vm.sprite(m["spriteName"])
                name = (m.get("params") or {}).get("VARIABLE")
                for v in (tgt.vars.values() if tgt else []):
                    if v[0] == name:
                        val = v[1]
            if val is None:
                continue
            label = ((m.get("spriteName") + ": ") if m.get("spriteName") else "") + str((m.get("params") or {}).get("VARIABLE", ""))
            txt = self._font.render(f"{label}  {to_str(val)}", True, (0, 0, 0))
            r = pygame.Rect(sr.x + m.get("x", 0) * self.scale, sr.y + m.get("y", 0) * self.scale, txt.get_width() + 10, txt.get_height() + 6)
            pygame.draw.rect(screen, (230, 240, 252), r, border_radius=4)
            pygame.draw.rect(screen, (170, 180, 200), r, 1, border_radius=4)
            screen.blit(txt, (r.x + 5, r.y + 3))

    # ---------------------------------------------------------------- Hooks
    def draw_line(self, t, x0, y0, x1, y1):
        """Round-capped line blended source-over onto the pen layer (like scratch-render's penLine)."""
        self._ensure_pen()
        p = t.pen
        col = _hsv_rgb(p["h"], p["s"], p["v"])
        alpha = int(round(255 * (1 - max(0, min(100, p["a"])) / 100)))
        if alpha <= 0:
            return
        d = max(1.0, p["size"] * self.scale)
        ax, ay = self._pen_xy(x0, y0)
        bx, by = self._pen_xy(x1, y1)
        pad = int(d / 2) + 2
        left, top = int(min(ax, bx)) - pad, int(min(ay, by)) - pad
        w, h = int(abs(bx - ax)) + 2 * pad + 1, int(abs(by - ay)) + 2 * pad + 1
        if w > 4000 or h > 4000:
            return
        pa, pb = (ax - left, ay - top), (bx - left, by - top)
        c4 = col + (255,)
        if alpha >= 255:
            # opaque: draw straight on the pen layer (no temp surface, no fringe)
            rad = max(1.0, d / 2)
            if (ax, ay) != (bx, by):
                pygame.draw.line(self.pen, c4, (ax, ay), (bx, by), max(1, int(round(d))))
            pygame.draw.circle(self.pen, c4, (ax, ay), rad)
            pygame.draw.circle(self.pen, c4, (bx, by), rad)
            return
        # translucent: shape on a temp layer whose RGB is already the pen colour, so smoothing never mixes in black
        ss = 2 if d < 6 and w * h < 20000 else 1
        tmp = pygame.Surface((w * ss, h * ss), pygame.SRCALPHA)
        if ss > 1:
            tmp.fill(col + (0,))
        rad = max(1.0, d * ss / 2)
        sa, sb = (pa[0] * ss, pa[1] * ss), (pb[0] * ss, pb[1] * ss)
        if sa != sb:
            pygame.draw.line(tmp, c4, sa, sb, max(1, int(round(d * ss))))
        pygame.draw.circle(tmp, c4, sa, rad)
        pygame.draw.circle(tmp, c4, sb, rad)
        if ss > 1:
            tmp = pygame.transform.smoothscale(tmp, (w, h))
        if alpha < 255:
            tmp.set_alpha(alpha)
        self.pen.blit(tmp, (left, top))

    def clear_pen(self):
        if self.pen is not None:
            self.pen.fill((0, 0, 0, 0))

    def stamp(self, t):
        self._ensure_pen()
        p = self._placed(t)
        if p:
            off = self._stage_rect().topleft
            self.pen.blit(p[0], (p[1][0] - off[0], p[1][1] - off[1]))

    def size_of(self, t):
        key = (id(t), t.costume, t.size, t.direction, t.rotation_style, t.effects.get("ghost", 0), self.scale,
               len(t.costumes))
        hit = self._size_cache.get(key)
        if hit is not None:
            return hit
        p = self._placed(t)
        res = (0.0, 0.0) if not p else (p[0].get_width() / self.scale, p[0].get_height() / self.scale)
        if len(self._size_cache) > 2000:
            self._size_cache.clear()
        self._size_cache[key] = res
        return res

    def _mask(self, t):
        p = self._placed(t)
        if not p:
            return None
        return pygame.mask.from_surface(p[0], 1), p[1]

    def _instances(self, name):
        return [x for x in self.vm.all_targets() if x.name == name and not x.is_stage and x.visible]

    def touching(self, t, other):
        a = self._mask(t)
        if not a:
            return False
        ma, pa = a
        if other == "_mouse_":
            mx, my = self.center[0] + self.vm.mouse[0] * self.scale, self.center[1] - self.vm.mouse[1] * self.scale
            x, y = int(mx - pa[0]), int(my - pa[1])
            return 0 <= x < ma.get_size()[0] and 0 <= y < ma.get_size()[1] and bool(ma.get_at((x, y)))
        if other == "_edge_":
            r, sr = pygame.Rect(pa, ma.get_size()), self._stage_rect()
            return r.left < sr.left or r.right > sr.right or r.top < sr.top or r.bottom > sr.bottom
        for o in self._instances(other):
            if o is t:
                continue
            b = self._mask(o)
            if b and ma.overlap(b[0], (int(b[1][0] - pa[0]), int(b[1][1] - pa[1]))):
                return True
        return False

    def touching_color(self, t, color):
        a = self._mask(t)
        if not a:
            return False
        ma, pa = a
        s = to_str(color).lstrip("#")
        try:
            want = (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
        except ValueError:
            return False
        rect = pygame.Rect(int(pa[0]), int(pa[1]), *ma.get_size())
        tmp = pygame.Surface(rect.size, pygame.SRCALPHA)
        tmp.fill((255, 255, 255, 255))
        tmp.blit(self.pen, (-(rect.x - self._stage_rect().x), -(rect.y - self._stage_rect().y)))
        for o in self.vm.all_targets():
            if o is t or o.is_stage or not o.visible:
                continue
            p = self._placed(o)
            if p:
                tmp.blit(p[0], (p[1][0] - rect.x, p[1][1] - rect.y))
        for x in range(0, rect.w, 2):
            for y in range(0, rect.h, 2):
                if ma.get_at((x, y)):
                    c = tmp.get_at((x, y))
                    if all(abs(c[i] - want[i]) < 12 for i in range(3)):
                        return True
        return False

    # ---------------------------------------------------------------- sound
    def _mixer(self):
        if self._mixer_ok is None:
            try:
                if not pygame.mixer.get_init():
                    pygame.mixer.init()
                self._mixer_ok = True
            except Exception:
                self._mixer_ok = False
        return self._mixer_ok

    def play_sound(self, t, sound):
        if not sound or not self._mixer():
            return 0.0
        key = sound.get("md5ext") or sound.get("assetId", "") + "." + sound.get("dataFormat", "wav")
        snd = self._sounds.get(key)
        if snd is None:
            snd = False
            data = self.assets.get(key)
            if data:
                try:
                    snd = pygame.mixer.Sound(io.BytesIO(data))
                except Exception:
                    snd = False
            self._sounds[key] = snd
        if not snd:
            return 0.0
        ch = snd.play()
        if ch:
            ch.set_volume(t.volume / 100.0)
            t.playing.append(ch)
            t.playing = [c for c in t.playing if c.get_busy()]
        return snd.get_length()

    def stop_sounds(self, t):
        for c in t.playing:
            try:
                c.stop()
            except Exception:
                pass
        t.playing = []
