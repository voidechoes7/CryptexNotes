#!/usr/bin/env python3
"""
Hardens generated Tauri 2 iOS Info.plist for CryptexNotes:
1. Enables iOS Files app support (UIFileSharingEnabled + LSSupportsOpeningDocumentsInPlace)
   for offline .cxnotes.pq backups and Ciphertext-Only folder sync.
2. Adds Face ID / Keychain usage description for biometric vault unlock.
3. Disables arbitrary non-HTTPS loads (NSAllowsArbitraryLoads = false).
"""
import plistlib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLIST_CANDIDATES = list((ROOT / "src-tauri" / "gen" / "apple").rglob("Info.plist"))


def harden_ios_plists():
    if not PLIST_CANDIDATES:
        print("[harden_ios] No Info.plist found under src-tauri/gen/apple", file=sys.stderr)
        sys.exit(1)

    for plist_path in PLIST_CANDIDATES:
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


if __name__ == "__main__":
    harden_ios_plists()
