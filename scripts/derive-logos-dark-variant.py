"""Propose une variante « lettrage blanc » pour fonds sombres, à partir des dérivés sans halo (PROPOSITION).
Seul le mot « Mentouji » (zone supérieure droite) est recoloré en blanc; symbole, panier/boutique et pastille restent inchangés.
Originaux de design/logos/ jamais modifiés. Sortie : design/proposals/logos-fond-sombre/
"""
from pathlib import Path
import numpy as np
from PIL import Image

root = Path(__file__).resolve().parent.parent
src = root / "design/proposals/logos-sans-halo"
out = root / "design/proposals/logos-fond-sombre"
out.mkdir(parents=True, exist_ok=True)
KEYS = ["logo-public", "logo-pro", "logo-business"]
rows = []
for key in KEYS:
    arr = np.array(Image.open(src / f"{key}.png").convert("RGBA"))
    h, w = arr.shape[:2]
    top = arr[: int(h * 0.58), :, 3] > 0
    cols = top.any(axis=0)
    # séparation symbole / lettrage = plus large intervalle vide de colonnes entre 25 % et 42 % de la largeur
    best, split, x = 0, None, int(w * 0.25)
    while x < int(w * 0.42):
        if not cols[x]:
            e = x
            while e < w and not cols[e]: e += 1
            if e - x > best: best, split = e - x, e
            x = e
        else:
            x += 1
    if split is None or best < 3:
        raise SystemExit(f"séparation introuvable pour {key}")
    print(key, "split", split, "gap", best)
    res = arr.copy()
    # Lettrage = pixels vert foncé (faible luminance) de la zone du mot; la queue du « j » descend sous la limite haute.
    y1 = int(h * 0.70)
    region = res[:y1, split:]
    r, g, b, a = (region[..., i].astype(np.int32) for i in range(4))
    lum = (299 * r + 587 * g + 114 * b) // 1000
    in_word = np.zeros(a.shape, bool); in_word[: int(h * 0.58), :] = True
    dark_green = (g >= r) & (g >= b) & (lum < 125)
    mask = (a > 0) & (in_word | dark_green) & ((lum < 150) | in_word)
    region[mask, 0:3] = 255
    res[:y1, split:] = region
    Image.fromarray(res, "RGBA").save(out / f"{key}-lettrage-blanc.png", optimize=True)
    # planche : original sans halo sur sombre vs variante sur sombre
    tiles = []
    for im in (Image.open(src / f"{key}.png").convert("RGBA"), Image.fromarray(res, "RGBA")):
        r = im.resize((640, int(640 * h / w)), Image.LANCZOS)
        c = Image.new("RGBA", (660, r.height + 20), (37, 42, 33, 255)); c.alpha_composite(r, (10, 10)); tiles.append(c)
    row = Image.new("RGB", (1320, tiles[0].height)); row.paste(tiles[0].convert("RGB"), (0, 0)); row.paste(tiles[1].convert("RGB"), (660, 0)); rows.append(row)
sheet = Image.new("RGB", (1320, sum(r.height for r in rows)))
y = 0
for r in rows: sheet.paste(r, (0, y)); y += r.height
sheet.save(out / "comparaison-fond-sombre.png", optimize=True)
print("OK")
