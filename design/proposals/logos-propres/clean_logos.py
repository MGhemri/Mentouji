#!/usr/bin/env python3
"""Nettoyage des logos Mentouji (Ghemri M).

Logos transparents : le voile vert (alpha < 40) est supprimé, le corps
passe à 100 % d'opacité, l'anti-crénelage d'origine est conservé (remappage
linéaire de l'alpha, pas de seuillage), les pixels de bord reprennent la
couleur du cœur voisin, les poussières isolées sont retirées.

Icônes : le contour du carré arrondi est mesuré puis lissé (distance signée),
puis découpé 2,5 px vers l'intérieur avec un masque anti-crénelé ; le fond noir et la lueur externe
disparaissent. Aucun pixel intérieur n'est modifié.
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

LO, HI = 40, 230          # alpha <= LO -> 0 ; alpha >= HI -> 255
MIN_SPECK = 40            # composantes plus petites : poussières


def clean_transparent(src: Path) -> Image.Image:
    a = np.array(Image.open(src).convert("RGBA")).astype(np.float32)
    al = a[..., 3]
    new = np.clip((al - LO) / (HI - LO), 0, 1)

    # poussières isolées
    lab, n = nd.label(new > 0)
    sizes = nd.sum(np.ones_like(new), lab, range(1, n + 1))
    small = np.isin(lab, np.where(sizes < MIN_SPECK)[0] + 1)
    new[small] = 0

    # couleurs de bord : on reprend celle du pixel opaque le plus proche
    core = al >= 200
    _, (iy, ix) = nd.distance_transform_edt(~core, return_indices=True)
    rgb = a[..., :3].copy()
    edge = (new > 0) & (al < 128)
    rgb[edge] = a[iy[edge], ix[edge], :3]
    rgb[new == 0] = 0

    out = np.dstack([rgb, new * 255]).round().clip(0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def clean_icon(src: Path, inset=2.5, sigma=3.0):
    im = Image.open(src)
    a = np.array(im.convert("RGBA")).astype(np.float32)
    if im.mode == "RGBA":
        body = a[..., 3] >= 200
    else:
        body = a[..., :3].max(-1) > 60
    body = nd.binary_fill_holes(body)
    lab, n = nd.label(body)
    body = lab == (np.argmax(nd.sum(body, lab, range(1, n + 1))) + 1)
    # distance signée au contour, lissée : contour régulier, sans dents
    sdf = nd.distance_transform_edt(~body) - nd.distance_transform_edt(body)
    sdf = nd.gaussian_filter(sdf, sigma)
    mask = np.clip(0.5 - (sdf + inset), 0, 1)
    out = np.dstack([a[..., :3] * (mask[..., None] > 0), mask * 255]).round().astype(np.uint8)
    return Image.fromarray(out, "RGBA"), dict(inset_px=inset)


if __name__ == "__main__":
    src_dir, dst_dir = Path(sys.argv[1]), Path(sys.argv[2])
    dst_dir.mkdir(parents=True, exist_ok=True)
    jobs = {
        "logo-main.png": ("Logo Mentouji – Terroir algérien.png", "t"),
        "logo-public.png": ("Logo vert Mentouji Public.png", "t"),
        "logo-pro.png": ("Logo Mentouji Pro aux couleurs éclatantes.png", "t"),
        "logo-business.png": ("Logo Mentouji Business vert et bleu.png", "t"),
        "logo-dark.png": ("Logo Mentouji vert forêt sur fond noir.png", "t"),
        "icon-public.png": ("Logo M vert avec feuille et champs stylisés.png", "i"),
        "icon-pro.png": ("Icône dorée au logo M feuillu.png", "i"),
        "icon-business.png": ("Icône livre bleu au feuillage vert.png", "i"),
    }
    for out, (name, kind) in jobs.items():
        if kind == "t":
            img = clean_transparent(src_dir / name)
            print(out, img.size)
        else:
            img, info = clean_icon(src_dir / name)
            print(out, img.size, info)
        img.save(dst_dir / out, optimize=True)
