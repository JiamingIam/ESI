# Draws the ESI application icon src/esi.ico (rounded blue square, white "ESI") at every Windows icon size.
# Development only (Python 3 + Pillow; the font path below is the Inter Bold font on Linux - any bold sans font will do).
# Usage: python3 esi-icon.py [output folder]   (writes esi.ico there, plus PNG previews; default: the current folder)
from PIL import Image, ImageDraw, ImageFont
import sys
FONT = "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
TOP, BOTTOM = (37, 99, 235), (29, 78, 216)      # Theme.Accent and a slightly deeper blue

def master(size, text_scale=0.40, tracking=0.0):
    S = size * 8
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    # vertical gradient inside a rounded square
    grad = Image.new("RGBA", (S, S))
    gd = ImageDraw.Draw(grad)
    for y in range(S):
        t = y / (S - 1)
        c = tuple(int(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3)) + (255,)
        gd.line([(0, y), (S, y)], fill=c)
    mask = Image.new("L", (S, S), 0)
    pad = int(S * 0.04)
    ImageDraw.Draw(mask).rounded_rectangle([pad, pad, S - pad - 1, S - pad - 1], radius=int(S * 0.22), fill=255)
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(FONT, int(S * text_scale))
    text = "ESI"
    # letters one by one so the spacing can be opened a little at small sizes
    widths = [d.textlength(ch, font=font) for ch in text]
    gap = S * tracking
    total = sum(widths) + gap * (len(text) - 1)
    x = (S - total) / 2
    bbox = d.textbbox((0, 0), "ESI", font=font)
    h = bbox[3] - bbox[1]
    y = (S - h) / 2 - bbox[1] + S * 0.005
    for ch, w in zip(text, widths):
        d.text((x, y), ch, font=font, fill=(255, 255, 255, 255))
        x += w + gap
    return img.resize((size, size), Image.LANCZOS)

import os
if len(sys.argv) > 1: os.makedirs(sys.argv[1], exist_ok=True); os.chdir(sys.argv[1])
sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
imgs = []
for s in sizes:
    if s <= 20: im = master(s, 0.46, 0.03)
    elif s <= 32: im = master(s, 0.44, 0.02)
    else: im = master(s, 0.40, 0.0)
    imgs.append(im)
    im.save(f"esi-{s}.png")
imgs[-1].save("esi.ico", sizes=[(s, s) for s in sizes], append_images=imgs[:-1])
# preview sheet on light and dark backgrounds
sheet = Image.new("RGBA", (sum(sizes) + 20 * len(sizes) + 20, 2 * 280), (255, 255, 255, 255))
dd = ImageDraw.Draw(sheet); dd.rectangle([0, 280, sheet.width, 560], fill=(32, 32, 36, 255))
x = 20
for s, im in zip(sizes, imgs):
    sheet.paste(im, (x, 140 - s // 2), im); sheet.paste(im, (x, 420 - s // 2), im); x += s + 20
sheet.save("preview.png")
print("ok", [im.size for im in imgs])
