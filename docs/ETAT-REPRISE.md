# État de reprise technique

Mis à jour à chaque jalon. Permet de reprendre sans refaire l'analyse. Détail par exigence : `TRACABILITE.md`.

## Dernier état vérifié
- Branche `claude/e1-fondations-techniques`, PR #5 (brouillon, jamais fusionnée). Dernier SHA vérifié (CI principale verte, mobiles en cours à l'écriture) : `dd161f2` (rémunération B2B migrations 0030/0031 ; un premier essai `0e6ca52` a échoué sur le test navigateur de facturation, lecture de la liste avant la fin de l'émission : le test attend désormais l'émission en base puis recharge la page, vert ensuite). Précédent : `2cc8bce` (écrans de facturation vendeurs et test navigateur sur pile réelle vert, valeurs décidées 8 %/15 j/7 j). Précédent : `5f08a15` (facturation mensuelle vendeur, suspension à l'impayé, migration 0028, valeurs à décider par le propriétaire). Précédent : `992b514` (tests navigateur des commandes vendeur et de la règle de paiement ; le premier essai `ba0331b` a échoué sur la limitation de connexion par IP, car tous les parcours partagent une IP : plafond par IP relevé dans le banc CI seulement, défaut produit inchangé). Précédent : `ae56252` (commandes côté vendeur, refus à la livraison, annulation d'une commande en attente, valeurs de paiement proposées au back-office, migration 0027). Précédent : `5763724` (dépôt et revue des preuves de paiement, test navigateur BaridiMob sur pile réelle vert, migrations 0025 et 0026). Précédent : règles de paiement 1 à 4 côté base (migration 0025, CI verte sur le commit `fix(domain)` qui suit `2f66672`). Précédent : `4583551` (informations d'éditeur, modes de paiement par boutique, périssable exclu du retour sauf défaut, migrations 0023 et 0024). Précédent : `2bac508` (application vendeur mobile connectée ; e2e des règles de retour au back-office sur pile réelle vert). Précédent : `483b0b4` (règles de retour par défaut B2C 7 j / B2B défaut seulement, migration 0022, écran `/regles-retours`, valeurs à faire valider par l'avocat ; justificatifs e2e `6d7a5cb` CI vert). Précédent entièrement vérifié : `d0a017e` (retour après livraison, migration 0021 ; CI https://github.com/MGhemri/Mentouji/actions/runs/48739089649, Android 48739089650, iOS 48739089668 : 12/12) ; précédent : `1efa953` (mobile acheteur connecté ; CI https://github.com/MGhemri/Mentouji/actions/runs/48736247465, Android 48736247489, iOS 48736247430 : 12/12) ; précédent : `74f8a55` (ADR acceptés, logos nettoyés et icônes d'application branchés ; CI https://github.com/MGhemri/Mentouji/actions/runs/48731061644, Android 48731061540, iOS 48731061592 : 12/12) ; précédent : `db188cd` (dépôt de justificatifs dans le bucket privé depuis l'interface, retrait par le déposant ; CI https://github.com/MGhemri/Mentouji/actions/runs/48724277075, Android 48724276842, iOS 48724277127 : 12/12) ; précédent : `3211f8b` (CI https://github.com/MGhemri/Mentouji/actions/runs/48721839200, Android 48721839276, iOS 48721839211 : 12/12, limiteur testé jusqu'au blocage) ; précédent : `d30ba1c` (Logistics : affectation par l'administration, progression par l'opérateur, isolation entre prestataires, tout en aal2 sur pile réelle) — CI https://github.com/MGhemri/Mentouji/actions/runs/48717758333 (succès après un rejeu : le test de limitation de débit `auth-stack` a échoué une fois sur `erreur=invalide` au lieu de `erreur=debit`, passé au rejeu ; cause identifiée : limiteur à fenêtre fixe alignée sur l'horloge (une frontière de fenêtre pendant la série remet le compteur à zéro), test rendu tolérant à cette frontière ; limite connue du limiteur (rafale jusqu'à 2× à la frontière), à lisser en fenêtre glissante si besoin, dont devis à deux lignes de bout en bout, parcours acheteur ET vendeur sur pile réelle : création produit, SKU prix en dinars, stock, soumission, refus du stock négatif, invisibilité publique d'un produit soumis), Android https://github.com/MGhemri/Mentouji/actions/runs/48717758490 (succès), iOS https://github.com/MGhemri/Mentouji/actions/runs/48717758324 (succès) : 12/12.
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
`apps/buyer-mobile/screens/account.tsx` : connexion mot de passe + commandes de l'acheteur via `packages/domain/src/auth-client.ts` (tests unitaires avec fetch injecté ; bundle Android exporté en local). Non exercé sur la pile réelle depuis un appareil ; stockage de session en AsyncStorage non chiffré (à remplacer par un coffre natif avant publication).

## Paiements, facturation et retours (décisions du 2026-12-11)
- Détail et état : `docs/PAIEMENTS-FACTURATION.md`. Éditeur = EURL Pandora Box (RC non délivré) : mentions de facture éditables par l'administration (`/editeur`), sans valeur en dur, auditées (fait, migration 0023).
- Modes de paiement au choix du vendeur par boutique (base faite) : livraison, carte CIB / Edahabia (simulée), BaridiMob avec preuve ; le virement a été retiré (décision du 12/12, historique conservé). Paiement direct au vendeur. Aucun encaissement réel branché.
- À faire (E7) : écran vendeur et preuves de paiement, contrat vendeur, facture mensuelle au vendeur, suspension en cas d'impayé (montants à décider par le propriétaire).
- Retours : B2C 7 jours, B2B défaut seulement sous 7 jours (migration 0022), brouillons à publier directement (administrateur ou manager, après aperçu), **à faire valider par l'avocat avant l'ouverture** (`docs/CONFIGURATION.md`).
- Cinq règles de paiement validées (périssable) : choix par produit, acompte optionnel, blocage du paiement à la livraison après N refus, preuve validée au back-office avec annulation automatique à délai réglable, périssable exclu du retour de 7 jours sauf défaut. Détail dans `docs/PAIEMENTS-FACTURATION.md` ; à implémenter ensuite (priorité : indicateur périssable + exclusion des retours, puis surcharge par produit, compteur de refus, délai de preuve).
- Règles de paiement 1 à 4 : base faite et testée (`payment-rules.test.ts`). Écrans web faits : choix du mode au panier, page vendeur `/vendeur/paiement` (modes, acompte, périssable). Faits depuis : dépôt de preuve par l'acheteur (bucket privé), revue des preuves au back-office `/preuves`, expiration planifiée (pg_cron si disponible), valeurs `orders.payment` via `/reglages`, refus à la livraison et annulation sur `/vendeur/commandes`. Reste : e2e navigateur de `/vendeur/paiement` et refus à la livraison sur mobile (saisie du motif).
- Facturation vendeur : base faite (`docs/PAIEMENTS-FACTURATION.md`). Reste : écrans (factures du vendeur, contrats et factures au back-office), PDF, validation comptable ; montants à décider par le propriétaire.
- Valeurs de facturation décidées (8 % livré, 15 jours, tolérance 7 jours + relance) : migration 0029 faite, voir `docs/PAIEMENTS-FACTURATION.md`.
- Rémunération B2B décidée (coût de service par achat après les 3 premiers achats gratuits (correction migration 0031), commission B2B réduite, mise en avant payante) : migration 0030 faite ; taux et prix À FIXER par le propriétaire (voir `docs/PAIEMENTS-FACTURATION.md`).

## Gouvernance et rôles d'équipe (11/12)
- Plus de double validation : publication directe après aperçu (`config_preview`), manager global avec tous les réglages sauf création de manager (migration 0032, `docs/CONFIGURATION.md`).
- Rôles COMPTABLE, JURISTE, SUPPORT, MODERATEUR (migrations 0033-0034, `docs/ROLES-EQUIPE.md`). Comptable et juriste nommés par l'administrateur seul ; manager nomme commercial, support, modérateur.
- À faire : écrans back-office de ces rôles, tickets et avis, contrats B2B pour le juriste, rédaction des CGU.
- Réglages commerciaux (12/12) : page `/reglages` du back-office (saisie, aperçu, publication directe via `config_publish` atomique, historique, retour arrière) pour `billing.seller`, `billing.business`, `billing.featured`, `orders.payment` ; migration 0036 ; test navigateur `settings-stack`. Taux du coût de service B2B, commission B2B réduite et prix de la mise en avant : champs vides = « à fixer » par Neo. Dernier SHA vérifié en CI : `1b5014f` (le premier passage a échoué sur l'installation apt de Chromium, relancé : vert).

## Écrans mobiles (v1 validée par Neo, SHA ad613c4)

Accueil Public, tableau de bord Pro et accueil Business sont validés pour une v1 (affinage UI/UX ensuite). Déclinaison en cours : frise de suivi de commande en 4 étapes (`OrderTimeline`, `packages/ui-native/src/kit.tsx`, sens inversé en RTL) sur les commandes acheteur et vendeur ; onglets Pro avec données de démonstration quand aucun serveur n'est configuré. Restent : frais de livraison (aucune table), photos produit (pas de champ), commande depuis le mobile, devis/RFQ/récurrent Business (marqués « bientôt »), relecture des textes arabes, stockage chiffré des jetons. Les captures émulateur sont dans les artefacts Actions (téléchargement bloqué depuis la session de développement).

App Pro mobile : les commandes peuvent maintenant être avancées (préparation, expédiée, livrée) via `order_set_status` (`orderAdvance`, `packages/domain/src/mobile-data.ts`) ; droit et transitions restent appliqués par la base. Le refus à la livraison (motif obligatoire, paiement à la livraison seulement) et l'annulation sont aussi disponibles ; non exercés sur la pile réelle depuis un appareil (mêmes RPC que le web).

Back-office : page `/comptabilite` (`apps/backoffice/app/[locale]/comptabilite/page.tsx`) en lecture seule pour le comptable et l'administrateur (MFA) : écritures du mois via `accounting_export` et journal via `accounting_journal`, droits vérifiés par la base. Pas encore de test navigateur ; restent les écrans juriste (CGU, litiges), support (commande sur motif) et modérateur. App acheteur mobile : annulation d'une commande en attente de preuve.

Écrans back-office des rôles : `/comptabilite` (comptable), `/moderation` (modérateur, file des produits soumis, motif obligatoire) et `/support` (support, commande sur motif, résultat jamais dans l'URL). Droits et journalisation sont appliqués par la base (tests `staff-roles.test.ts`) ; pas encore de test navigateur de ces pages. Écran juriste `/juridique` fait (migration `20261210000037_legal_content.sql` : texte conservé, empreinte vérifiée par la base, versions immuables ; test `legal-content.test.ts`). Textes à faire valider par un avocat. Reste : tickets et avis, tests navigateur de ces écrans, arbitrage des litiges et devis B2B pour le juriste.

Modes de paiement du producteur (décision du propriétaire, 12/12) : trois cases, « à la livraison », « carte CIB / Edahabia » (une seule case, cartes toujours simulées) et « BaridiMob » (preuve à envoyer) ; le virement est retiré. Choix par boutique (défaut, `/vendeur/paiement` et app Pro) et par produit (création et fiche produit web, app Pro), modifiables à tout moment ; « utiliser les modes de la boutique » supprime le choix propre du produit. Base : migration `20261210000038_payment_choices.sql` (`store_payment_choices_set`, `product_payment_choices_set`, virement jamais accepté) ; tests `payment-choices.test.ts`. La fiche produit mobile acheteur affiche les modes réels du produit (sinon de la boutique). Pas encore de test navigateur de ces formulaires.

Boutique virtuelle et fiche produit (cahier des charges validé par Neo, 12/12) : principe n°1, l'agriculteur d'abord, assistant en volets, brouillon enregistré à chaque étape, aide et exemples par champ, FR/AR RTL. Ordre : boutique d'abord (présentation, origine et savoir-faire, contact privé, paiement par défaut, livraison), puis fiches produit qui reprennent ces données, avec stock à la création. Phase 1 faite : migration `20261210000039_store_profile.sql` (profil public `store_profiles` lisible par tous pour les boutiques actives, téléphone privé `store_private`, `store_profile_save` par volet, labels non vérifiés tant que Mentouji n'a pas validé le justificatif), test `store-profile.test.ts`, assistant web `/vendeur/boutique` (5 volets). À faire ensuite : photos (stockage, 3 minimum dont étiquette), même assistant dans l'app Pro, fiche produit en volets reprenant la boutique (passeport terroir, composition, formats avec prix et stock, DLC/DDM par lot, disponibilité, B2B, livraison), attributs par famille configurables au back-office, vérification des labels et badge producteur vérifié, avis et questions-réponses.

Phase 3 faite (12/12) : `20261210000040_product_details.sql` (détails de fiche, `product_details_save`) et `20261210000041_product_photos.sql` (bucket public `produits`, `product_photo_register` avant envoi, minimum réglable `product_min_photos` = 3 dont une étiquette, `product_photos_ok`), tests `product-details` et `product-photos`, assistant web `/vendeur/produits/[id]/fiche` (photos, présentation, terroir, composition, formats avec stock initial, vente, colis, envoi). Le minimum de photos est contrôlé dans l'assistant, pas encore dans `product_set_status`. Reste : assistant boutique/fiche dans l'app Pro, attributs par famille au back-office, vérification des labels, avis et questions.

Phase 4 partielle (12/12) : `20261210000042_label_verification.sql` (`store_verify` : labels vérifiés sur justificatif et badge producteur vérifié, droit `catalog.moderate`, motif au retrait, journal ; contrôle des photos à l'envoi dans `product_set_status` activable par le réglage `product_photos_enforced`, à 0 par défaut) et `20261210000043_family_attributes.sql` (attributs par famille, valeurs typées par produit). Écrans : back-office `/producteurs` et `/familles`, étape « Famille » de la fiche web. Tests `label-verification` et `family-attributes`. Restent : badge visible sur la page publique du produit, avis et questions-réponses, assistant boutique/fiche dans l'app Pro, activer `product_photos_enforced` en préproduction.

Avis et questions (12/12) : `20261210000044_reviews_questions.sql` (avis réservés aux acheteurs d'une commande livrée, un par produit ; questions publiques limitées à 5 par jour et par compte ; lecture publique par colonnes sans identité ; masquage `feedback_hide` avec motif et journal), test `reviews-questions`. Écrans : page publique du produit (passeport du terroir, badge producteur vérifié, photos, avis, questions), `/vendeur/questions`, back-office `/avis`. Les photos dans les avis ne sont pas faites. Restent : assistant boutique/fiche dans l'app Pro, activer `product_photos_enforced`.

App Pro (12/12) : assistant « Ma boutique virtuelle » en 4 volets (présentation, origine, contact, livraison) dans l'onglet Profil (`apps/seller-mobile/screens/shop.tsx`, accès `fetchShopProfile` / `shopStepSave` dans `packages/domain/src/mobile-data.ts`, testés par simulation de réseau). Non couvert par les smokes émulateur (mode démonstration, sans connexion). Restent : fiche produit en volets et photos dans l'app Pro, relecture des textes arabes.

App Pro, fiche produit (12/12) : volets présentation, terroir, composition, vente, colis dans l'onglet Produits (`screens/sheet.tsx`, `fetchProductDetails` / `productStepSave`). Photos, formats, stock et envoi à la modération restent sur le site vendeur, signalés « bientôt » dans l'app (la prise de photo demande un module natif à valider sur émulateur). Non couvert par les smokes (mode démonstration).

App Pro, formats et stock (13/12) : étape finale de la fiche, ajout d'un format avec prix et stock de départ (lot, DLC/DDM) puis envoi à la modération (`productFormatAdd`, `productSubmit`, testés par réseau simulé). Reste hors app : photos (module natif `expo-image-picker` à ajouter et valider sur émulateur ; sans photos l'envoi est refusé dès que `product_photos_enforced` = 1).

App Pro, photos (13/12) : dépendance `expo-image-picker` ~58.0.10 (plugin dans `apps/seller-mobile/app.json`, caméra et galerie, micro refusé), étape Photos de la fiche avec prise de photo ou galerie (`productPhotoAdd`, `fetchProductPhotos`, testés par réseau simulé ; l'identifiant est attribué par le serveur). **La validation sur émulateur ou téléphone (permissions, caméra, envoi réel) reste à faire par Neo** : les smokes ne couvrent pas les écrans connectés. Les photos de la fiche web sont inchangées.

App acheteur, panier et commande (13/12) : panier modifiable (+, −, retirer), adresses (liste et ajout), modes de paiement communs aux produits du panier, commande avec clé d'idempotence (`checkout_with_payment`), refus de la base relayés. Domaine : `addressAdd`, `fetchAddresses`, `cartPaymentMethods`, `checkoutPlace`, testés par réseau simulé ; écrans connectés non couverts par les smokes. Preuve BaridiMob : toujours sur le site (bientôt dans l'app). Frais de livraison : pas de modèle, voir la suite.

Frais de livraison et référentiel géographique (13/12) : `20261210000045_delivery_fees.sql` (zones de wilayas, tranches de poids, `delivery_fee_quote`, AUCUN montant par défaut, saisie au back-office `/livraison` avec motif et journal) ; `20261210000046_geo_referential.sql` (58 wilayas officielles FR/AR, table `communes` vide, import `communes_import` à alimenter depuis la source officielle, jamais saisi à la main). Le formulaire d'adresse web propose la liste des wilayas. **Décision de Neo requise** : qui paie la livraison et à quel moment le montant s'ajoute à la commande ; tant que ce n'est pas tranché, le barème n'est pas appliqué aux commandes. Communes : fournir ou autoriser le téléchargement du fichier officiel.

Incidents et tickets (13/12) : `20261210000047_shipment_incidents.sql` (signalement par le prestataire ou l'acheteur, résolution par l'administration logistique, journal) et `20261210000048_support_tickets.sql` (tickets ouverts par tout compte, réponses du support, messages immuables, clôture). Écrans : back-office `/incidents` et `/tickets`, web `/aide`. Tests `shipment-incidents` et `support-tickets`. Les retours de commande existent déjà (`order_returns`). Restent : appels d'offres (RFQ), CRM, catalogue pro, factures PDF.

## Appels d'offres B2B et facture PDF (13/12)

- Migration 0049 : drapeau `business.rfq`, tables `rfqs` / `rfq_responses`, RPC `rfq_publish`, `rfq_respond`, `rfq_award`, `rfq_close`. Les appels ouverts sont visibles des boutiques (`quote.respond`) ; les offres ne le sont que de l'organisation acheteuse et de la boutique répondante. Test `rfq.test.ts`. Page web `/appels-offres`.
- Facture PDF : générateur sans dépendance (`packages/domain/src/invoice-pdf.ts`, testé) et route `/vendeur/factures/[id]/pdf` (accès par RLS). Aucun montant calculé : ceux de la facture émise sont repris tels quels.
- Reste : CRM, catalogue pro, tests navigateur des nouvelles pages.

## CRM commercial (13/12)

- Migration 0050 : permissions `crm.manage` (COMMERCIAL, MANAGER, ADMIN) et `crm.all` (MANAGER, ADMIN), tables `crm_prospects` / `crm_notes` (immuables), RPC `crm_prospect_add`, `crm_prospect_move`, `crm_note_add`, `crm_prospect_assign` (motif obligatoire, journalisé). Un commercial ne voit que ses prospects. Test `crm.test.ts`. Page back-office `/crm`.
- Aucune donnée de contact structurée : champ texte libre à usage interne.
- Reste : catalogue pro B2B, tests navigateur des nouvelles pages.

## Catalogue professionnel (13/12)

- Page web `/catalogue-pro` : offres B2B (audience b2b/both) visibles du compte, filtrées par la base (RLS), lien vers `/devis`. Tarifs dégressifs et quantités minimales : « bientôt » (paramètres commerciaux à définir par Neo).

## Livraison payée par l'acheteur (13/12, décisions de Neo)

- Migration 0051 : frais de livraison à la charge de l'acheteur (public ou Business), **par wilaya**, avec un tarif public et un tarif business. Si Mentouji travaille avec une société de livraison, c'est elle qui fixe les prix ; sinon chaque boutique fixe les siens (`delivery_config`, `delivery_prices`, RPC `delivery_prices_save`, `delivery_config_set`, `delivery_fee_mode_set`).
- Moment d'ajout (non précisé par Neo, choix par défaut du coordinateur) : calculé au checkout une fois l'adresse connue, affiché avant confirmation (`cart_delivery_quote`, web et appli acheteur), stocké dans `orders.delivery_fee_cents`, hors total des articles et hors commission. Réglable : `delivery_fee_mode` (0 par défaut, ne s'active que si au moins un prix existe).
- Wilaya sans prix pour l'audience de l'acheteur = non livrée, commande refusée. Aucun montant par défaut.
- Écrans : web `/vendeur/livraison` (prix de la boutique), back-office `/livraison` (source, activation, prix de la société de livraison). Saisie des prix par la société elle-même : RPC prête, écran « bientôt » (pas d'appli logistique).
- L'ancien barème par zones et poids (0045) n'est plus utilisé au checkout ; ses tables restent. `checkout_with_payment` applique désormais aussi les règles B2B de quantité minimale et de prix dégressifs (omises depuis la migration 0025).
- Tests : `delivery-checkout.test.ts`.

## Référentiel géographique 2026 (13/12, décision de Neo)

- Migration 0052 : ajout des wilayas 59 à 69 et chargement des 1 541 communes depuis `MGhemri/DZ_cities_69_wilayas` (MIT, attribution dans `docs/DONNEES-TIERCES.md`). Rapprochement avec les 58 wilayas déjà présentes : codes et libellés 01–58 conservés (adresses et prix de livraison s'y réfèrent).
- **À trancher par Neo** : trois libellés divergent entre les deux sources — 34 « Bordj Bou Arréridj » (nous) / « Bordj Bou Arreridj » (source) ; 38 arabe « تيسمسيلت » / « تسمسيلت » ; 58 « El Menia » / « El Meniaa ». Nous gardons les nôtres tant que Neo ne dit pas le contraire.
- Pas encore fait : sélecteur de commune dans les formulaires d'adresse (le champ ville reste libre).

## Taux B2B par client (13/12, décision de Neo)

- Les trois valeurs B2B (coût de service, commission B2B réduite, prix de mise en avant) restent réglables dans `/reglages` par l'administrateur et le manager. Migration 0053 : en plus, un taux **par client** (`b2b_client_terms`) remplace le taux général dans la facture mensuelle (coût de service pour une entreprise acheteuse, commission B2B pour un producteur).
- Commerciaux : seulement leurs dossiers affectés, jamais sous la marge minimale que le manager bloque (`b2b_floors`, permission `b2b.terms.floor`, MANAGER et ADMIN). Tant que le plancher n'est pas fixé, un commercial ne règle rien. Motif obligatoire, journal.
- Écran back-office `/tarifs-b2b`. Test `b2b-client-terms.test.ts` (dont facturation avec taux client).
- Aucun taux n'est fourni : les valeurs restent à saisir par Neo ou le manager.

## Comparatif des offres d'un appel d'offres (13/12)

`packages/domain/src/rfq-compare.ts` (`compareOffers`, testé dans `rfq-compare.test.ts`) : tri par prix puis délai, total à la quantité demandée sans perte de précision, repères « moins cher » et « plus rapide ». Aucune pondération inventée. Affiché sur `/appels-offres` pour l'acheteur propriétaire lorsqu'il y a au moins deux offres (les offres des boutiques concurrentes restent invisibles les unes des autres : règle de la base inchangée). Non fait : comparatif dans l'app mobile ; test navigateur connecté.

## Parcours navigateur connecté : appel d'offres avec comparatif

- `e2e/tests/rfq-compare-stack.spec.ts` (pile réelle, exécuté seulement en CI avec `E2E_STACK=1`) : un acheteur Business publie un appel d'offres, deux vendeurs répondent (prix et délais différents), l'acheteur voit le comparatif (moins cher / plus rapide, totaux), un vendeur ne voit pas l'offre du concurrent, l'acheteur retient une offre.
- Données fictives, drapeau `business.rfq` activé seulement par la préparation SQL du test. Non exécuté localement : le résultat n'est connu que par la CI.

## Réassort B2B (13/12)

Migration 0059 `order_reorder` : remet au panier les lignes d'une commande passée de l'acheteur, via `cart_set_item` (disponibilité, public visé, quantité minimale, conditionnement, règle mono-boutique appliqués aux conditions actuelles) ; une ligne refusée est signalée avec son motif, jamais ajustée en silence ; les prix ne sont pas repris (recalculés). Web : bouton « Recommander » sur `/commandes`. Test : `supabase/tests/order-reorder.test.ts`. Non fait : app mobile ; comparatif des offres.

Réassort mobile (13/12) : bouton « Recommander » sur chaque commande de l'app acheteur (`orderReorder`, test dans `packages/domain/src/mobile-data.test.ts`) ; le résultat indique les lignes remises au panier et le nombre de lignes non reprises. **Non exécuté** : écran connecté.

## Issue #13, PR 5 (mobile : avis et tickets)

Branche `claude/issue-13-pr5-mobile-reviews`. App acheteur : « Laisser un avis » sur une commande livrée (un avis par produit, note 1 à 5, texte 3 à 1 500 caractères) et « Mes demandes d'aide » dans le profil (ouverture, fil, réponse, clôture). Aucune migration : les fonctions `product_review_submit`, `ticket_open`, `ticket_reply`, `ticket_close` existent déjà et appliquent les droits. Tests : logique de validation et appels dans `packages/domain/src/mobile-data.test.ts`. **Non exécuté** : les écrans connectés (les smokes tournent en mode démo) ; la liaison vers le détail d'une commande depuis un ticket n'est pas faite.

## Issue #13, PR 1 : appli mobile (13/12)

- **01 Jetons chiffrés** : les sessions des deux apps sont dans le coffre natif (`expo-secure-store`, Keychain iOS / Keystore Android), découpées en morceaux (`packages/domain/src/session-vault.ts`, testé : écriture, relecture, migration puis effacement de l'ancienne copie AsyncStorage, échec du coffre sans perte de session, déconnexion, renouvellement, données altérées). Reste à vérifier sur appareil (voir protocole de recette).
- **02 Réessayer** : le bouton relance maintenant réellement la lecture des commandes (incrément du déclencheur de l'effet) ; les réponses périmées sont ignorées (`createLatest`).
- **03 Devis de livraison** : l'ancien montant est invalidé dès que l'adresse ou le panier change, seule la réponse de la dernière requête est retenue, et la confirmation reste bloquée tant que le frais applicable n'est pas connu (calcul en cours, erreur, wilaya non desservie), avec garde anti double appui et clé d'idempotence conservée jusqu'au succès (`checkoutGate`, testé). Côté serveur, `checkout_with_payment` recalcule frais, prix B2B (paliers) et quantités ; test ajouté dans `delivery-checkout.test.ts`.

## Issue #13, PR 3 (serveur : points 04, 07, 08, 09)

Branche `claude/issue-13-pr3-server`, migrations 0055 (limitation de débit glissante), 0056 (photos : objet stocké réel, rapport), 0057 (tâches planifiées, suivi des notifications). Détail et prérequis : `docs/OPERATIONS-PLANIFIEES.md`. Tests : `rate-limit`, `label-verification`, `jobs-notifications`, `seller-billing` (adapté : la suspension exige une relance envoyée). Non exécuté : `pg_cron` réel, canal d'envoi réel (aucun branché), activation de `product_photos_enforced` en préproduction.

## Issue #13, PR 2 : référentiel géographique (13/12)

- Libellés tranchés par Neo : 34 « Bordj Bou Arréridj », 38 arabe « تيسمسيلت », 58 « El Meniaa » (migration 0054 ; les adresses existantes suivent).
- Intégrité vérifiée par test (`address-geo.test.ts`) : 69 wilayas, 1 541 communes, aucune wilaya sans commune, aucun nom arabe vide, aucun doublon. Provenance : `docs/DONNEES-TIERCES.md` (dépôt `MGhemri/DZ_cities_69_wilayas`, MIT, adapté de `islam-re/Algeria-wilayas`, MIT). Les communes ne portent pas de code officiel à quatre chiffres.
- `address_save` : wilaya (code) et commune validées par le serveur, commune obligatoire dès que la wilaya en a, appartenance vérifiée. La saisie libre historique (`address_upsert`) reste pour les clients existants mais refuse une wilaya inconnue et normalise son libellé. Les adresses déjà saisies restent valables (`commune_id` nul).
- Sélecteurs dépendants wilaya → commune : web (`/panier`, liste chargée à la demande par `/api/geo/communes`, saisie libre de la ville si le chargement échoue) et appli acheteur (filtre + propositions). Test navigateur du parcours acheteur mis à jour.
- Reste : les champs « wilaya » et « commune » de la présentation de la boutique (origine du produit) sont encore en texte libre.

## Issue #13, PR 6 (origine de la boutique, empilée sur la PR 2)

Branche `claude/issue-13-pr6-origin-geo` (base : PR #20). Web `/vendeur/boutique`, volet Origine : wilaya puis commune du référentiel (`origin-fields.tsx`) ; le profil garde le nom français officiel en texte. Migration 0058 : un déclencheur refuse une wilaya ou une commune hors référentiel, seulement quand ces champs changent (un profil ancien n'est pas bloqué). Test : `supabase/tests/address-geo.test.ts`. App Pro mobile : même sélecteur (`apps/seller-mobile/screens/origin.tsx`, valeur enregistrée = nom français officiel). **Non exécuté** : écrans connectés ; parcours navigateur connecté du volet.

## Test interne Play Store : suppression de compte (14/12)

Migration 061 : `account_erase` neutralise aussi l'identité de connexion (adresse e-mail remplacée par une valeur `@erased.invalid`, métadonnées vidées, identités et sessions Supabase supprimées si les tables existent) ; mêmes refus qu'avant (rôle actif, organisation possédée). Parcours « Supprimer mon compte » avec confirmation dans les deux applications (composant `DeleteAccount`, `accountErase`) et page publique `/{fr,ar}/suppression-compte`. Test : `supabase/tests/privacy.test.ts` (adresse neutralisée, autre utilisateur intact, anonyme refusé) ; logique d'appel dans `packages/domain/src/mobile-data.test.ts`. **Non exécuté** : suppression sur appareil et sur le vrai service d'authentification (tables `auth.identities`/`auth.sessions`) ; **limite connue, acceptée par Neo pour la phase de test (14/12)** : un vendeur ou une entreprise propriétaire d'une organisation ne peut pas supprimer son compte tant que l'organisation n'est pas clôturée, et aucun parcours de clôture n'existe encore (la page web renvoie vers le contact).

