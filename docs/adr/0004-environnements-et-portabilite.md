# ADR 0004 — Environnements, portabilité et coûts

**Statut : proposé.** Aucun service distant n'a été créé, aucun abonnement engagé.

## Décision
- **Trois environnements séparés** : `dev` (local), `staging`, `prod`, chacun avec ses propres variables et sa propre base. Le dépôt ne contient que `.env.example` sans valeur. Les secrets sont portés par l'hébergeur / GitHub Environments, jamais par le dépôt ni l'UI.
- **Portabilité** : migrations SQL pures (`supabase/migrations`), aucune API propriétaire dans les apps; le shim de test prouve que le schéma tourne sur PostgreSQL 16 nu. Les apps web sont aujourd'hui statiques (provisoire, voir ADR 0001) (hébergeables sur Vercel, VPS/Nginx ou Docker). Fournisseurs derrière des adaptateurs (E5).
- **Vercel Hobby** uniquement pour un usage personnel non commercial; un usage commercial, même avant production, impose une offre adaptée (`docs/CONFIGURATION.md`). **Aucun déploiement n'est fait par E1.**
- **Supabase** : projet distant non créé. Dimensionnement et localisation des données à arbitrer (D06/D07) avant toute donnée réelle.
- **Variables** : `DATABASE_URL` (tests), `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` (futurs, publiques par nature). La clé `service_role` ne doit exister que côté serveur.

## Conséquences
La recette E1 est entièrement reproductible hors ligne (PostgreSQL local ou service CI). Une recette staging sur vraie pile Supabase reste à planifier après validation de D06/D07.

## Décision du propriétaire (2026-12-10) — environnements de test
Supabase distant : **non créé** (le compte gratuit a déjà 2 projets actifs, limite du plan). Recette sur pile Supabase réelle en CI et en local ; Vercel limité à la prévisualisation du front, sans donnée réelle. À rouvrir si un emplacement gratuit est libéré.
