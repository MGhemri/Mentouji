# ADR 0004 — Environnements, portabilité et coûts

**Statut : accepté le 2026-12-11** par le propriétaire (séparation dev, préprod et prod). Aucun service distant n'a été créé, aucun abonnement engagé.

## Décision
- **Trois environnements séparés** : `dev` (local), `staging`, `prod`, chacun avec ses propres variables et sa propre base. Le dépôt ne contient que `.env.example` sans valeur. Les secrets sont portés par l'hébergeur / GitHub Environments, jamais par le dépôt ni l'UI.
- **Portabilité** : migrations SQL pures (`supabase/migrations`), aucune API propriétaire dans les apps; le shim de test prouve que le schéma tourne sur PostgreSQL 16 nu. Les apps web tournent avec un serveur Node (voir ADR 0001) et sont hébergeables sur Vercel, sur un VPS (Node derrière Nginx) ou via Docker. Fournisseurs derrière des adaptateurs (E5).
- **Vercel Hobby** uniquement pour un usage personnel non commercial; un usage commercial, même avant production, impose une offre adaptée (`docs/CONFIGURATION.md`). **Aucun déploiement n'est fait par E1.**
- **Supabase** : projet distant non créé. Dimensionnement et localisation des données à arbitrer (D06/D07) avant toute donnée réelle.
- **Variables** : `DATABASE_URL` (tests), `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` (futurs, publiques par nature). La clé `service_role` ne doit exister que côté serveur.

## Conséquences
La recette E1 est entièrement reproductible hors ligne (PostgreSQL local ou service CI). Une recette staging sur vraie pile Supabase reste à planifier après validation de D06/D07.

## Décision du propriétaire (2026-12-11) — cible de production
- Environnements **dev, préprod (staging) et prod séparés**, chacun avec ses variables et sa base.
- **Cible de production web : le nouveau VPS Octenium plutôt que Vercel Pro.** Cette ligne **documente seulement la cible** : aucune action n'est faite sur le VPS ni sur l'infrastructure existante (gérée par ailleurs), et le déploiement en production reste soumis à l'autorisation du propriétaire.
- **Lieu d'hébergement des données : ouvert**, à examiner avec un juriste au regard de la loi 18-07 (conservation en Europe ou non) avant toute donnée réelle (D06/D07).

## Décision du propriétaire (2026-12-10) — environnements de test
Supabase distant : **non créé** (le compte gratuit a déjà 2 projets actifs, limite du plan). Recette sur pile Supabase réelle en CI et en local ; Vercel limité à la prévisualisation du front, sans donnée réelle. À rouvrir si un emplacement gratuit est libéré.
