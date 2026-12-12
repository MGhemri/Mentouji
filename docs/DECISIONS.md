# Registre des décisions, risques et prérequis
Statut: cadrage initial. Validé = explicitement exprimé par le porteur; proposé = hypothèse; ouvert = décision requise.
## Validé
D-V1 terroir algérien et commission marketplace; D-V2 apps acheteur/vendeur séparées; D-V3 comptes spécialisés et admin/manager/commercial-support; D-V4 intérêt B2B comme axe du projet.
## Ouvert (bloquant avant lancement réel)
| ID | Décision | Livrable attendu |
|---|---|---|
| D01 | Statut juridique, rôle intermédiaire/vendeur, contrats | avis juridique et contrats validés |
| D02 | Encaissement COD, CIB/Edahabia, reversement | accord prestataire et flux légal |
| D03 | Taux/assiette/frais/taxes/remises/retours | politique tarifaire et exemples comptables |
| D04 | Producteurs éligibles, documents et catégories | grille contrôle et conformité alimentaire/artisanale |
| D05 | Transporteur, zones, poids et responsabilités | convention, test colis/retour, SLA |
| D06 | Données personnelles, hébergement et conservation | registre traitements, avis conformité, politique |
| D07 | Stack, plateformes mobiles, coûts et propriété | ADR comparatif et budget autorisé |
| D08 | Périmètre pilote, critères succès, équipe | plan pilote et décision go/no-go |
## Vérifications juridiques à effectuer (pas un avis juridique)
Vérifier textes en vigueur et modifications auprès des sources officielles et d'un juriste algérien: commerce électronique (loi 18-05 comme point de départ), protection des données (loi 18-07 et évolutions), protection consommateur, obligations d'identification/facturation, fiscalité, sécurité et étiquetage alimentaire, autorisations selon activité, règles bancaires/encaissements. Vérifier également marque INAPI, nom de domaine, exigences d'hébergement et de publication applicables. Ne pas supposer que tous les producteurs peuvent légalement vendre en ligne ni que Mentouji peut recevoir des fonds pour autrui.
## Risques
- R1 contournement commission: valeur ajoutée, rapprochement et contrats; propriétaire finance.
- R2 faux produits/origine: preuves, contrôle, signalements et retrait; qualité.
- R3 refus COD et casse: confirmation, emballage et transport testé; opérations.
- R4 survente: transactions stock et réservations; technique.
- R5 fuite données/permissions: RBAC, audit, tests négatifs; sécurité.
- R6 faible adoption: onboarding assisté, simplicité, pilote terrain; commercial.
- R7 B2B impayés/concentration: conditions contractuelles, suivi et pas de crédit non autorisé; finance.
- R8 dérive périmètre/coûts: jalons, ADR, validation dépenses; direction.
- R9 dépendance prestataires: adaptateurs, export, procédure manuelle; technique.
- R10 dépôt public: aucun secret, données personnelles ou conditions confidentielles; propriétaire décide de la visibilité et de la licence.
## Gouvernance
Chaque décision consigne date, statut, auteur, options, justification, impacts et liens issues/PR. Les décisions non validées restent des propositions. Les seuils et tarifs réels pourront être conservés dans un espace privé approuvé.

## Complément validé
Administration dynamique des paramètres métier et démarrage Vercel/Supabase selon conditions d'usage; voir [CONFIGURATION.md](CONFIGURATION.md). La direction artistique des trois concepts est approuvée; tokens précis et logo final restent à valider.

## Décision validée — D-V5
Mono-boutique par défaut; multi-boutiques B2C et B2B seulement si une solution logistique éligible est proposée par le serveur. Une livraison consolidée nécessite une capacité confirmée et un tarif explicite; les expéditions séparées sont proposées uniquement si autorisées et chiffrées, avec accord explicite du client. Sans solution compatible, conserver le panier mono-boutique. Moteur commun B2C/B2B et pilotage admin. Les tournées, hubs et modes sont à activer progressivement. Partenaires, tarifs, capacité, conditions alimentaires et encaissement restent ouverts; aucun contrat conclu.

## D-V6 — identité officielle
Le propriétaire approuve les logos M/feuille/champs et les dépose dans design/logos sur main. Cette décision remplace le logo conceptuel antérieur. Les trois expériences gardent leur cohérence UI et leurs rôles existants.

## ADR E1 (propositions)
D07 : ADR 0001 à 0004 proposés dans [adr/](adr/README.md), non validés. Aucune des décisions D01 à D08 n'est considérée comme levée par E1.
