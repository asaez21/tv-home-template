"""Photoreal "My house" pictures with Google's image model (Gemini "Nano Banana").

The pictures in the app were made by hand on gemini.google.com and fitted with --wide (below).
The API route (no arguments) repaints Blender renders; it needs a paid Gemini API key.

The render fixes the framing (so the house still fits the top right of the TV); the owner's photos
(personal/house-photos/, never committed) show what the house and yard really look like.

Run:  python blender/ai_realism.py [sunny rain snow]
      python blender/ai_realism.py --place <mood> <picture>   (one made by hand on gemini.google.com)
      python blender/ai_realism.py --wide <mood> <picture> <width> <left> <top>   (a full scene, house + surroundings)   (needs Pillow; key in .env.local: GEMINI_API_KEY=...)
      GEMINI_IMAGE_MODEL=...   to pick another model
Writes blender/out/ai-<mood>.png (raw answer) and blender/out/<mood>-ai.png (1920 x 1080, put back where it was cropped from, ready for
finish.py --no-grade).
"""
import base64
import io
import json
import os
import sys
import urllib.error
import urllib.request

from PIL import Image, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(HERE, 'out')
# your own daylight photos of the house (never committed): personal/house-photos/*.jpg
PHOTOS_DIR = os.path.join(ROOT, 'personal', 'house-photos')
# the part of the 1920 x 1080 frame the house and its fade cover (16:9); the rest fades to nothing anyway
CROP = (720, 0, 1920, 675)


def key():
    k = os.environ.get('GEMINI_API_KEY', '').strip()
    p = os.path.join(ROOT, '.env.local')
    if not k and os.path.exists(p):
        for line in open(p):
            if line.strip().startswith('GEMINI_API_KEY='):
                k = line.split('=', 1)[1].strip().strip('"\'')
    if not k:
        sys.exit('No key: put GEMINI_API_KEY=... in .env.local (get one at aistudio.google.com)')
    return k


MODEL = os.environ.get('GEMINI_IMAGE_MODEL', 'gemini-2.5-flash-image')

def prompt_file(name):
    return open(os.path.join(ROOT, 'prompts', name)).read().strip()


def house_details():
    """What your house looks like: personal/prompts/house-details.txt (never committed), else the generic example."""
    p = os.path.join(ROOT, 'personal', 'prompts', 'house-details.txt')
    return open(p).read().strip() if os.path.exists(p) else prompt_file('house-details.example.txt')


COMMON = prompt_file('house-common.txt').replace('{HOUSE_DETAILS}', house_details()) + ' '
MOODS = {m: prompt_file(f'house-{m}.txt') for m in ('sunny', 'rain', 'snow')}


def place(img):
    """Put a repainted crop back where it came from in the 1920 x 1080 frame, its left and bottom edges
    feathered so no seam shows on the home screen."""
    w, h = CROP[2] - CROP[0], CROP[3] - CROP[1]
    tile = img.convert('RGBA').resize((w, h), Image.LANCZOS)
    a = Image.new('L', (w, h), 255)
    px = a.load()
    fx, fy = 320, 160
    for y in range(h):
        for x in range(w):
            v = min(1.0, x / fx) * min(1.0, (h - 1 - y) / fy)
            px[x, y] = int(255 * v * v * (3 - 2 * v))
    tile.putalpha(ImageChops.multiply(tile.getchannel('A'), a))
    full = Image.new('RGBA', (1920, 1080), (0, 0, 0, 0))
    full.alpha_composite(tile, CROP[:2])
    return full


def jpeg_part(img, q=90):
    b = io.BytesIO()
    img.convert('RGB').save(b, 'JPEG', quality=q)
    return {'inline_data': {'mime_type': 'image/jpeg', 'data': base64.b64encode(b.getvalue()).decode()}}


def render_input(mood):
    im = Image.open(os.path.join(OUT, f'{mood}.png')).convert('RGBA')
    bg = Image.new('RGBA', im.size, (12, 16, 22, 255))
    bg.alpha_composite(im)
    k = im.size[0] / 1920
    return bg.convert('RGB').crop(tuple(int(v * k) for v in CROP))


def call(mood, k):
    parts = [{'text': COMMON + MOODS[mood]}, jpeg_part(render_input(mood))]
    for p in sorted(os.listdir(PHOTOS_DIR)) if os.path.isdir(PHOTOS_DIR) else []:
        fp = os.path.join(PHOTOS_DIR, p)
        if p.lower().endswith(('.jpg', '.jpeg', '.png')):
            ph = Image.open(fp)
            ph.thumbnail((1024, 1024))
            parts.append(jpeg_part(ph, 85))
    body = {'contents': [{'parts': parts}],
            'generationConfig': {'responseModalities': ['IMAGE', 'TEXT'], 'imageConfig': {'aspectRatio': '16:9'}}}
    req = urllib.request.Request(
        f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent',
        data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'x-goog-api-key': k})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            res = json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f'{mood}: HTTP {e.code}: {e.read().decode()[:800]}')
    for c in res.get('candidates', []):
        for p in c.get('content', {}).get('parts', []):
            d = p.get('inlineData') or p.get('inline_data')
            if d:
                return Image.open(io.BytesIO(base64.b64decode(d['data'])))
    sys.exit(f'{mood}: no image in the answer: {json.dumps(res)[:800]}')


if __name__ == '__main__':
    if sys.argv[1:2] == ['--wide']:
        # a full scene (house plus surroundings) made on gemini.google.com, laid over the whole screen:
        # python ai_realism.py --wide sunny pic.jpeg <width on screen> <left> <top>
        mood, src = sys.argv[2], sys.argv[3]
        w, left, top = (int(v) for v in sys.argv[4:7])
        im = Image.open(src).convert('RGBA')
        im = im.resize((w, round(im.size[1] * w / im.size[0])), Image.LANCZOS)
        if left > 0:
            # feather the picture's own left edge so it doesn't end in a hard line
            fade = Image.linear_gradient('L').rotate(90, expand=True).resize((300, im.size[1]))
            mask = Image.new('L', im.size, 255)
            mask.paste(fade, (0, 0))
            im.putalpha(ImageChops.multiply(im.getchannel('A'), mask))
        full = Image.new('RGBA', (1920, 1080), (0, 0, 0, 0))
        full.alpha_composite(im, (left, 0), (0, -top if top < 0 else 0)) if top < 0 else full.alpha_composite(im, (left, top))
        full.save(os.path.join(OUT, f'{mood}-ai.png'))
        print('placed wide', mood, im.size)
        sys.exit()
    if sys.argv[1:2] == ['--place']:
        # a picture made by hand on the Gemini website: python ai_realism.py --place sunny ~/Downloads/x.jpeg
        mood, src = sys.argv[2], sys.argv[3]
        place(Image.open(src)).save(os.path.join(OUT, f'{mood}-ai.png'))
        print('placed', mood)
        sys.exit()
    k = key()
    for mood in sys.argv[1:] or ['sunny', 'rain', 'snow']:
        img = call(mood, k)
        img.save(os.path.join(OUT, f'ai-{mood}.png'))
        full = place(img)
        full.save(os.path.join(OUT, f'{mood}-ai.png'))
        print('wrote', mood, img.size)
