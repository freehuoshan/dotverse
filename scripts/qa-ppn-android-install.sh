#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 ]]; then
  printf 'Usage: %s <adb-serial> <vanilla-debug.apk> <ppn-assets-dir>\n' "$0" >&2
  exit 2
fi
serial=$1
apk=$(realpath "$2")
assets=$(realpath "$3")/dotverse-ppn
sdk=${ANDROID_HOME:-$HOME/Android/Sdk}
build_tools=${DOTVERSE_ANDROID_BUILD_TOOLS:-$sdk/build-tools/35.0.0}
package=dev.dotverse.ppn.debug

[[ -f "$apk" && -x "$build_tools/aapt" && -x "$build_tools/apksigner" ]]
"$build_tools/apksigner" verify "$apk"
metadata=$("$build_tools/aapt" dump badging "$apk")
[[ "$metadata" == "package: name='$package'"* ]]
[[ "$metadata" == *"native-code: 'arm64-v8a'"* ]]
for name in previewnet.json previewnet.link config.json; do
  unzip -p "$apk" "assets/dotverse-ppn/$name" | cmp - "$assets/$name"
done
node "$(dirname "$0")/qa-ppn-health.mjs"
[[ $(adb -s "$serial" get-state) == device ]]
[[ $(adb -s "$serial" shell getprop ro.product.cpu.abi) == arm64-v8a ]]
for port in 8090 8092 10000 10010 10020 10030 10040 15180; do
  adb -s "$serial" reverse "tcp:$port" "tcp:$port"
done
adb -s "$serial" install -r "$apk"
activity=$(adb -s "$serial" shell cmd package resolve-activity --brief \
  -a android.intent.action.MAIN -c android.intent.category.LAUNCHER "$package")
activity=${activity##*$'\n'}
[[ "$activity" == "$package/"* ]]
adb -s "$serial" shell am start -W -n "$activity"
