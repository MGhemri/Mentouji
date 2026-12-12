# Dérivés « sans halo » — PROPOSITION, non validée

Les PNG officiels de `design/logos/` restent **intacts** et sont les seuls utilisés par les applications. Ces fichiers sont des dérivés **proposés** pour résoudre le liseré vert (alpha diffus) visible autour des formes sur certains fonds.

- Méthode (`scripts/derive-logos-no-halo.py`, reproductible) : alpha binarisé (seuil 150/255) puis anti-aliasing d'1 px ; les pixels de bord reprennent la couleur du cœur voisin. Aucune forme, couleur interne ni typographie n'est redessinée.
- Fichiers : `logo-main`, `logo-public`, `logo-pro`, `logo-business`, `logo-dark`, `icon-public` (les icônes Pro et Business sont opaques, sans halo).
- `comparaison.png` : à gauche l'original, à droite le dérivé, sur fonds blanc, crème et charbon.
- Limites constatées : les logos « clairs » (texte vert foncé) restent peu lisibles sur fond charbon : utiliser `logo-dark` sur fond sombre ; la fidélité au vecteur d'origine n'est pas garantie (pas de SVG).
- **Décision requise du propriétaire** : valider visuellement, ou fournir des fichiers détourés/vectoriels. Tant que ce n'est pas fait, aucun dérivé n'est intégré aux apps ni aux stores.
