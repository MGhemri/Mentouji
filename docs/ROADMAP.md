# Roadmap et plan de recette
## P0 — cadrage et pilote
E0: valider statut juridique, catégories, contrat vendeur, paiement, logistique, modèle fiscal; entretiens proposés avec 10–20 producteurs et 5–10 acheteurs pro; tester expédition réelle et disposition à payer. Sortie: décisions écrites, aucun risque réglementaire bloquant.
E1: ADR stack, modèle données, RBAC, environnements, CI, prototypes FR/AR. Sortie: tests d'isolation et migration vierge.
E2: onboarding vendeur/acheteur/pro, catalogue, recherche, stock, modération, web et app acheteur. Sortie: publication contrôlée et checkout test.
E3: app vendeur, commandes, transport, COD, ledger, reversement, support, back-office rôles. Sortie: cycle complet avec retour et rapprochement.
E4: B2B simple (offre pro, devis, commande), CRM minimum, pilote fermé. Sortie: transactions réelles rapprochées après autorisations, retours terrain, aucune anomalie critique.
## P1 — consolidation
Panier multi-vendeur, passeport/QR, avis et fidélisation, tarifs dégressifs, appels d'offres, CRM avancé, intégration paiement électronique si autorisée, dashboards et automatisation logistique.
## P2 — expansion
Contrats récurrents, groupements, récoltes, coffrets personnalisés, expansion régionale, éventuellement frais/export après étude dédiée. Ne pas lancer simultanément tous les modules.
## Backlog de référence
| Epic | Dépendance | Exigences |
|---|---|---|
| E0 conformité/terrain | aucune | décisions D01–D08 |
| E1 fondations/RBAC | E0 pour choix engageants | IAM-01–03, NFR |
| E2 catalogue/stock | E1 | CAT-01–03 |
| E3 acheteur | E2 | BUY-01–02 |
| E4 vendeur | E2 | SEL-01–03 |
| E5 transactions/logistique/finance | E1–E4 | flux opérations |
| E6 back-office CRM/support | E1, E5 | OPS-01–04 |
| E7 B2B MVP | E1–E6 | B2B-01 |
| E8 recette/pilote | E0–E7 | toutes P0 |
## Scénarios obligatoires
T01 rôle non autorisé et accès inter-organisations refusés; T02 vendeur non validé ne publie pas; T03 2 acheteurs dernier stock: 1 réservation réussit; T04 double requête même commande: 1 débit/commande; T05 prix/taux figés après changement; T06 COD livré non rapproché: aucun reversement; T07 colis refusé: pas de commission acquise; T08 remboursement partiel: journal équilibré; T09 webhook dupliqué/désordonné sans régression d'état; T10 commercial hors territoire refusé; T11 devis expiré/refusé; T12 FR/AR RTL et réseau lent; T13 restauration backup; T14 rappel lot et support; T15 révocation employé immédiate; T16 remboursement post-reversement via correction traçable.
## Definition of Done
Issue et critères liés, code relu, tests positifs/négatifs verts, migrations et rollback documentés, API et docs à jour, UX FR/AR, sécurité et données vérifiées, logs sans PII, preuves de recette en staging. Pas de secret ni de donnée réelle dans fixtures.
## KPI
GMV livré réglé, commissions acquises et encaissées, marge contributive = revenus nets de remboursements moins coûts variables imputables, panier moyen, conversion, réachat à 30/90 jours, producteurs actifs (vente sur période), première vente, délai préparation, taux livraison/refus/retour, tickets et délai résolution, anomalies rapprochement, rétention B2B et concentration clients. Définir périodes, dénominateurs, exclusions et sources avant dashboard. Objectifs chiffrés après baseline pilote.

## Recette logistique complémentaire
T17 panier mono-boutique plusieurs références; T18 ajout autre boutique sans couverture refusé sans perdre panier; T19 consolidation B2C/B2B éligible avec sous-commandes et tarif complet; T20 devis expiré/capacité perdue au checkout; T21 colis manquant ou endommagé au hub, quarantaine et choix client; T22 coût et reversement sans doublon; T23 désactivation zone n'empêche pas suivi/retour; T24 tournée programmée capacité et créneau; T25 expéditions séparées uniquement avec consentement et prix clair; T26 lots et quantités traçables de bout en bout. P0 direct, P1 consolidation partenaire après preuve de faisabilité, P2 tournées et retrait. Pas de promesse de date ni de tarif sans devis.

## État E1 (fondations techniques)
Socle livré en PR liée à l'issue #4 : monorepo, schéma IAM/RBAC avec tests RLS, tokens/i18n FR-AR RTL, squelettes web/back-office/mobiles, CI. Voir [recette E1](E1-RECETTE.md) et [ADR](adr/README.md). Les ADR restent « proposés » tant que le propriétaire ne les a pas validés; D01 à D08 restent ouvertes.
