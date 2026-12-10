# Recette mobile E1 — protocole de smoke tests

Statut : **préparé, exécution CI déclenchée à la demande** (voir « Résultats »). Aucun service payant, aucune publication store, aucun identifiant enregistré.
Les identifiants `dz.mentouji.app` / `dz.mentouji.pro` sont **validés par le propriétaire** (2026-12-10) mais **non enregistrés** nulle part.

> `expo export` seul n'est pas probant : il prouve que le bundle JS se construit, pas que l'application démarre. Ce protocole exécute l'application réelle.

## 1. Android — automatisé (runner GitHub Linux + émulateur)

Workflow : `.github/workflows/mobile-smoke.yml` (déclenché sur PR touchant le mobile, ou `workflow_dispatch`). APK release x86_64 (JS embarqué, signé debug, non distribué) installé sur un émulateur API 34 (Pixel 6, KVM). Script : `scripts/android-smoke.mjs`.

Scénario vérifié pour chaque app (acheteur `dz.mentouji.app`, vendeur `dz.mentouji.pro`) :

1. démarrage sans crash, bandeau « démonstrateur technique » visible (les écrans de démonstration ne se présentent pas comme authentifiés) ;
2. logo officiel affiché (image accessible) et navigation FR ;
3. bascule en arabe : textes arabes, **RTL natif** (1re entrée de navigation à droite de la dernière, bandeau aligné à droite) ;
4. **persistance de la langue** après arrêt forcé et relance ;
5. petit écran (540×960, 320 dpi) + police système à 130 % : pas de crash, pas de débordement horizontal ;
6. retour au français ; absence de `FATAL EXCEPTION` / ANR dans `logcat`.

Artefacts : captures `01-fr` … `05-fr-petit-ecran-police-130`, `results.json` (avec SHA testé), `logcat.txt` ; artefact nommé `android-smoke-<app>-<SHA>`.

Limites : polices vérifiées visuellement sur captures (pas d'assertion automatique sur la fonte) ; un seul émulateur ; pas de test tablette ni de vrais appareils.

## 2. Reproduction locale (Android, sans CI)

Prérequis : Android SDK + émulateur (ou appareil en mode développeur), JDK 17, `adb` dans le PATH.

```bash
pnpm install --frozen-lockfile && node scripts/sync-brand.mjs
cd apps/buyer-mobile            # ou apps/seller-mobile
pnpm exec expo prebuild --platform android --no-install --clean
(cd android && ./gradlew assembleRelease -PreactNativeArchitectures=x86_64 -x lint)   # arm64-v8a pour un appareil
adb install -r android/app/build/outputs/apk/release/app-release.apk
cd ../.. && node scripts/android-smoke.mjs dz.mentouji.app smoke-out/buyer-mobile "$(git rev-parse HEAD)"
```

Alternative interactive : `pnpm --filter @mentouji/buyer-mobile exec expo start` puis Expo Go / appareil, à parcourir à la main avec la même liste.

## 3. iOS — **non exécuté**

Le simulateur iOS exige un runner macOS ; les minutes macOS GitHub sont facturées au-delà du quota gratuit (et dépendent de l'offre du dépôt). Par prudence budgétaire il n'est **pas** exécuté ni configuré. Protocole manuel (Mac avec Xcode) :

```bash
cd apps/buyer-mobile && pnpm exec expo prebuild --platform ios --no-install --clean
pnpm exec expo run:ios --configuration Release     # simulateur iPhone SE puis iPhone 15 Pro Max
```

Mêmes points 1 à 6 ; captures via `xcrun simctl io booted screenshot`. Marquer chaque point « non exécuté » tant qu'il n'a pas été fait.

## 4. Résultats

Voir le commentaire de la PR #5 : SHA testé, statut de chaque job, artefacts. Toute ligne non exécutée y est déclarée « non exécuté ».
