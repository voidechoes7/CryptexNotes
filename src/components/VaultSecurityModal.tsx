import React, { useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FolderSync,
  KeyRound,
  Lock,
  Palette,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { downloadBlobOffline } from "../lib/exporters";
import { CURATED_THEMES, FONT_FAMILIES, LOGO_VARIANTS, READING_WIDTHS } from "../lib/themes";
import { vaultApi } from "../lib/vaultApi";
import { useVaultStore } from "../store/useVaultStore";
import type { BackupVerificationReport } from "../types/vault";
import { LogoMark } from "./LogoMark";

export const VaultSecurityModal: React.FC = () => {
  const {
    status,
    settings,
    doubleLocks,
    lockedNoteStubs,
    securityModalOpen,
    securityModalTab,
    openSecurityModal,
    closeSecurityModal,
    updateSettings,
    refreshAll,
    lockVault,
    showToast,
  } = useVaultStore();

  // PQ Backup states
  const [backupPass, setBackupPass] = useState("");
  const [importPass, setImportPass] = useState("");
  const [loadedContainerB64, setLoadedContainerB64] = useState<string | null>(null);
  const [loadedFilename, setLoadedFilename] = useState<string>("");
  const [dryRunReport, setDryRunReport] = useState<BackupVerificationReport | null>(null);
  const [pqError, setPqError] = useState<string | null>(null);
  const pqFileRef = useRef<HTMLInputElement | null>(null);

  // OPSEC states (Decoy & Double Lock)
  const [decoyPass, setDecoyPass] = useState("");
  const [decoyNoteTitle, setDecoyNoteTitle] = useState("Lista de compras semanal");
  const [decoyNoteBody, setDecoyNoteBody] = useState("Café en grano, pan integral, fruta fresca y cuadernos.");
  const [dlLabel, setDlLabel] = useState("");
  const [dlPass, setDlPass] = useState("");
  const [dlUnlockPass, setDlUnlockPass] = useState<Record<string, string>>({});

  // Sync states
  const [syncFolder, setSyncFolder] = useState(settings.sync_folder_path ?? "");
  const [syncPreview, setSyncPreview] = useState<string | null>(null);

  if (!securityModalOpen) return null;

  const handleExportPqBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setPqError(null);
    if (backupPass.length < 8) {
      setPqError("Usa una contraseña de respaldo de al menos 8 caracteres.");
      return;
    }
    try {
      const b64 = await vaultApi.exportPqBackupB64(backupPass);
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const stamp = new Date().toISOString().slice(0, 10);
      downloadBlobOffline(`cryptexnotes-backup-${stamp}.cxnotes.pq`, bin, "application/octet-stream");
      setBackupPass("");
      showToast("Respaldo Post-Cuántico (.cxnotes.pq) generado y firmado (ML-KEM-1024 + ML-DSA-87).", "success");
    } catch (err: any) {
      setPqError(String(err?.message ?? err));
    }
  };

  const handleSelectPqFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    setLoadedContainerB64(btoa(binary));
    setLoadedFilename(file.name);
    setDryRunReport(null);
    setPqError(null);
  };

  const handleDryRunVerify = async () => {
    setPqError(null);
    if (!loadedContainerB64 || !importPass) {
      setPqError("Selecciona un archivo .cxnotes.pq e introduce su contraseña.");
      return;
    }
    try {
      const report = await vaultApi.verifyPqBackupB64(loadedContainerB64, importPass);
      setDryRunReport(report);
      showToast("Dry-Run Verifier: Firmas Ed25519 + ML-DSA-87 e integridad AEAD verificadas.", "success");
    } catch (err: any) {
      setDryRunReport(null);
      setPqError(String(err?.message ?? err));
    }
  };

  const handleRestorePq = async () => {
    setPqError(null);
    if (!loadedContainerB64 || !importPass) return;
    try {
      await vaultApi.restorePqBackupB64(loadedContainerB64, importPass);
      await refreshAll();
      showToast("Respaldo Post-Cuántico restaurado correctamente.", "success");
    } catch (err: any) {
      setPqError(String(err?.message ?? err));
    }
  };

  const handleConfigureDecoy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (decoyPass.length < 6) {
      showToast("La frase señuelo debe tener al menos 6 caracteres.", "warning");
      return;
    }
    await vaultApi.configureDecoy(decoyPass, [{ title: decoyNoteTitle, body: decoyNoteBody }]);
    setDecoyPass("");
    showToast("Bóveda Señuelo (Modo Coacción) configurada con negación plausible.", "success");
  };

  const handleCreateDoubleLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dlLabel.trim() || dlPass.length < 6) {
      showToast("Indica nombre y contraseña independiente (6+ caracteres).", "warning");
      return;
    }
    await vaultApi.createDoubleLock(dlLabel.trim(), dlPass);
    setDlLabel("");
    setDlPass("");
    await refreshAll();
    showToast("Compartimento de Doble Candado creado.", "success");
  };

  const handleUnlockDoubleLock = async (dlId: string) => {
    try {
      const pw = dlUnlockPass[dlId] ?? "";
      const count = await vaultApi.unlockDoubleLock(dlId, pw);
      setDlUnlockPass((p) => ({ ...p, [dlId]: "" }));
      await refreshAll();
      showToast(`Doble Candado abierto (${count} notas descifradas en RAM).`, "success");
    } catch {
      showToast("Contraseña de Doble Candado incorrecta.", "error");
    }
  };

  const handleLockDoubleLock = async (dlId: string) => {
    await vaultApi.lockDoubleLock(dlId);
    await refreshAll();
    showToast("Doble Candado cerrado y purgado de RAM.", "info");
  };

  const handleExportCiphertextSync = async () => {
    const json = await vaultApi.exportCiphertextSyncJson();
    setSyncPreview(json.slice(0, 320));
    downloadBlobOffline("cryptex_sync.cxsync", json, "application/json");
    showToast("Paquete Ciphertext-Only exportado (cero texto plano).", "success");
  };

  const handleFolderSyncExport = async () => {
    if (!syncFolder.trim()) return;
    await updateSettings({ sync_folder_path: syncFolder.trim() });
    const out = await vaultApi.syncToLocalFolder(syncFolder.trim());
    showToast(`Blobs cifrados sincronizados en ${out}`, "success");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm">
      <div
        className="w-full max-w-4xl max-h-[90vh] cx-glass border rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        style={{ borderColor: "var(--border-accent)" }}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b flex items-center justify-between gap-3" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center gap-2.5">
            <LogoMark variant={settings.logo_variant} size={32} />
            <div>
              <h2 className="text-sm font-bold">Centro de Bóveda, Temas & OPSEC Post-Cuántico</h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {status?.pq_suite ?? "ML-KEM-1024 + Argon2id + XChaCha20-Poly1305 + Ed25519 + ML-DSA-87"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => lockVault()}
              className="px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
            >
              <Lock className="w-3.5 h-3.5" /> Bloquear Ahora
            </button>
            <button type="button" onClick={closeSecurityModal} className="p-2 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-5 py-2.5 border-b flex flex-wrap gap-2" style={{ borderColor: "var(--border-subtle)" }}>
          {(
            [
              ["appearance", "Temas & 6 Logos", Palette],
              ["backup", "Respaldo .cxnotes.pq", ShieldCheck],
              ["opsec", "OPSEC · Coacción & Doble Candado", ShieldAlert],
              ["sync", "Sync Ciphertext-Only", FolderSync],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => openSecurityModal(id)}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
              style={{
                background: securityModalTab === id ? "var(--accent)" : "var(--bg-card)",
                color: securityModalTab === id ? "var(--accent-contrast)" : "var(--text-secondary)",
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* TAB 1: APPEARANCE (6 THEMES + 6 LOGO VARIANTS + TYPOGRAPHY) */}
          {securityModalTab === "appearance" && (
            <div className="space-y-6">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: "var(--accent)" }}>
                  6 Temas Curados
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {CURATED_THEMES.map((t) => {
                    const active = settings.theme_id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => updateSettings({ theme_id: t.id, logo_variant: t.recommendedLogo })}
                        className="cx-card rounded-2xl p-3.5 text-left transition cursor-pointer"
                        style={{
                          borderColor: active ? "var(--border-accent)" : "var(--border-subtle)",
                          boxShadow: active ? "0 0 18px var(--accent-glow)" : "none",
                        }}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold">{t.name}</span>
                          <div className="flex items-center gap-1">
                            {t.swatches.map((hex) => (
                              <span
                                key={hex}
                                className="w-3.5 h-3.5 rounded-full border border-white/20"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                        </div>
                        <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {t.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: "var(--accent)" }}>
                  6 Variantes In-App del Logo CryptexNotes
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {LOGO_VARIANTS.map((v) => {
                    const active = settings.logo_variant === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => updateSettings({ logo_variant: v.id })}
                        className="cx-card rounded-2xl p-3 flex items-center gap-3 text-left cursor-pointer"
                        style={{
                          borderColor: active ? "var(--border-accent)" : "var(--border-subtle)",
                        }}
                      >
                        <LogoMark variant={v.id} size={44} />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{v.name}</div>
                          <div className="text-[10px] line-clamp-2" style={{ color: "var(--text-muted)" }}>
                            {v.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Typography & Reading Width */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t" style={{ borderColor: "var(--border-subtle)" }}>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Tipografía del Editor</label>
                  <select
                    value={settings.font_family}
                    onChange={(e) => updateSettings({ font_family: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl text-xs border"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                  >
                    {FONT_FAMILIES.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label} ({f.sample})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Tamaño de Fuente ({settings.font_size_px}px)
                  </label>
                  <input
                    type="range"
                    min={14}
                    max={22}
                    value={settings.font_size_px}
                    onChange={(e) => updateSettings({ font_size_px: Number(e.target.value) })}
                    className="w-full accent-emerald-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5">Ancho de Lectura</label>
                  <select
                    value={settings.reading_width}
                    onChange={(e) => updateSettings({ reading_width: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl text-xs border"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                  >
                    {READING_WIDTHS.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: POST-QUANTUM .cxnotes.pq BACKUP + DRY-RUN VERIFIER */}
          {securityModalTab === "backup" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Export */}
              <form onSubmit={handleExportPqBackup} className="cx-card rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                  <Download className="w-4 h-4" />
                  Exportar Contenedor .cxnotes.pq
                </div>
                <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  Cifra tu bóveda completa con <strong>NIST FIPS 203 ML-KEM-1024</strong> + <strong>Argon2id v19</strong> +{" "}
                  <strong>XChaCha20-Poly1305</strong> y sella el contenedor con firma híbrida{" "}
                  <strong>Ed25519 + NIST FIPS 204 ML-DSA-87</strong>.
                </p>
                <input
                  type="password"
                  value={backupPass}
                  onChange={(e) => setBackupPass(e.target.value)}
                  placeholder="Contraseña fuerte para el respaldo PQ..."
                  className="w-full px-3.5 py-2.5 rounded-xl text-xs border outline-none"
                  style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                />
                <button
                  type="submit"
                  className="w-full cx-touch-target cx-accent-btn rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Generar y Descargar Respaldo .cxnotes.pq
                </button>
              </form>

              {/* Dry-Run Backup Verifier & Restore */}
              <div className="cx-card rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                  <Upload className="w-4 h-4" />
                  Dry-Run Backup Verifier & Restauración
                </div>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                  Audita firmas Post-Cuánticas y desencapsulación antes de tocar tu bóveda activa.
                </p>

                <input ref={pqFileRef} type="file" accept=".pq,.cxnotes,.json" onChange={handleSelectPqFile} className="hidden" />
                <button
                  type="button"
                  onClick={() => pqFileRef.current?.click()}
                  className="w-full py-2.5 rounded-xl border border-dashed text-xs cursor-pointer"
                  style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                >
                  {loadedFilename ? `Archivo cargado: ${loadedFilename}` : "Seleccionar archivo .cxnotes.pq"}
                </button>

                <input
                  type="password"
                  value={importPass}
                  onChange={(e) => setImportPass(e.target.value)}
                  placeholder="Contraseña del respaldo .cxnotes.pq..."
                  className="w-full px-3.5 py-2.5 rounded-xl text-xs border outline-none"
                  style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleDryRunVerify}
                    className="flex-1 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer"
                    style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                  >
                    Verificar (Dry-Run)
                  </button>
                  <button
                    type="button"
                    disabled={!dryRunReport}
                    onClick={handleRestorePq}
                    className="flex-1 cx-accent-btn py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-40"
                  >
                    Restaurar Bóveda
                  </button>
                </div>

                {pqError && (
                  <div className="text-xs p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300">
                    {pqError}
                  </div>
                )}

                {dryRunReport && (
                  <div
                    className="rounded-xl p-3 border text-[11px] space-y-1.5"
                    style={{ borderColor: "var(--border-accent)", background: "var(--bg-hover)" }}
                  >
                    <div className="font-bold flex items-center gap-1.5" style={{ color: "var(--accent)" }}>
                      <CheckCircle2 className="w-4 h-4" /> Verificación Criptográfica Aprobada
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[10px]">
                      <span>Ed25519: {dryRunReport.ed25519_valid ? "VÁLIDA" : "FALLO"}</span>
                      <span>ML-DSA-87: {dryRunReport.ml_dsa_87_valid ? "VÁLIDA" : "FALLO"}</span>
                      <span>ML-KEM-1024: {dryRunReport.ml_kem_1024_valid ? "OK" : "FALLO"}</span>
                      <span>AEAD Tag: {dryRunReport.aead_integrity_valid ? "ÍNTEGRO" : "FALLO"}</span>
                    </div>
                    <div style={{ color: "var(--text-secondary)" }}>
                      Contenido: {dryRunReport.notebook_count} cuadernos · {dryRunReport.note_count} notas ·{" "}
                      {dryRunReport.event_count} eventos · {dryRunReport.attachment_count} adjuntos
                    </div>
                    <div className="font-mono text-[10px] truncate" style={{ color: "var(--text-muted)" }}>
                      SHA3-512: {dryRunReport.sha3_512_fingerprint}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: OPSEC (BIOMETRIC, LIVE PQ AUDIT, DECOY MODE, DOUBLE LOCK, AUTO-LOCK) */}
          {securityModalTab === "opsec" && (
            <div className="space-y-5">
              {/* Live Post-Quantum + Biometric Control Strip */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="cx-card rounded-2xl p-4 space-y-2" style={{ borderColor: "var(--border-accent)" }}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5" style={{ color: "var(--accent)" }}>
                      <ShieldCheck className="w-4 h-4" /> Auditoría Post-Cuántica Activa
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold" style={{ background: "var(--bg-hover)", color: "var(--accent)" }}>
                      {status?.pq_live_verified ? "VERIFICADA" : "ACTIVA"}
                    </span>
                  </div>
                  <div className="text-[11px] space-y-1" style={{ color: "var(--text-secondary)" }}>
                    <div>• Bóveda en reposo: <strong>XChaCha20-Poly1305</strong> (DEK 256-bit por nota) + <strong>Argon2id v19</strong></div>
                    <div>• Sello vivo y respaldos: <strong>NIST FIPS 203 ML-KEM-1024</strong> + <strong>FIPS 204 ML-DSA-87</strong> + <strong>Ed25519</strong></div>
                    {status?.pq_fingerprint && (
                      <div className="font-mono text-[10px] pt-1" style={{ color: "var(--text-muted)" }}>
                        Huella SHA3-512: {status.pq_fingerprint}
                      </div>
                    )}
                  </div>
                </div>

                <div className="cx-card rounded-2xl p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5" style={{ color: "var(--accent)" }}>
                      <KeyRound className="w-4 h-4" /> Desbloqueo Biométrico (Huella / Face ID)
                    </div>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      Instala un token aleatorio de 256 bits en <strong>Key Slot #2</strong> protegido por la biometría del dispositivo (tu frase maestra jamás se guarda en disco).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {status?.biometric_enabled ? (
                      <button
                        type="button"
                        onClick={() => useVaultStore.getState().disableBiometricUnlock()}
                        className="w-full py-2.5 rounded-xl border text-xs font-semibold cursor-pointer"
                        style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                      >
                        Desactivar Biometría y Purgar Key Slot #2
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => useVaultStore.getState().enableBiometricUnlock()}
                        className="w-full cx-accent-btn py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        Activar Desbloqueo con Biometría
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Decoy / Duress Vault */}
                <form onSubmit={handleConfigureDecoy} className="cx-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--warning)" }}>
                    <ShieldAlert className="w-4 h-4" />
                    Modo Coacción / Bóveda Señuelo (Travel Mode)
                  </div>
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    Una frase alternativa abre una bóveda limpia y creíble sin revelar la existencia de tus notas reales (tabla fija de 4 Key Slots indistinguibles).
                  </p>
                  <input
                    type="password"
                    value={decoyPass}
                    onChange={(e) => setDecoyPass(e.target.value)}
                    placeholder="Frase alternativa de coacción..."
                    className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                  />
                  <input
                    type="text"
                    value={decoyNoteTitle}
                    onChange={(e) => setDecoyNoteTitle(e.target.value)}
                    placeholder="Título nota inofensiva..."
                    className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                  />
                  <textarea
                    value={decoyNoteBody}
                    onChange={(e) => setDecoyNoteBody(e.target.value)}
                    rows={2}
                    className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                  />
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl border text-xs font-semibold cursor-pointer"
                    style={{ borderColor: "var(--warning)", color: "var(--warning)" }}
                  >
                    Instalar / Actualizar Bóveda Señuelo
                  </button>
                </form>

                {/* Double Lock (Vault Lock) */}
                <div className="cx-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                    <KeyRound className="w-4 h-4" />
                    Doble Candado (Vault Lock por Cuaderno/Nota)
                  </div>
                  <form onSubmit={handleCreateDoubleLock} className="space-y-2">
                    <input
                      type="text"
                      value={dlLabel}
                      onChange={(e) => setDlLabel(e.target.value)}
                      placeholder="Nombre del compartimento (Ej: Claves Frías)"
                      className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
                      style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                    />
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={dlPass}
                        onChange={(e) => setDlPass(e.target.value)}
                        placeholder="Segunda contraseña independiente..."
                        className="flex-1 px-3 py-2 rounded-xl text-xs border outline-none"
                        style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                      />
                      <button type="submit" className="cx-accent-btn px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer">
                        Crear
                      </button>
                    </div>
                  </form>

                  {doubleLocks.length > 0 && (
                    <div className="space-y-2 pt-2 border-t" style={{ borderColor: "var(--border-subtle)" }}>
                      {doubleLocks.map((dl) => {
                        const lockedCount = lockedNoteStubs.filter((s) => s.double_lock_id === dl.id).length;
                        return (
                          <div key={dl.id} className="p-2.5 rounded-xl border space-y-2" style={{ borderColor: "var(--border-subtle)" }}>
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold">{dl.label}</span>
                              <span className="text-[10px]" style={{ color: lockedCount > 0 ? "var(--warning)" : "var(--accent)" }}>
                                {lockedCount > 0 ? `${lockedCount} bloqueada(s)` : "Abierto en RAM"}
                              </span>
                            </div>
                            <div className="flex gap-1.5">
                              <input
                                type="password"
                                value={dlUnlockPass[dl.id] ?? ""}
                                onChange={(e) => setDlUnlockPass((p) => ({ ...p, [dl.id]: e.target.value }))}
                                placeholder="Contraseña secundaria..."
                                className="flex-1 px-2.5 py-1.5 rounded-lg text-xs border outline-none"
                                style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                              />
                              <button
                                type="button"
                                onClick={() => handleUnlockDoubleLock(dl.id)}
                                className="px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer"
                                style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                              >
                                Abrir
                              </button>
                              <button
                                type="button"
                                onClick={() => handleLockDoubleLock(dl.id)}
                                className="px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer"
                                style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
                              >
                                Cerrar
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Auto-Lock & Clipboard Clear Timers */}
              <div className="cx-card rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Auto-Bloqueo por Inactividad</label>
                  <select
                    value={settings.auto_lock_seconds}
                    onChange={(e) => updateSettings({ auto_lock_seconds: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                  >
                    <option value={60}>1 minuto</option>
                    <option value={300}>5 minutos</option>
                    <option value={900}>15 minutos</option>
                    <option value={0}>Desactivado</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">Limpieza Automática Portapapeles</label>
                  <select
                    value={settings.clipboard_clear_seconds}
                    onChange={(e) => updateSettings({ clipboard_clear_seconds: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                  >
                    <option value={15}>15 segundos</option>
                    <option value={30}>30 segundos</option>
                    <option value={60}>60 segundos</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 cursor-pointer self-center">
                  <input
                    type="checkbox"
                    checked={settings.lock_on_background}
                    onChange={(e) => updateSettings({ lock_on_background: e.target.checked })}
                  />
                  <span>Bloquear automáticamente al pasar a segundo plano</span>
                </label>
              </div>
            </div>
          )}

          {/* TAB 4: CIPHERTEXT-ONLY ZERO-KNOWLEDGE SYNC */}
          {securityModalTab === "sync" && (
            <div className="space-y-4">
              <div className="cx-card rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                  <FolderSync className="w-4 h-4" />
                  Sincronización Ciphertext-Only (Carpeta Local · Syncthing · iCloud · Drive · WebDAV)
                </div>
                <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  Solo salen blobs cifrados opacos (`routing_tag`, `header_ct`, `payload_ct`, `cipher_hash`). En Android offline sin permiso <code>INTERNET</code>, apunta a tu carpeta compartida por Syncthing o almacenamiento local.
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={syncFolder}
                    onChange={(e) => setSyncFolder(e.target.value)}
                    placeholder="/ruta/a/carpeta/Syncthing/CryptexNotes"
                    className="flex-1 min-w-[220px] px-3.5 py-2.5 rounded-xl text-xs border outline-none"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                  />
                  <button
                    type="button"
                    onClick={handleFolderSyncExport}
                    className="cx-accent-btn px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Escribir Blobs Cifrados
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCiphertextSync}
                    className="px-4 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer"
                    style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                  >
                    Descargar Paquete .cxsync
                  </button>
                </div>
                {syncPreview && (
                  <pre
                    className="text-[10px] font-mono p-3 rounded-xl overflow-x-auto border"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--accent)" }}
                  >
                    {syncPreview}...
                  </pre>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
