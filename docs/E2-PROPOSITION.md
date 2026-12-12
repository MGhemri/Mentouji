# Proposition E2 — onboarding, catalogue, recherche, stock, modération

Statut : **proposition** à valider par le propriétaire. Aucune ligne de E2 n'est implémentée. Référence : `ROADMAP.md` (E2 : « onboarding vendeur/acheteur/pro, catalogue, recherche, stock, modération, web et app acheteur. Sortie : publication contrôlée et checkout test »).

## 0. Prérequis (décisions du propriétaire, bloquantes ou non)
| # | Décision | Bloque |
|---|---|---|
| D1 | Décisions E0 (D01–D08 : statut juridique, catégories, contrat vendeur, paiement, logistique, fiscalité) : lesquelles sont actées ? | Règles de catalogue/catégories et tout ce qui touche au paiement |
| D2 | Validation des ADR 0001 à 0005 (statut « proposé ») | Stabilité du socle avant d'y bâtir |
| D3 | Logos haute qualité fournis par le propriétaire (variantes sans halo / fond sombre en attente) | Intégration graphique finale, pas le fonctionnel |
| D4 | Choix de l'hébergement de test E2 (projet Supabase gratuit non commercial ou local seul) et du domaine | Recette sur environnement distant ; sans accord, tout reste local/CI |
| D6 | Phasage du B2B : devis simple en E4 (texte P0) ou E7 (tableau) — voir `BUSINESS.md` §3 | Planification du devis/commande Business |
| D5 | Politique de confirmation d'e-mail et de MFA par rôle en production | Parcours d'inscription |

## 1. Découpage proposé (incréments livrables, une PR par incrément)
1. **E2.0 — Durcissement restant d'E1** (avant tout fonctionnel) : CSP à nonce, attribution ADMIN à double approbation, éditeur de modèles d'e-mail de production, rotation/rejet de session suspecte, captcha ou délai progressif sur le plafond par compte.
2. **E2.1 — Onboarding** : inscription acheteur, dossier vendeur et **dossier acheteur professionnel Mentouji Business** (organisation de type BUSINESS, rôle BUSINESS_BUYER, validation par le commercial/manager) (états `draft → submitted → under_review → validated/rejected` déjà en base), pièces justificatives (stockage privé, accès par politique), affectation commerciale.
3. **E2.2 — Catalogue** (dont visibilité d'offre B2C / B2B / les deux choisie par le vendeur, `packages/domain/src/b2b.ts`, et paliers de prix privés Business) : catégories et attributs pilotés par configuration versionnée (moteur de configuration, aucune règle en dur), fiches produit multilingues FR/AR, médias, cycle de modération (soumis → approuvé/refusé, motifs obligatoires, audit).
4. **E2.3 — Stock et réservations** : stock par lot/boutique, réservation atomique (scénario T03 : deux acheteurs, dernier article, une seule réservation), expiration de réservation, journal de mouvements.
5. **E2.4 — Recherche** : recherche plein texte PostgreSQL FR/AR (normalisation arabe), filtres, pagination, sans service payant.
6. **E2.5 — Web et app acheteur** : parcours public, fiche, panier de test, **checkout de test sans encaissement réel**, états vide/erreur/chargement, RTL.
7. **E2.6 — Recette** : scénarios T01, T02, T03, T10, T12, T15 de `ROADMAP.md` automatisés ; charge et accessibilité (WCAG 2.2 AA) ; mobile Android/iOS en CI.

## 2. Critères de sortie E2
- Tous les scénarios ci-dessus verts en CI sur le SHA final, y compris sur la pile Supabase réelle ; tests négatifs par rôle pour chaque table et RPC ajoutés.
- Aucun prix/commission/taux codé en dur ; toute règle commerciale lue depuis la configuration versionnée.
- Données de démonstration clairement étiquetées « fictives » ; aucune donnée réelle.
- Audit externe de sécurité (revue indépendante des politiques RLS et des flux d'authentification) avant tout accès à de vraies données.

## 3. Risques E2 et parades
| Risque | Parade |
|---|---|
| Sur-réservation de stock | Verrous de ligne + contraintes, tests de concurrence (méthode d'E1 réutilisée) |
| Fuite inter-organisations via recherche/catalogue | Recherche passant par les mêmes politiques RLS, tests de balayage exhaustif |
| Modération contournée | Transitions explicites en base, motifs obligatoires, audit |
| Complexité arabe (recherche, tri, chiffres) | Normalisation dédiée, jeux de tests FR/AR |
| Dérive de périmètre vers finance/transport | Interfaces seulement, implémentation en E3 |
| Coûts | Rester sur offres gratuites non commerciales ; tout dépassement soumis à accord |

## 4. Ordre recommandé
E2.0 → E2.1 → E2.2 → E2.3 → E2.4 → E2.5 → E2.6, en validant D1, D2 et D5 avant E2.1.
