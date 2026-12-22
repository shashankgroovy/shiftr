#!/usr/bin/env bash
set -euo pipefail

signed=false
if [[ -n "$SIGNING_P12$SIGNING_PASSWORD$SHIFTR_APP_IDENTITY$SHIFTR_INSTALLER_IDENTITY$APPLE_ID$TEAM_ID$APP_PASSWORD" ]]; then
  : "${SIGNING_P12:?}" "${SIGNING_PASSWORD:?}" "${SHIFTR_APP_IDENTITY:?}" "${SHIFTR_INSTALLER_IDENTITY:?}"
  : "${APPLE_ID:?}" "${TEAM_ID:?}" "${APP_PASSWORD:?}"
  keychain="$RUNNER_TEMP/shiftr.keychain-db"
  password=$(openssl rand -hex 32)
  security create-keychain -p "$password" "$keychain"
  trap 'rm -f "$RUNNER_TEMP/signing.p12"; security delete-keychain "$keychain"' EXIT
  security unlock-keychain -p "$password" "$keychain"
  security list-keychains -d user -s "$keychain"
  printf '%s' "$SIGNING_P12" | base64 -D > "$RUNNER_TEMP/signing.p12"
  security import "$RUNNER_TEMP/signing.p12" -k "$keychain" -P "$SIGNING_PASSWORD" -T /usr/bin/codesign -T /usr/bin/pkgbuild
  security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
  signed=true
else
  echo "::warning::No Developer ID credentials. Building unsigned test packages."
fi

for arch in aarch64 x86_64; do
  "$RUNNER_TEMP/$arch/bin/python" packaging/build.py macos
done
for pkg in dist/Shiftr-macOS-{arm64,x86_64}.pkg; do
  pkgutil --payload-files "$pkg" | grep -F 'Mozilla/NativeMessagingHosts/shiftr_helper.json'
  if [[ "$signed" == true ]]; then
    xcrun notarytool submit "$pkg" --apple-id "$APPLE_ID" --team-id "$TEAM_ID" --password "$APP_PASSWORD" --wait
    xcrun stapler staple "$pkg"
    spctl --assess --type install -vv "$pkg"
  fi
done
echo "signed=$signed" >> "$GITHUB_OUTPUT"
