#!/usr/bin/env python3
"""Icônes d'application opaques (iOS) et calques Android adaptatifs — Ghemri M.

À partir des icônes propres (icon-public.png, icon-pro.png) :
1. on prend le carré intérieur de la tuile, sans les coins arrondis ni le relief du bord ;
2. on modélise le dégradé de fond (polynôme de degré 2 ajusté sur les pixels de fond, motif exclu) ;
3. on pose l'illustration, réduite, au centre d'un carré plein dont le fond prolonge ce dégradé.
Le dessin du M, de la feuille et des champs n'est pas modifié, seulement mis à l'échelle.

Sorties : ios-<nom>.png (1024×1024, RGB sans alpha),
android-foreground-<nom>.png (1024×1024, motif dans la zone sûre de 66 %),
android-background-<nom>.png (1024×1024, dégradé seul), et la couleur du fond au centre (backgroundColor Android).
"""
import json
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

SIZE = 1024
INSET = 140          # px retirés autour de la tuile : coins arrondis, relief et reflet du bord
DEG = 2              # degré du modèle de dégradé
FEATHER = 120        # fondu entre l'illustration et le fond prolongé


def poly_terms(x, y, deg=3):
    return np.stack([x**i * y**j for i in range(deg + 1) for j in range(deg + 1 - i)], -1)


def fit_background(rgb, ring=40):
    """Dégradé (polynôme de degré DEG) ajusté sur les pixels de fond, motif exclu."""
    h, w, _ = rgb.shape
    yy, xx = np.mgrid[0:h, 0:w]
    edge = np.minimum.reduce([xx, w - 1 - xx, yy, h - 1 - yy]) < ring
    v = rgb.sum(-1)
    sym = v > np.median(v[edge]) + 100         # le motif est plus clair que le fond
    sym = nd.binary_dilation(sym, iterations=8)
    keep = (~sym).ravel()
    X = poly_terms(xx.ravel() / w, yy.ravel() / h, DEG)
    flat = rgb.reshape(-1, 3)
    for _ in range(3):
        coef, *_ = np.linalg.lstsq(X[keep], flat[keep], rcond=None)
        res = np.abs(flat - X @ coef).max(1)
        keep &= res < max(np.percentile(res[keep], 90), 4)
    fit = (X @ coef).reshape(h, w, 3)
    sym = nd.binary_dilation((rgb - fit).sum(-1) > 90, iterations=6)
    centre = poly_terms(np.array([0.5]), np.array([0.5]), DEG) @ coef
    return coef, sym, centre[0]


def compose(art, coef, sym, scale, src_w, src_h):
    """art (h,w,3) posée au centre, taille SIZE*scale ; fond = polynôme prolongé."""
    n = round(SIZE * scale)
    off = (SIZE - n) / 2
    # coordonnées du canevas exprimées dans le repère de la tuile recadrée
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    # hors de l'illustration, le dégradé est prolongé à valeur de bord (pas d'extrapolation)
    u = np.clip((xx + 0.5 - off) / n, 0, 1)
    v = np.clip((yy + 0.5 - off) / n, 0, 1)
    bg = (poly_terms(u.ravel(), v.ravel(), DEG) @ coef).reshape(SIZE, SIZE, 3)
    a = np.array(Image.fromarray(art.astype(np.uint8)).resize((n, n), Image.LANCZOS)).astype(float)
    s = np.array(Image.fromarray(sym.astype(np.uint8) * 255).resize((n, n), Image.BILINEAR)) > 0
    d = np.minimum.reduce([np.arange(n)[None, :].repeat(n, 0), np.arange(n)[::-1][None, :].repeat(n, 0),
                           np.arange(n)[:, None].repeat(n, 1), np.arange(n)[::-1][:, None].repeat(n, 1)])
    w = np.clip(d / FEATHER, 0, 1)
    w[s] = 1
    w = w[..., None]
    o = int(round(off))
    out = bg.copy()
    out[o:o + n, o:o + n] = a * w + bg[o:o + n, o:o + n] * (1 - w)
    return np.clip(out.round(), 0, 255).astype(np.uint8), np.clip(bg.round(), 0, 255).astype(np.uint8)


def main(src_dir: Path, dst: Path):
    dst.mkdir(parents=True, exist_ok=True)
    colors = {}
    for name in ("public", "pro"):
        a = np.array(Image.open(src_dir / f"icon-{name}.png").convert("RGBA"))
        ys, xs = np.where(a[..., 3] == 255)
        cx, cy = (xs.min() + xs.max() + 1) / 2, (ys.min() + ys.max() + 1) / 2
        side = min(xs.max() - xs.min(), ys.max() - ys.min()) - 2 * INSET
        x0, y0 = round(cx - side / 2), round(cy - side / 2)
        crop = a[y0:y0 + side, x0:x0 + side]
        assert crop[..., 3].min() == 255, "le recadrage touche une zone transparente"
        rgb = crop[..., :3].astype(float)
        coef, sym, mean = fit_background(rgb)
        ios, _ = compose(rgb, coef, sym, 0.80, side, side)
        fg, bg = compose(rgb, coef, sym, 0.50, side, side)
        Image.fromarray(ios, "RGB").save(dst / f"ios-{name}.png", optimize=True)
        Image.fromarray(fg, "RGB").save(dst / f"android-foreground-{name}.png", optimize=True)
        Image.fromarray(bg, "RGB").save(dst / f"android-background-{name}.png", optimize=True)
        colors[name] = "#%02X%02X%02X" % tuple(int(round(c)) for c in mean)
        print(name, "carré source", side, "px, couleur de fond au centre", colors[name])
    (dst / "couleurs-fond.json").write_text(json.dumps(colors, indent=2) + "\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
