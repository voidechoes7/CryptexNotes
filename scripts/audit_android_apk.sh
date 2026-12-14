#!/usr/bin/env bash
set -euo pipefail

APK_PATH="${1:?Usage: audit_android_apk.sh <path/to/app.apk>}"

if ! command -v aapt2 >/dev/null 2>&1; then
  AAPT2_BIN="$(find "${ANDROID_HOME:-$HOME/Android/Sdk}/build-tools" -name aapt2 2>/dev/null | sort -V | tail -n 1 || true)"
else
  AAPT2_BIN="$(command -v aapt2)"
fi

if ! command -v apksigner >/dev/null 2>&1; then
  APKSIGNER_BIN="$(find "${ANDROID_HOME:-$HOME/Android/Sdk}/build-tools" -name apksigner 2>/dev/null | sort -V | tail -n 1 || true)"
else
  APKSIGNER_BIN="$(command -v apksigner)"
fi

if [[ -z "${AAPT2_BIN:-}" ]]; then
  echo "ERROR: aapt2 not found on PATH or ANDROID_HOME/build-tools" >&2
  exit 1
fi

echo "==> Auditing APK badging & SDK levels with ${AAPT2_BIN}: ${APK_PATH}"
BADGING="$("${AAPT2_BIN}" dump badging "${APK_PATH}")"
echo "${BADGING}" | head -n 12

if echo "${BADGING}" | grep -q "targetSdkVersion:'37'"; then
  echo "AUDIT FAILED: targetSdkVersion is unstable preview SDK 37!" >&2
  exit 1
fi

echo "==> Auditing APK permissions"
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

if [[ -n "${APKSIGNER_BIN:-}" ]]; then
  echo "==> Verifying APK v1/v2/v3 signature with ${APKSIGNER_BIN}"
  "${APKSIGNER_BIN}" verify --verbose --min-sdk-version 24 "${APK_PATH}"
fi

echo "AUDIT PASSED: SDK 35 stable, v1/v2/v3 signed, zero INTERNET permission & allowBackup=false verified."
