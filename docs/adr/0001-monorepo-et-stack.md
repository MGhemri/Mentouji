# ADR 0001 — Monorepo pnpm, Next.js, Expo, TypeScript

**Statut : accepté le 2026-12-11** par le propriétaire (D07 tranchée; proposition initiale demandée par `docs/ARCHITECTURE.md`).

## Contexte
Deux applications mobiles (acheteur incluant l'espace Business, vendeur Pro), une marketplace web, un back-office, un domaine partagé (rôles, argent, états, interfaces de configuration/logistique). Les règles financières et permissions ne doivent jamais être dupliquées dans les clients (AGENTS.md #3).

## Décision
- **Monorepo pnpm workspaces**, Node ≥ 22, TypeScript strict (`noUncheckedIndexedAccess`).
  `apps/web`, `apps/backoffice` (Next.js 16, App Router, avec serveur Node : rendu serveur, actions serveur et route handlers), `apps/buyer-mobile`, `apps/seller-mobile` (Expo SDK 58 / React Native 0.89), `packages/{domain,i18n,design-tokens,brand,ui,ui-native}`, `supabase/` (migrations + tests DB).
- Les packages partagés sont consommés **en source TypeScript** (`transpilePackages` côté Next, Metro côté Expo) : pas d'étape de build intermédiaire.
- Le domaine ne contient que des **identifiants et des contrats** (rôles, clés de permission, `RuleRepository`, `LogisticsEligibilityService`); la matrice de droits est en base, la logique financière viendra côté serveur (E5).
- Tests : Vitest (unitaire) + PostgreSQL 16 réel pour l'intégration DB. Lint : ESLint 9 + typescript-eslint.

## Alternatives examinées
| Option | Raison du refus (à ce stade) |
|---|---|
| Turborepo / Nx | Gain de cache non nécessaire avec 10 packages; une dépendance et une licence en moins. Réversible. |
| Flutter pour le mobile | Aucune réutilisation du domaine TypeScript ni des tokens; orientation Expo déjà citée dans la documentation. |
| Expo Router dès E1 | Dépendances lourdes pour un squelette; choix de navigation reporté à E2 (squelette par état local). |
| Next.js pages router | Legacy. |
| TypeScript 7 (compilateur natif) | Écosystème d'outillage (typescript-eslint) non stabilisé : TS 5.9 retenu. |

## Conséquences
- Versions épinglées par `pnpm-lock.yaml`; Dependabot hebdomadaire proposé.
- Licences vérifiées (`pnpm licenses list --prod`) : essentiellement MIT/Apache/ISC/BSD. À noter : `@img/sharp-libvips` (LGPL-3.0, dépendance optionnelle de Next pour l'optimisation d'images, non utilisée : l'optimisation d'images n'est pas activée), `lightningcss` (MPL-2.0), `node-forge` (BSD-3 OU GPL-2.0, choix BSD), `caniuse-lite` (CC-BY-4.0). Aucune licence bloquante identifiée; **revue juridique des licences à refaire avant publication commerciale**.
- Polices Lora / Inter / Noto Sans Arabic : **auto-hébergées** (Fontsource pour le web, `@expo-google-fonts` pour le mobile), licence OFL-1.1 vérifiée sur les versions exactes, notices dans [THIRD-PARTY-NOTICES](../THIRD-PARTY-NOTICES.md) et copiées dans les builds.
- **Next.js avec serveur.** Le web et le back-office tournent déjà avec un serveur Next (sessions par cookies, actions serveur, route handlers `/api/v1`) et le client Supabase ; l'export statique n'est plus utilisé (il ne servait qu'aux squelettes d'E1).
