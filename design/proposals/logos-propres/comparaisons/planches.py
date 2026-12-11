"""Planches avant/après des logos (Ghemri M).
Usage, depuis la racine du dépôt : python3 design/proposals/logos-propres/comparaisons/planches.py . design/proposals/logos-propres/comparaisons
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

W = Path(sys.argv[1]); OUT = Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
BG = {"blanc": "#FFFFFF", "crème": "#FAF4E8", "charbon": "#252A21", "vert": "#397D24"}
ORIG = {
    "logo-main": "Logo Mentouji – Terroir algérien.png",
    "logo-public": "Logo vert Mentouji Public.png",
    "logo-pro": "Logo Mentouji Pro aux couleurs éclatantes.png",
    "logo-business": "Logo Mentouji Business vert et bleu.png",
    "logo-dark": "Logo Mentouji vert forêt sur fond noir.png",
    "icon-public": "Logo M vert avec feuille et champs stylisés.png",
    "icon-pro": "Icône dorée au logo M feuillu.png",
    "icon-business": "Icône livre bleu au feuillage vert.png",
}
try:
    F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
    FS = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 18)
except OSError:
    F = FS = ImageFont.load_default()


def load(kind, key):
    if kind == "orig":
        return Image.open(W / "design/logos" / ORIG[key]).convert("RGBA")
    if kind == "prop":
        p = W / "design/proposals/logos-sans-halo" / f"{key}.png"
        return Image.open(p).convert("RGBA") if p.exists() else None
    return Image.open(W / "design/proposals/logos-propres" / f"{key}.png").convert("RGBA")


def on(img, bg, size):
    t = img.copy(); t.thumbnail(size, Image.LANCZOS)
    c = Image.new("RGBA", size, bg)
    c.alpha_composite(t, ((size[0] - t.width) // 2, (size[1] - t.height) // 2))
    return c


def label(text, w, h=40, bg="#FFFFFF"):
    c = Image.new("RGBA", (w, h), bg); ImageDraw.Draw(c).text((10, 9), text, font=F, fill="#222")
    return c


# 1. avant / après, par fond
cell = (420, 220)
cols = [("orig", "Original"), ("prop", "Dérivé déjà proposé"), ("mine", "Nouvelle version")]
for bgname, bg in BG.items():
    rows = [Image.new("RGBA", (cell[0] * 3, 40), "#FFFFFF")]
    d = ImageDraw.Draw(rows[0])
    for i, (_, t) in enumerate(cols):
        d.text((i * cell[0] + 10, 9), t, font=F, fill="#222")
    for key in ORIG:
        row = Image.new("RGBA", (cell[0] * 3, cell[1]), bg)
        for i, (k, _) in enumerate(cols):
            img = load(k, key)
            if img is None:
                c = Image.new("RGBA", cell, bg)
                ImageDraw.Draw(c).text((20, 100), "pas de dérivé proposé", font=FS, fill="#888")
            else:
                c = on(img, bg, (cell[0] - 20, cell[1] - 20))
                c = (lambda base: (base.alpha_composite(c, (10, 10)), base)[1])(Image.new("RGBA", cell, bg))
            row.alpha_composite(c, (i * cell[0], 0))
        rows.append(row)
    H = sum(r.height for r in rows)
    board = Image.new("RGBA", (cell[0] * 3, H + 50), "#FFFFFF")
    ImageDraw.Draw(board).text((10, 12), f"Fond {bgname} ({bg})", font=F, fill="#222")
    y = 50
    for r in rows:
        board.alpha_composite(r, (0, y)); y += r.height
    board.convert("RGB").save(OUT / f"avant-apres-fond-{bgname.replace('è','e')}.png", optimize=True)

# 2. zooms bords (x4) sur fond charbon et vert
zooms = [("logo-main", (85, 120, 150, 100), "Bord du M"),
         ("logo-main", (740, 515, 330, 55), "Slogan"),
         ("logo-main", (1450, 600, 220, 90), "Trait aux couleurs du drapeau"),
         ("icon-pro", (0, 0, 150, 150), "Coin de l'icône Pro")]
Z = 3
parts = []
for key, (x, y, w, h), title in zooms:
    for bgname in ("charbon", "vert"):
        bg = BG[bgname]
        strip = []
        for k, t in cols:
            img = load(k, key)

            c = Image.new("RGBA", (w, h), bg)
            if img is not None:
                c.alpha_composite(img.crop((x, y, x + w, y + h)))
            c = c.resize((w * Z, h * Z), Image.NEAREST)
            lab = label(f"{t}", w * Z, 34)
            s = Image.new("RGBA", (w * Z, h * Z + 34), "#FFFFFF"); s.alpha_composite(lab); s.alpha_composite(c, (0, 34))
            strip.append(s)
        sw = sum(s.width for s in strip) + 20 * 2
        row = Image.new("RGBA", (sw, strip[0].height + 40), "#FFFFFF")
        ImageDraw.Draw(row).text((10, 8), f"{title} · fond {bgname}", font=F, fill="#222")
        xx = 0
        for s in strip:
            row.alpha_composite(s, (xx, 40)); xx += s.width + 20
        parts.append(row)
Wd = max(p.width for p in parts)
board = Image.new("RGBA", (Wd, sum(p.height + 20 for p in parts)), "#FFFFFF")
y = 0
for p in parts:
    board.alpha_composite(p, (0, y)); y += p.height + 20
board.convert("RGB").save(OUT / "zoom-bords.png", optimize=True)
print("ok")
