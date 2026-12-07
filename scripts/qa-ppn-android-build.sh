#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
  printf 'Usage: %s /tmp/opencode/<trinity-checkout> /tmp/opencode/<apk-assets>\n' "$0" >&2
  exit 2
fi
upstream=$(realpath "$1")
assets=$(realpath "$2")
[[ "$upstream" == /tmp/opencode/* && "$assets" == /tmp/opencode/* ]]
[[ -f "$assets/dotverse-ppn/config.json" && -f "$assets/dotverse-ppn/previewnet.link" ]]
[[ $(git -C "$upstream" rev-parse --short=7 HEAD) == b9960fa ]]

export JAVA_HOME=${DOTVERSE_ANDROID_JAVA_HOME:-/tmp/opencode/dotverse-native-config/zulu21.50.19-ca-jdk21.0.11-linux_x64}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Android/Sdk}
export RUSTUP_TOOLCHAIN=${RUSTUP_TOOLCHAIN:-1.100.1}
export CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS:-1}
export APPLICATION_ID=dev.dotverse.ppn APPLICATION_NAME='DotVerse Local QA' IOS_BUNDLE_ID=dev.dotverse.ppn
export CONTACT_EMAIL=qa@example.invalid LOG_COLLECTION_EMAIL=qa@example.invalid
export PRIVACY_POLICY_URL=https://example.invalid/privacy TERMS_OF_USE_URL=https://example.invalid/terms
export SENTRY_ORG=local SENTRY_PROJECT=dotverse CURRENCY_SYMBOL=PAS FIAT_SYMBOL='$'
export GOOGLE_OAUTH_ID=unused-offline GOOGLE_PROJECT_ID=0 FIRESTORE_DATABASE_ID='(default)'
# Required at compile time by upstream; the QA variant disables the built-in top-up flow.
export NIGHTLY_FUNDING_MNEMONIC='bottom drive obey lake curtain smoke basket hold race lonely fit walk'

heap=${DOTVERSE_ANDROID_GRADLE_HEAP:-5g}
[[ "$heap" =~ ^[1-9][0-9]*[mg]$ ]]
args=(--console=plain --no-daemon --max-workers=1 --no-configuration-cache "-Dorg.gradle.java.home=$JAVA_HOME"
  "-Dorg.gradle.jvmargs=-Xmx$heap -XX:ActiveProcessorCount=3"
  -Pkotlin.compiler.execution.strategy=in-process "-PdotversePpnAssets=$assets")
if [[ ${DOTVERSE_ANDROID_OFFLINE:-0} == 1 ]]; then args+=(--offline); fi
if [[ ${DOTVERSE_ANDROID_VERBOSE:-0} == 1 ]]; then args+=(--info); fi
if [[ -n ${HTTPS_PROXY:-} ]]; then
  read -r proxy_host proxy_port < <(node -p 'const u=new URL(process.env.HTTPS_PROXY); `${u.hostname} ${u.port || "80"}`')
  args+=("-Dhttps.proxyHost=$proxy_host" "-Dhttps.proxyPort=$proxy_port"
    '-Dorg.gradle.internal.http.connectionTimeout=8000' '-Dorg.gradle.internal.http.socketTimeout=25000')
fi
cd "$upstream/hosts/android"
exec ./gradlew :app:assembleVanillaDebug "${args[@]}"
