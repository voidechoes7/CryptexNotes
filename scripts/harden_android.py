#!/usr/bin/env python3
"""
Hardens generated Tauri 2 Android project for CryptexNotes Zero-Knowledge OPSEC:
1. Removes ALL android.permission.INTERNET & ACCESS_NETWORK_STATE declarations AND adds
   tools:node="remove" so even transitive Gradle/AndroidX libraries cannot merge INTERNET.
2. Enforces android:allowBackup="false" and android:usesCleartextTraffic="false".
3. Injects WindowManager.LayoutParams.FLAG_SECURE in MainActivity.kt to block screenshots & recents preview.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ANDROID_GEN = ROOT / "src-tauri" / "gen" / "android"
MANIFEST = ANDROID_GEN / "app" / "src" / "main" / "AndroidManifest.xml"


def harden_manifest():
    if not MANIFEST.exists():
        print(f"[harden_android] Manifest not found at {MANIFEST}", file=sys.stderr)
        sys.exit(1)

    xml = MANIFEST.read_text(encoding="utf-8")

    # Ensure xmlns:tools is declared on <manifest>
    if 'xmlns:tools=' not in xml:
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

    # Explicitly force Android Manifest Merger to REMOVE INTERNET from any library AAR
    removal_block = (
        '    <uses-permission android:name="android.permission.INTERNET" tools:node="remove" />\n'
        '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" tools:node="remove" />\n'
    )
    xml = xml.replace("<application", removal_block + "    <application", 1)

    # 2. Enforce allowBackup="false" and usesCleartextTraffic="false" on <application ...>
    if 'android:allowBackup=' in xml:
        xml = re.sub(r'android:allowBackup="[^"]*"', 'android:allowBackup="false"', xml)
    else:
        xml = xml.replace("<application", '<application android:allowBackup="false"', 1)

    if 'android:usesCleartextTraffic=' in xml:
        xml = re.sub(
            r'android:usesCleartextTraffic="[^"]*"',
            'android:usesCleartextTraffic="false"',
            xml,
        )
    else:
        xml = xml.replace("<application", '<application android:usesCleartextTraffic="false"', 1)

    MANIFEST.write_text(xml, encoding="utf-8")
    print("[harden_android] Hardened AndroidManifest.xml (tools:node=remove INTERNET, allowBackup=false)")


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
    harden_main_activity()
