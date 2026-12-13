# Tâches planifiées, notifications et photos : exploitation (issue #13, points 04, 07, 08, 09)

Ce document décrit ce qui est implémenté et testé dans le dépôt. Rien n'est déployé ni activé sur un environnement réel.

## Tâches planifiées (point 08)

Registre `public.scheduled_jobs`, journal `public.job_runs`, exécuteur `public.job_run(nom)` (rôle serveur uniquement).

| Tâche | Fréquence | Effet | Tolérance de retard |
| --- | --- | --- | --- |
| `payment_expire` | toutes les 15 min | annule les commandes dont la preuve est en retard et remet le stock | 60 min |
| `billing_generate` | chaque nuit 03:00 | émet les factures du mois écoulé ; idempotente (numéro `MJ-AAAAMM-nnnn`), donc un jour manqué est rattrapé | 26 h |
| `billing_enforce` | chaque nuit 03:30 | met en file les relances d'impayés, puis suspend après tolérance **et** relance envoyée | 26 h |
| `notifications_test_dispatch` | toutes les 10 min | consommateur du canal de TEST ; **désactivé par défaut** | 60 min |

Propriétés testées (`supabase/tests/jobs-notifications.test.ts`) : idempotence, journal d'exécution, erreur capturée et journalisée puis reprise au tick suivant, une seule exécution simultanée par tâche (l'autre est notée `skipped`), tâche inconnue ou désactivée refusée, supervision `jobs_status()` (droit `audit.read`) avec détection de retard, inaccessible aux rôles clients.

La restitution du stock n'a pas de tâche propre : elle est faite par `payment_expire` (expiration) et par le refus à la livraison.

### Prérequis de déploiement (à faire par le propriétaire, non fait ici)

1. Option A, `pg_cron` disponible : la migration 0057 appelle `public.jobs_schedule()`, qui pose une entrée par tâche active et retire les anciennes entrées (`mentouji-expire-payments`, `mentouji-billing-generate`, `mentouji-billing-enforce`). Rappeler `select public.jobs_schedule();` après avoir modifié le registre.
2. Option B, pas de `pg_cron` : appeler `public.job_run('<nom>')` avec la clé de service depuis un ordonnanceur externe (REST `POST /rest/v1/rpc/job_run`), aux fréquences ci-dessus.
3. Supervision : consulter `jobs_status()` (colonne `overdue`) et `notifications_health()` depuis le back-office ou une alerte externe. Aucune alerte n'est câblée à ce jour.

Non exécuté : aucune planification n'a tourné sous `pg_cron` réel (absent de la base de test locale) ; seule la logique SQL est testée.

## Notifications (point 09)

Trois états distincts :

- **événement** (`outbox_events`) : le message est à envoyer (`pending`, `processing`, `done`, `dead`) ;
- **tentative** (`notification_log`, résultat `failed`) : un essai d'envoi, avec le motif ;
- **envoi / livraison** (`notification_log`, résultats `accepted` puis `delivered`) : le canal a pris le message, puis la livraison est constatée.

Un consommateur réclame un événement (`outbox_claim`), tente l'envoi, puis rapporte via `notification_report(événement, canal, résultat, erreur)`. Chaque résultat `accepted` ou `delivered` n'est enregistré qu'une fois par événement et canal (déduplication). Un échec est repris avec recul exponentiel borné ; au-delà du maximum d'essais l'événement est `dead` et `notification_requeue` permet une reprise manuelle.

Relances d'impayés : `seller_invoices.reminder_status` vaut `none`, `queued`, `sent`, `delivered` ou `failed`. `reminded_at` n'est posé que lorsque l'envoi est constaté. **La suspension exige une relance envoyée** : une relance seulement mise en file, ou morte, n'entraîne pas de suspension et n'est pas présentée comme reçue (le back-office affiche l'état réel). Changement de comportement par rapport à avant : la relance et la suspension ne peuvent plus avoir lieu dans le même appel.

Canal de test : `notification_dispatch_test` accepte les relances sans rien envoyer et refuse de tourner tant que le réglage `notifications_test_channel` vaut 0. **Aucun canal réel (courriel, SMS, notification poussée) n'est branché** : tant que ce n'est pas fait, aucune relance n'est envoyée et donc aucune suspension automatique ne se déclenche.

## Photos produit (point 04)

- Le contrôle (`product_photos_ok`) compte une photo seulement si l'objet existe dans le stockage (`storage.objects`, bucket `produits`) lorsque le schéma de stockage est présent ; minimum configurable (`product_min_photos`, 3 par défaut) dont une photo d'étiquette.
- Le seul chemin d'envoi en validation est `product_set_status` (RPC), utilisé par le web vendeur, le back-office et les applications mobiles : aucun accès en écriture direct à `products` pour les rôles clients.
- `product_photos_report()` (droit `catalog.moderate`) liste les produits soumis ou publiés non conformes, pour préparer l'activation.
- Le réglage `product_photos_enforced` reste à 0. **Activation en préproduction** (décision du propriétaire) : 1) lire le rapport, 2) faire compléter les fiches non conformes, 3) passer le réglage à 1 depuis `/reglages`, 4) vérifier qu'un envoi sans étiquette est refusé. Non exécuté ici : pas de préproduction branchée.

## Limitation de débit (point 07)

`rate_limit_hit` utilise une fenêtre glissante à compteurs pondérés (fenêtre précédente comptée au prorata), sous verrou consultatif par clé : atomique sous concurrence, seules les requêtes autorisées sont comptées. Les limites par compte et par IP de `packages/auth-ssr` sont inchangées. Test de frontière : après une rafale à la limite juste avant la fin d'une fenêtre, au plus une requête passe juste après la frontière (l'ancienne fenêtre fixe en laissait passer autant que la limite).
