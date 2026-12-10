# ADR 0002 — IAM, RBAC et isolation par PostgreSQL / RLS

**Statut : proposé.**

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
9. **Audit** append-only (triggers refusant UPDATE/DELETE/TRUNCATE, même superutilisateur).

## Hors périmètre E1 (documenté, non fait)
Permissions finance (préparation/approbation séparées, E5), CRM/tickets (E6), délégation fine manager, invitation nominative et enrôlement MFA (flux Auth Supabase, E2), rate limiting / protection brute force (couche Auth + edge), scan des uploads.

## Conséquences
- Les tests d'intégration tournent sur PostgreSQL 16 avec un **shim minimal du schéma `auth`** (comptes fictifs) : ils valident la logique SQL, pas le comportement de GoTrue/PostgREST. Une recette sur une vraie pile Supabase (CLI + Docker) reste à faire en staging.
- Coût : requêtes d'autorisation évaluées par appel; index ajoutés, mesure de charge à faire (NFR-02).
