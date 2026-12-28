import { describe, expect, it, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import App from "../App";
import { mockEngine, vaultApi } from "../lib/vaultApi";
import { formatLocalNotification } from "../lib/notifications";
import { noteToMarkdown, parseMarkdownImport } from "../lib/exporters";
import { CURATED_THEMES, LOGO_VARIANTS } from "../lib/themes";
import { useVaultStore } from "../store/useVaultStore";

describe("CryptexNotes Frontend, Calendar, Lock State & Zero-Leak Suite", () => {
  beforeEach(() => {
    mockEngine.reset();
    localStorage.clear();
    sessionStorage.clear();
    useVaultStore.setState({
      status: null,
      notebooks: [],
      sections: [],
      notes: [],
      lockedNoteStubs: [],
      events: [],
      doubleLocks: [],
      tags: [],
      selectedNoteId: null,
      activeView: "notes",
      searchOpen: false,
      securityModalOpen: false,
      toast: null,
    });
  });

  it("renders VaultLockScreen when uninitialized, creates vault, unlocks workspace, and purges RAM on lock with zero LocalStorage leakage", async () => {
    render(<App />);

    const passInput = await screen.findByPlaceholderText(/Nebula-Cripto-2026-Fuerte/i);
    const confirmInput = screen.getByPlaceholderText(/Repite tu frase maestra/i);
    const submitBtn = screen.getByRole("button", { name: /Inicializar Bóveda Cifrada/i });

    fireEvent.change(passInput, { target: { value: "MasterVault2026!" } });
    fireEvent.change(confirmInput, { target: { value: "MasterVault2026!" } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(useVaultStore.getState().status?.unlocked).toBe(true);
      expect(useVaultStore.getState().notes.length).toBeGreaterThanOrEqual(2);
    });

    // Zero plaintext or vault contents persisted in LocalStorage / SessionStorage
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // Lock vault -> RAM state MUST be completely purged
    await useVaultStore.getState().lockVault();
    expect(useVaultStore.getState().status?.unlocked).toBe(false);
    expect(useVaultStore.getState().notes).toHaveLength(0);
    expect(useVaultStore.getState().events).toHaveLength(0);
    expect(useVaultStore.getState().notebooks).toHaveLength(0);
  });

  it("supports all 6 curated themes and 6 in-app logo variants", async () => {
    expect(CURATED_THEMES).toHaveLength(6);
    expect(LOGO_VARIANTS).toHaveLength(6);

    await useVaultStore.getState().createVault("ThemePass2026!");
    for (const t of CURATED_THEMES) {
      await useVaultStore.getState().updateSettings({
        theme_id: t.id,
        logo_variant: t.recommendedLogo,
      });
      expect(document.documentElement.getAttribute("data-theme")).toBe(t.id);
      expect(useVaultStore.getState().settings.logo_variant).toBe(t.recommendedLogo);
    }
  });

  it("creates encrypted calendar events, formats private lock-screen notifications, auto-creates Daily Journal, and links Event <-> Note in 1 click", async () => {
    await useVaultStore.getState().createVault("CalPass2026!");

    const ev = await useVaultStore.getState().createEvent({
      title: "Junta Secreta Directiva",
      description: "Revisión de presupuesto confidencial",
      date_iso: "2026-12-20",
      start_at_ms: new Date("2026-12-20T15:00:00").getTime(),
      end_at_ms: new Date("2026-12-20T16:00:00").getTime(),
      all_day: false,
      priority: "Critical",
      color: "#F59E0B",
      recurrence: "Monthly",
      tags: ["directiva"],
      linked_note_id: null,
      reminder_minutes_before: 15,
      private_notification_mask: true,
    });

    // Private notification mask hides real event title on lock screen
    const masked = formatLocalNotification(ev);
    expect(masked.title).toBe("Evento en CryptexNotes");
    expect(masked.title).not.toContain("Junta Secreta");

    // 1-click Event <-> Note creation
    const linkedNote = await useVaultStore.getState().openOrCreateEventNote(ev.id);
    expect(linkedNote.title).toContain("Junta Secreta Directiva");

    // Automatic Daily Journal note for a calendar date
    const daily = await useVaultStore.getState().openDailyNote("2026-12-20");
    expect(daily.daily_date).toBe("2026-12-20");
    const sameDaily = await useVaultStore.getState().openDailyNote("2026-12-20");
    expect(sameDaily.id).toBe(daily.id);
  });

  it("isolates Decoy / Duress Mode and Double-Lock compartments properly", async () => {
    await useVaultStore.getState().createVault("RealSecretPass!26");
    await vaultApi.configureDecoy("TravelSafePass!26", [
      { title: "Itinerario Turístico", body: "Museo, parque central y cafetería." },
    ]);

    // Unlock with Decoy passphrase
    await useVaultStore.getState().lockVault();
    await useVaultStore.getState().unlockVault("TravelSafePass!26");
    const decoyTitles = useVaultStore.getState().notes.map((n) => n.title);
    expect(decoyTitles).toEqual(["Itinerario Turístico"]);
    expect(decoyTitles).not.toContain("Especificación Criptográfica CNSA 2.0");

    // Unlock Real vault and verify Double-Lock compartment
    await useVaultStore.getState().lockVault();
    await useVaultStore.getState().unlockVault("RealSecretPass!26");
    const targetNote = useVaultStore.getState().notes[0];
    const dl = await vaultApi.createDoubleLock("Claves Maestras", "SecondPass#99");
    await vaultApi.applyDoubleLockToNote(targetNote.id, dl.id);
    await vaultApi.lockDoubleLock(dl.id);
    await useVaultStore.getState().refreshAll();

    expect(useVaultStore.getState().lockedNoteStubs.some((s) => s.id === targetNote.id)).toBe(true);
    expect(useVaultStore.getState().notes.some((n) => n.id === targetNote.id)).toBe(false);

    await vaultApi.unlockDoubleLock(dl.id, "SecondPass#99");
    await useVaultStore.getState().refreshAll();
    expect(useVaultStore.getState().notes.some((n) => n.id === targetNote.id)).toBe(true);
  });

  it("exports & verifies .cxnotes.pq backup via Dry-Run Verifier and round-trips Markdown offline", async () => {
    await useVaultStore.getState().createVault("BackupTestPass!26");
    const b64 = await vaultApi.exportPqBackupB64("PQPass#2026");
    const report = await vaultApi.verifyPqBackupB64(b64, "PQPass#2026");
    expect(report.ed25519_valid).toBe(true);
    expect(report.ml_dsa_87_valid).toBe(true);
    expect(report.ml_kem_1024_valid).toBe(true);
    expect(report.aead_integrity_valid).toBe(true);

    const note = useVaultStore.getState().notes[0];
    const md = noteToMarkdown(note);
    expect(md).toContain(note.title);
    const imported = parseMarkdownImport("nota.md", "# Título Importado\n\nTexto con #finanzas/2026");
    expect(imported.title).toBe("Título Importado");
    expect(imported.tags).toContain("finanzas/2026");
  });

  it("supports creating/switching multiple vaults on entry and unlocking via Biometric Key Slot #2", async () => {
    await useVaultStore.getState().createVault("PrimaryVault!26");
    expect(useVaultStore.getState().status?.pq_live_verified).toBe(true);

    // Enable Biometric Unlock (Key Slot #2), lock, and unlock with Biometrics
    await useVaultStore.getState().enableBiometricUnlock();
    expect(useVaultStore.getState().status?.biometric_enabled).toBe(true);
    await useVaultStore.getState().lockVault();
    expect(useVaultStore.getState().status?.unlocked).toBe(false);

    await useVaultStore.getState().unlockWithBiometric();
    expect(useVaultStore.getState().status?.unlocked).toBe(true);

    // Disable biometrics -> clears Key Slot #2
    await useVaultStore.getState().disableBiometricUnlock();
    expect(useVaultStore.getState().status?.biometric_enabled).toBe(false);

    // Create a second independent named vault and verify both appear in entry vault list
    await useVaultStore.getState().createNamedVault("Trabajo Secreto", "WorkVaultPass!26");
    const vaults = useVaultStore.getState().vaults;
    expect(vaults.length).toBeGreaterThanOrEqual(2);
    expect(vaults.some((v) => v.name === "Trabajo Secreto")).toBe(true);
  });
});
