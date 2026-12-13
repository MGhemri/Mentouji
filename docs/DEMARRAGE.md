# Démarrage local (E1)

Prérequis : Node ≥ 22, pnpm 10 (`corepack enable`), PostgreSQL 16 (pour les tests DB). Aucun compte, aucun service distant, aucune donnée réelle.

```bash
pnpm install --frozen-lockfile
pnpm sync:brand            # copie octet pour octet les logos officiels vers les apps
pnpm lint && pnpm typecheck
pnpm -r --filter '!@mentouji/db-tests' test      # domaine, i18n, tokens, logos, UI
```

## Base de données (tests RBAC / RLS)
Les tests créent une base jetable par fichier. Il suffit d'un PostgreSQL 16 accessible avec un super-utilisateur :
```bash
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres   # défaut
pnpm test:db
```
Le shim `supabase/tests/shim.sql` imite uniquement `auth.users`, `auth.uid()`, `auth.jwt()` et les rôles `anon/authenticated/service_role`. **Ne pas l'appliquer sur Supabase.** Sur un projet Supabase, `supabase db push` applique `supabase/migrations`.

## Tests HTTP (PostgREST) et navigateur
Les tests DB incluent `http.test.ts` : il lance PostgREST dans Docker (image épinglée par empreinte, `--network host`) devant la base jetable. Docker est donc requis pour `pnpm test:db` (en CI, le runner l'a). Smoke tests navigateur : `pnpm build:web && pnpm exec playwright install chromium && pnpm test:e2e`.

## Premier administrateur
Après création du compte via Auth, en console SQL du propriétaire de la base : `select iam.bootstrap_first_admin('<uuid>');` (une seule fois, tant qu'aucun ADMIN actif n'existe; non exposée par l'API).

## Applications
```bash
pnpm --filter @mentouji/web dev           # http://localhost:3000  (marketplace)
pnpm --filter @mentouji/backoffice dev    # http://localhost:3001  (back-office)
pnpm --filter @mentouji/buyer-mobile start    # Expo (acheteur : Public + Business)
pnpm --filter @mentouji/seller-mobile start   # Expo (vendeur Pro)
pnpm build:web                             # builds de production web + back-office
pnpm check:mobile                          # typecheck + export Android (bundle Metro)
```
Pages de démonstration (données fictives) : `/fr`, `/ar`, `/{locale}/etats/{loading|empty|error|offline|forbidden|ready}`, `/{locale}/espace/{ROLE}`.

## Tokens et logos
- `design/tokens.json` est la source; `pnpm gen:tokens` régénère `packages/design-tokens`.
- Les logos officiels restent dans `design/logos` : ne pas les modifier (test SHA-256).

## Environnements
`dev` / `staging` / `prod` séparés; seul `.env.example` (sans valeur) est versionné. Voir [ADR 0004](adr/0004-environnements-et-portabilite.md).

## Dépannage
- `ECONNREFUSED` aux tests DB : PostgreSQL n'écoute pas sur `DATABASE_URL`.
- Tests DB `permission denied to create database/role` : utiliser un super-utilisateur local jetable.

## Authentification (SSR) et variables d'environnement
Copier `.env.example` vers `.env.local` (jamais commité). Sans `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY`, l'authentification est **désactivée** : la page `/{locale}/connexion` répond « non configurée » et aucune session n'est créée (échec fermé). `SUPABASE_SERVICE_ROLE_KEY` est réservée au serveur (limiteur de débit) et ne doit jamais être préfixée `NEXT_PUBLIC_` ni embarquée dans une application mobile. En production, le limiteur refuse de démarrer sans elle (pas de repli en mémoire).

Pile locale réelle (Docker requis) : `supabase start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,realtime,storage-api,postgres-meta`, puis `supabase status -o env` pour `API_URL`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `DB_URL` ; `MAIL_URL=http://127.0.0.1:54324` ; `pnpm --filter @mentouji/db-tests exec vitest run stack.test.ts ssr-stack.test.ts`.

## Retour arrière
Les migrations sont **en avant seulement** ; un retour arrière se fait par restauration de sauvegarde (procédure d'exercice à valider en E2) ou par un script de retour dédié (`supabase/rollback/`, fourni pour la migration 0005). Les migrations 0001 à 0004 posent le modèle de sécurité : ne pas les défaire sans restauration complète.
