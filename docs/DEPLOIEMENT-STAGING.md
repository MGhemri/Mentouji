# Déploiement de la préproduction (VPS)

Le dépôt est privé : le VPS ne le clone jamais. GitHub construit, puis **envoie** un paquet ; le VPS vérifie, active et, en cas de problème, revient seul à la version précédente. Changer de VPS ne demande que de changer les secrets de l'environnement GitHub `staging` et d'installer le même script d'activation.

Ce document décrit le **contrat** entre le workflow [`deploy-staging.yml`](../.github/workflows/deploy-staging.yml) et le VPS. Le côté serveur est réalisé par ailleurs. Aucun déploiement n'est lancé par la mise en place de ce workflow, et la production n'est pas visée.

## Déclenchement

| Mode | Condition |
| --- | --- |
| Manuel (`workflow_dispatch`) | Lancé depuis `main`. Référence saisie : `main` ou un tag `vX.Y.Z` (expression régulière stricte, jamais interpolée dans une commande). |
| Automatique | La CI d'un push sur `main` est **verte** ET la variable `STAGING_AUTO_DEPLOY` vaut `true`. Le paquet est celui du commit testé par la CI (son sha), pas « le dernier main ». |

Un seul déploiement à la fois (`concurrency`, sans annulation : un déploiement commencé n'est jamais interrompu par le suivant). Désactiver le mode automatique : mettre `STAGING_AUTO_DEPLOY` à autre chose que `true`.

## Ce que Neo crée dans GitHub (environnement `staging`)

Secrets : `STAGING_SSH_HOST`, `STAGING_SSH_USER`, `STAGING_SSH_KEY` (clé privée dédiée, sans phrase de passe, autorisée uniquement pour ce déploiement), `STAGING_SSH_KNOWN_HOSTS` (ligne `known_hosts` du VPS, relevée une fois et vérifiée à la main : le workflow n'accepte jamais une clé d'hôte inconnue).

Variables de l'environnement : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL` (valeurs **publiques** intégrées au build du site web), et facultativement `STAGING_BACKOFFICE_URL` (défaut `https://admin-dev.mentouji.com`). Cette dernière est aussi l'origine publique figée dans le build du **back-office** (liens de réinitialisation de mot de passe) et celle du contrôle final.

Variable de **dépôt** (Settings → Secrets and variables → Actions → Variables du dépôt, pas de l'environnement) : `STAGING_AUTO_DEPLOY`, `true` pour l'automatique. Elle est lue par le job `prepare`, volontairement SANS environnement (sinon chaque CI créerait une entrée de déploiement même quand rien ne part) ; déclarée seulement dans l'environnement, elle serait vue vide et le déploiement automatique ne partirait jamais.

Recommandé : protéger l'environnement `staging` (branches autorisées : `main` et tags `v*`) ; ajouter des relecteurs requis si le déploiement manuel doit être validé.

Aucun secret serveur (clé de service, mots de passe de base, `/etc/mentouji/*.env`) n'est connu de GitHub ni du build : ils restent sur le VPS.

## Le paquet

`release.tar.gz` + `release.tar.gz.sha256` (sortie de `sha256sum`), déposés par `scp` dans `/opt/mentouji/incoming/`. Contenu :

- `web/` et `backoffice/` : sorties Next.js autonomes (`apps/<app>/server.js`, `.next/static`, `public` déjà en place). Une fois la release active sous `/opt/mentouji/current`, les services lancent `node /opt/mentouji/current/web/apps/web/server.js` (port 3000) et `node /opt/mentouji/current/backoffice/apps/backoffice/server.js` (port 3001), avec `PORT` et `HOSTNAME=127.0.0.1` posés dans leurs fichiers d'environnement (`/etc/mentouji/*.env`, avec les autres variables serveur) ; le répertoire de travail est celui du `server.js`.
- `supabase/migrations/` : migrations SQL ordonnées.
- `VERSION` : `sha=` et `date=`.

Les variables `NEXT_PUBLIC_*` sont figées dans le build ; changer l'une d'elles demande un nouveau déploiement.

## Contrat de `sudo /usr/local/sbin/mentouji-activate-release` (sans argument)

Le workflow appelle ce script sans aucun argument ni donnée venue de GitHub. Il doit, dans l'ordre :

1. **Vérifier** `release.tar.gz` contre `release.tar.gz.sha256` ; refuser et conserver l'ancienne version en cas de différence.
2. **Extraire** dans `/opt/mentouji/releases/<date>-<sha>` (nom construit depuis `VERSION`, après validation du format).
3. **Sauvegarder la base** avant toute migration (dump daté, conservé hors du dossier de release).
4. **Appliquer les migrations** (`sudo /usr/local/sbin/mentouji-migrate`) ; s'arrêter au premier échec.
5. **Basculer** le lien `/opt/mentouji/current` vers la nouvelle release (changement atomique), en gardant la valeur précédente.
6. **Redémarrer** `mentouji-web` (3000) et `mentouji-backoffice` (3001).
7. **Contrôler la santé** : `GET /api/health` doit répondre 200 sur les deux services (local), avec quelques essais.
8. **Repli automatique** si une étape 4 à 7 échoue : relier `current` à la release précédente, redémarrer, recontrôler, journaliser, et sortir en **code non nul** (le job GitHub devient rouge).
9. **Conserver 5 releases** ; supprimer les plus anciennes sans toucher à la release active ni à la précédente.

### Les migrations ne sont pas annulées par le repli

Le repli remet l'ancien **code**, pas l'ancien schéma. Toute migration doit donc rester compatible avec la version précédente de l'application (ajouter avant de supprimer, ne pas renommer en un seul temps). La sauvegarde de l'étape 3 sert à une restauration manuelle décidée par un humain, jamais automatique.

### Retour arrière manuel

Relier `/opt/mentouji/current` à une release de `/opt/mentouji/releases/`, redémarrer les deux services, vérifier `/api/health`. Un déploiement manuel d'un ancien tag `vX.Y.Z` produit le même effet par le chemin normal.

## Données de test de la préproduction (fictives)

La préproduction déployée est vide (aucune catégorie, boutique, produit ni compte). Le dépôt fournit un jeu de **données fictives** : `supabase/seed/staging.sql` (idempotent) lancé par `scripts/seed-staging.mjs`, qui crée d'abord quatre comptes de test dans le service d'authentification : `vendeur1-fictif@example.test`, `vendeur2-fictif@example.test` (vendeurs Pro), `acheteur-fictif@example.test` (acheteur public) et `entreprise-fictif@example.test` (acheteur Business, organisation validée). Contenu : 4 catégories, 4 boutiques validées réparties sur 4 wilayas (Tizi Ouzou, Béjaïa, Biskra, Ghardaïa), 5 produits actifs et 8 articles (offres publiques, Business et prix dégressifs), stock, frais de livraison public et Business vers 9 wilayas, moyens de paiement (livraison, BaridiMob) et la durée de réservation du stock. Tout est marqué « (fictif) ». **Les montants (prix, frais de livraison) sont des valeurs de test arbitraires, sans valeur commerciale** : les vrais montants sont fixés par les vendeurs et le gestionnaire. Les fonctionnalités Business par drapeau (`business.quotes`, `business.rfq`) restent désactivées : les activer est un réglage du gestionnaire. Aucune photo n'est fournie (le réglage `product_photos_enforced` est à 0 par défaut).

**Lancer sur le VPS** (en tant que `deploy`, depuis une copie du dépôt à la version déployée, `psql` et `node` installés) :

```
export MENTOUJI_SEED_TARGET=staging
export SUPABASE_URL=https://api-dev.mentouji.com
export SERVICE_ROLE_KEY=…        # clé service_role de la préprod (jamais dans le dépôt)
export DATABASE_URL='postgres://…@localhost/…'   # base LOCALE du VPS
export SEED_PASSWORD='…'         # mot de passe des 10 comptes de test, 12 caractères minimum
node scripts/seed-staging.mjs
```

**Garde-fous** (vérifiés avant tout accès réseau ou base, sans contournement) : le drapeau `MENTOUJI_SEED_TARGET=staging` est obligatoire ; `SUPABASE_URL` doit être `https://api-dev.mentouji.com` (ou localhost pour un essai local) ; `DATABASE_URL` doit viser la machine locale ; le mot de passe vient de l'environnement (rien dans le dépôt, rien d'affiché). Toute autre cible est refusée avec le code 2. Ne jamais copier ce script ni cette commande vers la production.

**Rejeu** : la commande est rejouable telle quelle (mêmes identifiants fixes, mises à jour sans doublon, mot de passe des comptes remis à `SEED_PASSWORD`). Après une **remise à zéro** de la base : rejouer les migrations (`mentouji-migrate`), puis relancer la même commande (les comptes sont recréés), puis recréer l'administrateur.

**Administrateur** (à part, une seule fois, jamais par ce script) : créer le compte sur le site, puis sur le VPS `select iam.bootstrap_first_admin('<uuid du compte>');` (refuse s'il existe déjà un administrateur actif).

### Comment tester (parcours par rôle)

Tous les comptes ont le **même mot de passe** : la valeur de `SEED_PASSWORD` donnée par le propriétaire (jamais écrite dans le dépôt). Adresses : site `https://dev.mentouji.com`, back-office `https://admin-dev.mentouji.com`.

| Compte (e-mail fictif) | Rôle | Où | Parcours à suivre |
| --- | --- | --- | --- |
| *(sans compte)* | visiteur | site | accueil, catalogue, catégories, fiche produit avec photos, avis et questions, page confidentialité, inscription |
| `acheteur-fictif@example.test` | acheteur particulier | site | panier, commande simulée, mes commandes (5, à tous les états), suivi, avis sur une commande livrée, Mon compte |
| `entreprise-fictif@example.test` | Business (Restaurant Le Tassili) | site | catalogue pro avec prix par paliers, devis, appel d'offres ouvert avec 2 offres à comparer, commandes B2B |
| `vendeur1-fictif@example.test` | vendeur Pro (Olea Kabylie et Miellerie des Babors) | site `/vendeur/...` | boutique, produits et visuels, commandes à faire avancer, livraison, réponse à l'appel d'offres |
| `vendeur2-fictif@example.test` | vendeur Pro (autres boutiques) | site `/vendeur/...` | idem, boutiques d'autres wilayas |
| `manager-`, `comptable-`, `juriste-`, `support-`, `moderateur-`, `commercial-fictif@example.test` | équipe interne | back-office | tableau de bord, dossiers, modération, facturation, tickets, selon le rôle |
| administrateur | ADMIN | back-office | créé à part (`iam.bootstrap_first_admin`) |

Notes : les rôles internes exigent la **double authentification** : à la première connexion au back-office, chaque compte enregistre une application d'authentification (TOTP), puis saisit son code. Le jeu active aussi, sur la préproduction seulement, les drapeaux `business.rfq` et `business.quotes` pour pouvoir parcourir appels d'offres et devis ; `payments.online` reste désactivé (paiement simulé uniquement). Les visuels des produits sont des images unies générées par le script (aucune image réelle).

Vérifié : le jeu de données s'applique deux fois sans changer aucun total, le catalogue public le voit sans connexion, l'acheteur et l'entreprise fictifs remplissent un panier, et le script refuse les cibles interdites (`supabase/tests/staging-seed.test.ts`, avec un faux service d'authentification local). **Non exécuté** : sur le vrai service d'authentification et sur le VPS.

## Contrôle final côté GitHub

Après l'activation, le workflow exige HTTP 200 (6 essais espacés de 10 s) sur : le site (`/api/health`), le back-office (`/api/health`) et l'API Supabase (`/auth/v1/health`, avec l'en-tête `apikey` public). Un échec rend le job rouge, même si le repli du VPS a réussi : il faut regarder pourquoi.

## Routes de santé

`GET /api/health` existe dans `apps/web` et `apps/backoffice` : réponse `{"status":"ok","app":…,"version":…}`, sans appel à la base, sans secret, sans donnée personnelle, non mise en cache, et exclue du proxy de session.

## Réutilisation pour la production (plus tard)

Copier le workflow vers un environnement GitHub `production` distinct, **sans** déclenchement automatique : lancement manuel uniquement, tag `vX.Y.Z` obligatoire, relecteurs requis sur l'environnement, secrets et VPS propres à la production, et mêmes garde-fous (sauvegarde, repli, contrôle final). Rien de cela n'est mis en place ici ; la production reste soumise à l'autorisation expresse de Neo.

## Limites connues

- Non exécuté de bout en bout : aucun VPS ni secret n'existe côté GitHub à ce stade. Vérifié seulement : la construction autonome du site web et du back-office, le démarrage de leur `server.js` et la route de santé, en local, et la validité YAML du workflow.
- Le côté serveur (script d'activation, utilisateur `deploy`, sudoers restreint) n'est pas dans ce dépôt.
