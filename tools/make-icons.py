#!/usr/bin/env python3
"""Generate the Nerdy Prince 2FA icon set (shield + keyhole + '2FA' accent).
Writes icons/icon{16,32,48,128}.png. Pure PIL, no external assets."""
import os
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), '..', 'icons')
os.makedirs(OUT, exist_ok=True)

BG = (7, 10, 16, 255)
SHIELD_TOP = (55, 240, 176, 255)   # emerald
SHIELD_BOT = (32, 190, 220, 255)   # cyan
KEY = (6, 20, 16, 255)


def shield_points(w, h, pad):
    """Return polygon points for a rounded shield filling the canvas."""
    return [
        (w * 0.5, pad),
        (w - pad, h * 0.22),
        (w - pad, h * 0.56),
        (w * 0.5, h - pad),
        (pad, h * 0.56),
        (pad, h * 0.22),
    ]


def gradient_shield(size, pad_ratio=0.06):
    w = h = size
    ss = 4  # supersample for smooth edges
    W = H = size * ss
    pad = W * pad_ratio
    mask = Image.new('L', (W, H), 0)
    md = ImageDraw.Draw(mask)
    md.polygon(shield_points(W, H, pad), fill=255)

    grad = Image.new('RGBA', (W, H))
    gd = ImageDraw.Draw(grad)
    for y in range(H):
        t = y / H
        r = int(SHIELD_TOP[0] * (1 - t) + SHIELD_BOT[0] * t)
        g = int(SHIELD_TOP[1] * (1 - t) + SHIELD_BOT[1] * t)
        b = int(SHIELD_TOP[2] * (1 - t) + SHIELD_BOT[2] * t)
        gd.line([(0, y), (W, y)], fill=(r, g, b, 255))

    out = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    return out.resize((size, size), Image.LANCZOS)


def draw_keyhole(img, size):
    d = ImageDraw.Draw(img)
    cx = size * 0.5
    cy = size * 0.44
    r = size * 0.135
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=KEY)
    # stem
    sw = size * 0.075
    top = cy + r * 0.4
    bottom = cy + r * 2.7
    d.rounded_rectangle([cx - sw, top, cx + sw, bottom], radius=sw, fill=KEY)


def draw_label(img, size):
    """Tiny '2FA' tag under the keyhole for larger sizes."""
    if size < 32:
        return
    d = ImageDraw.Draw(img)
    txt = '2FA'
    fs = max(6, int(size * 0.20))
    font = None
    for cand in (
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    ):
        if os.path.exists(cand):
            try:
                font = ImageFont.truetype(cand, fs)
                break
            except Exception:
                pass
    if font is None:
        return
    bbox = d.textbbox((0, 0), txt, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    d.text((size * 0.5 - tw / 2 - bbox[0], size * 0.74 - th / 2 - bbox[1]), txt, font=font, fill=KEY)


def build(size):
    base = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    shield = gradient_shield(size)
    base.alpha_composite(shield)
    draw_keyhole(base, size)
    draw_label(base, size)
    base.save(os.path.join(OUT, f'icon{size}.png'))
    return base


if __name__ == '__main__':
    for s in (16, 32, 48, 128):
        build(s)
        print('wrote', os.path.join(OUT, f'icon{s}.png'))
    # also a large marketing icon
    build(256).save(os.path.join(OUT, 'icon256.png'))
    print('done')
