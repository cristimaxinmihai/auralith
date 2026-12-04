#!/bin/bash
# Usage: curl -fsSL https://raw.githubusercontent.com/cristimaxinmihai/auralith/main/tools/build-upload.sh | bash -s <repo> <version>
# Downloads a game from GitHub, builds it with Xcode and uploads the build to App Store Connect.
set -eo pipefail
REPO="$1"; VER="$2"
if [ -z "$REPO" ] || [ -z "$VER" ]; then echo "Folosire: ... | bash -s <repo> <versiune>   ex: bash -s knotto 1.1"; exit 1; fi
say(){ printf "\n\033[1;36m==> %s\033[0m\n" "$1"; }
fail(){ printf "\n\033[1;31mEROARE: %s\033[0m\n" "$1"; exit 1; }
[ -d /Applications/Xcode.app ] && export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
command -v xcodebuild >/dev/null || fail "Xcode nu e instalat."
command -v npm >/dev/null || fail "Node/npm nu e instalat."

# Team ID: taken from your existing Xcode projects (the ones you already built)
TEAM=$(grep -rhoE 'DEVELOPMENT_TEAM = [A-Z0-9]{10}' ~/Downloads/*/ios/App/App.xcodeproj/project.pbxproj ~/Downloads/*/*/ios/App/App.xcodeproj/project.pbxproj ~/*/ios/App/App.xcodeproj/project.pbxproj 2>/dev/null | head -1 | awk '{print $3}')
[ -n "$TEAM" ] || fail "Nu am găsit Team ID în proiectele tale Xcode vechi."
say "Team ID: $TEAM"

DIR="$HOME/ClaudeBuilds/$REPO-$VER-$(date +%m%d-%H%M)"
mkdir -p "$HOME/ClaudeBuilds"
say "1/6 Pregătesc $REPO în $DIR"
# Source: the ZIP you downloaded from GitHub in Safari (Code -> Download ZIP), else git clone
SRC=""
# newest folder in Downloads named like <repo>-main, <repo>-main 2, <repo>-main (1)... that contains package.json
for c in $(ls -dt "$HOME/Downloads/$REPO-main"* 2>/dev/null | tr '\n' '\t' | tr ' ' '\001'); do
  c=$(echo "$c" | tr '\001' ' ')
  if [ -d "$c" ]; then
    [ -f "$c/package.json" ] && SRC="$c" && break
    [ -f "$c/$REPO-main/package.json" ] && SRC="$c/$REPO-main" && break
  elif [[ "$c" == *.zip ]]; then
    rm -rf "$DIR.zip"; mkdir -p "$DIR.zip"
    (cd "$DIR.zip" && unzip -q "$c") && SRC=$(dirname "$(ls -d "$DIR.zip"/*/package.json | head -1)") && break
  fi
done
if [ -n "$SRC" ]; then
  echo "Folosesc: $SRC"; mkdir -p "$DIR" && cp -R "$SRC"/. "$DIR"/
else
  git clone --depth 1 "https://github.com/cristimaxinmihai/$REPO" "$DIR" \
   || fail "Nu găsesc jocul. Pe GitHub (Safari) deschide repo-ul $REPO -> Code -> Download ZIP, apoi rulează din nou comanda."
fi
cd "$DIR"
[ -f package.json ] || fail "Repo-ul nu are package.json (joc vechi - spune-i lui Claude)."

say "2/6 npm install"
npm install --no-audit --no-fund

say "3/6 Creez proiectul iOS"
FRESH=0
if [ -d ios/App/App.xcodeproj ]; then echo "Proiect iOS existent - îl folosesc"; else npx cap add ios; FRESH=1; fi
node ios-setup.js
npx cap sync ios

PBX=ios/App/App.xcodeproj/project.pbxproj
say "4/6 Versiune $VER, iconiță"
BUILD=$(date +%y%m%d%H%M)
sed -i '' -E "s/MARKETING_VERSION = [^;]+;/MARKETING_VERSION = $VER;/g; s/CURRENT_PROJECT_VERSION = [^;]+;/CURRENT_PROJECT_VERSION = $BUILD;/g; s/TARGETED_DEVICE_FAMILY = [^;]+;/TARGETED_DEVICE_FAMILY = 1;/g" "$PBX"
ICON=$(ls *-icon.png 2>/dev/null | head -1 || true)
if [ -z "$ICON" ] && [ -f "$HOME/Downloads/$REPO-icon.png" ]; then ICON="$HOME/Downloads/$REPO-icon.png"; fi
BID=$(node -p "require('./capacitor.config.json').appId" 2>/dev/null || true)
if [ -z "$ICON" ] && [ "$FRESH" = 1 ] && [ -n "$BID" ]; then
  # Fresh project: reuse the icon from the Xcode project you used before for this same app
  for P in $(grep -rlsF --include=project.pbxproj "PRODUCT_BUNDLE_IDENTIFIER = $BID;" "$HOME/Downloads" "$HOME/Desktop" "$HOME/Documents" "$HOME"/*/ios 2>/dev/null | grep -v ClaudeBuilds | tr ' ' '\001' || true); do
    P=$(echo "$P" | tr '\001' ' ')
    D="$(dirname "$(dirname "$P")")/App/Assets.xcassets/AppIcon.appiconset"
    C=$(ls -S "$D"/*.png 2>/dev/null | head -1 || true)
    if [ -n "$C" ]; then ICON="$C"; echo "Iconița luată din proiectul vechi: $C"; break; fi
  done
  [ -n "$ICON" ] || fail "Nu găsesc iconița jocului. Pune poza iconiței (1024x1024) în Downloads cu numele $REPO-icon.png și rulează din nou."
fi
ICONDIR=ios/App/App/Assets.xcassets/AppIcon.appiconset
if [ -n "$ICON" ] && [ -d "$ICONDIR" ]; then
  T=$(ls "$ICONDIR"/*.png 2>/dev/null | head -1 || true)
  [ -n "$T" ] || T="$ICONDIR/AppIcon-512@2x.png"
  sips -s format png "$ICON" --out "$T" >/dev/null && sips -z 1024 1024 "$T" >/dev/null && echo "Iconiță: $ICON"
fi
grep -o "PRODUCT_BUNDLE_IDENTIFIER = [^;]*" "$PBX" | head -1 || true

say "5/6 Archive (durează 2-5 minute)"
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath build/App.xcarchive \
  DEVELOPMENT_TEAM="$TEAM" CODE_SIGN_STYLE=Automatic -allowProvisioningUpdates archive -quiet \
  || fail "Archive a eșuat. Trimite-i lui Claude o poză cu ultimele rânduri roșii."

say "6/6 Urc build-ul în App Store Connect"
cat > build/ExportOptions.plist <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>destination</key><string>upload</string>
<key>teamID</key><string>$TEAM</string>
<key>signingStyle</key><string>automatic</string>
<key>uploadSymbols</key><true/>
</dict></plist>
PL
xcodebuild -exportArchive -archivePath build/App.xcarchive -exportOptionsPlist build/ExportOptions.plist \
  -exportPath build/export -allowProvisioningUpdates \
  || fail "Upload-ul a eșuat. Trimite-i lui Claude o poză cu ultimele rânduri."

printf "\n\033[1;32m✅ GATA: %s %s (build %s) e urcat în App Store Connect.\nApple îl procesează 5-15 minute. Spune-i lui Claude „gata”.\033[0m\n" "$REPO" "$VER" "$BUILD"
