"""Cuts the character sheet (assets/brand/sheet.png, 5 x 4 stickers on a transparent background) into public/brand/,
and makes the icons from assets/brand/logo.png. Usage: python3 scripts/brand/cut.py
One sticker of the sheet (row 1, column 5: a rude gesture) is deliberately not used."""
import numpy as np, cv2
from PIL import Image

sheet = np.array(Image.open('assets/brand/sheet.png').convert('RGBA'))
mask = (sheet[..., 3] > 40).astype(np.uint8)
n, labels, stats, centers = cv2.connectedComponentsWithStats(mask, connectivity=8)
H, W = mask.shape

def sticker(k, size=384):
    r, c = divmod(k, 5)
    keep = [i for i in range(1, n) if stats[i, 4] >= 30 and int(centers[i][0] // (W / 5)) == c and int(centers[i][1] // (H / 4)) == r]
    m = np.isin(labels, keep)
    ys, xs = np.where(m)
    out = sheet.copy(); out[..., 3] = np.where(m, sheet[..., 3], 0)
    crop = out[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = crop.shape[:2]; s = int(max(h, w) * 1.04)
    canvas = np.zeros((s, s, 4), np.uint8); canvas[(s - h) // 2:(s - h) // 2 + h, (s - w) // 2:(s - w) // 2 + w] = crop
    return Image.fromarray(canvas).resize((size, size), Image.LANCZOS)

# moods of Neuille (components/Mascot.tsx) and archetypes (stats/archetypes.ts)
USE = {
    'neutral': 0, 'teacher': 1, 'celebrate': 2, 'thinking': 3, 'tired': 5, 'analysis': 6, 'focused': 7, 'cry': 8, 'coffee': 9,
    'proud': 10, 'happy': 11, 'checkmate': 12, 'waiting': 13, 'surprised': 14, 'frustrated': 15, 'hungry': 16, 'sad': 17,
    'angry': 18, 'night': 19,
}  # archetypes reuse these files (ARCHETYPE_ART in components/Mascot.tsx)
for name, k in USE.items():
    sticker(k, 320).save(f'public/brand/{name}.webp', 'WEBP', quality=80, method=6)

logo = Image.open('assets/brand/logo.png').convert('RGBA')
box = logo.getbbox(); logo = logo.crop(box)
side = max(logo.size); sq = Image.new('RGBA', (side, side)); sq.paste(logo, ((side - logo.width) // 2, (side - logo.height) // 2))
sq.resize((256, 256), Image.LANCZOS).save('public/brand/icon.webp', 'WEBP', quality=90, method=6)
sq.resize((640, 640), Image.LANCZOS).save('public/brand/hero.webp', 'WEBP', quality=88, method=6)
sq.resize((192, 192), Image.LANCZOS).save('public/favicon.png', optimize=False)
# the touch icon needs an opaque background
bg = Image.new('RGBA', (180, 180), (20, 15, 46, 255)); bg.alpha_composite(sq.resize((168, 168), Image.LANCZOS), (6, 6)); bg.convert('RGB').save('public/apple-touch-icon.png')
