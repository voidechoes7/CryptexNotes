#!/usr/bin/env python3
"""
Hardens generated Tauri 2 iOS project for CryptexNotes:
1. Enables iOS Files app support (UIFileSharingEnabled + LSSupportsOpeningDocumentsInPlace)
   for offline .cxnotes.pq backups and Ciphertext-Only folder sync.
2. Adds Face ID / Keychain & Microphone usage descriptions.
3. Disables arbitrary non-HTTPS loads (NSAllowsArbitraryLoads = false).
4. Configures unsigned release build settings in project.pbxproj so `pnpm tauri ios build`
   can compile a real arm64 CryptexNotes.app archive without an Apple Developer certificate,
   ready to package as a Sideloadly-compatible unsigned .ipa.
"""
import plistlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APPLE_GEN = ROOT / "src-tauri" / "gen" / "apple"


def harden_ios_plists():
    candidates = list(APPLE_GEN.rglob("Info.plist"))
    if not candidates:
        print("[harden_ios] No Info.plist found under src-tauri/gen/apple", file=sys.stderr)
        sys.exit(1)

    for plist_path in candidates:
        if "Tests" in str(plist_path):
            continue
        with plist_path.open("rb") as f:
            data = plistlib.load(f)

        data["UIFileSharingEnabled"] = True
        data["LSSupportsOpeningDocumentsInPlace"] = True
        data["NSFaceIDUsageDescription"] = (
            "CryptexNotes usa Face ID / Touch ID únicamente para desbloquear tu bóveda cifrada local."
        )
        data["NSMicrophoneUsageDescription"] = (
            "CryptexNotes usa el micrófono únicamente para grabar notas de voz cifradas E2EE offline."
        )
        data["NSAppTransportSecurity"] = {"NSAllowsArbitraryLoads": False}

        with plist_path.open("wb") as f:
            plistlib.dump(data, f)
        print(f"[harden_ios] Hardened {plist_path}")


def patch_xcode_unsigned_signing():
    pbx_files = list(APPLE_GEN.rglob("project.pbxproj"))
    if not pbx_files:
        print("[harden_ios] No project.pbxproj found under src-tauri/gen/apple", file=sys.stderr)
        sys.exit(1)

    for pbx in pbx_files:
        src = pbx.read_text(encoding="utf-8")
        # Remove automatic signing / development team lines if present
        src = re.sub(r'^\s*CODE_SIGN_STYLE\s*=\s*[^;]+;\s*\n', "", src, flags=re.MULTILINE)
        src = re.sub(r'^\s*DEVELOPMENT_TEAM\s*=\s*[^;]+;\s*\n', "", src, flags=re.MULTILINE)
        src = re.sub(r'^\s*"CODE_SIGN_IDENTITY\[sdk=iphoneos\*\]"\s*=\s*[^;]+;\s*\n', "", src, flags=re.MULTILINE)
        src = re.sub(r'^\s*CODE_SIGN_IDENTITY\s*=\s*[^;]+;\s*\n', "", src, flags=re.MULTILINE)

        # Inject unsigned build settings into every buildSettings block
        inject = (
            "buildSettings = {\n"
            '\t\t\t\tCODE_SIGNING_ALLOWED = NO;\n'
            '\t\t\t\tCODE_SIGNING_REQUIRED = NO;\n'
            '\t\t\t\tCODE_SIGN_IDENTITY = "";\n'
            '\t\t\t\tDEVELOPMENT_TEAM = "";\n'
        )
        src = src.replace("buildSettings = {\n", inject)
        pbx.write_text(src, encoding="utf-8")
        print(f"[harden_ios] Patched unsigned signing settings in {pbx}")


if __name__ == "__main__":
    harden_ios_plists()
    patch_xcode_unsigned_signing()
