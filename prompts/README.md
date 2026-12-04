# Prompts

Every AI prompt the project uses lives here as plain text, so the scripts and the
docs read the same words. They work on gemini.google.com (free, by hand) and through
the Gemini API (scripts, needs a paid key in `.env.local`).

| File | Makes | Used by |
|---|---|---|
| `photo-reel.txt` | A photo re-framed for the Photo reel: people zoomed in on the right, soft darker room behind | Phone upload page (Copy prompt), `tools/photo_ai.py` |
| `house-common.txt` + `house-<mood>.txt` | Your "My house" picture in one weather: `sunny`, `rain`, `snow` | `blender/ai_realism.py` |
| `house-details.example.txt` | Stands in for `{HOUSE_DETAILS}` in `house-common.txt` when you haven't described your house | `blender/ai_realism.py` |
| `sample-house.txt` | The made-up house that ships with the template | By hand on gemini.google.com |

## Your own house (kept private)

Anything about your real home goes in `personal/`, which git never commits:

```
personal/
  house/home-sunny.webp, home-rain.webp, home-snow.webp   the finished pictures (the app uses these
                                                          instead of the sample house when all three exist)
  house-photos/*.jpg                                      daylight phone photos of the back of the house
  prompts/house-details.txt                               what your house looks like: walls, roof, pool,
                                                          plants, surroundings (fills {HOUSE_DETAILS})
```

## Making the house pictures on gemini.google.com

1. Attach a render or an overhead photo of the backyard (the framing to keep), then your
   daylight photos of the house.
2. Paste `house-common.txt` with `{HOUSE_DETAILS}` replaced by your `house-details.txt`,
   followed by one mood file, e.g. `house-sunny.txt`. Send.
3. Download the picture and fit it to the screen:
   `python blender/ai_realism.py --wide sunny ~/Downloads/picture.jpeg 1300 620 0`
   (width on screen, left, top), then
   `python blender/finish.py blender/out/sunny-ai.png personal/house/home-sunny.webp --no-grade`.
4. Repeat for `rain` and `snow` so the three line up.
5. `sh scripts/house.sh` puts them on the TV (`scripts/firetv.sh` does it too).

## Photo reel photos

Done on the phone: Settings › Appearance › Add photos on the TV shows a QR code; the
page it opens has **Copy prompt** and **Open Gemini**. Wallpapers don't need a prompt.
