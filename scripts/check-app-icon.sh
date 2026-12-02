#!/bin/sh
# Compiles the Icon Composer icon the way the Tauri bundler does, so an icon
# that this Xcode's actool can't read fails here instead of in a release.
set -eu

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R src-tauri/icons/SSHelf.icon "$work/Icon.icon"
mkdir "$work/out"

xcrun actool --version | grep -A1 short-bundle-version | tail -1
xcrun actool "$work/Icon.icon" \
  --compile "$work/out" \
  --output-format human-readable-text \
  --notices --warnings \
  --output-partial-info-plist "$work/out/assetcatalog_generated_info.plist" \
  --app-icon Icon \
  --include-all-app-icons \
  --enable-on-demand-resources NO \
  --development-region en \
  --target-device mac \
  --minimum-deployment-target 10.15 \
  --platform macosx

test -s "$work/out/Assets.car"
echo "Assets.car compiled"
