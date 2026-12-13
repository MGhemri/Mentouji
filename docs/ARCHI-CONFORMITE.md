# Conformité des quatre orientations d'architecture au cahier des charges

Orientations validées sur le principe le 2026-12-10. Vérification détaillée (réf. `ARCHITECTURE.md`, `CONFIGURATION.md`, `CAHIER-DES-CHARGES.md`) :

| Orientation | Exigences visées | Conformité | Écarts / points d'attention |
|---|---|---|---|
| Monorepo Next.js / Expo / TypeScript | NFR-06 (Android prioritaire, iOS envisagé), `ARCHITECTURE.md` (monorepo, TypeScript, modules) | Conforme : `apps/web`, `apps/backoffice`, `apps/buyer-mobile`, `apps/seller-mobile`, `packages/*` ; Android + iOS compilés en CI | « monolithe modulaire API » : les modules sont aujourd'hui dans PostgreSQL (fonctions) et `packages/domain`, pas dans un service API séparé |
| Supabase Auth / PostgreSQL / RBAC / RLS | IAM-01–03, NFR-03, matrice RBAC, default deny, audit append-only, MFA employés | Conforme et testé (voir `TRACABILITE.md`) : RLS, droits évalués par requête, MFA aal2, révocation immédiate | **API** : `ARCHITECTURE.md` prévoit REST `/v1` + OpenAPI, idempotence liée à l'acteur ; avec Supabase l'API est PostgREST + RPC. Les contrats `/v1`, l'OpenAPI et les clés d'idempotence sont à produire (E2.0) au-dessus des RPC, sans changer les garanties. Outbox/retries/dead-letter : absents |
| Design System commun FR/AR avec RTL | NFR-01, UX, charte | Conforme : tokens uniques, i18n, RTL web + natif Android prouvé, axe-core 16 pages | RTL iOS non exécuté ; unités/monnaie localisées à compléter avec les prix (E2) |
| Vercel / Supabase avec portabilité | `CONFIGURATION.md`, NFR-04, ADR 0004 | Conforme sur le principe : migrations SQL pures, shim PostgreSQL nu, adaptateurs prévus | **Vercel Hobby = usage personnel non commercial** : l'autorisation du propriétaire couvre test/prévisualisation dans les offres gratuites et leurs conditions ; toute exposition commerciale impose une offre adaptée (décision/budget du propriétaire). Séparation stricte test/production : projets, clés et variables distincts, aucune donnée réelle en test |

Conclusion : aucune orientation n'est contredite ; deux écarts à combler (contrats d'API `/v1` + idempotence, outbox) sont inscrits en E2.0.
