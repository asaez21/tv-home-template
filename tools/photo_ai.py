"""Re-frame a photo for the TV with Google's image AI (Gemini), before tools/photo_pop.swift.

The AI zooms in on the people (about waist up), puts them on the right, and turns the room behind
them into a soft, darker backdrop. Faces and people are to stay exactly as they are.
The photo IS sent to Google's Gemini service. Key: GEMINI_API_KEY=... in .env.local.

  python tools/photo_ai.py photos/in photos/ai        (every photo in a folder)
  python tools/photo_ai.py photos/in/x.jpg photos/ai  (one photo)
  GEMINI_IMAGE_MODEL=...   to pick another model
Writes <name>.png per photo. Needs Pillow.
"""
import base64
import io
import json
import os
import sys
import urllib.error
import urllib.request

from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL = os.environ.get('GEMINI_IMAGE_MODEL', 'gemini-2.5-flash-image')

# prompts/photo-reel.txt; the phone upload page (android/app/src/main/res/raw/upload_page.html) has a copy.
PROMPT = open(os.path.join(ROOT, 'prompts', 'photo-reel.txt')).read().strip()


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


def jpeg_part(im, q=90):
    buf = io.BytesIO()
    im.convert('RGB').save(buf, 'JPEG', quality=q)
    return {'inline_data': {'mime_type': 'image/jpeg', 'data': base64.b64encode(buf.getvalue()).decode()}}


def reframe(path, k):
    im = ImageOps.exif_transpose(Image.open(path))
    im.thumbnail((2048, 2048))
    body = {'contents': [{'parts': [{'text': PROMPT}, jpeg_part(im)]}],
            'generationConfig': {'responseModalities': ['IMAGE', 'TEXT'], 'imageConfig': {'aspectRatio': '16:9'}}}
    req = urllib.request.Request(
        f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent',
        data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'x-goog-api-key': k})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            res = json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f'{os.path.basename(path)}: HTTP {e.code}: {e.read().decode()[:600]}')
    for c in res.get('candidates', []):
        for p in c.get('content', {}).get('parts', []):
            d = p.get('inlineData') or p.get('inline_data')
            if d:
                return Image.open(io.BytesIO(base64.b64decode(d['data'])))
    sys.exit(f'{os.path.basename(path)}: no picture in the answer: {json.dumps(res)[:600]}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    files = [os.path.join(src, f) for f in sorted(os.listdir(src)) if not f.startswith('.')] if os.path.isdir(src) else [src]
    k = key()
    for f in files:
        if not os.path.isfile(f):
            continue
        try:
            Image.open(f).verify()
        except Exception:
            print(f'skip (not a picture): {os.path.basename(f)}')
            continue
        pic = reframe(f, k)
        dest = os.path.join(out, os.path.splitext(os.path.basename(f))[0] + '.png')
        pic.save(dest)
        print(f'{pic.size[0]}x{pic.size[1]}: {dest}')
