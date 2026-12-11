"""Planche d'aperçu des icônes d'application (Ghemri M).
Usage : python3 apercu.py <dossier des icônes> <fichier de sortie>"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
D = Path(sys.argv[1])
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
FS = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 18)

def masked(img, size, shape):
    big = img.resize((size * 4, size * 4), Image.LANCZOS)
    m = Image.new("L", big.size, 0); d = ImageDraw.Draw(m); s = size * 4
    if shape == "ios": d.rounded_rectangle((0, 0, s - 1, s - 1), radius=int(s * 0.2237), fill=255)
    elif shape == "cercle":
        # Android : calque 108 dp, 72 dp visibles, masque circulaire
        c = s / 2; r = s * (72 / 108) / 2 * 1.0
        crop = int(s * (18 / 108)); big = big.crop((crop, crop, s - crop, s - crop)).resize((s, s), Image.LANCZOS)
        d.ellipse((0, 0, s - 1, s - 1), fill=255)
    elif shape == "squircle":
        crop = int(s * (18 / 108)); big = big.crop((crop, crop, s - crop, s - crop)).resize((s, s), Image.LANCZOS)
        d.rounded_rectangle((0, 0, s - 1, s - 1), radius=int(s * 0.32), fill=255)
    out = big.convert("RGBA"); out.putalpha(m)
    return out.resize((size, size), Image.LANCZOS)

cols = [("iOS", "ios", "ios", 220), ("iOS (petit)", "ios", "ios", 60),
        ("Android, cercle", "android-foreground", "cercle", 200), ("Android, carré arrondi", "android-foreground", "squircle", 200)]
rows = []
for name, label in [("public", "Mentouji (acheteur)"), ("pro", "Mentouji Pro (vendeur)")]:
    for bgname, bg in [("fond clair", "#F2F2F2"), ("fond sombre", "#1C1C1E")]:
        row = Image.new("RGBA", (1100, 270), bg)
        ImageDraw.Draw(row).text((14, 10), f"{label} · {bgname}", font=F, fill="#888")
        x = 20
        for title, f, shape, size in cols:
            ic = masked(Image.open(D / f"{f}-{name}.png").convert("RGB"), size, shape)
            row.alpha_composite(ic, (x, 45 + (220 - size) // 2))
            ImageDraw.Draw(row).text((x, 245), title, font=FS, fill="#888")
            x += size + 50
        rows.append(row)
board = Image.new("RGBA", (1100, 270 * len(rows)), "white")
for i, r in enumerate(rows): board.alpha_composite(r, (0, i * 270))
board.convert("RGB").save(sys.argv[2], optimize=True)
