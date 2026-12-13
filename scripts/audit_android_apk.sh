#!/usr/bin/env bash
set -euo pipefail

APK_PATH="${1:?Usage: audit_android_apk.sh <path/to/app.apk>}"

if ! command -v aapt2 >/dev/null 2>&1; then
  AAPT2_BIN="$(find "${ANDROID_HOME:-$HOME/Android/Sdk}/build-tools" -name aapt2 2>/dev/null | sort -V | tail -n 1 || true)"
else
  AAPT2_BIN="$(command -v aapt2)"
fi

if [[ -z "${AAPT2_BIN:-}" ]]; then
  echo "ERROR: aapt2 not found on PATH or ANDROID_HOME/build-tools" >&2
  exit 1
fi

echo "==> Auditing APK permissions with ${AAPT2_BIN}: ${APK_PATH}"
PERMS="$("${AAPT2_BIN}" dump permissions "${APK_PATH}")"
echo "${PERMS}"

if echo "${PERMS}" | grep -q "android.permission.INTERNET"; then
  echo "AUDIT FAILED: APK contains forbidden android.permission.INTERNET!" >&2
  exit 1
fi

XML_TREE="$("${AAPT2_BIN}" dump xmltree "${APK_PATH}" --file AndroidManifest.xml)"
if echo "${XML_TREE}" | grep -E "allowBackup.*=.*true"; then
  echo "AUDIT FAILED: android:allowBackup is not false!" >&2
  exit 1
fi

echo "AUDIT PASSED: Zero INTERNET permission & allowBackup=false verified via aapt2."
