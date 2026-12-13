# ADR 0003 — Tokens, i18n FR/AR RTL et logos officiels

**Statut : accepté le 2026-12-11** par le propriétaire. L'identité visuelle n'est pas modifiée. **Logos : le propriétaire a choisi le 2026-12-11 les versions nettoyées** de `design/proposals/logos-propres/` (sans voile vert, fond transparent), désormais embarquées par les applications ; les originaux sont conservés.

## Décision
- **Tokens** : `design/tokens.json` reste l'unique source; `scripts/gen-tokens.mjs` génère `tokens.generated.ts` et `tokens.css`; la CI échoue si les fichiers sont désynchronisés. Contrastes WCAG vérifiés par test (olive/terre cuite en blanc, charbon sur crème/sable, sémantiques sur crème; l'or est volontairement refusé en texte sur crème, conformément à la charte).
- **i18n** : catalogues typés FR/AR (`packages/i18n`), parité de clés testée, direction `rtl` pour l'arabe, Intl `fr-DZ`/`ar-DZ`, DZD affiché DA / دج à partir de centimes entiers (`bigint`). Pas de bibliothèque tierce à ce stade.
- **RTL** : web via `dir` + propriétés CSS logiques (test interdisant `margin-left` & co); mobile via le style `direction`, sans redémarrage.
- **États** : `loading / empty / error / offline / forbidden / ready` implémentés web et natif; texte + icône + couleur.
- **Logos** : les PNG de `design/logos` sont copiés **octet pour octet** vers les apps par `scripts/sync-brand.mjs`; un manifeste verrouille SHA-256 et dimensions (test). Aucun redessin, aucun SVG.
- **Navigation** : entrées issues de `design/screens.json` (test de cohérence), 5 maximum.

## Points à valider par le propriétaire
1. Les PNG transparents présentent un **halo/liseré vert** (alpha diffus) selon le fond. Les originaux restent intacts et seuls utilisés. Des **dérivés proposés** (non intégrés) sont dans [design/proposals/logos-sans-halo](../../design/proposals/logos-sans-halo/README.md) avec planche de comparaison sur fonds blanc, crème et sombre : validation visuelle du propriétaire requise, ou fourniture de fichiers détourés/vectoriels. Aucun SVG « fidèle » n'est fabriqué.
2. Attribution des fichiers aux usages d'après leurs noms (`design/logos/README.md`) : `icon-public` utilise « Logo M vert avec feuille et champs stylisés »; Pro/Business utilisent les icônes dorée/bleue (fond opaque).
3. Polices : Lora / Inter / Noto Sans Arabic intégrées localement (OFL-1.1, notices incluses, aucun appel à un CDN : test E2E). Rendu FR/AR vérifié dans Chromium; **rendu natif sur appareil non vérifié**.
4. Identifiants de paquet mobile `dz.mentouji.app` (acheteur) et `dz.mentouji.pro` (vendeur) : **validés par le propriétaire le 2026-12-10** (décision d'identifiants uniquement; l'ADR reste « proposé »). Cohérence vérifiée dans `app.json`, CI et docs. Disponibilité réelle sur les stores non vérifiable sans compte développeur : rien n'est enregistré ni publié.
5. Les routes `/{locale}/espace/{ROLE}` sont des **démonstrateurs non authentifiés** : bandeau permanent (test E2E) ; aucune autorisation côté client, le serveur reste la barrière.
6. L'icône d'onglet utilise le PNG officiel non redimensionné (1,5 Mo) faute de dérivé approuvé : à optimiser après validation d'un dérivé 32/180/512 px.
