# Cahier des charges fonctionnel et non fonctionnel
Version 0.1. P0 = pilote indispensable; P1 = extension proche; P2 = cible. Chaque exigence doit être liée à une issue et à une preuve de recette.
## Identité et comptes
- IAM-01 P0: inscription acheteur, connexion, récupération, vérification coordonnées, consentements versionnés, adresses, fermeture de compte.
- IAM-02 P0: demande vendeur et professionnel, documents privés, statut brouillon/soumis/en examen/validé/refusé/suspendu; motif et historique. Aucun rôle interne via inscription publique.
- IAM-03 P0: invitation nominative des employés, MFA interne, révocation immédiate; autorisation serveur et périmètre organisationnel. Un utilisateur peut avoir plusieurs appartenances validées sans cumul implicite des privilèges; contexte actif explicite.
## Catalogue et découverte
- CAT-01 P0: catégories, région/wilaya/commune via référentiel versionné, boutique, recherche FR/AR (accents, variantes arabes, synonymes locaux), filtres prix/disponibilité/origine.
- CAT-02 P0: produits, variantes, SKU, unité, quantité, photos, origine, ingrédients/allergènes si applicables, poids net, stockage, péremption selon catégorie. Brouillon/soumis/actif/refusé/archivé, modération et signalement.
- CAT-03 P0: lot et stock par SKU, réservation atomique avec expiration, aucune quantité négative. Prix et description commerciale figés à la commande.
- CAT-04 P1: passeport produit, preuves et niveau de vérification, QR public non sensible; retrait de lot et identification des commandes affectées.
- CAT-05 P2: récoltes annoncées, précommandes avec capacité, date et conditions explicites; remboursement en cas d'échec.
## Acheteur web et application mobile
- BUY-01 P0: accueil, recherche, détails, boutique, panier mono-vendeur, adresse, devis livraison, récapitulatif complet, validation, historique, suivi.
- BUY-02 P0: annulation selon état, demande de retour/litige, assistance, notifications transactionnelles et préférences.
- BUY-03 P1: favoris, suivi producteurs, avis uniquement sur achat livré, modération, promotions non trompeuses.
- BUY-04 P1: panier multi-boutiques uniquement si solution logistique éligible, sous-commandes indépendantes et frais explicites, aucun statut global trompeur.
## Application vendeur + portail web
- SEL-01 P0: onboarding assisté ou autonome, boutique, ajout/modification produits, photos compressées, stock, prix et disponibilité.
- SEL-02 P0: commandes, acceptation/refus motivé, préparation, bordereau et suivi; alertes et historique.
- SEL-03 P0: tableau de bord ventes, commissions et montants dus/réglés; export de relevé; pas de modification directe des écritures financières.
- SEL-04 P1: offres B2B, tarifs par palier, MOQ, capacité, devis, promotions; P2: récoltes, membres de boutique et contrats collectifs.
## Back-office
- OPS-01 P0: admin gère utilisateurs, rôles, catégories, modération, règles de commission versionnées, transporteurs, litiges et rapprochements.
- OPS-02 P0: commercial gère prospects vendeurs et professionnels, tickets attribués, notes et activités; aucune consultation hors périmètre, aucun droit financier implicite.
- OPS-03 P0: manager supervise équipe/territoire attribués, affecte les tickets et prospects, suit objectifs, valide dossiers si délégation explicite; escalade finance/admin.
- OPS-04 P0: journal d'audit, export filtré et audité, tableaux GMV/ventes livrées/commissions encaissées/retours, séparation des données par périmètre.
- OPS-05 P1: CRM double pipeline, tâches, relances, taux conversion, SLA et satisfaction.
## Professionnels
B2B-01 P0: dossier professionnel, catalogue autorisé, devis simple, commande et justificatifs adaptés au statut. B2B-02 P1: prix dégressifs, réapprovisionnement, appels d'offres et comparatif. B2B-03 P2: contrats périodiques, groupements, coffrets sur mesure. Voir B2B.md.
## Non fonctionnel (cibles à valider)
- NFR-01: FR/AR complets sur parcours P0, RTL correct, unités et monnaie localisées; WCAG 2.2 AA comme cible, navigation clavier web.
- NFR-02: p95 API lecture <500 ms et écriture <1 s sur charge pilote définie; hors prestataire externe, mesurer sur environnement représentatif. Images redimensionnées, pagination, reprise après réseau instable.
- NFR-03: TLS, moindre privilège, MFA employés, stockage privé justificatifs, protection brute force, uploads validés, tests d'isolation et audit.
- NFR-04: environnements séparés, sauvegardes chiffrées, exercice restauration; objectifs provisoires RPO 24 h/RTO 4 h, disponibilité 99,5 % pilote.
- NFR-05: logs structurés sans PII inutile, métriques et alertes; opérations idempotentes, retries bornés, pas de double paiement.
- NFR-06: clients Android/iOS envisagés, plateformes et versions minimales à arbitrer selon budget et parc réel. Android prioritaire proposé; aucun engagement de calendrier.
## Acceptation globale
Un acheteur passe commande, vendeur prépare, transporteur livre, preuve d'encaissement rapprochée, commission calculée une seule fois, relevé vendeur correct, support peut traiter un incident sans accéder aux données non autorisées. Tous les états d'échec sont testés. Aucun lancement réel sans validation conformité, transport et encaissement.

## LOG-01 à LOG-05 — logistique commune
LOG-01 P0: panier mono-boutique, plusieurs références compatibles, devis serveur. LOG-02 P1: panier multi-boutiques sous éligibilité B2C/B2B, sous-commandes par boutique, choix explicite entre modes disponibles. LOG-03 P1: collecte, hub partenaire, réception par lot, consolidation et livraison finale. LOG-04 P1: règles administrables, coûts complets, exceptions et remboursement partiel. LOG-05 P2: tournées programmées mutualisant plusieurs clients et retrait partenaire. Voir LOGISTIQUE.md.
