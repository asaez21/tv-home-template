#!/usr/bin/env python3
"""Generates src/assets/house.html: the mock villa in an open garden that fades into the page, as CSS 3D faces.

Run:  python3 scripts/house_model.py

Coordinates (px): x to the right, z toward the viewer, y down.
The ground is y = 0, so anything above the ground has a negative y.
This is a stand-in until a real scan/photo of the user's house is used.
"""
import math
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'house.html')
parts: list[str] = []


def css(**kv) -> str:
    return '; '.join(f"{k.replace('_', '-')}: {v}" for k, v in kv.items())


def div(style: str, inner: str = '', cls: str = '') -> str:
    c = f' class="{cls}"' if cls else ''
    return f'<div{c} style="{style}">{inner}</div>'


def plane(x, z, w, d, y, bg, extra='', rot=0, inner=''):
    """Horizontal rectangle centred on (x, z) at height y."""
    t = f'translate3d({x}px, {y}px, {z}px) rotateY({rot}deg) rotateX(90deg)'
    parts.append(div(css(left=f'{-w/2}px', top=f'{-d/2}px', width=f'{w}px', height=f'{d}px', background=bg, transform=t) + (f'; {extra}' if extra else ''), inner))


def wall(x, y, z, w, h, bg, rot=0, inner='', extra=''):
    """Vertical rectangle centred on (x, y, z), facing +z when rot=0."""
    t = f'translate3d({x}px, {y}px, {z}px) rotateY({rot}deg)'
    parts.append(div(css(left=f'{-w/2}px', top=f'{-h/2}px', width=f'{w}px', height=f'{h}px', background=bg, transform=t) + (f'; {extra}' if extra else ''), inner))


def box(x, z, w, d, h, top, front, side, back=None, y0=0.0, front_inner='', right_inner='', top_inner=''):
    """Closed box standing on y0 (ground by default)."""
    cy = y0 - h / 2
    wall(x, cy, z + d / 2, w, h, front, 0, front_inner)
    wall(x, cy, z - d / 2, w, h, back or side, 180)
    wall(x - w / 2, cy, z, d, h, side, -90)
    wall(x + w / 2, cy, z, d, h, side, 90, right_inner)
    plane(x, z, w, d, y0 - h, top, inner=top_inner)


def gable(x, z, w, d, h, rise, wall_front, wall_side, roof_front, roof_back, overhang=16, front_inner='', roof_inner=''):
    """House with a pitched roof; the ridge runs left-right (along x)."""
    box(x, z, w, d, h, roof_back, wall_front, wall_side, front_inner=front_inner)
    # gable ends (triangles) on the left and right walls
    for sx, rot in ((-1, -90), (1, 90)):
        parts.append(div(css(left=f'{-d/2}px', top=f'{-rise/2}px', width=f'{d}px', height=f'{rise}px', background=wall_side,
                             transform=f'translate3d({x + sx * w / 2}px, {-h - rise / 2}px, {z}px) rotateY({rot}deg)'), cls='tri'))
    a = math.degrees(math.atan2(rise, d / 2))
    length = math.hypot(rise, d / 2) + overhang
    for sz, bg, inner in ((1, roof_front, roof_inner), (-1, roof_back, '')):
        rx = (90 - a) * (1 if sz > 0 else -1)
        t = f'translate3d({x}px, {-h - rise / 2}px, {z + sz * d / 4}px) rotateX({rx:.2f}deg)'
        parts.append(div(css(left=f'{-(w + 2 * overhang)/2}px', top=f'{-length/2}px', width=f'{w + 2 * overhang}px', height=f'{length:.1f}px',
                             background=bg, transform=t), inner))


def gable_z(x, z, w, d, h, rise, wall_front, wall_side, roof_left, roof_right, overhang=16, front_inner='', gable_inner=''):
    """House wing with the ridge running front-to-back, so the pointed gable faces the viewer."""
    box(x, z, w, d, h, roof_left, wall_front, wall_side, front_inner=front_inner)
    for sz, rot, inner in ((1, 0, gable_inner), (-1, 180, '')):
        parts.append(div(css(left=f'{-w/2}px', top=f'{-rise/2}px', width=f'{w}px', height=f'{rise}px', background=wall_front,
                             transform=f'translate3d({x}px, {-h - rise / 2}px, {z + sz * d / 2}px) rotateY({rot}deg)'), inner, cls='tri'))
    a = math.degrees(math.atan2(rise, w / 2))
    length = math.hypot(rise, w / 2) + overhang
    for sx, bg in ((-1, roof_left), (1, roof_right)):
        t = f'translate3d({x + sx * w / 4}px, {-h - rise / 2}px, {z}px) rotateZ({sx * a:.2f}deg) rotateX(90deg)'
        parts.append(div(css(left=f'{-length/2:.1f}px', top=f'{-(d + 2 * overhang)/2}px', width=f'{length:.1f}px', height=f'{d + 2 * overhang}px',
                             background=bg, transform=t)))


def disc(x, z, r, y, bg):
    plane(x, z, 2 * r, 2 * r, y, bg, extra='border-radius: 50%')


def tree(x, z, r):
    disc(x + r * 0.25, z + r * 0.25, r * 1.05, -0.5, 'rgba(0,0,0,0.22)')  # shadow
    wall(x, -r * 0.6, z, 10, r * 1.2, '#5E4130')
    disc(x, z, r, -r * 1.2, 'radial-gradient(circle at 40% 40%, #5C9A62, #2F6040)')
    disc(x - r * 0.15, z - r * 0.15, r * 0.65, -r * 1.45, 'radial-gradient(circle at 40% 40%, #74B276, #3D7550)')


def rock(x, z, w, d, shade='#8E98A3'):
    plane(x, z, w, d, -3, f'radial-gradient(circle at 35% 35%, #C4CAD1, {shade})', extra='border-radius: 46% 54% 50% 42%')


def car(x, z, color, rot=0):
    g = []
    def face(xx, yy, zz, w, h, bg, r=0, rx=None):
        t = f'translate3d({xx}px, {yy}px, {zz}px) rotateY({r}deg)' + (f' rotateX({rx}deg)' if rx is not None else '')
        g.append(div(css(left=f'{-w/2}px', top=f'{-h/2}px', width=f'{w}px', height=f'{h}px', background=bg, border_radius='6px', transform=t)))
    # body 60 wide (x) x 110 long (z) x 22 high, cabin on top
    face(0, -11, 55, 60, 22, color)
    face(0, -11, -55, 60, 22, color, 180)
    face(-30, -11, 0, 110, 22, color, -90)
    face(30, -11, 0, 110, 22, color, 90)
    face(0, -22, 0, 60, 110, color, 0, 90)
    face(0, -30, 14, 50, 16, '#1A222E')
    face(0, -30, -26, 50, 16, '#1A222E', 180)
    face(-25, -30, -6, 40, 16, '#1F2833', -90)
    face(25, -30, -6, 40, 16, '#1F2833', 90)
    face(0, -38, -6, 50, 40, color, 0, 90)
    parts.append(div(css(left='0', top='0', width='0', height='0', transform=f'translate3d({x}px, 0, {z}px) rotateY({rot}deg)'), ''.join(g)))


GLOW = 'var(--glow)'
win = lambda l, t, w, h: div(css(left=f'{l}px', top=f'{t}px', width=f'{w}px', height=f'{h}px', border_radius='3px',
                                  border='4px solid #2E3440', background=GLOW, box_shadow=f'0 0 26px {GLOW}'))
dark_win = lambda l, t, w, h: div(css(left=f'{l}px', top=f'{t}px', width=f'{w}px', height=f'{h}px', border_radius='3px',
                                       border='4px solid #2E3440', background='#3A4658'))
panel = lambda l, t, w, h: div(css(left=f'{l}px', top=f'{t}px', width=f'{w}px', height=f'{h}px', border_radius='3px',
                                    background_color='#141B27', border='3px solid #55657F',
                                    background_image='repeating-linear-gradient(90deg, rgba(0,0,0,0) 0 38px, rgba(120,150,200,0.35) 38px 40px), '
                                                     'repeating-linear-gradient(0deg, rgba(0,0,0,0) 0 30px, rgba(120,150,200,0.35) 30px 32px)'))

# ---------- organic garden ground (no edges: it fades out on its own) ----------
# several overlapping soft blobs of lawn and meadow make an irregular shape
plane(0, 40, 2600, 1700, 0, ', '.join([
    'radial-gradient(ellipse 30% 34% at 50% 46%, #5F9459 0%, #5A8C55 60%, rgba(90,140,85,0) 100%)',
    'radial-gradient(ellipse 24% 22% at 30% 58%, #6A9A5E 0%, rgba(106,154,94,0.9) 50%, rgba(106,154,94,0) 100%)',
    'radial-gradient(ellipse 26% 24% at 72% 36%, #578A52 0%, rgba(87,138,82,0.9) 50%, rgba(87,138,82,0) 100%)',
    'radial-gradient(ellipse 20% 18% at 64% 70%, #6FA163 0%, rgba(111,161,99,0.8) 45%, rgba(111,161,99,0) 100%)',
    'radial-gradient(ellipse 18% 20% at 22% 34%, #7CA86A 0%, rgba(124,168,106,0.7) 45%, rgba(124,168,106,0) 100%)',
    ]))
# the top-left meadow, behind the clock: its own patch that fades out inside itself (no straight edge)
plane(-900, -420, 1500, 1100, -0.2, ', '.join([
    'radial-gradient(ellipse 48% 46% at 50% 54%, #5E9258 0%, rgba(94,146,88,0.9) 50%, rgba(94,146,88,0) 100%)',
    'radial-gradient(ellipse 30% 28% at 34% 40%, #6A9C60 0%, rgba(106,156,96,0.7) 50%, rgba(106,156,96,0) 100%)']))
# a pond in the top-left meadow, tucked into the corner away from the time
plane(-1220, -560, 230, 140, -0.8, 'radial-gradient(ellipse at 40% 40%, #7FD0E8, #2F8FBF)', extra='border-radius: 50%; box-shadow: 0 0 0 6px #9AA4AE')
# a meandering stream that fades out at both ends
plane(520, 160, 900, 70, -0.4, 'linear-gradient(90deg, rgba(110,190,220,0) 0%, #7CC6E2 25%, #5FB0D6 70%, rgba(95,176,214,0) 100%)', rot=-24, extra='border-radius: 40px')

# ---------- driveway and car (left) ----------
plane(-360, 220, 130, 900, -0.5, 'linear-gradient(180deg, rgba(207,203,194,0) 0%, #CFCBC2 12%, #CFCBC2 55%, rgba(207,203,194,0) 100%)')
car(-360, 150, '#2F3542')

# ---------- villa ----------
glass_strip = div(css(left='20px', top='20px', width='420px', height='60px', border_radius='3px', border='4px solid #2A2F38',
                      background_color=GLOW, box_shadow=f'0 0 30px {GLOW}',
                      background_image='repeating-linear-gradient(90deg, rgba(42,47,56,0.95) 0 4px, rgba(0,0,0,0) 4px 70px)'))
planters = (div(css(left='20px', top='20px', width='150px', height='40px', border_radius='6px', background='#4F7C4A')) +
            div(css(left='20px', top='140px', width='90px', height='40px', border_radius='6px', background='#4F7C4A')))
# ground floor: long white box with a glass front and a roof terrace (planters)
box(-80, -60, 460, 220, 100, '#D8D6CF', '#F3F3EF', '#E1E2DE', front_inner=glass_strip, top_inner=planters)

# upper floor: dark timber box, cantilevered forward over the pool
timber = 'repeating-linear-gradient(90deg, #5B4535 0 14px, #4E3B2D 14px 16px)'
big_window = div(css(left='24px', top='18px', width='212px', height='60px', border_radius='3px', border='4px solid #22262D',
                     background_color=GLOW, box_shadow=f'0 0 30px {GLOW}',
                     background_image='repeating-linear-gradient(90deg, rgba(34,38,45,0.95) 0 4px, rgba(0,0,0,0) 4px 53px)'))
solar = panel(20, 24, 220, 120)
box(70, 0, 260, 320, 96, '#2B2F36', timber, 'repeating-linear-gradient(90deg, #503C2E 0 14px, #45342A 14px 16px)',
    y0=-100, front_inner=big_window, top_inner=solar)

# infinity pool under the cantilever, with a glass edge
plane(70, 200, 330, 150, -1, 'linear-gradient(160deg, #8FE3F7 0%, #3AA5D3 60%, #2785B8 100%)',
      extra='border: 6px solid #EEF0F1; box-sizing: border-box; border-radius: 3px')
wall(70, -3, 275, 330, 6, 'rgba(160,220,240,0.8)')

# timber terrace on the left with loungers
plane(-230, 150, 250, 170, -4, '#B88E66 repeating-linear-gradient(90deg, rgba(0,0,0,0) 0 20px, rgba(0,0,0,0.12) 20px 22px)')
for lx in (-290, -245):
    plane(lx, 160, 30, 66, -10, '#ECEDEA', extra='border-radius: 4px')

# ---------- garden ----------
# pond with lily pads (front right)
plane(340, 205, 190, 120, -0.8, 'radial-gradient(ellipse at 40% 40%, #7FD0E8, #2F8FBF)', extra='border-radius: 50%; box-shadow: 0 0 0 6px #9AA4AE')
for px, pz, r in ((300, 190, 12), (370, 225, 10), (395, 180, 9)):
    disc(px, pz, r, -1.6, '#5FA35B')

# stone path from the front edge to the terrace, with garden lamps
for i, (px, pz) in enumerate(((-120, 320), (-110, 280), (-100, 240))):
    plane(px, pz, 54, 30, -0.7, '#E3E0D8', extra='border-radius: 4px')
for lx, lz in ((-170, 300), (-50, 300), (230, 300), (450, 120)):
    wall(lx, -18, lz, 5, 36, '#2E3440')
    disc(lx, lz, 7, -38, '#FFE3A3')
    disc(lx, lz, 30, -0.9, 'radial-gradient(closest-side, rgba(255,214,140,0.55), rgba(255,214,140,0))')

# fire pit with seats (back right)
disc(330, -150, 34, -2, 'radial-gradient(circle, #FFB15C 0%, #E0683A 35%, #4A3A33 60%)')
for sx, sz in ((278, -150), (382, -150), (330, -200), (330, -100)):
    disc(sx, sz, 12, -10, '#8C949E')

# shrubs along the house
for sx, sz in ((-300, 62), (-240, 62), (-180, 62), (250, 140), (430, 180), (270, 280)):
    disc(sx, sz, 16, -12, 'radial-gradient(circle at 40% 40%, #7DB46E, #3E7448)')

# rocks
for x, z, w, d in ((-430, -300, 60, 40), (420, -300, 56, 38), (-440, 300, 50, 34), (440, 310, 48, 32), (180, -310, 54, 36),
                   (-760, 0, 64, 42), (760, 160, 58, 40), (-560, -460, 50, 34), (560, 520, 54, 36), (0, 470, 60, 40)):
    rock(x, z, w, d)

# trees around the edge of the island
for x, z, r in ((-420, -260, 42), (-330, -300, 34), (-230, -310, 30), (-430, -150, 30), (220, -290, 40), (300, -300, 30),
                (420, -250, 44), (430, -60, 36), (440, 40, 30), (-440, 230, 36), (-290, 300, 28), (410, 300, 32),
                # the wider forest, thinning out toward the edges
                (-620, -380, 50), (-760, -200, 44), (-700, 80, 38), (-640, 380, 46), (-880, 260, 40), (-860, -420, 36),
                (620, -420, 52), (760, -240, 46), (700, 60, 40), (640, 420, 44), (880, 300, 38), (860, -60, 34),
                (-120, -480, 40), (80, -520, 46), (300, -500, 36), (-380, -520, 34), (500, -560, 30),
                (-200, 520, 36), (120, 560, 40), (380, 520, 34),
                # top-left woods, behind the clock
                (-1050, -560, 48), (-900, -640, 40), (-1180, -380, 44), (-780, -560, 38), (-1120, -160, 36),
                (-620, -660, 42), (-420, -680, 38), (-1240, -620, 34), (-880, -300, 30), (-1300, -80, 40),
                (-700, -420, 32), (-960, -480, 28)):
    tree(x, z, r)

html = '<!-- Mock house generated by scripts/house_model.py. Replaced by a real scan later. -->\n' + '\n'.join(parts) + '\n'
with open(OUT, 'w') as f:
    f.write(html)
print(f'wrote {os.path.relpath(OUT)} ({len(parts)} parts, {len(html)} bytes)')
