# Recette E1 — fondations techniques

Preuves obtenues sur **clone propre** de la branche `claude/e1-fondations-techniques` (Node 22.23, pnpm 10.28, PostgreSQL 16.15). La CI GitHub rejoue les mêmes commandes (`.github/workflows/ci.yml`).

| Critère de la mission | Preuve | Résultat |
|---|---|---|
| Démarrage local documenté | [DEMARRAGE.md](DEMARRAGE.md) | rédigé et rejoué |
| Installation reproductible | `pnpm install --frozen-lockfile` | OK |
| Lint, typecheck | `pnpm lint`, `pnpm typecheck` (11 projets) | OK, 0 erreur |
| Tests unitaires | domaine 9, i18n 5, tokens 7, logos 3, UI 8 | 32/32 |
| Migrations base vierge + mise à niveau | tests `schema-invariants` (base jetable par fichier; migration 1 puis 2-3 avec données) | OK |
| Six rôles testés, accès croisés refusés | `rbac.test.ts` : BUYER, BUSINESS_BUYER, SELLER A/B, COMMERCIAL T1/T2, MANAGER T1/T2, ADMIN, anonyme | 34/34 |
| Retrait de droits effectif (T15) | rôle révoqué, appartenance révoquée, compte désactivé : accès coupé à l'appel suivant | OK |
| T01 / T02 / T10 | isolation inter-organisations, vendeur non validé ne publie pas, commercial hors territoire refusé | OK |
| MFA interne | sans `aal2` un ADMIN n'a aucun droit | OK |
| Audit append-only | UPDATE/DELETE/TRUNCATE refusés même superutilisateur | OK |
| Total tests DB | 46 tests (34 RBAC/RLS + 12 invariants/migrations/MFA) | 46/46 |
| Builds web | `apps/web`, `apps/backoffice` (Next 16, 22 pages statiques chacun) | OK |
| Vérification mobile | typecheck + `expo export --platform android` (bundle Metro) sur les deux apps | OK |
| FR/AR RTL | catalogues à clés identiques, `dir="rtl"`, propriétés CSS logiques, capture d'écran vérifiée sur `/ar` (pas de débordement à 375 px) | OK sur web; mobile non testé sur appareil |
| Logos conformes | SHA-256 + dimensions des PNG officiels; copies octet pour octet | OK |
| Aucun secret | `pnpm check:secrets` (125 fichiers suivis) + `.env.example` vide | OK |

## Limites honnêtes
- Les tests DB utilisent un **shim** du schéma `auth` : ils prouvent la logique SQL/RLS, pas GoTrue/PostgREST ni les cookies/JWT réels. Recette sur vraie pile Supabase à faire (Docker/CLI non disponibles dans l'environnement de cette PR).
- Aucune exécution sur appareil/émulateur mobile; seul le bundle Metro est vérifié. Le RTL natif (`direction`) n'a pas été observé visuellement.
- Pas de tests E2E navigateur automatisés (la roadmap les prévoit à partir de E2); une vérification visuelle manuelle a été faite sur le web.
- Pas de mesure de charge (NFR-02) ni d'audit d'accessibilité outillé (WCAG 2.2 AA est vérifié seulement sur les contrastes de tokens et la structure ARIA des états).
- Polices et paquets mobiles : provisoires (voir ADR 0003). Halo vert des PNG de logo : à arbitrer.
- Le workflow CI n'a pas encore tourné au moment de la rédaction : ses résultats sont dans la PR.
- Hors périmètre volontaire : finance, transport, paiement, flux Auth réels, permissions financières, CRM, écrans métier.

## Suite proposée (E2)
Catalogue/stock/modération avec réservation atomique (T03), onboarding vendeur et pro avec flux Auth réels et enrôlement MFA, choix de navigation mobile, recette sur Supabase staging après validation de D06/D07.
