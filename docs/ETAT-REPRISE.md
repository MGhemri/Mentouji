# État de reprise technique

Mis à jour à chaque jalon. Permet de reprendre sans refaire l'analyse. Détail par exigence : `TRACABILITE.md`.

## Dernier état vérifié
- Branche `claude/e1-fondations-techniques`, PR #5 (brouillon, jamais fusionnée). Dernier SHA poussé : `549869c`. Dernier SHA entièrement vérifié en CI : `1755362` — CI 8/8 (dont stockage privé sur pile réelle, sauvegarde/restauration, e2e /v1) https://github.com/MGhemri/Mentouji/actions/runs/48650356004 ; Android vert https://github.com/MGhemri/Mentouji/actions/runs/48650355978 ; iOS : acheteur vert, vendeur annulé (annulation par nouveau push ou capacité macOS) — à relancer, ne pas compter comme validé.
- Chaque push annule les jobs mobiles en cours (concurrence) : grouper les pushes.

## Terminé (testé automatiquement, jamais en production)
Migrations 0001–0016 : IAM/RLS/MFA, configuration versionnée, idempotence, outbox, onboarding, catalogue/stock, justificatifs, adresses/panier mono-boutique/checkout SIMULÉ idempotent/suivi de commande (0014), données personnelles export/effacement/rétention (0015), expéditions Logistics (0016). Web : connexion, compte (export/effacement), candidature, catalogue, fiche + ajout au panier, panier/adresses/checkout, commandes, vendeur (produit, SKU, stock, soumission). Back-office : revue dossiers/documents, expéditions. API /v1 : products, me, me/export. Mobile acheteur : catalogue réel si URL publique configurée (non exercé par les smoke). Tests : stockage privé sur pile réelle, sauvegarde/restauration pg_dump+psql, charge d'écriture concurrente avec conservation du stock.

## En cours / prochaines tâches (ordre)
1. Vérifier la CI sur `549869c` (migration 0016, expéditions) ; relancer iOS si « cancelled ».
2. Tests e2e navigateur sur pile réelle : parcours vendeur (produit→SKU→stock), panier→checkout→commande, revue de dossier back-office, expéditions.
3. Business natif : tarifs B2B par paliers en base, devis simple, commande professionnelle (B2B-01) ; RFQ/réassort (E7).
4. Logistics : devis de livraison, couverture territoriale configurable, retours/incidents.
5. Mobile : connexion (auth-native) et panier ; app vendeur branchée.
6. Remboursement/annulation de commande (restock), états offline/forbidden sur les écrans web connectés, accessibilité axe sur les nouvelles pages, modération et CRM back-office.

## Dépendances et décisions prises
- Pile Supabase : local + CI uniquement (choix de Neo). Storage activé dans le job `supabase-stack`.
- Logistics = type d'organisation + rôle `LOGISTICS_OPERATOR`, expérience back-office (D-A1/D-A2, réversible).
- Paramètres commerciaux : jamais en dur, règles versionnées (`stock.reservation` TTL requis).

## Blocages
Aucun. Limites : pas d'appareil physique, pas d'e-mail de production, pas de paiement réel, iOS dépendant de la capacité des runners.

## Tests restant à effectuer / risques
Charge, sauvegarde/restauration, accès inter-organisations aux documents côté admin, RTL iOS, libellés arabes non relus, audit sécurité externe.

## Restrictions permanentes
Pas de fusion dans main, pas de production, pas d'encaissement réel, pas de service payant, pas de données personnelles réelles, ne pas toucher au site officiel, à la newsletter ni à l'infrastructure d'AGT/ChatGPT.
