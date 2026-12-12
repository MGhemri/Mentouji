# ADR 0002 — IAM, RBAC et isolation par PostgreSQL / RLS

**Statut : accepté le 2026-12-11** par le propriétaire, avec les précisions de la section « Décision du propriétaire ».

## Contexte
Six rôles validés (D-V3), permissions à portée explicite, default deny, retrait de droit immédiat, MFA interne, audit append-only, aucun rôle interne par inscription publique (IAM-01 à 03, NFR-03, T01/T02/T10/T15).

## Décision
1. **Source de vérité en base** : tables `permissions`, `role_permissions` (matrice de `docs/ARCHITECTURE.md`), `role_assignments(user, role, scope_type, scope_id)`. Les clients n'embarquent que des identifiants.
2. **Portées** : `global`, `organization`, `territory`, `store`. Un rôle de portée territoire couvre les organisations (donc boutiques) du territoire; une portée organisation couvre ses boutiques. Pas de cumul implicite : chaque vérification porte sur *permission + objet*.
3. **Évaluation à chaque requête** (`iam.effective_assignments`) : aucune permission dans le JWT. Retrait d'un rôle, retrait d'appartenance (`memberships.status`), désactivation de compte (`profiles.disabled_at`) ont un effet **immédiat**.
4. **MFA** : les rôles internes (COMMERCIAL, MANAGER, ADMIN) ne sont effectifs que si le JWT porte `aal2`; réglage `mfa_required_for_internal` par défaut `true`, modifiable uniquement en base (invisible des clients).
5. **Écritures sensibles uniquement par RPC** `SECURITY DEFINER` (`grant_role`, `revoke_role`, `set_organization_status`, `revoke_membership`) avec `search_path` fixé, motif obligatoire, audit. Aucune écriture directe sur `role_assignments`, `organizations`, `memberships`, `audit_events`.
6. **Pas d'auto-escalade** : `grant_role` refuse `p_user = auth.uid()`; combinaisons rôle/portée validées par trigger; inscription publique = profil + `BUYER` uniquement (les métadonnées utilisateur sont ignorées).
7. **Publication** : un vendeur ne publie jamais; seule la modération (`store.moderate`) peut passer une boutique `active`, et seulement si l'organisation est `validated` (T02).
8. **Privilèges** : `revoke all` puis octrois minimaux, RLS activée sur toutes les tables (test d'invariant), `anon` limité à la lecture des boutiques `active`, aucune fonction exécutable par `anon`/`PUBLIC`.
9. **Audit en ajout seul** pour les rôles applicatifs : triggers refusant UPDATE/DELETE/TRUNCATE et aucun octroi d'écriture. **Ce n'est pas une inviolabilité** : le propriétaire de la base ou un superutilisateur peut désactiver un trigger ou écrire directement. Pour une preuve opposable, prévoir en E5/E6 un export externe signé (stockage WORM ou chaîne de hachage) et la séparation des privilèges d'exploitation.
10. **Statut d'organisation** : une organisation suspendue ou refusée disparaît du catalogue public (la visibilité d'une boutique exige `store.status = active` **et** organisation `validated`) et ne peut plus créer ni modifier de boutique (la modération peut encore archiver). La réactivation rétablit la visibilité.
11. **Transitions de dossier en données** (`dossier_transitions`) : seules les transitions déclarées existent (ex. `submitted → validated` est impossible, il faut passer par `under_review`); chacune exige sa permission et, pour les décisions, un motif. La ligne d'organisation est verrouillée (`for update`) : deux décisions concurrentes ne peuvent pas aboutir (testé avec deux connexions). Aucun `UPDATE` direct du statut.
12. **COMMERCIAL : défaut restrictif.** Quel que soit son périmètre (territoire ou global), un commercial n'accède qu'aux dossiers qui lui sont **affectés** (`dossier_assignments`, OPS-02). L'affectation est faite par un MANAGER (dans son territoire) ou un ADMIN via `assign_organization` (motif, audit); le destinataire doit être un commercial couvrant le territoire du dossier; pas d'auto-affectation. Le MANAGER voit le territoire entier. Un futur CRM devra conserver ce défaut.
13. **Compte désactivé** : toutes les lectures par appartenance ou attribution sont coupées (défaut trouvé par un test HTTP et corrigé).
14. **Premier administrateur** : `iam.bootstrap_first_admin(user)` est une opération d'exploitation, **non exposée par l'API** (aucun octroi), exécutable une seule fois par le propriétaire de la base tant qu'aucun ADMIN actif n'existe; elle écrit un événement d'audit. Procédure : créer le compte via Auth, puis `select iam.bootstrap_first_admin('<uuid>');` en console SQL. Un ADMIN peut ensuite attribuer ADMIN à un autre compte (motif + audit, MFA requise) : **décision du propriétaire, un seul administrateur suffit, pas de double validation**.

## Décision du propriétaire (2026-12-11)
- Rôles internes **séparés**, chacun limité à ce qu'il lui faut : COMMERCIAL (équipe commerciale, dossiers affectés seulement), MANAGER (direction, pilotage du territoire), ADMIN (IT, configuration et administration). Le rôle LOGISTICS_OPERATOR reste distinct, limité à l'organisation du prestataire.
- **Journal de qui modifie quoi** : `audit_events` en ajout seul (acteur, action, objet, périmètre, motif, détails), alimenté par chaque RPC sensible, avec les limites d'inviolabilité décrites au point 9.
- Nomination d'un administrateur : **un seul administrateur suffit** (pas de double validation).

## Hors périmètre E1 (documenté, non fait)
Permissions finance (préparation/approbation séparées, E5), CRM/tickets (E6), délégation fine manager, invitation nominative et enrôlement MFA (flux Auth Supabase, E2), rate limiting / protection brute force (couche Auth + edge), scan des uploads.

## Conséquences
- Tests d'intégration à deux niveaux : (a) SQL direct avec un **shim minimal du schéma `auth`** ; (b) **HTTP réel** : PostgREST 16.7 (le moteur d'API de Supabase, image épinglée par empreinte) devant PostgreSQL, JWT HS256 signés (claims `sub`, `role`, `aal`), RPC par HTTP, jeton falsifié/expiré/`alg:none`, rôle SQL privilégié réclamé, AAL1/AAL2, révocation avec le **même jeton**.
- **Pile réelle** : le job CI `supabase-stack` lance `supabase start` (GoTrue, PostgREST/Kong réels), applique `supabase/migrations` et rejoue inscription, MFA TOTP (aal1→aal2), RPC et révocation. Les tests locaux hors CI simulent les jetons par signature (le réseau de l'environnement de développement refuse les images Supabase).
- Coût : requêtes d'autorisation évaluées par appel; index ajoutés, mesure de charge à faire (NFR-02).

## Addendum 11/12 : gouvernance des réglages (migration 0032)
Décision de Neo : **plus de double validation** des réglages. L'ADMIN (superadmin) nomme les MANAGER (`role.assign.privileged`) ; le MANAGER (portée globale) a tous les réglages (`config.*`, `finance.config.*`, `billing.manage`, `payment.verify`, `logistics.*`) sauf la création d'un manager, et nomme l'équipe (`role.assign`, limité au rôle COMMERCIAL en 0032, étendu à support et modérateur en 0034). Publication directe après aperçu, journalisée, réversible par nouvelle version. Un manager territorial n'obtient aucun droit global.
