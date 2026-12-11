# État de reprise technique

Mis à jour à chaque jalon. Permet de reprendre sans refaire l'analyse. Détail par exigence : `TRACABILITE.md`.

## Dernier état vérifié
- Branche `claude/e1-fondations-techniques`, PR #5 (brouillon, jamais fusionnée). Dernier SHA vérifié (CI principale verte, mobiles en cours à l'écriture) : `992b514` (tests navigateur des commandes vendeur et de la règle de paiement ; le premier essai `ba0331b` a échoué sur la limitation de connexion par IP, car tous les parcours partagent une IP : plafond par IP relevé dans le banc CI seulement, défaut produit inchangé). Précédent : `ae56252` (commandes côté vendeur, refus à la livraison, annulation d'une commande en attente, valeurs de paiement proposées au back-office, migration 0027). Précédent : `5763724` (dépôt et revue des preuves de paiement, test navigateur BaridiMob sur pile réelle vert, migrations 0025 et 0026). Précédent : règles de paiement 1 à 4 côté base (migration 0025, CI verte sur le commit `fix(domain)` qui suit `2f66672`). Précédent : `4583551` (informations d'éditeur, modes de paiement par boutique, périssable exclu du retour sauf défaut, migrations 0023 et 0024). Précédent : `2bac508` (application vendeur mobile connectée ; e2e des règles de retour au back-office sur pile réelle vert). Précédent : `483b0b4` (règles de retour par défaut B2C 7 j / B2B défaut seulement, migration 0022, écran `/regles-retours`, valeurs à faire valider par l'avocat ; justificatifs e2e `6d7a5cb` CI vert). Précédent entièrement vérifié : `d0a017e` (retour après livraison, migration 0021 ; CI https://github.com/MGhemri/Mentouji/actions/runs/48739089649, Android 48739089650, iOS 48739089668 : 12/12) ; précédent : `1efa953` (mobile acheteur connecté ; CI https://github.com/MGhemri/Mentouji/actions/runs/48736247465, Android 48736247489, iOS 48736247430 : 12/12) ; précédent : `74f8a55` (ADR acceptés, logos nettoyés et icônes d'application branchés ; CI https://github.com/MGhemri/Mentouji/actions/runs/48731061644, Android 48731061540, iOS 48731061592 : 12/12) ; précédent : `db188cd` (dépôt de justificatifs dans le bucket privé depuis l'interface, retrait par le déposant ; CI https://github.com/MGhemri/Mentouji/actions/runs/48724277075, Android 48724276842, iOS 48724277127 : 12/12) ; précédent : `3211f8b` (CI https://github.com/MGhemri/Mentouji/actions/runs/48721839200, Android 48721839276, iOS 48721839211 : 12/12, limiteur testé jusqu'au blocage) ; précédent : `d30ba1c` (Logistics : affectation par l'administration, progression par l'opérateur, isolation entre prestataires, tout en aal2 sur pile réelle) — CI https://github.com/MGhemri/Mentouji/actions/runs/48717758333 (succès après un rejeu : le test de limitation de débit `auth-stack` a échoué une fois sur `erreur=invalide` au lieu de `erreur=debit`, passé au rejeu ; cause identifiée : limiteur à fenêtre fixe alignée sur l'horloge (une frontière de fenêtre pendant la série remet le compteur à zéro), test rendu tolérant à cette frontière ; limite connue du limiteur (rafale jusqu'à 2× à la frontière), à lisser en fenêtre glissante si besoin, dont devis à deux lignes de bout en bout, parcours acheteur ET vendeur sur pile réelle : création produit, SKU prix en dinars, stock, soumission, refus du stock négatif, invisibilité publique d'un produit soumis), Android https://github.com/MGhemri/Mentouji/actions/runs/48717758490 (succès), iOS https://github.com/MGhemri/Mentouji/actions/runs/48717758324 (succès) : 12/12.
- Chaque push annule les jobs mobiles en cours (concurrence) : grouper les pushes.

## Terminé (testé automatiquement, jamais en production)
Migrations 0001–0018 : IAM/RLS/MFA, configuration versionnée, idempotence, outbox, onboarding, catalogue/stock, justificatifs, adresses/panier mono-boutique/checkout SIMULÉ idempotent/suivi de commande (0014), données personnelles export/effacement/rétention (0015), expéditions Logistics (0016), règles B2B MOQ/conditionnement/paliers (0017), devis professionnel versionné + drapeaux multi-boutiques alignés (0018). Web : connexion, compte (export/effacement), candidature, catalogue, fiche + ajout au panier, panier/adresses/checkout, commandes, vendeur (produit, SKU, stock, soumission). Back-office : revue dossiers/documents, expéditions. API /v1 : products, me, me/export. Mobile acheteur : catalogue réel si URL publique configurée (non exercé par les smoke). Tests : stockage privé sur pile réelle, sauvegarde/restauration pg_dump+psql, charge d'écriture concurrente avec conservation du stock.

## En cours / prochaines tâches (ordre)
1. (fait) CI 12/12 sur `549869c`.
2. Tests e2e navigateur sur pile réelle : parcours vendeur (produit→SKU→stock), revue de dossier back-office, expéditions, devis (le parcours acheteur est fait).
3. Business : devis multi-lignes côté vendeur, appels d'offres (RFQ), réassort, comparatifs, facturation (E7).
4. Logistics : devis de livraison, couverture territoriale configurable, retours/incidents.
5. Mobile : connexion (auth-native) et panier ; app vendeur branchée.
6. Remboursement/annulation de commande (restock), états offline/forbidden sur les écrans web connectés, accessibilité axe sur les nouvelles pages, modération et CRM back-office.

## Dépendances et décisions prises
- Pile Supabase : local + CI uniquement (choix de Neo). Storage activé dans le job `supabase-stack`.
- Logistics = type d'organisation + rôle `LOGISTICS_OPERATOR`, expérience back-office (D-A1/D-A2, réversible).
- Paramètres commerciaux : jamais en dur, règles versionnées (`stock.reservation` TTL requis).

## Blocages
Aucun. Limites : pas d'appareil physique, pas d'e-mail de production, pas de paiement réel, iOS dépendant de la capacité des runners.

## Tests restant à effectuer / risques
Charge, sauvegarde/restauration, accès inter-organisations aux documents côté admin, RTL iOS, libellés arabes non relus, audit sécurité externe.

## Restrictions permanentes
Pas de fusion dans main, pas de production, pas d'encaissement réel, pas de service payant, pas de données personnelles réelles, ne pas toucher au site officiel, à la newsletter ni à l'infrastructure d'AGT/ChatGPT.

## Décisions du propriétaire du 2026-12-11
ADR 0001 à 0005 acceptés (fiches et `docs/adr/README.md` à jour). 0002 : rôles internes séparés, journal des modifications, un seul administrateur suffit pour en nommer un. 0004 : séparation dev/préprod/prod ; cible de production web = VPS Octenium (documentée seulement, aucune action sur l'infrastructure) ; lieu des données ouvert (juriste, loi 18-07). 0005 : limite par IP en plus de la limite par compte (déjà en place). 0003 : accepté ; logos : versions nettoyées de `design/proposals/logos-propres/` branchées dans les applications (manifeste `cleanSha256`, `scripts/sync-brand.mjs`), originaux conservés. Icônes d'application : iOS opaque et premier plan Android adaptatif (PR #7 du propriétaire) branchés dans `app.json` des deux apps mobiles via le manifeste (`appIcons`) et la synchronisation.

## Mobile acheteur connecté (CI verte sur 1efa953)
`apps/buyer-mobile/Account.tsx` : connexion mot de passe + commandes de l'acheteur via `packages/domain/src/auth-client.ts` (tests unitaires avec fetch injecté ; bundle Android exporté en local). Non exercé sur la pile réelle depuis un appareil ; stockage de session en AsyncStorage non chiffré (à remplacer par un coffre natif avant publication).

## Paiements, facturation et retours (décisions du 2026-12-11)
- Détail et état : `docs/PAIEMENTS-FACTURATION.md`. Éditeur = EURL Pandora Box (RC non délivré) : mentions de facture éditables par l'administration (`/editeur`), sans valeur en dur, auditées (fait, migration 0023).
- Modes de paiement au choix du vendeur par boutique (base faite) : livraison, CIB, Edahabia, BaridiMob avec preuve, virement. Paiement direct au vendeur. Aucun encaissement réel branché.
- À faire (E7) : écran vendeur et preuves de paiement, contrat vendeur, facture mensuelle au vendeur, suspension en cas d'impayé (montants à décider par le propriétaire).
- Retours : B2C 7 jours, B2B défaut seulement sous 7 jours (migration 0022), brouillons à activer par un second administrateur, **à faire valider par l'avocat avant l'ouverture** (`docs/CONFIGURATION.md`).
- Cinq règles de paiement validées (périssable) : choix par produit, acompte optionnel, blocage du paiement à la livraison après N refus, preuve validée au back-office avec annulation automatique à délai réglable, périssable exclu du retour de 7 jours sauf défaut. Détail dans `docs/PAIEMENTS-FACTURATION.md` ; à implémenter ensuite (priorité : indicateur périssable + exclusion des retours, puis surcharge par produit, compteur de refus, délai de preuve).
- Règles de paiement 1 à 4 : base faite et testée (`payment-rules.test.ts`). Écrans web faits : choix du mode au panier, page vendeur `/vendeur/paiement` (modes, acompte, périssable). Reste : dépôt de preuve par l'acheteur (bucket privé + politique de stockage), revue des preuves au back-office, planification de `payment_expire_overdue`, e2e navigateur de ces écrans, proposition des valeurs `orders.payment` depuis le back-office.
