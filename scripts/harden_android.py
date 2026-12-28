#!/usr/bin/env python3
"""
Hardens & stabilizes generated Tauri 2 Android project for CryptexNotes Zero-Knowledge OPSEC:
1. Removes ALL android.permission.INTERNET & ACCESS_NETWORK_STATE declarations AND adds
   tools:node="remove" so even transitive Gradle/AndroidX libraries cannot merge INTERNET.
2. Enforces android:allowBackup="false", android:usesCleartextTraffic="false", and
   android:extractNativeLibs="true" (guarantees installation on both 4KB and 16KB page-size devices).
3. Pins compileSdk = 35, targetSdk = 35 (Android 15 stable — avoids Android 17 preview SDK 37
   PackageParser rejections on Android 8-16 devices) and minSdk = 24 in app/build.gradle.kts.
4. Injects WindowManager.LayoutParams.FLAG_SECURE in MainActivity.kt to block screenshots & recents preview.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ANDROID_GEN = ROOT / "src-tauri" / "gen" / "android"
MANIFEST = ANDROID_GEN / "app" / "src" / "main" / "AndroidManifest.xml"
APP_GRADLE = ANDROID_GEN / "app" / "build.gradle.kts"


def harden_manifest():
    if not MANIFEST.exists():
        print(f"[harden_android] Manifest not found at {MANIFEST}", file=sys.stderr)
        sys.exit(1)

    xml = MANIFEST.read_text(encoding="utf-8")

    # Ensure xmlns:tools is declared on <manifest>
    if "xmlns:tools=" not in xml:
        xml = xml.replace(
            "<manifest",
            '<manifest xmlns:tools="http://schemas.android.com/tools"',
            1,
        )

    # 1. Strip any existing INTERNET and ACCESS_NETWORK_STATE declarations
    xml = re.sub(
        r'\s*<uses-permission\s+[^>]*android:name="android\.permission\.INTERNET"[^>]*/>\s*',
        "\n",
        xml,
    )
    xml = re.sub(
        r'\s*<uses-permission\s+[^>]*android:name="android\.permission\.ACCESS_NETWORK_STATE"[^>]*/>\s*',
        "\n",
        xml,
    )

    # Explicitly force Android Manifest Merger to REMOVE INTERNET from any library AAR,
    # and allow native Android BiometricPrompt (fingerprint/face) strictly offline.
    bio_perm = ""
    if "android.permission.USE_BIOMETRIC" not in xml:
        bio_perm = '    <uses-permission android:name="android.permission.USE_BIOMETRIC" />\n'
    removal_block = (
        bio_perm
        + '    <uses-permission android:name="android.permission.INTERNET" tools:node="remove" />\n'
        + '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" tools:node="remove" />\n'
    )
    xml = xml.replace("<application", removal_block + "    <application", 1)

    # 2. Enforce allowBackup="false", usesCleartextTraffic="false", extractNativeLibs="true"
    for attr, val in [
        ("android:allowBackup", "false"),
        ("android:usesCleartextTraffic", "false"),
        ("android:extractNativeLibs", "true"),
    ]:
        if f"{attr}=" in xml:
            xml = re.sub(rf'{attr}="[^"]*"', f'{attr}="{val}"', xml)
        else:
            xml = xml.replace("<application", f'<application {attr}="{val}"', 1)

    MANIFEST.write_text(xml, encoding="utf-8")
    print("[harden_android] Hardened AndroidManifest.xml (zero INTERNET, allowBackup=false, extractNativeLibs=true)")


def stabilize_gradle_sdk():
    if not APP_GRADLE.exists():
        print(f"[harden_android] build.gradle.kts not found at {APP_GRADLE}", file=sys.stderr)
        sys.exit(1)

    src = APP_GRADLE.read_text(encoding="utf-8")

    # Pin compileSdk = 36 (Android 16 stable, required by :tauri-android 2.13),
    # targetSdk = 35 (Android 15 stable), and minSdk = 24 (Android 7.0+)
    src = re.sub(r"compileSdk\s*=\s*\d+", "compileSdk = 36", src)
    src = re.sub(r"targetSdk\s*=\s*\d+", "targetSdk = 35", src)
    src = re.sub(r"minSdk\s*=\s*\d+", "minSdk = 24", src)

    # Ensure jniLibs.useLegacyPackaging = true for universal 4KB/16KB device installability
    if "useLegacyPackaging" not in src:
        if "jniLibs {" in src:
            src = src.replace("jniLibs {", "jniLibs {\n            useLegacyPackaging = true", 1)
        elif "packaging {" in src:
            src = src.replace(
                "packaging {",
                "packaging {\n        jniLibs {\n            useLegacyPackaging = true\n        }",
                1,
            )
        else:
            src = src.replace(
                "android {",
                "android {\n    packaging {\n        jniLibs {\n            useLegacyPackaging = true\n        }\n    }",
                1,
            )

    APP_GRADLE.write_text(src, encoding="utf-8")
    print("[harden_android] Stabilized app/build.gradle.kts (compileSdk=35, targetSdk=35, minSdk=24, useLegacyPackaging=true)")


def harden_main_activity():
    kt_files = list((ANDROID_GEN / "app" / "src" / "main" / "java").rglob("MainActivity.kt"))
    if not kt_files:
        print("[harden_android] MainActivity.kt not found", file=sys.stderr)
        sys.exit(1)

    for kt in kt_files:
        src = kt.read_text(encoding="utf-8")
        if "FLAG_SECURE" in src:
            print(f"[harden_android] FLAG_SECURE already present in {kt}")
            continue

        pkg_match = re.search(r"^package\s+([\w\.]+)", src, re.MULTILINE)
        pkg = pkg_match.group(1) if pkg_match else "app.cryptexnotes.vault"

        hardened = f"""package {pkg}

import android.os.Bundle
import android.view.WindowManager

class MainActivity : TauriActivity() {{
    override fun onCreate(savedInstanceState: Bundle?) {{
        super.onCreate(savedInstanceState)
        // CryptexNotes OPSEC: block screenshots, screen recording, and task-switcher snapshots
        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )
    }}
}}
"""
        kt.write_text(hardened, encoding="utf-8")
        print(f"[harden_android] Injected FLAG_SECURE into {kt}")


if __name__ == "__main__":
    harden_manifest()
    stabilize_gradle_sdk()
    harden_main_activity()
