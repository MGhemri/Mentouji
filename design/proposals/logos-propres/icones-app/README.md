# Icônes d'application opaques (iOS) et calques Android adaptatifs

iOS refuse les icônes d'application avec transparence. Ces fichiers sont dérivés des icônes propres (`../icon-public.png`, `../icon-pro.png`) pour les deux applications mobiles :

| Application | iOS (1024×1024, sans alpha) | Android adaptatif : premier plan / fond | `backgroundColor` |
|---|---|---|---|
| `apps/buyer-mobile` (Mentouji) | `ios-public.png` | `android-foreground-public.png` / `android-background-public.png` | `#045C02` |
| `apps/seller-mobile` (Mentouji Pro) | `ios-pro.png` | `android-foreground-pro.png` / `android-background-pro.png` | `#DA8B03` |

- **iOS** : carré plein, sans coins arrondis (iOS applique son propre masque), aucun canal alpha. Le motif (M, feuille, champs) occupe environ 66 % de la largeur, avec une marge sûre pour le masque iOS.
- **Fond** : c'est le dégradé de la tuile officielle, modélisé (polynôme de degré 2 ajusté sur les pixels de fond) puis prolongé à valeur de bord ; pas de nouvelle couleur.
- **Android adaptatif** : le motif tient dans la zone sûre de 66 % (masques cercle et carré arrondi vérifiés). Le premier plan est opaque et contient déjà le fond ; `android-background-*.png` et `couleurs-fond.json` servent de calque de fond ou de `backgroundColor`.
- Le dessin n'est pas modifié, seulement mis à l'échelle et posé sur son fond prolongé.

`apercu-icones-app.png` : rendu avec masque iOS (grand et petit) et masques Android, sur fonds clair et sombre.

Reproduire, depuis la racine du dépôt :
```
python3 design/proposals/logos-propres/icones-app/generer_icones_app.py design/proposals/logos-propres design/proposals/logos-propres/icones-app
python3 design/proposals/logos-propres/icones-app/apercu.py design/proposals/logos-propres/icones-app design/proposals/logos-propres/icones-app/apercu-icones-app.png
```

Branchement dans `app.json` (`icon`, `ios.icon`, `android.adaptiveIcon`) : à faire avec la synchronisation des marques.

Ghemri M
