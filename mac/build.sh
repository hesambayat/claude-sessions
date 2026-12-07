#!/bin/sh
# Builds Sessions.app into mac/build/. The app carries its own copy of the server and page,
# taken from the folder above, so rebuild after changing them, and its own Node.
#   sh mac/build.sh
set -eu
cd "$(dirname "$0")"

swift build -c release
app=build/Sessions.app
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/server"
cp "$(swift build -c release --show-bin-path)/SessionsBoard" "$app/Contents/MacOS/"
cp Info.plist "$app/Contents/"
# The app's version is package.json's, so a release bumps it in one place.
version=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' ../package.json)
plutil -replace CFBundleShortVersionString -string "$version" "$app/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$version" "$app/Contents/Info.plist"
# The app icon (IDLE), drawn by icon.swift at every size macOS asks for, plus the LIVE and
# IDLE pictures the app switches its Dock icon between.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
icons="$tmp/AppIcon.iconset"
mkdir -p "$icons"
swift icon.swift idle "$icons/icon_512x512@2x.png" >/dev/null
cp "$icons/icon_512x512@2x.png" "$app/Contents/Resources/IconIdle.png"
swift icon.swift live "$app/Contents/Resources/IconLive.png" >/dev/null
for size in 16 32 128 256 512; do
  sips -z $size $size "$icons/icon_512x512@2x.png" --out "$icons/icon_${size}x${size}.png" >/dev/null
  if [ $size -lt 512 ]; then
    sips -z $((size * 2)) $((size * 2)) "$icons/icon_512x512@2x.png" --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
  fi
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/AppIcon.icns"
cp -R ../server.js ../package.json ../server ../lib ../public "$app/Contents/Resources/server/"
# Node goes inside, so the app runs on a Mac without it: the build machine's own `node` (or
# CS_NODE_BIN), so the app runs on that machine's kind of Mac (Apple silicon or Intel) only.
# Its licence goes along. Signed ad hoc like the app, which also drops its hardened runtime.
node=${CS_NODE_BIN:-$(command -v node)}
cp "$node" "$app/Contents/MacOS/node"
[ -f "$(dirname "$node")/../LICENSE" ] && cp "$(dirname "$node")/../LICENSE" "$app/Contents/Resources/node-LICENSE"
codesign --force --sign - "$app/Contents/MacOS/node"
# Signed for this Mac only (ad hoc): enough to run it here and to register it as a login item.
codesign --force --sign - "$app"
echo "Built $(pwd)/$app"
