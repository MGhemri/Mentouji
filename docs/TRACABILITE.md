# Matrice de traçabilité — exigences → implémentation → tests

Tenue à jour à chaque incrément. Statuts : **Fait** (implémenté et testé), **Partiel** (une partie testée, reste indiqué), **Contrat** (types/règles pures sans persistance), **Absent**. Les chemins entre accents graves sont vérifiés par `scripts/check-traceability.mjs` (exécuté en CI) : un fichier cité qui n'existe pas fait échouer la CI. Un test non exécuté n'est jamais compté « Fait ».

Tests de référence : `supabase/tests/rbac.test.ts`, `supabase/tests/hardening.test.ts`, `supabase/tests/schema-invariants.test.ts`, `supabase/tests/robustness.test.ts`, `supabase/tests/rate-limit.test.ts`, `supabase/tests/business.test.ts` (PostgreSQL 16 vierge), `supabase/tests/stack.test.ts` + `supabase/tests/ssr-stack.test.ts` (pile Supabase réelle en CI), `e2e/tests/smoke.spec.ts` (navigateur + axe-core), `scripts/android-smoke.mjs` / `scripts/ios-smoke.sh` (natif en CI).

## Identité et comptes

| Exigence | Statut | Implémentation | Tests | Reste |
|---|---|---|---|---|
| IAM-01 | Partiel | `apps/web/app/[locale]/compte/page.tsx` (page protégée, identité vérifiée serveur), `supabase/migrations/20261210000002_iam_functions.sql` (profil + BUYER à l'inscription), `packages/auth-ssr/src/next.ts` (connexion, récupération, confirmation e-mail PKCE) | `supabase/tests/rbac.test.ts`, `supabase/tests/ssr-stack.test.ts`, `packages/auth-ssr/src/auth-ssr.test.ts`, `e2e/tests/auth-stack.spec.ts` (formulaire → cookie durci → page protégée → falsification → déconnexion → révocation, sur pile réelle en CI) | consentements versionnés, adresses, fermeture de compte, vérification téléphone, inscription par formulaire |
| IAM-02 | Partiel | `apps/backoffice/app/[locale]/dossiers/page.tsx` (revue des dossiers et documents, MFA exigée, droits en base), `apps/backoffice/app/[locale]/mfa/` (inscription et défi TOTP : accès aal2 des rôles internes), `supabase/migrations/20261210000003_rls_and_rpc.sql` (états dossier, motif, historique, affectation), `supabase/migrations/20261210000011_onboarding.sql` (candidature vendeur/Business, aucun privilège avant validation, rôle attribué à la validation), `supabase/migrations/20261210000013_dossier_documents.sql` (justificatifs : bucket privé, liste blanche de types, taille configurable, revue avec motif), `apps/web/app/[locale]/candidature/page.tsx`, `apps/web/app/[locale]/compte/` (dépôt, liste et retrait des justificatifs dans le bucket privé), `supabase/migrations/20261210000020_document_remove.sql` | `supabase/tests/storage-stack.test.ts` (stockage privé sur pile réelle, CI), `e2e/tests/auth-stack.spec.ts` (dépôt réel d'un justificatif, refus d'un type interdit, retrait), `e2e/tests/backoffice-stack.spec.ts` (renvoi vers /mfa, inscription TOTP, validation d'un dossier en aal2, défi à la reconnexion), `supabase/tests/rbac.test.ts`, `supabase/tests/business.test.ts`, `supabase/tests/onboarding.test.ts`, `supabase/tests/documents.test.ts`, `e2e/tests/auth-stack.spec.ts` | téléversement réel dans le stockage privé (pile avec Storage), UI mobile, UI de revue back-office |
| IAM-03 | Partiel | MFA aal2 internes, `revoke_membership`, rôles à portée, `packages/auth-ssr/src/session.ts` | `supabase/tests/rbac.test.ts` (T15), `supabase/tests/robustness.test.ts`, `supabase/tests/stack.test.ts` | invitation nominative, contexte actif explicite, multi-appartenances côté UI |
## Catalogue

| Exigence | Statut | Implémentation | Tests | Reste |
|---|---|---|---|---|
| CAT-01 | Partiel | table `territories`, catégories FR/AR administrées (`supabase/migrations/20261210000012_catalog_stock.sql`) | `supabase/tests/schema-invariants.test.ts`, `supabase/tests/catalog.test.ts` | référentiel wilaya/commune versionné, recherche FR/AR, filtres |
| CAT-02 | Partiel | `supabase/migrations/20261210000012_catalog_stock.sql` (produits, SKU, modération avec motif, visibilité B2C/B2B/les deux, brouillon invisible) | `supabase/tests/catalog.test.ts` (T02) | photos, ingrédients/allergènes, péremption par catégorie, signalement, UI |
| CAT-03 | Partiel | `supabase/migrations/20261210000012_catalog_stock.sql` (lots, journal immuable, réservation atomique à durée configurée, consommation FEFO) | `supabase/tests/catalog.test.ts` (T03 : 16 acheteurs, un article, une réservation) | prix figés à la commande (E3) |
| CAT-04, CAT-05 | Absent | — | — | P1/P2 |
## Acheteur

| Exigence | Statut | Implémentation | Tests | Reste |
|---|---|---|---|---|
| BUY-01 | Partiel | `apps/web/app/[locale]/catalogue/page.tsx` (liste, recherche FR/AR), fiche produit avec offres selon l'audience, `apps/buyer-mobile/screens/public.tsx` et `apps/buyer-mobile/screens/detail.tsx` (accueil Public, fiche produit avec modes de paiement réels de la boutique, lecture du catalogue seulement si l'URL publique est configurée), `apps/buyer-mobile/screens/account.tsx` (panier, commandes, profil ; connexion sur le vrai backend via `packages/ui-native/src/session.tsx`, stockage AsyncStorage non chiffré, à migrer vers Keychain/Keystore avant publication), `packages/domain/src/mobile-data.ts`, `packages/domain/src/auth-client.ts` | `e2e/tests/auth-stack.spec.ts`, `supabase/tests/catalog.test.ts`, `packages/domain/src/api.test.ts` (clients catalogue, connexion et commandes mobiles, fetch injecté), `e2e/tests/smoke.spec.ts` | panier, adresse, devis livraison, checkout de test, suivi, mobile (E2.5) |
| BUY-02 à BUY-04 | Partiel (base) | `supabase/migrations/20261210000014_cart_orders.sql` (adresses, panier mono-boutique D-V5, checkout SIMULÉ idempotent, suivi de commande), `supabase/migrations/20261210000019_order_cancel.sql` (annulation avec remise en stock tracée et remboursement simulé), `supabase/migrations/20261210000021_order_returns.sql` (retour après livraison : fenêtre configurable, décision vendeur, réception, remise en stock), `supabase/migrations/20261210000022_returns_defaults.sql` (nature du retour, B2C 7 jours / B2B défaut seulement, valeurs par défaut proposées, à valider par l'avocat), `apps/backoffice/app/[locale]/regles-retours/page.tsx` (édition des règles, sans test navigateur), `packages/domain/src/logistics.ts` | `supabase/tests/orders.test.ts`, `supabase/tests/order-cancel.test.ts`, `supabase/tests/order-returns.test.ts`, `supabase/tests/order-returns-defaults.test.ts`, `e2e/tests/returns-stack.spec.ts`, `e2e/tests/journey-stack.spec.ts` (parcours navigateur sur pile réelle, CI), `packages/domain/src/domain.test.ts` | `apps/web/app/[locale]/panier/page.tsx` et `apps/web/app/[locale]/commandes/page.tsx` (écrans web), écrans mobile, livraison (devis, transporteur), fidélité (E3 / P1) |
## Vendeur

| Exigence | Statut | Implémentation | Tests | Reste |
|---|---|---|---|---|
| SEL-01 à SEL-03 | Partiel | `apps/seller-mobile/screens/dashboard.tsx` (tableau de bord Pro : commandes à préparer, stocks bas et périssable, paiements à vérifier, refus à la livraison, facture du mois) et `apps/seller-mobile/screens/lists.tsx` (connexion et listes sur le vrai backend, jetons non chiffrés : limite documentée), `apps/web/app/[locale]/vendeur/produits/page.tsx` (création de produit via RPC `product_create`), `apps/web/app/[locale]/vendeur/produits/[id]/page.tsx` (SKU, stock, soumission à la modération), `apps/seller-mobile` | `supabase/tests/catalog.test.ts`, `supabase/tests/rbac.test.ts`, `e2e/tests/seller-stack.spec.ts` (parcours navigateur sur pile réelle, CI) | commandes vendeur, finances, mobile vendeur (E2.2, E3) |
| SEL-04 | Contrat | `packages/domain/src/b2b.ts` | `packages/domain/src/b2b.test.ts` | persistance E4 |
## Back-office

| Exigence | Statut | Implémentation | Tests | Reste |
|---|---|---|---|---|
| OPS-01 | Partiel | `supabase/migrations/20261210000006_config_engine.sql` (règles versionnées immuables, publication directe après aperçu `config_preview`, gouvernance admin/manager `0032`, conflits, résolution déterministe, retour arrière, feature flags), `packages/domain/src/config-engine.ts` | `supabase/tests/config.test.ts`, `supabase/tests/rbac.test.ts` | interfaces d'administration, catégories, commissions réelles (valeurs D03), transporteurs |
| OPS-02, OPS-03 | Partiel | `dossier_assignments`, périmètre commercial/manager | `supabase/tests/rbac.test.ts`, `supabase/tests/business.test.ts` | prospects, tickets, objectifs |
| OPS-04 | Partiel | `audit_events` append-only | `supabase/tests/robustness.test.ts`, `supabase/tests/hardening.test.ts` | exports audités, tableaux GMV |
| OPS-05 | Contrat | `packages/domain/src/b2b.ts` (étapes CRM) | `packages/domain/src/b2b.test.ts` | P1 |
## Professionnels

| Exigence | Statut | Implémentation | Tests | Reste |
|---|---|---|---|---|
| B2B-01 | Partiel | organisation BUSINESS, rôle BUSINESS_BUYER, dossier, expérience Business, `supabase/migrations/20261210000018_quotes.sql` (demande, offre versionnée immuable, acceptation atomique idempotente créant la commande au prix négocié, drapeau `business.quotes`) | `supabase/tests/business.test.ts`, `supabase/tests/quotes.test.ts` (dont devis multi-lignes), `e2e/tests/quotes-stack.spec.ts` (navigateur, pile réelle, CI), `packages/domain/src/b2b.test.ts` | `apps/web/app/[locale]/devis/page.tsx` et `apps/web/app/[locale]/vendeur/devis/page.tsx` (écrans web, jusqu'à 3 lignes par demande), écrans mobile des devis ; **fait depuis** : catalogue professionnel dédié (`/catalogue-pro`, E4), facturation avec taux B2B par client (migration 0053) |
| B2B-02, B2B-03 | Partiel (base) | `packages/domain/src/b2b.ts` (contrats), `supabase/migrations/20261210000017_b2b_rules.sql` (MOQ, conditionnement, prix dégressifs appliqués au panier et à la commande, visibilité réservée aux professionnels), `apps/web/app/[locale]/vendeur/produits/[id]/page.tsx` (saisie des règles) | `packages/domain/src/b2b.test.ts`, `supabase/tests/b2b-rules.test.ts` | **fait depuis** : devis versionné, appels d'offres (`supabase/tests/rfq.test.ts`, `/appels-offres`), taux B2B par client (`supabase/tests/b2b-client-terms.test.ts`) ; **reste (E7 / P2)** : réassort, comparatifs ; aucun test navigateur des écrans RFQ à ce jour |
## Logistique

| Exigence | Statut | Implémentation | Tests | Reste |
|---|---|---|---|---|
| LOG-01 | Contrat | `packages/domain/src/logistics.ts` | `packages/domain/src/domain.test.ts` | moteur d'éligibilité serveur |
| LOG-02 à LOG-05 | Partiel (fondations) | `supabase/migrations/20261210000009_logistics_foundations.sql` (organisation LOGISTICS, rôle LOGISTICS_OPERATOR, prestataires, hubs, permissions `logistics.*`), drapeaux multi-boutiques désactivés, `supabase/migrations/20261210000016_shipments.sql` (affectation administrée, expédition, suivi, couplage avec la commande), `apps/backoffice/app/[locale]/expeditions/page.tsx` (interface prestataire, sans test navigateur) | `supabase/tests/logistics.test.ts`, `supabase/tests/shipments.test.ts`, `supabase/tests/config.test.ts` | devis de livraison, plans de collecte, colis, consolidation, incidents, retours, couverture territoriale, adaptateurs (E5, P1/P2) |
## Non fonctionnel

| Exigence | Statut | Implémentation | Tests | Reste |
|---|---|---|---|---|
| NFR-01 | Partiel | `packages/i18n`, `packages/ui`, RTL | `e2e/tests/smoke.spec.ts` (16 pages axe), `scripts/android-smoke.mjs` | RTL iOS, parcours P0 complets |
| NFR-02 | Partiel | — | `supabase/tests/robustness.test.ts` (2000 lectures, p95), `supabase/tests/load.test.ts` (480 validations concurrentes, conservation du stock, p95) | capacité du matériel cible (VPS) à qualifier, charge HTTP bout en bout, jeu de données volumineux |
| NFR-03 | Fait (socle) | RLS, MFA, `packages/auth-ssr/src/rate-limit.ts`, CSP/HSTS | `supabase/tests/rate-limit.test.ts`, `supabase/tests/hardening.test.ts` | stockage privé, scan d'uploads |
| NFR-04 | Partiel | migrations + rollback `supabase/rollback` | CI base vierge, `supabase/tests/backup-restore.test.ts` (pg_dump/psql réels, empreintes, RLS) | restauration sur l'hébergement cible (VPS/Supabase), sauvegardes planifiées et chiffrées (T13) |
| NFR-05 | Partiel | `apps/web/app/api/v1/products/route.ts` et `apps/web/app/api/v1/me/route.ts` (premières routes /v1 : pagination à liste blanche, erreurs stables, identifiant de requête), `packages/domain/src/api.ts` + `docs/openapi/v1.yaml` (contrat /v1), `supabase/migrations/20261210000007_idempotency.sql` (clé liée à l'acteur et à l'empreinte, atomique), `supabase/migrations/20261210000010_outbox.sql` (outbox, bail, recul exponentiel, dead-letter), audit | `packages/domain/src/api.test.ts`, `supabase/tests/idempotency.test.ts`, `supabase/tests/outbox.test.ts`, `supabase/tests/robustness.test.ts` | webhooks, routes serveur appliquant le contrat |
| NFR-07 (données personnelles) | Partiel | `supabase/migrations/20261210000015_privacy.sql` (export, effacement par pseudonymisation, rétention des paniers configurable), `apps/web/app/api/v1/me/export/route.ts`, `apps/web/app/[locale]/compte/page.tsx` | `supabase/tests/privacy.test.ts` | durées légales de conservation (décision juridique), effacement des identifiants GoTrue côté serveur, rétention des autres données |
| NFR-06 | Partiel | Expo SDK 58 Android + iOS | `scripts/android-smoke.mjs`, `scripts/ios-smoke.sh` | appareils physiques |
## Scénarios obligatoires (ROADMAP)

T01, T10, T15 : couverts (`supabase/tests/rbac.test.ts`). T02 et T03 : couverts (`supabase/tests/catalog.test.ts`). T12 : partiel. T04–T09, T11, T13, T14, T16 : non implémentables avant leurs modules (catalogue, commande, ledger, devis).

| PAY-01 à PAY-03 | Partiel (base) | `supabase/migrations/20261210000023_publisher_payments.sql` (informations d'éditeur éditables par l'administration avec audit, modes de paiement par boutique), `apps/backoffice/app/[locale]/editeur/page.tsx` (sans test navigateur), `docs/PAIEMENTS-FACTURATION.md` | `supabase/tests/publisher-payments.test.ts` | écran vendeur, **(fait depuis : preuves BaridiMob, contrat vendeur, facture mensuelle, suspension ; le virement a été retiré le 12/12)** ; reste : validation comptable des mentions, passerelles réelles, passerelles réelles (autorisation requise) |

## Issue #13 : état des 11 points (synchronisation documentaire, point 10)

Légende : **Testé** = test automatisé exécuté et vert en CI ou en local (précisé) ; **Partiel** = implémenté mais une partie non exécutée ; **Absent** = non fait. La colonne « État » décrit la branche de la PR, la colonne « Dans main » dit ce qui est réellement fusionné (état au 13/12 : les PR #19 (`94705ca`), #20 (`dac685f`), #21 (`c4b23a5`), #25 (`18c2390`) et #24 (`f8cfcb0`) sont fusionnées ; #22 et les PR #26 à #30 ne le sont pas encore).

| Point | État (sur la PR) | Dans main | Preuve / limite |
| --- | --- | --- | --- |
| 01 session mobile chiffrée | Partiel | oui (PR #19, `94705ca`) | tests de la logique de migration et d'effacement (PR #19) ; **SecureStore natif non exécuté** sur appareil |
| 02 « Réessayer » | Testé (logique) | oui (PR #19, `94705ca`) | relance l'effet ; écran non exercé en connecté (smokes en mode démo) |
| 03 course du devis de livraison | Testé | oui (PR #19, `94705ca`) | tests de garde asynchrone (PR #19) et `supabase/tests/delivery-checkout.test.ts` |
| 04 photos | Partiel | oui (PR #21, `c4b23a5`) | `supabase/tests/label-verification.test.ts` (étendu en PR #21) ; activation préprod non faite |
| 05 géo | Testé | oui (PR #20, `dac685f`) | tests d'adresse géographique (PR #20), `supabase/tests/geo-referential.test.ts` ; sélecteurs web et mobile |
| 06 recette mobile métier | Absent (protocole) | non (PR #22) | voir `docs/RECETTE-MOBILE.md` ; non exécutée sur appareil |
| 07 débit glissant | Testé | oui (PR #21, `c4b23a5`) | `supabase/tests/rate-limit.test.ts` (étendu en PR #21) |
| 08 tâches planifiées | Partiel | oui (PR #21, `c4b23a5`) | tests des tâches et notifications (PR #21) ; `pg_cron` réel non exécuté |
| 09 notifications | Partiel | oui (PR #21, `c4b23a5`) | tests des tâches et notifications (PR #21) ; aucun canal réel |
| 10 documentation | Cette mise à jour | non (PR #22) | historique des décisions conservé |
| 11 organisation des PR | Fait | partiel (#19, #20, #21, #24 et #25 fusionnées) | PR #19 à #22, « Refs #13 » ; fusion décidée par le propriétaire |
