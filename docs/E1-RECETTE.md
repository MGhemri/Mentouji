# Recette E1 — fondations techniques

Preuves obtenues sur **clone propre** de la branche `claude/e1-fondations-techniques` (Node 22, pnpm 10.28, PostgreSQL 16, Docker 29, Chromium). La CI (`.github/workflows/ci.yml`) rejoue les mêmes commandes ; le SHA final et ses résultats sont indiqués dans la PR.

## Commandes et résultats
| Commande | Résultat |
|---|---|
| `pnpm install --frozen-lockfile` | OK |
| `pnpm check:secrets` · `node scripts/gen-tokens.mjs --check` | OK (145 fichiers suivis) |
| `pnpm lint` · `pnpm typecheck` (12 projets) | OK |
| `pnpm -r --filter '!@mentouji/db-tests' --filter '!@mentouji/e2e' test` | 32/32 (domaine 9, i18n 5, tokens 7, logos 3, UI 8) |
| `pnpm test:db` | **74/74** : RBAC/RLS 34, durcissement 12, **HTTP réels PostgREST 14**, invariants/migrations/MFA 14 |
| `pnpm build:web` | OK (web et back-office : 22 pages statiques chacun) |
| `pnpm test:e2e` (Playwright/Chromium) | **16/16** (FR/AR, RTL, six états, navigation, logo chargé, 375 px sans débordement, aucun appel externe) |
| `pnpm check:mobile` | typecheck + export Android Expo OK pour les 2 apps |

## Couverture de sécurité (supervision)
- **Pile HTTP réelle partielle** : PostgREST 16.7 (image Docker épinglée par empreinte) + PostgreSQL 16, JWT HS256 signés. Testés : anon/authenticated, RPC par HTTP, jeton falsifié/expiré/`alg:none` (401), rôle SQL privilégié réclamé refusé, AAL1 vs AAL2, révocation de rôle/appartenance/compte **avec le même jeton**.
- **Revue SQL traitée** : visibilité et droits selon le statut d'organisation (suspension/réactivation testées), transitions explicites et atomiques (concurrence testée sur deux connexions), motifs obligatoires sur les retraits, commerciaux limités aux dossiers affectés (défaut restrictif), bootstrap du premier admin hors API, pas d'escalade indirecte (8 vecteurs testés pour 4 rôles), compte désactivé coupé (bug trouvé par le test HTTP et corrigé). Audit décrit honnêtement : en ajout seul pour les rôles applicatifs, **pas inviolable** face au propriétaire de la base.

## Ce qui n'est PAS prouvé (limites restantes)
1. **GoTrue / Supabase CLI non exécutés** : les images Supabase sont hébergées sur `public.ecr.aws` (CDN `d2glxqk2uabbnd.cloudfront.net`), refusé par le réseau de l'environnement. Émission des jetons, inscription, enrôlement MFA et cookies de session ne sont donc **pas** testés ; ils sont simulés par signature de claims. À rejouer sur `supabase start` dès que l'hôte est autorisé (ou en CI GitHub, où le registre est joignable) : c'est le point bloquant avant fusion demandé par la supervision.
2. **Mobile non exécuté** : pas d'émulateur Android ni d'appareil disponibles ici (export Metro seulement). Smoke tests Android à faire sur émulateur/appareil ; iOS non testé (pas de macOS). Le RTL natif (`direction`) et le rendu des polices natives ne sont pas observés visuellement.
3. Les routes `/espace/{ROLE}` sont des démonstrateurs non authentifiés (bandeau permanent testé). Le web est en export statique provisoire.
4. Pas de mesure de charge (NFR-02), pas d'audit d'accessibilité outillé complet (contrastes des tokens et structure ARIA vérifiés seulement).
5. Logos : les originaux sont intacts; les dérivés « sans halo » sont des **propositions** (`design/proposals/logos-sans-halo`), à valider visuellement. Identifiants mobiles `dz.mentouji.app` / `dz.mentouji.pro` : candidats, rien enregistré. Fichiers `design/logos/1` et `logos` : conservés, nettoyage à traiter séparément après audit.
6. Hors périmètre volontaire : finance, transport, paiement, CRM, écrans métier.

## Suite proposée
Recette sur Supabase CLI/GoTrue (MFA réelle), smoke tests Android, puis E2 (catalogue, stock, onboarding avec Auth réel).
