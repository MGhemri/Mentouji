# Mentouji Logistics — décision de conception
## Règle
Mono-boutique par défaut; multi-boutiques B2C et B2B seulement si une solution logistique éligible est proposée par le serveur. Une livraison consolidée nécessite une capacité confirmée et un tarif explicite; les expéditions séparées sont proposées uniquement si autorisées et chiffrées, avec accord explicite du client. Sans solution compatible, conserver le panier mono-boutique.
Plusieurs produits d'une boutique dans une livraison directe si compatibles poids, volume, catégorie et capacité. Aucun effacement automatique du panier. Pas de promesse de livraison unique avant devis.
## Modes
Direct: vendeur vers client. Ramassage multi-producteurs: tournée avec plusieurs arrêts vers client. Consolidation: collectes vers hub partenaire, contrôle et regroupement, livraison finale. Séparé: sous-commandes et expéditions distinctes si autorisées. Tournée programmée: mutualisation de plusieurs clients par zone/créneau. Retrait partenaire: option après qualification. Hub propre seulement si étude économique et décision.
## Éligibilité
Origine et destination, catégories compatibles, poids/volume, nombre de boutiques, seuil panier, capacité et horaires de chaque acteur, délai maximum, couverture, contrat et autorisation. Le serveur retourne modes, prix détaillé, délai estimé, expiration et raison d'inéligibilité; revalidation atomique à confirmation. Aucun contournement via API.
## Exécution
Commande globale et sous-commandes par boutique; réservation des stocks et capacité. Plan de collecte, étiquetage unique, preuve de remise, réception au hub avec quantité/lot/état, rapprochement attendu/reçu, quarantaine si anomalie, consolidation scellée, preuve livraison finale. Suivi global dérivé sans masquer les retards. Pas de réemballage alimentaire sans autorisation et procédures.
## Exceptions
Retard, produit manquant, casse, refus, perte, incompatibilité, panne transporteur: ouvrir incident, bloquer lot concerné, notifier, proposer attente ou annulation/remboursement partiel ou livraison séparée avec nouveau consentement si coût/délai change. Préserver traçabilité et droits du client. Aucun remplacement silencieux. Définir responsabilités et assurance contractuellement.
## Économie
Comparer coût total direct/séparé/consolidé: collectes, transit, manutention, emballage, stockage, dernier kilomètre, retour et pertes. Ne pas promettre une économie systématique. Commission et répartition des frais selon règles versionnées; paiement unique sous réserve juridique/bancaire. Aucun fonds pour autrui sans autorisation.
## Administration
Configurer hubs, prestataires, zones, modes par B2C/B2B, seuils, capacités, catégories, tarifs et créneaux, délais et incidents. Versionnement, simulation, validation et audit; désactivation sans casser commandes en cours.
## Qualification partenaires (pistes non confirmées)
Anderson Logistique, Numilog, Fletvia, ZR Express sont des pistes à vérifier, non des partenaires contractuels. MAWRED est une référence de modèle, non un prestataire confirmé. Demander devis, collecte multi-origines, hub, consolidation B2C petits colis/B2B volumes, preuve de réception, API/webhooks, retours, responsabilité, assurances, conformité alimentaire et encaissement. Aucun tarif réel ni couverture garantis.
## Déploiement
P0 direct mono-boutique; P1 pilote multi-boutiques B2C/B2B avec partenaire qualifié et coûts mesurés; P2 tournées mutualisées et retrait. Mesurer coût par commande, délai, taux de colis complets, avaries, refus, marge et satisfaction. Go/no-go par zone. Aucun engagement de dépense.
