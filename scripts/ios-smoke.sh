#!/usr/bin/env bash
# Smoke test iOS (simulateur) : bash scripts/ios-smoke.sh <dossier-app> <bundle-id> <dossier-sortie> [sha]
# Exécuté : compilation native Release, installation, démarrage, stabilité (processus vivant, aucun rapport de crash), captures sur 2 tailles d'iPhone.
# NON exécuté ici : interactions (bascule de langue, persistance, RTL) — le simulateur n'offre pas de pilotage tactile sans outil UI tiers.
set -euo pipefail
APP_DIR="$1"; BUNDLE="$2"; OUT="$3"; SHA="${4:-inconnu}"
mkdir -p "$OUT"
cd "$APP_DIR"
pnpm exec expo prebuild --platform ios --no-install --clean
cd ios
pod install
WS=$(ls -d *.xcworkspace | head -1); SCHEME="${WS%.xcworkspace}"
xcodebuild -workspace "$WS" -scheme "$SCHEME" -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath build \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=YES EXCLUDED_ARCHS=x86_64 \
  CODE_SIGNING_ALLOWED=NO COMPILER_INDEX_STORE_ENABLE=NO build > "$OUT/xcodebuild.log" 2>&1 || {
  echo "== erreurs xcodebuild =="; grep -E "error:|fatal|failed" "$OUT/xcodebuild.log" | head -40; tail -n 15 "$OUT/xcodebuild.log"; exit 1; }
APP=$(find build/Build/Products -name '*.app' -maxdepth 3 | head -1)
echo "Application : $APP"
RESULTS="$OUT/results.txt"; : > "$RESULTS"
echo "sha=$SHA bundle=$BUNDLE" >> "$RESULTS"
for DEV in "iPhone SE (3rd generation)" "iPhone 15 Pro Max"; do
  UDID=$(xcrun simctl list devices available | grep -F "$DEV (" | head -1 | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/')
  if [ -z "$UDID" ]; then echo "SKIP: $DEV indisponible" | tee -a "$RESULTS"; continue; fi
  xcrun simctl boot "$UDID" || true
  xcrun simctl bootstatus "$UDID" -b
  xcrun simctl install "$UDID" "$APP"
  xcrun simctl launch "$UDID" "$BUNDLE"
  sleep 12
  NAME=$(echo "$DEV" | tr -c 'A-Za-z0-9' '_')
  xcrun simctl io "$UDID" screenshot "$OUT/$NAME.png"
  if xcrun simctl spawn "$UDID" launchctl list | grep -q "$BUNDLE"; then
    echo "OK  $DEV : application démarrée et toujours active après 12 s" | tee -a "$RESULTS"
  else
    echo "ECHEC $DEV : application arrêtée" | tee -a "$RESULTS"; exit 1
  fi
  if ls ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -qi "$SCHEME"; then
    echo "ECHEC $DEV : rapport de crash présent" | tee -a "$RESULTS"; exit 1
  fi
  xcrun simctl shutdown "$UDID" || true
done
