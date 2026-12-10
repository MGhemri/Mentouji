# État de reprise technique

Mis à jour à chaque jalon. Permet de reprendre sans refaire l'analyse. Détail par exigence : `TRACABILITE.md`.

## Dernier état vérifié
- Branche `claude/e1-fondations-techniques`, PR #5 (brouillon, jamais fusionnée). Dernier SHA stable : `4075cb1`.
- CI : https://github.com/MGhemri/Mentouji/actions/runs/48639720338 (succès, dont 5 tests de stockage privé sur pile réelle avec Storage, 19 tests de pile réelle, 7 e2e). Android : https://github.com/MGhemri/Mentouji/actions/runs/48639719906 (succès). iOS : voir ci-dessous.
- iOS : l'acheteur est annulé par GitHub (capacité macOS) sur plusieurs SHA ; relance via `rerun-failed-jobs`. Ne jamais compter iOS comme validé tant qu'il n'est pas vert sur le SHA.

## Terminé (testé automatiquement, jamais en production)
Migrations 0001–0013 (IAM, RLS, MFA, rate limit, configuration versionnée, idempotence, Logistics, outbox, onboarding, catalogue/stock, justificatifs). Web : connexion, compte, candidature, catalogue public, vendeur (produit, SKU, stock, soumission). Back-office : revue des dossiers/documents (MFA). Stockage privé testé sur pile réelle.

## En cours / prochaines tâches (ordre)
1. Couche `/v1` (routes appliquant `packages/domain/src/api.ts`, permissions, tests).
2. Tests e2e navigateur des pages vendeur et back-office sur pile réelle (non écrits).
3. Mobile branché (connexion, candidature, catalogue).
4. E3 : panier mono-boutique (D-V5), adresses, réservation, checkout simulé sans encaissement, suivi.
5. Rétention/export/suppression des données personnelles ; sauvegarde/restauration testée ; charge lecture/écriture ; états loading/empty/error/offline/forbidden.
6. E4–E8 selon dépendances ; Business et Logistics natifs dans modèles, permissions, parcours.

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
