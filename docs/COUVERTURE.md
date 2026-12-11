# Audit de couverture de l'écosystème (2026-12-10)

Méthode identique à `BUSINESS.md` : pour chaque composante, exigence du cahier des charges → ce qui existe → écart → action. Statuts réels, détail par exigence dans `TRACABILITE.md`. Écosystème (arbitrage du propriétaire) : Mentouji (B2C), Mentouji Pro, Mentouji Business, Mentouji Logistics, Administration centrale ; **deux applications mobiles, trois univers commerciaux**.

## Synthèse
| Composante | Cadre dans le cahier | Existant (E1) | Écart principal |
|---|---|---|---|
| Mentouji (B2C) | BUY-01–04, CAT-*, PUB-01–12 | rôle BUYER, navigation, squelette web/mobile, accent vert | tout le parcours (catalogue, panier, checkout) = E2/E3 |
| Mentouji Pro | SEL-01–04, PRO-01–12 | rôle SELLER lié à une organisation SELLER, boutiques, dossier, accent or, app vendeur (squelette) | catalogue/stock/commandes/finances absents ; `dz.mentouji.pro` ; vendeur multi-appartenances et membres de boutique (P2) |
| Mentouji Business | B2B-01–03, BIZ-01–10 | voir `BUSINESS.md` | tables devis/offres/RFQ, permissions `quote.*`/`rfq.*` (E2 fondations, E4, E7) |
| Mentouji Logistics | LOG-01–05, `LOGISTIQUE.md`, ADM-05/12/13 | contrat d'éligibilité (`packages/domain/src/logistics.ts`), règle D-V5 mono-boutique par défaut, tests de forme | **aucun acteur** (pas de rôle ni d'organisation de type logistique/hub/transporteur), **aucun écran dédié hors back-office**, aucune table (hub, couverture, devis, plan, colis, incident), aucune permission `logistics.*`, aucun mode d'expérience propre |
| Administration centrale | OPS-01–04, ADM-01–13, `CONFIGURATION.md` | rôles ADMIN/MANAGER/COMMERCIAL, MFA aal2, audit append-only, affectations, `config.read/manage` (identifiants), contrat `packages/domain/src/config-engine.ts` | tables de règles versionnées (commission, livraison, encaissement, territoires, conformité, catalogue), aperçu avant publication directe (sans double validation), permissions finance séparées, feature flags serveur |

## Mentouji Pro
Couvert : un vendeur est une organisation `SELLER`, ses rôles sont bornés à elle (trigger de cohérence), il ne voit que ses boutiques, une boutique non validée ne se publie pas (périmètre RLS), onboarding par dossier avec motif et audit. Écarts : produits, variantes, lots, stock, commandes, relevés (SEL-01–03) ; offres B2B côté vendeur (SEL-04, contrat pur ajouté) ; membres de boutique (P2). Action : E2.1/E2.2/E2.3.

## Mentouji Logistics — écart structurant à trancher
Le cahier fait de la logistique un **moteur commun B2C/B2B administré** (D-V5, LOG-01–05) exploité avec des partenaires (hub, transporteur) via adaptateurs ; il n'attribue pas de rôle à leurs équipes. Pour une « intégration complète » il faut au minimum : (1) un **type d'acteur** (organisation LOGISTICS, partenaire) avec son rôle à portée d'organisation, sur le modèle BUSINESS_BUYER/SELLER ; (2) une expérience « Logistics » (réception hub, collecte, preuves de remise) ; (3) le domaine de données listé dans `ARCHITECTURE.md` (LogisticsProvider, Hub, CoverageRuleVersion, LogisticsQuote, FulfillmentPlan, Pickup, InboundParcel, ReceiptLine, ConsolidationBatch, OutboundShipment, DeliverySlot, LogisticsIncident, CostAllocation) ; (4) des événements partenaires authentifiés qui ne contournent jamais les transitions. **Recommandation** : modéliser (1) et (3) en E2 comme fondations sans activation (feature flag, défaut mono-boutique), exécution en E3/E5 ; (2) comme expérience du back-office restreinte à une portée d'organisation plutôt qu'une troisième app mobile (le cahier fixe deux apps). Le matrice RBAC de `ARCHITECTURE.md` sera étendue d'une colonne (décision D-A ci-dessous).

## Administration centrale
Couvert : séparation des privilèges, MFA interne, audit, rate limiting, affectations, aucune auto-escalade (tests). Écarts : moteur de configuration persistant (versionnement, priorités, conflits, simulation, rollback par nouvelle version, snapshot à la commande), permissions de finance séparées (préparation/approbation), feature flags serveur avec défaut sûr, secrets de prestataires hors base publique. Action : E2.0 (tables `config_rule_versions`, flags, permissions finance) car **aucun paramètre commercial ne doit être codé en dur** et que toutes les règles E2+ en dépendent.

## Avancement (2026-12-10)
Fondations Logistics en base (migrations 0008–0009) : organisation LOGISTICS, rôle LOGISTICS_OPERATOR (portée organisation, expérience back-office restreinte), permissions `logistics.read/operate/configure`, prestataires et hubs administrés avec motif et audit, isolation testée (`supabase/tests/logistics.test.ts`). Appliqué selon la recommandation D-A1/D-A2, **réversible tant que rien n'est en production** (voir `supabase/rollback`). Le libellé arabe « مشغّل لوجستي » est de ma main, à valider. Outbox (0010) prête pour notifications et événements partenaires.

## Décisions d'architecture à valider (D-A)
- D-A1 : créer le type d'organisation et le rôle Logistics (recommandé, fondations E2, désactivés par flag).
- D-A2 : traiter Logistics comme expérience du back-office à portée d'organisation (recommandé) plutôt qu'une app mobile supplémentaire.
