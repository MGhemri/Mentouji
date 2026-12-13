# Décisions E0 D01–D08 confrontées au cahier des charges et aux décisions établies

Principe : ne pas rouvrir ce qui est arbitré (D-V1 à D-V6, arbitrages du 2026-12-10) ; ne soumettre que le reste, avec ce qui est déjà borné par le cahier. Ce document n'est pas un avis juridique ; les points juridiques/bancaires exigent un professionnel.

| ID | Déjà établi (ne pas rouvrir) | Reste ouvert | Livrable attendu du propriétaire | Bloque E2 ? |
|---|---|---|---|---|
| D01 statut juridique, contrats | D-V1 modèle commission marketplace ; D-V3 comptes spécialisés ; cahier : « ne pas supposer que Mentouji peut recevoir des fonds pour autrui » | Qualification juridique (intermédiaire / vendeur), contrat vendeur et conditions acheteur | Avis juridique d'un juriste algérien (loi 18-05, 18-07, consommation) | Non : E2 construit des dossiers et un catalogue sans rôle de collecte de fonds ; mise en ligne publique réelle bloquée |
| D02 encaissement COD, CIB/Edahabia, reversement | COD proposé pilote uniquement via transporteur habilité ; pas de portefeuille ni de fonds détenus sans avis ; **aucun encaissement réel** (consigne) ; checkout E2 = test | Choix du flux légal et du prestataire | Accord prestataire, flux écrit | Non (E3 pour COD/ledger) |
| D03 taux, assiette, taxes, frais, remises, retours | Commission sur ventes réalisées ; exemple fictif 8 % non figé ; « aucun paramètre commercial figé dans le code » ; configuration versionnée depuis l'administration (arbitrage) | Valeurs réelles, assiette définitive, taxes, politique de retour | Politique tarifaire + exemples comptables validés | Non pour le moteur (E2.0) ; oui avant tout calcul réel |
| D04 producteurs éligibles, documents, catégories | `BIBLE.md` : alimentaire traditionnel, artisanat, coffrets ; frais, cosmétiques et réglementés après qualification ; « produits frais hors pilote » ; catégories pilotées par configuration | Grille de contrôle, documents exigés par statut, liste de catégories du pilote | Grille de conformité alimentaire/artisanale | Partiel : E2.1/E2.2 paramétrables, valeurs à fournir avant publication réelle |
| D05 transporteur, zones, poids, responsabilités | D-V5 mono-boutique par défaut, multi-boutiques si solution éligible ; Logistics intégrée, administrée ; partenaires cités = pistes non confirmées | Partenaire, zones, tarifs, SLA, assurance | Convention, test colis/retour | Non (E3/E5) |
| D06 données personnelles, hébergement, conservation | Supabase confirmé pour les environnements de test (sans donnée réelle) ; loi 18-07 à vérifier | Région d'hébergement de production, durées de conservation, registre de traitements | Avis conformité, politique | Non tant que test sans donnée réelle ; bloquant avant données réelles |
| D07 stack, plateformes, coûts, propriété | Stack et architecture validées sur le principe ; Vercel/Supabase pour test/préview ; ids `dz.mentouji.app` / `.pro` ; zéro abonnement supplémentaire | Passage des ADR 0001–0005 à « accepté » ; offre Vercel commerciale ; comptes développeur stores ; versions mobiles minimales | Validation explicite des ADR, budget | Non |
| D08 périmètre pilote, succès, équipe | ROADMAP : E4 pilote fermé, E8 recette/pilote ; KPI définis sans objectifs chiffrés | Périmètre géographique et catégories du pilote, critères go/no-go chiffrés, équipe | Plan pilote | Non |

## Ce qui sera demandé (et seulement cela)
1. Validation formelle des ADR 0001–0005 (passage à « accepté ») — une réponse.
2. Décisions D-A1/D-A2 (Logistics : organisation/rôle et expérience back-office) — `COUVERTURE.md`.
3. D01–D06, D08 : livrables externes (juridique, prestataires, grille, plan pilote) ; aucun ne bloque les travaux E2 listés ci-dessous.

## Travaux E2 autorisés sans arbitrage ouvert
E2.0 durcissement + moteur de configuration persistant + feature flags + contrats `/v1`/idempotence ; fondations Business ; onboarding (dossiers, parcours de connexion de bout en bout) ; catalogue paramétrable ; stock et réservation atomique (T03) ; recherche FR/AR. Hors périmètre sans accord : encaissement réel, publication publique réelle, déploiement production.
