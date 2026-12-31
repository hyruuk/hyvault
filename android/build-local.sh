#!/usr/bin/env bash
# Build the personal Android widget on Linux x86_64 without system-wide installs.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
[[ $(uname -sm) == 'Linux x86_64' ]] || { echo "Use Android Studio on this platform."; exit 1; }
if [[ ${1:-} == --publish ]]; then
    repo=${2:?"Add the repository of your vault: --publish owner/my-vault"}
    [[ $(gh repo view "$repo" --json isPrivate --jq .isPrivate) == true ]] || { echo "$repo must be a private repository" >&2; exit 1; }
fi
cache="${XDG_CACHE_HOME:-$HOME/.cache}/vault-today"
mkdir -p "$cache"
work=$(mktemp -d "$cache/build-XXXXXX")
trap 'rm -rf "$work"' EXIT
download() {
    curl --fail --location --silent --show-error --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 20 "$1" -o "$2"
}
verify_file() {
    local cmd=sha256sum
    if [[ $1 =~ ^[0-9a-f]{40}$ ]]; then cmd=sha1sum
    elif ! [[ $1 =~ ^[0-9a-f]{64}$ ]]; then echo "Missing checksum." >&2; exit 1; fi
    printf '%s  %s\n' "$1" "$2" | "$cmd" --check
}
export JAVA_HOME="$cache/jdk17"
if [[ ! -x "$JAVA_HOME/bin/javac" ]]; then
    echo "Downloading Temurin JDK 17..."
    download 'https://api.adoptium.net/v3/assets/latest/17/hotspot?architecture=x64&image_type=jdk&os=linux&vendor=eclipse' "$work/jdk.json"
    info=$(python3 -c 'import json,sys; p=json.load(open(sys.argv[1]))[0]["binary"]["package"]; print(p["link"],p["checksum"])' "$work/jdk.json")
    read -r url digest <<<"$info"
    [[ $url == https://github.com/adoptium/* ]]
    download "$url" "$work/jdk.tar.gz"
    verify_file "$digest" "$work/jdk.tar.gz"
    mkdir "$work/jdk"
    tar -xzf "$work/jdk.tar.gz" --strip-components=1 -C "$work/jdk"
    mv "$work/jdk" "$JAVA_HOME"
fi
export PATH="$JAVA_HOME/bin:$PATH"
if [[ ! -x "$cache/gradle-8.9/bin/gradle" ]]; then
    echo "Downloading Gradle 8.9..."
    download https://services.gradle.org/distributions/gradle-8.9-bin.zip "$work/gradle.zip"
    verify_file d725d707bfabd4dfdc958c624003b3c80accc03f7037b5122c4b1d0ef15cecab "$work/gradle.zip"
    unzip -q "$work/gradle.zip" -d "$work"
    mv "$work/gradle-8.9" "$cache/"
fi
export ANDROID_HOME="$cache/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
manager="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
if [[ ! -x "$manager" ]]; then
    echo "Downloading Android SDK command line tools..."
    download https://dl.google.com/android/repository/repository2-1.xml "$work/repo.xml"
    info=$(python3 - "$work/repo.xml" <<'PY'
import sys, xml.etree.ElementTree as ET
root=ET.parse(sys.argv[1]).getroot()
for tag in root.iter():
    tag.tag=tag.tag.split('}')[-1]
tools=root.find(".//remotePackage[@path='cmdline-tools;latest']")
archive=tools.find(".//archive[host-os='linux']/complete")
print(archive.findtext('url'),archive.findtext('checksum'))
PY
)
    read -r file digest <<<"$info"
    [[ $file =~ ^commandlinetools-linux-[0-9]+_latest.zip$ ]]
    download "https://dl.google.com/android/repository/$file" "$work/sdk.zip"
    verify_file "$digest" "$work/sdk.zip"
    unzip -q "$work/sdk.zip" -d "$work"
    mkdir -p "$ANDROID_HOME/cmdline-tools"
    mv "$work/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
fi
if [[ ! -d ../app/node_modules ]]; then (cd ../app && npm ci); fi
(cd ../app && npm run app)
# Let the owner review any required SDK license before installing.
"$manager" --sdk_root="$ANDROID_HOME" 'platforms;android-35' 'build-tools;34.0.0' 'platform-tools'
# Build in a temporary copy, so that a private package name never changes the sources.
app_id=${HYVAULT_APP_ID:-org.hyvault.today}
[[ $app_id =~ ^[a-z][a-z0-9]*\.[a-z][a-z0-9]*\.today$ ]] || { echo "HYVAULT_APP_ID must look like org.example.today" >&2; exit 1; }
mkdir "$work/android"
cp -r build.gradle settings.gradle src checks pages "$work/android/"
if [[ $app_id != org.hyvault.today ]]; then
    grep -rl 'org\.hyvault\.today' "$work/android" | xargs sed -i "s/org\.hyvault\.today/$app_id/g"
fi
"$cache/gradle-8.9/bin/gradle" --no-daemon -p "$work/android" ${HYVAULT_TEST_GITHUB:+-PgithubApi="$HYVAULT_TEST_GITHUB"} assembleDebug
mkdir -p "$PWD/build/outputs/apk/debug"
apk="$PWD/build/outputs/apk/debug/$app_id.apk"
cp "$(find "$work/android/build/outputs/apk/debug" -name '*-debug.apk' -print -quit)" "$apk"
test -s "$apk"
"$ANDROID_HOME/build-tools/34.0.0/apksigner" verify "$apk"
printf 'APK ready at %s\n' "$apk"
version=$(sed -n "s/^def appVersion = '\(.*\)'$/\1/p" build.gradle)
# Keep it in a release of the vault's private repository: the first time it is downloaded from there, then the app updates itself.
if [[ ${1:-} == --publish ]]; then
    gh release view hyvault-app -R "$repo" >/dev/null 2>&1 ||
        gh release create hyvault-app -R "$repo" --title "hyvault for Android" --notes "Open this page on your phone and download the newest file."
    cp "$apk" "$work/hyvault-$version.apk"
    gh release upload hyvault-app "$work/hyvault-$version.apk" -R "$repo" --clobber
    printf 'On your phone: https://github.com/%s/releases/tag/hyvault-app\n' "$repo"
fi
if [[ ${1:-} == --install ]]; then
    "$ANDROID_HOME/platform-tools/adb" install -r "$apk"
fi
