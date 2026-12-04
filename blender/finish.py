"""Fades a render softly out round the house (so it melts into the home screen) and saves it for the app.

Run:  python3 blender/finish.py blender/out/sunny-ai.png personal/house/home-sunny.webp --no-grade
Needs Pillow and numpy (pip install pillow numpy).
"""
import math
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

src, dst = sys.argv[1], sys.argv[2]
GRADE = '--no-grade' not in sys.argv   # AI-repainted pictures already have the look
im = Image.open(src).convert('RGBA')
W, H = im.size

# the teal night grade of the reference picture: cool teal shadows and mids, warm lights kept warm,
# a gentle S-curve for contrast
if GRADE:
    rgb = np.asarray(im, dtype=np.float32)[..., :3] / 255.0
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    shadow = np.clip(1.0 - lum / 0.55, 0, 1)[..., None]
    teal = np.array([0.72, 1.04, 1.12], dtype=np.float32)
    rgb = rgb * (1 - 0.8 * shadow) + rgb * teal * (0.8 * shadow) + 0.025 * shadow * np.array([0.0, 0.35, 0.45], dtype=np.float32)
    warm = np.clip((rgb[..., 0] - rgb[..., 2]) * 2.0, 0, 1)[..., None]   # warm window/lamp light stays warm
    rgb = rgb * (1 - warm) + rgb * np.array([1.06, 1.0, 0.9], dtype=np.float32) * warm
    rgb = np.clip(rgb, 0, 1)
    rgb = 0.5 - 0.5 * np.cos(np.pi * rgb) * 0.4 + (rgb - 0.5) * 0.6   # soft S-curve
    g = (rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32))[..., None]
    rgb = np.clip(g + (rgb - g) * 1.22, 0, 1)   # a little richer colour
    alpha = np.asarray(im, dtype=np.uint8)[..., 3:]
    im = Image.fromarray(np.concatenate([(rgb * 255 + 0.5).astype(np.uint8), alpha], axis=2))
k = W / 1920
if '--wide' in sys.argv:
    # a full scene that fills the screen: only soften it under the clock (left) and toward the bottom
    xs = np.clip((np.arange(W) / k - 120) / 900, 0, 1)
    xs = 0.35 + 0.65 * xs * xs * (3 - 2 * xs)
    ys = np.clip((1000 - np.arange(H) / k) / 380, 0, 1)
    ys = ys * ys * (3 - 2 * ys)
    mask = Image.fromarray((np.outer(ys, xs) * 255).astype(np.uint8))
else:
    # an uneven oval round the house (it sits at about x 1380, y 270 on a 1920 x 1080 screen)
    cx, cy, rx, ry = 1380 * k, 270 * k, 640 * k, 400 * k
    mask = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(mask)
    pts = []
    for i in range(180):
        t = 2 * math.pi * i / 180
        wob = 1 + 0.07 * math.sin(3 * t + 0.6) + 0.05 * math.sin(7 * t + 1.9)
        pts.append((cx + rx * wob * math.cos(t), cy + ry * wob * math.sin(t)))
    d.polygon(pts, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(130 * k))
a = ImageChops.multiply(im.getchannel('A'), mask)
im.putalpha(a)
if dst.endswith('.webp'):
    im.save(dst, 'WEBP', quality=88, method=6)
else:
    im.save(dst)
print('wrote', dst)
