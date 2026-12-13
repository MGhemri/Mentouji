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

## 3. iOS — simulateur sur runner macOS GitHub (gratuit pour un dépôt public)
Workflow `.github/workflows/mobile-smoke-ios.yml`, script `scripts/ios-smoke.sh` : `expo prebuild`, `pod install`, `xcodebuild` Release pour simulateur (sans signature), installation, démarrage, vérification que l'application reste active 12 s, captures sur le plus petit et le plus grand iPhone disponibles. **Exécuté et vert** pour les deux apps.

**Non exécuté sur iOS** : bascule FR/AR, persistance, RTL natif, navigation (le simulateur ne permet pas de toucher l'écran sans outil UI tiers). Pistes gratuites : XCUITest ou Maestro épinglé ; à traiter en E2.6. Si le dépôt devient privé, les minutes macOS sont facturées : à revérifier avant.

Reproduction locale (Mac avec Xcode) :

```bash
cd apps/buyer-mobile && pnpm exec expo prebuild --platform ios --no-install --clean
cd ios && pod install && xcodebuild -workspace Mentouji.xcworkspace -scheme Mentouji -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

## 4. Appareils physiques — non exécuté
Protocole à dérouler à la main sur au moins un Android et un iPhone réels : installation d'un build interne, FR puis AR (RTL), persistance après fermeture forcée, polices, logo, réseau lent/coupé, rotation, tailles d'écran, accessibilité (TalkBack/VoiceOver). Chaque ligne reste « non exécuté » tant qu'elle n'est pas cochée dans la PR.

## 5. Cause racine des erreurs Gradle/Xcode rencontrées
`react-native` 0.89 dépassait la matrice Expo SDK 58 (0.88.2) : les gabarits natifs générés par `expo prebuild` ne correspondaient plus (`fabricEnabled` introuvable sous Android, `AppDelegate` non compatible sous iOS). Correction durable : versions alignées sur `expo/bundledNativeModules.json`. Un échec intermittent distinct du portail de plugins Gradle et des boîtes « isn't responding » de l'émulateur CI est absorbé par des tentatives et une tolérance explicites, signalées dans les journaux.

## 6. Résultats
Voir le commentaire de la PR #5 : SHA testé, statut de chaque job, artefacts (captures, `results.json`, `logcat.txt`).
