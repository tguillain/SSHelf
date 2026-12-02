#!/bin/sh
# Compiles the Icon Composer icon into src-tauri/target/app-icon/Assets.car.
#
# The release bundles this file itself (see tauri.release.conf.json) instead of
# letting the Tauri bundler run actool: the bundler adds options such as
# --accent-color that crash Xcode 26's actool on an Icon Composer icon.
# CI runs this script too, so an icon the runner's Xcode can't read fails on
# the pull request instead of in a release.
set -eu

out=src-tauri/target/app-icon
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R src-tauri/icons/SSHelf.icon "$work/Icon.icon"
rm -rf "$out"
mkdir -p "$out"

xcrun actool --version | grep -A1 short-bundle-version | tail -1
xcrun actool "$work/Icon.icon" \
  --compile "$out" \
  --output-format human-readable-text \
  --notices --warnings \
  --output-partial-info-plist "$work/partial.plist" \
  --app-icon Icon \
  --include-all-app-icons \
  --enable-on-demand-resources NO \
  --development-region en \
  --target-device mac \
  --minimum-deployment-target 10.13 \
  --platform macosx

test -s "$out/Assets.car"
echo "Compiled $out/Assets.car"
