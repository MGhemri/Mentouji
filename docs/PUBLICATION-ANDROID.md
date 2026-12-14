# Publication Android : test fermé Google Play (préparation)

Rien n'est publié ni enregistré sur un store par ce dépôt. Ce document décrit ce qui est prêt et ce que le propriétaire fait lui-même.

## Applications et versions de départ

| Application | Identifiant | Dossier | versionName | versionCode |
| --- | --- | --- | --- | --- |
| Mentouji (acheteur : Public et Business) | `dz.mentouji.app` | `apps/buyer-mobile` | 0.0.1 | 1 |
| Mentouji Pro (vendeur) | `dz.mentouji.pro` | `apps/seller-mobile` | 0.0.1 | 1 |

Les versions sont **indépendantes** : chaque application a son propre `app.json` (`version`, `android.versionCode`, `ios.buildNumber`) et son propre `package.json`. On met à jour l'une sans toucher l'autre. Règle : à chaque envoi vers Google Play, `versionCode` doit augmenter d'au moins 1 (entier, jamais réutilisé) ; `version` suit le format `x.y.z`. `scripts/check-mobile-versions.mjs` (exécuté en CI) vérifie le format, la cohérence entre `app.json` et `package.json` et les identifiants.

## Clé d'envoi (à faire par le propriétaire)

Le dépôt ne contient aucune clé. Générer la clé d'envoi sur une machine personnelle (un fichier pour les deux applications, ou un par application) :

```bash
keytool -genkeypair -v -keystore mentouji-upload.keystore -alias mentouji-upload \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 mentouji-upload.keystore   # valeur du premier secret ci-dessous
```

Conserver le fichier et ses mots de passe en lieu sûr (une copie hors ligne) : une clé d'envoi perdue ne se remplace qu'en passant par le support Google. Puis créer ces **secrets du dépôt GitHub** (Settings, Secrets and variables, Actions) :

| Secret | Contenu |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | le keystore encodé en base64 |
| `ANDROID_KEYSTORE_PASSWORD` | mot de passe du keystore |
| `ANDROID_KEY_ALIAS` | alias (par exemple `mentouji-upload`) |
| `ANDROID_KEY_PASSWORD` | mot de passe de la clé |

**Décision du propriétaire (13/12) : une seule clé d'envoi pour les deux applications.** Le workflow lit donc un seul jeu de secrets.

## Construire l'AAB signé

**Connexion au serveur (variables de dépôt, pas des secrets : la clé anon est publique par conception).** Sans elles, l'application sort en mode démonstration (bandeau et données fictives). À créer dans Settings, Secrets and variables, Actions, onglet *Variables* : `EXPO_PUBLIC_SUPABASE_URL` (préproduction : `https://api-dev.mentouji.com`), `EXPO_PUBLIC_SUPABASE_ANON_KEY` (clé anon publique de la préproduction, la même valeur que `NEXT_PUBLIC_SUPABASE_ANON_KEY` de l'environnement `staging`) et `EXPO_PUBLIC_WEB_URL` (`https://dev.mentouji.com`). Le workflow échoue avant toute construction si l'une manque ou n'est pas en https, et les transmet à `expo prebuild` et à `bundleRelease` (Metro les intègre au bundle). Ne jamais y mettre la clé `service_role`.

Workflow manuel `.github/workflows/android-release.yml` (Actions, « Android AAB signé », choisir `buyer-mobile` ou `seller-mobile`). Il refuse de démarrer si un secret ou une variable d'API manque, signe via le plugin `scripts/with-android-release-signing.js` (variables d'environnement uniquement), vérifie que l'AAB n'est pas signé en débogage, puis dépose l'AAB en artefact (14 jours). Le déposer ensuite à la main sur la piste de test fermé de la fiche Play Console. Aucun envoi automatique.

Sans les variables de signature (smokes CI, développement), le plugin ne change rien et la signature de débogage reste utilisée.

**Non exécuté** : le workflow n'a jamais tourné (secrets absents) ; la modification du `build.gradle` par le plugin a été vérifiée localement sur le projet généré par `expo prebuild`, pas la signature elle-même. Signature Play (re-signature par Google au premier envoi), fiches de store, politique de confidentialité et questionnaires de contenu : à la charge du propriétaire.

## Compatibilité de l'API avec les anciennes versions

Les deux applications évolueront séparément et des anciennes versions resteront installées. Règles à respecter pour tout changement serveur :

1. Les routes `/v1` et les fonctions RPC appelées par les applications ne changent que de façon **additive** : nouveaux champs ou paramètres optionnels, jamais de suppression, de renommage ni de changement de type.
2. Un comportement incompatible passe par une nouvelle route ou fonction, l'ancienne restant servie pendant une période de dépréciation annoncée.
3. Les migrations conservent les chemins hérités (exemple : `address_upsert` reste disponible à côté de `address_save`).
4. Une application plus ancienne doit tolérer les champs inconnus dans les réponses.

Limite : aucun test automatique de compatibilité entre versions d'applications n'existe encore. Un blocage de version minimale côté serveur n'est pas implémenté.
