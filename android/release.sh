#!/usr/bin/env bash
# Build the app that everyone installs, signed with the release key of hyvault. For its maintainer.
#
#   bash android/release.sh                    build hyvault-X.Y.Z.apk and check it
#   bash android/release.sh --upload vX.Y.Z    then attach it to that release on GitHub, from its tag
#   bash android/release.sh --new-key          once in the life of the project: make the key
#
# Phones accept an update only when it is signed with the same key. Lose it, and every user has to uninstall the app;
# let someone else have it, and they can update everyone's. It stays out of this repository, with a backup elsewhere.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
key=${HYVAULT_KEYSTORE:-$HOME/.config/hyvault/release.p12}
password=${HYVAULT_KEYSTORE_PASSWORD_FILE:-$HOME/.config/hyvault/release.password}
# The fingerprint of the certificate is public: anyone can compare it with the app they downloaded.
fingerprint=release-key.sha256
repo=${HYVAULT_RELEASES:-hyruuk/hyvault}
cache="${XDG_CACHE_HOME:-$HOME/.cache}/vault-today"
export JAVA_HOME="$cache/jdk17"
export PATH="$JAVA_HOME/bin:$PATH"
tools="$cache/sdk/build-tools/34.0.0"
stop() { printf '%s\n' "$*" >&2; exit 1; }

if [[ ${1:-} == --new-key ]]; then
    [[ ! -e $key && ! -e $password ]] || stop "There is a key already: $key. A new one would cut off every phone that has the app."
    [[ ! -e $fingerprint ]] || stop "The key of hyvault exists: $fingerprint has its fingerprint. Restore it from its backup."
    [[ -x $JAVA_HOME/bin/keytool ]] || stop "Run build-local.sh once first: it downloads the Java tools."
    mkdir -p "$(dirname "$key")" "$(dirname "$password")"
    head -c 32 /dev/urandom | base64 | tr -d '\n=' > "$password"
    keytool -genkeypair -alias hyvault -keyalg RSA -keysize 4096 -sigalg SHA256withRSA -validity 36500 -dname CN=hyvault \
        -storetype PKCS12 -keystore "$key" -storepass:file "$password"
    keytool -exportcert -alias hyvault -keystore "$key" -storepass:file "$password" 2>/dev/null | sha256sum | cut -d' ' -f1 > "$fingerprint"
    chmod 644 "$fingerprint"
    printf 'The key is in %s, its password in %s.\nBack up both now, somewhere other than this computer. Then commit android/%s.\n' "$key" "$password" "$fingerprint"
    exit
fi
[[ $# == 0 || $# == 2 && $1 == --upload && $2 =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || stop "Usage: release.sh [--upload vX.Y.Z | --new-key]"
for file in "$key" "$password"; do
    [[ -f $file ]] || stop "$file is missing. Restore the release key from its backup, or set HYVAULT_KEYSTORE and HYVAULT_KEYSTORE_PASSWORD_FILE. Only if hyvault never had one: release.sh --new-key."
    [[ $(stat -c %a "$file") == 600 ]] || stop "Others can read $file: chmod 600."
done
[[ -s $fingerprint ]] || stop "android/$fingerprint is missing: it says which key is the right one."
if [[ ${1:-} == --upload ]]; then
    git tag --points-at HEAD | grep -qxF "$2" || stop "Check out the tag $2 first."
    [[ -z $(git status --porcelain) ]] || stop "Commit or remove local changes first."
    gh release view "$2" -R "$repo" --json tagName >/dev/null || stop "$repo has no release $2 yet."
fi

HYVAULT_TEST_GITHUB='' HYVAULT_APP_ID=org.hyvault.today HYVAULT_RELEASES=$repo bash build-local.sh
version=$(sed -n "s/^def appVersion = '\(.*\)'$/\1/p" build.gradle)
apk="$PWD/build/outputs/apk/hyvault-$version.apk"
"$tools/apksigner" sign --ks "$key" --ks-type PKCS12 --ks-key-alias hyvault --ks-pass "file:$password" --v4-signing-enabled false \
    --out "$apk" build/outputs/apk/debug/org.hyvault.today.apk
rm build/outputs/apk/debug/org.hyvault.today.apk # the same with the key of this computer: not to be handed out

certificate=$("$tools/apksigner" verify --print-certs "$apk" | sed -n 's/^Signer #1 certificate SHA-256 digest: //p')
[[ -n $certificate && $certificate == "$(<"$fingerprint")" ]] || { rm "$apk"; stop "This is not the key that signed the app until now: see android/$fingerprint."; }
about=$("$tools/aapt2" dump badging "$apk")
grep -q "^package: name='org.hyvault.today' .*versionName='$version'" <<<"$about" || stop "Unexpected package name or version."
if grep -q '^application-debuggable' <<<"$about"; then rm "$apk"; stop "This app is open to debugging tools."; fi
printf 'Ready: %s\n' "$apk"

if [[ ${1:-} == --upload ]]; then
    gh release upload "$2" "$apk" -R "$repo"
    printf 'Phones will offer it within a few hours: https://github.com/%s/releases/tag/%s\n' "$repo" "$2"
fi
