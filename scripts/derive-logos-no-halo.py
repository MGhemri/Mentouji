"""Propose des dérivés SANS halo des logos PNG transparents (originaux jamais modifiés).
Méthode : alpha binarisé (seuil) puis léger anti-aliasing, et recoloration des pixels de bord avec la couleur
du coeur voisin pour supprimer la contamination verte. Sortie : design/proposals/logos-sans-halo/ (PROPOSITION).
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

root = Path(__file__).resolve().parent.parent
src = root / "design/logos"
out = root / "design/proposals/logos-sans-halo"
out.mkdir(parents=True, exist_ok=True)
FILES = {
    "logo-main": "Logo Mentouji – Terroir algérien.png",
    "logo-public": "Logo vert Mentouji Public.png",
    "logo-pro": "Logo Mentouji Pro aux couleurs éclatantes.png",
    "logo-business": "Logo Mentouji Business vert et bleu.png",
    "logo-dark": "Logo Mentouji vert forêt sur fond noir.png",
    "icon-public": "Logo M vert avec feuille et champs stylisés.png",
}
THRESH = 150

def nfc(name):
    import unicodedata
    for f in src.iterdir():
        if unicodedata.normalize("NFC", f.name) == unicodedata.normalize("NFC", name):
            return f
    raise FileNotFoundError(name)

def fill_from_core(rgb, safe, iters=8):
    """Propage la couleur des pixels sûrs vers les pixels voisins non sûrs."""
    rgb = rgb.astype(np.float32).copy()
    known = safe.copy()
    for _ in range(iters):
        acc = np.zeros_like(rgb); cnt = np.zeros(known.shape, np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                k = np.roll(np.roll(known, dy, 0), dx, 1)
                c = np.roll(np.roll(rgb, dy, 0), dx, 1)
                acc += c * k[..., None]; cnt += k
        new = (~known) & (cnt > 0)
        rgb[new] = acc[new] / cnt[new][:, None]
        known = known | new
    return rgb

for key, name in FILES.items():
    im = Image.open(nfc(name)).convert("RGBA")
    arr = np.array(im)
    alpha = arr[..., 3]
    core = alpha >= THRESH
    mask_img = Image.fromarray((core * 255).astype(np.uint8))
    safe = np.array(mask_img.filter(ImageFilter.MinFilter(5))) > 127  # coeur érodé : couleurs fiables
    rgb = fill_from_core(arr[..., :3], safe)
    # Anti-aliasing léger du bord (sans halo : l'alpha ne déborde jamais d'1 px du coeur binarisé)
    soft = np.array(mask_img.filter(ImageFilter.GaussianBlur(1.0))).astype(np.float32)
    new_alpha = np.where(core, 255, np.minimum(soft, 120) * (np.array(mask_img.filter(ImageFilter.MaxFilter(3))) > 127)).astype(np.uint8)
    res = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), new_alpha])
    res[new_alpha == 0, :3] = 0
    Image.fromarray(res, "RGBA").save(out / f"{key}.png", optimize=True)

# Planche de comparaison : original / proposition sur fonds clair, crème, sombre
bgs = [("blanc", (255, 255, 255)), ("crème", (250, 244, 232)), ("charbon", (37, 42, 33))]
tile_w = 640
rows = []
for key, name in FILES.items():
    orig = Image.open(nfc(name)).convert("RGBA")
    prop = Image.open(out / f"{key}.png").convert("RGBA")
    cells = []
    for im in (orig, prop):
        for _, bg in bgs:
            h = int(tile_w * im.height / im.width)
            r = im.resize((tile_w, h), Image.LANCZOS)
            canvas = Image.new("RGBA", (tile_w + 20, h + 20), bg + (255,))
            canvas.alpha_composite(r, (10, 10))
            cells.append(canvas)
    hmax = max(c.height for c in cells)
    row = Image.new("RGB", (sum(c.width for c in cells), hmax), (128, 128, 128))
    x = 0
    for c in cells:
        row.paste(c.convert("RGB"), (x, 0)); x += c.width
    rows.append(row)
W = max(r.width for r in rows); H = sum(r.height for r in rows)
sheet = Image.new("RGB", (W, H), (128, 128, 128))
y = 0
for r in rows:
    sheet.paste(r, (0, y)); y += r.height
sheet.thumbnail((3000, 3000))
sheet.save(out / "comparaison.png", optimize=True)
print("OK", [p.name for p in sorted(out.glob("*.png"))])
