# Roadmap et plan de recette
## P0 — cadrage et pilote
E0: valider statut juridique, catégories, contrat vendeur, paiement, logistique, modèle fiscal; entretiens proposés avec 10–20 producteurs et 5–10 acheteurs pro; tester expédition réelle et disposition à payer. Sortie: décisions écrites, aucun risque réglementaire bloquant.
E1: ADR stack, modèle données, RBAC, environnements, CI, prototypes FR/AR. Sortie: tests d'isolation et migration vierge.
E2: onboarding vendeur/acheteur/pro, **fondations Business** (dossier professionnel, visibilité B2C/B2B/les deux, contrats purs), catalogue, recherche, stock, modération, web et app acheteur. Sortie: publication contrôlée et checkout test.
E3: app vendeur, commandes, transport, COD, ledger, reversement, support, back-office rôles. Sortie: cycle complet avec retour et rapprochement.
E4: **B2B-01** (catalogue professionnel autorisé, offre pro, devis simple, commande, justificatifs), CRM minimum, pilote fermé. Sortie: transactions réelles rapprochées après autorisations, retours terrain, aucune anomalie critique.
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
| E4 vendeur + B2B-01 | E2 | SEL-01–03, B2B-01 |
| E5 transactions/logistique/finance | E1–E4 | flux opérations |
| E6 back-office CRM/support | E1, E5 | OPS-01–04 |
| E7 B2B consolidé | E1–E6, E4 | B2B-02 (prix dégressifs, réapprovisionnement, appels d'offres, comparatifs) ; B2B-03 (P2) selon les priorités du cahier des charges |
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
Socle livré en PR liée à l'issue #4 : monorepo, schéma IAM/RBAC avec tests RLS, tokens/i18n FR-AR RTL, squelettes web/back-office/mobiles, CI. Voir [recette E1](E1-RECETTE.md) et [ADR](adr/README.md). Les ADR 0001 à 0005 sont « acceptés » depuis le 2026-12-11 (validation du propriétaire); D01 à D08 restent ouvertes.

## Arbitrage B2B (validé par le propriétaire le 2026-12-10)
E2 fondations Business ; E4 B2B-01 ; E7 B2B-02 ; B2B-03 conformément aux priorités du cahier des charges (P2). L'ancienne contradiction (« B2B MVP » en E7 pour B2B-01) est levée ; aucune exigence supprimée. Le tableau d'epics ci-dessus et le texte P0 sont désormais alignés.
## Risques résiduels d'E1 intégrés à la feuille de route
| Risque (docs/E1-RECETTE.md) | Criticité | Traité dans |
|---|---|---|
| Aucun test sur appareil physique | Haute avant pilote | E2.6 puis E8 (protocole `RECETTE-MOBILE.md`) |
| iOS : bascule de langue, persistance, RTL, navigation non exécutées | Moyenne | E2.0 (extension du smoke iOS dès que l'UI le permet) |
| Parcours de connexion mobile non testé ; formulaire web → cookie → page protégée **testé de bout en bout sur la pile réelle depuis le 2026-12-10** (`e2e/tests/auth-stack.spec.ts`) | Moyenne (mobile) | mobile : E2.5 ; web : fait |
| Modèles d'e-mail de production non appliqués par la CLI locale | Moyenne | E2.0 / avant tout environnement distant |
| Audit externe de sécurité non réalisé | Haute avant données réelles | E8 |
| Capacité (charge représentative) non mesurée | Moyenne | E2.6 |
| Cause exacte du flake Gradle non prouvée (5 tentatives) | Basse | suivi CI ; à rouvrir si la fréquence augmente |
| ADR 0001–0005 | Faible | acceptés le 2026-12-11 ; reste ouvert : choix des logos (fichiers officiels propres ou versions corrigées) et lieu d'hébergement des données (juriste, loi 18-07) |

## Paiements et facturation (décisions du 2026-12-11)
Voir `docs/PAIEMENTS-FACTURATION.md` : informations d'éditeur éditables par l'administration (fait, sans valeur en dur), modes de paiement au choix du vendeur (base faite ; écran, preuves, statut de paiement à faire), paiement direct au vendeur, contrat vendeur, facture mensuelle et suspension en cas d'impayé (E7, à concevoir ; montants à décider par le propriétaire). Aucun encaissement réel sans autorisation.
