# Logos propres — fond transparent, sans voile vert

Versions nettoyées des logos officiels de `design/logos/`, validées par le propriétaire le 2026-12-11. Les originaux de `design/logos/` ne sont pas modifiés.

## Ce qui a été corrigé
- **Voile vert** : les PNG officiels portent un voile vert presque transparent (alpha 1 à 50) sur 5 à 18 px autour des formes, plus des poussières vertes sur tout le fond. Il est supprimé.
- **Opacité** : le corps des logos officiels n'est opaque qu'à environ 98 % (alpha ≈ 252). Il est remis à 100 %.
- **Bords** : l'anti-crénelage d'origine est conservé (remappage linéaire de l'alpha, pas de seuillage), les pixels de bord reprennent la couleur du cœur voisin. Contrairement à `../logos-sans-halo/` (alpha seuillé à 150), les bords restent lisses et le slogan ainsi que le trait aux couleurs du drapeau gardent leur épaisseur.
- **Icônes Pro et Business** : livrées sur fond noir avec une lueur. Le carré arrondi est découpé 2,5 px à l'intérieur de son contour mesuré et lissé ; le fond devient transparent. Aucun pixel intérieur n'est modifié.

Dessin, couleurs, proportions, reflets et typographie sont inchangés.

## Fichiers
| Fichier | Original |
|---|---|
| `logo-main.png` | Logo Mentouji – Terroir algérien |
| `logo-public.png` | Logo vert Mentouji Public |
| `logo-pro.png` | Logo Mentouji Pro aux couleurs éclatantes |
| `logo-business.png` | Logo Mentouji Business vert et bleu |
| `logo-dark.png` | Logo Mentouji vert forêt sur fond noir |
| `icon-public.png` | Logo M vert avec feuille et champs stylisés |
| `icon-pro.png` | Icône dorée au logo M feuillu |
| `icon-business.png` | Icône livre bleu au feuillage vert |

Les planches de marque ne sont pas traitées (références visuelles, non utilisées par les applications).

`comparaisons/` : original, dérivé `logos-sans-halo` et version propre sur fonds blanc, crème, charbon et vert ; zooms des bords ; voile rendu visible (contraste poussé).

## Icônes d'application
`icones-app/` : icônes iOS opaques (1024×1024, sans alpha) et calques Android adaptatifs pour Mentouji et Mentouji Pro. Voir `icones-app/README.md`.

## Reproduire
```
python3 design/proposals/logos-propres/clean_logos.py design/logos design/proposals/logos-propres
```
Dépendances : Pillow, NumPy, SciPy.

## Limites
- Pas de SVG : les dégradés et reliefs ne se vectorisent pas fidèlement à partir des PNG. Une version vectorielle demande le fichier source.
- Intégration aux applications : non faite ici. `scripts/sync-brand.mjs` et son manifeste pointent toujours vers `design/logos/`.

Ghemri M
