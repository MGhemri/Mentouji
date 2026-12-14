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

## 7. Recette métier sur pile de développement réelle (issue #13, point 06)

**Statut : NON EXÉCUTÉE.** Les smokes CI (sections 1 et 6) tournent en mode démonstration, sans connexion : les écrans connectés (compte, boutique, panier, commande, suivi) n'y sont pas exercés. Rien de ce qui suit ne doit être présenté comme validé tant que la colonne « Résultat » n'est pas remplie par une personne sur appareil.

Environnement : pile Supabase locale ou de test (jamais la production), comptes fictifs, aucune donnée personnelle réelle, paiement simulé uniquement. Appareil physique Android et iPhone si possible, plus un émulateur pour les petites tailles.

| # | Scénario | App | Attendu | Résultat |
| --- | --- | --- | --- | --- |
| 1 | Inscription, connexion, déconnexion, relance de l'app | acheteur et Pro | session conservée après relance (stockage sécurisé), effacée à la déconnexion ; ancien jeton migré puis effacé | non exécuté |
| 2 | Public et Business dans la même app (sélecteur), Pro séparée | acheteur / Pro | Business bleu seulement après validation d'organisation | non exécuté |
| 3 | Création de boutique, de produit, SKU | Pro | produit en brouillon | non exécuté |
| 4 | Photos : caméra, galerie, refus de permission, envoi, reprise après coupure | Pro | permission caméra demandée au moment de l'usage, refus géré ; objet réellement stocké ; produit refusé sans étiquette si le contrôle est actif | non exécuté |
| 5 | Stock, modération (back-office), publication | Pro + back-office | produit visible après validation | non exécuté |
| 6 | Panier, adresse wilaya puis commune, devis de livraison, changement rapide d'adresse | acheteur | pas de devis périmé, bouton bloqué hors zone ou inconnu, pas de double commande | non exécuté |
| 7 | Commande, suivi, avis, ticket | acheteur | statuts cohérents | non exécuté (avis et tickets : écrans mobiles non faits) |
| 8 | Arabe, RTL, petit écran, police 130 % | les deux | pas de débordement | partiellement couvert par les smokes CI (hors connecté) |
| 9 | Réseau lent ou coupé, erreurs serveur | les deux | message clair, « Réessayer » relance réellement | non exécuté |

Protocole sur appareil physique : installer l'APK ou le build de développement signé débogage (jamais un identifiant de store), pointer l'app vers la pile de test via les variables publiques d'environnement, dérouler le tableau, consigner pour chaque ligne la date, l'appareil, la version Android/iOS, le SHA et une capture ; tout écart devient un ticket. Limites connues : pas de test iOS physique ni de notifications poussées.
