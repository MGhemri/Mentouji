# ADR 0003 — Tokens, i18n FR/AR RTL et logos officiels

**Statut : proposé.** L'identité visuelle n'est pas modifiée.

## Décision
- **Tokens** : `design/tokens.json` reste l'unique source; `scripts/gen-tokens.mjs` génère `tokens.generated.ts` et `tokens.css`; la CI échoue si les fichiers sont désynchronisés. Contrastes WCAG vérifiés par test (olive/terre cuite en blanc, charbon sur crème/sable, sémantiques sur crème; l'or est volontairement refusé en texte sur crème, conformément à la charte).
- **i18n** : catalogues typés FR/AR (`packages/i18n`), parité de clés testée, direction `rtl` pour l'arabe, Intl `fr-DZ`/`ar-DZ`, DZD affiché DA / دج à partir de centimes entiers (`bigint`). Pas de bibliothèque tierce à ce stade.
- **RTL** : web via `dir` + propriétés CSS logiques (test interdisant `margin-left` & co); mobile via le style `direction`, sans redémarrage.
- **États** : `loading / empty / error / offline / forbidden / ready` implémentés web et natif; texte + icône + couleur.
- **Logos** : les PNG de `design/logos` sont copiés **octet pour octet** vers les apps par `scripts/sync-brand.mjs`; un manifeste verrouille SHA-256 et dimensions (test). Aucun redessin, aucun SVG.
- **Navigation** : entrées issues de `design/screens.json` (test de cohérence), 5 maximum.

## Points à valider par le propriétaire
1. Les PNG transparents présentent un **liseré vert fluo** (halo d'alpha) autour des lettres et du symbole; à décider avant stores/impression (version vectorielle ou détourage fourni par le propriétaire).
2. Attribution des fichiers aux usages d'après leurs noms (`design/logos/README.md`) : `icon-public` utilise « Logo M vert avec feuille et champs stylisés »; Pro/Business utilisent les icônes dorée/bleue (fond opaque).
3. Polices Lora / Inter / Noto Sans Arabic : licences à confirmer, hébergement local à décider; en attendant, piles de repli (`Georgia`, `system-ui`, `Segoe UI`).
4. Identifiants de paquet mobile `dz.mentouji.provisoire.*` : provisoires.
