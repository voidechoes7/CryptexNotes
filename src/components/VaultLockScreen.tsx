import React, { useState } from "react";
import {
  Cpu,
  Database,
  Eye,
  EyeOff,
  Fingerprint,
  FolderOpen,
  KeyRound,
  Lock,
  PlusCircle,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { hasLocalBiometricToken } from "../lib/biometrics";
import { CURATED_THEMES, LOGO_VARIANTS } from "../lib/themes";
import { useVaultStore } from "../store/useVaultStore";
import { LogoMark } from "./LogoMark";

export const VaultLockScreen: React.FC = () => {
  const {
    status,
    vaults,
    settings,
    createVault,
    createNamedVault,
    selectVault,
    unlockVault,
    unlockWithBiometric,
    updateSettings,
  } = useVaultStore();

  const activeVault = vaults.find((v) => v.is_active) ?? vaults[0] ?? null;
  const isNew = !status?.initialized;

  const [mode, setMode] = useState<"unlock" | "new-vault" | "open-path">("unlock");
  const [newVaultName, setNewVaultName] = useState("");
  const [externalPath, setExternalPath] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [hwPepper, setHwPepper] = useState("");
  const [showHwPepper, setShowHwPepper] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canUseBiometric =
    !isNew &&
    mode === "unlock" &&
    Boolean(status?.biometric_enabled) &&
    hasLocalBiometricToken(activeVault?.path ?? "vault.cxdb");

  const strengthScore = (() => {
    let s = 0;
    if (passphrase.length >= 10) s++;
    if (passphrase.length >= 16) s++;
    if (/[A-Z]/.test(passphrase) && /[a-z]/.test(passphrase)) s++;
    if (/\d/.test(passphrase) && /[^A-Za-z0-9]/.test(passphrase)) s++;
    return s;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === "open-path") {
      if (!externalPath.trim()) {
        setError("Introduce la ruta completa del archivo de bóveda (.cxdb).");
        return;
      }
      setBusy(true);
      try {
        await selectVault(externalPath.trim());
        setExternalPath("");
        setMode("unlock");
      } catch (err: any) {
        setError(String(err?.message ?? err));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!passphrase.trim()) {
      setError("Introduce tu frase maestra.");
      return;
    }

    const creating = isNew || mode === "new-vault";
    if (mode === "new-vault" && !newVaultName.trim()) {
      setError("Escribe un nombre para la nueva bóveda (ej. Trabajo, Diario).");
      return;
    }
    if (creating && passphrase !== confirmPass) {
      setError("Las frases maestras no coinciden.");
      return;
    }
    if (creating && passphrase.length < 8) {
      setError("Usa al menos 8 caracteres (recomendado 14+) para proteger tu bóveda.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "new-vault") {
        await createNamedVault(newVaultName.trim(), passphrase, hwPepper.trim() || null);
      } else if (isNew) {
        await createVault(passphrase, hwPepper.trim() || null);
      } else {
        await unlockVault(passphrase, hwPepper.trim() || null);
      }
      setPassphrase("");
      setConfirmPass("");
      setNewVaultName("");
    } catch (err: any) {
      setError(String(err?.message ?? err ?? "Error al desbloquear bóveda"));
    } finally {
      setBusy(false);
    }
  };

  const handleBiometricUnlock = async () => {
    setError(null);
    setBusy(true);
    try {
      await unlockWithBiometric();
    } catch (err: any) {
      setError(String(err?.message ?? err ?? "Fallo de verificación biométrica"));
    } finally {
      setBusy(false);
    }
  };

  const handleSelectVault = async (vaultPath: string) => {
    setError(null);
    setPassphrase("");
    setConfirmPass("");
    setMode("unlock");
    try {
      await selectVault(vaultPath);
    } catch (err: any) {
      setError(String(err?.message ?? err));
    }
  };

  const creatingMode = isNew || mode === "new-vault";

  return (
    <div className="h-[100dvh] w-full overflow-y-auto pt-safe pb-safe px-4 py-5 flex flex-col items-center justify-between gap-4">
      {/* Top Bar (in normal flow so it NEVER overlaps the card on mobile or desktop) */}
      <div className="w-full max-w-md flex items-center justify-between gap-2 shrink-0">
        <span
          className="text-[11px] font-medium px-2.5 py-1 rounded-full border inline-flex items-center gap-1.5"
          style={{
            borderColor: "var(--border-accent)",
            background: "var(--bg-hover)",
            color: "var(--accent)",
          }}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          CNSA 2.0 · Zero-Knowledge
        </span>

        <div className="cx-glass border rounded-full px-2.5 py-1 flex items-center gap-1.5">
          {CURATED_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.name}
              aria-label={`Tema ${t.name}`}
              onClick={() => updateSettings({ theme_id: t.id, logo_variant: t.recommendedLogo })}
              className="w-4 h-4 rounded-full transition-transform hover:scale-110 cursor-pointer"
              style={{
                background: `linear-gradient(135deg, ${t.swatches[0]} 45%, ${t.swatches[2]} 100%)`,
                outline: settings.theme_id === t.id ? "2px solid var(--accent)" : "1px solid var(--border-subtle)",
                outlineOffset: "2px",
              }}
            />
          ))}
        </div>
      </div>

      {/* Center Lock Card */}
      <div className="w-full max-w-md cx-glass border rounded-3xl p-5 sm:p-7 shadow-2xl relative overflow-hidden my-auto shrink-0">
        <div
          className="absolute inset-x-0 top-0 h-[2px]"
          style={{
            background: "linear-gradient(90deg, transparent, var(--accent), transparent)",
          }}
        />

        {/* Brand & PQC Live Seal */}
        <div className="flex flex-col items-center text-center mb-5">
          <LogoMark variant={settings.logo_variant} size={64} className="mb-2.5" />
          <h1 className="text-xl sm:text-2xl font-bold tracking-[0.14em]">
            CRYPTEX<span style={{ color: "var(--accent)" }}>NOTES</span>
          </h1>
          <div
            className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] sm:text-[11px] font-medium border"
            style={{
              borderColor: "var(--border-accent)",
              background: "var(--bg-hover)",
              color: "var(--accent)",
            }}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>ML-KEM-1024 · ML-DSA-87 · XChaCha20-Poly1305</span>
          </div>
          {status?.pq_live_verified && status.pq_fingerprint && (
            <div className="mt-1 text-[10px] font-mono" style={{ color: "var(--text-muted)" }}>
              Sello PQC verificado: {status.pq_fingerprint.slice(0, 16)}…
            </div>
          )}
        </div>

        {/* Multi-Vault Switcher on Entry Screen */}
        <div className="mb-4 p-2.5 rounded-2xl border space-y-2" style={{ borderColor: "var(--border-subtle)", background: "var(--bg-elevated)" }}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold inline-flex items-center gap-1.5" style={{ color: "var(--text-secondary)" }}>
              <Database className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
              Bóveda Activa
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode(mode === "new-vault" ? "unlock" : "new-vault");
                }}
                className="text-[11px] px-2 py-1 rounded-lg border inline-flex items-center gap-1 cursor-pointer"
                style={{
                  borderColor: mode === "new-vault" ? "var(--border-accent)" : "var(--border-subtle)",
                  color: mode === "new-vault" ? "var(--accent)" : "var(--text-secondary)",
                }}
              >
                <PlusCircle className="w-3 h-3" /> Otra bóveda
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode(mode === "open-path" ? "unlock" : "open-path");
                }}
                className="text-[11px] px-2 py-1 rounded-lg border inline-flex items-center gap-1 cursor-pointer"
                style={{
                  borderColor: mode === "open-path" ? "var(--border-accent)" : "var(--border-subtle)",
                  color: mode === "open-path" ? "var(--accent)" : "var(--text-secondary)",
                }}
              >
                <FolderOpen className="w-3 h-3" /> Abrir .cxdb
              </button>
            </div>
          </div>

          {vaults.length > 0 && mode === "unlock" && (
            <div className="flex flex-wrap gap-1.5">
              {vaults.map((v) => (
                <button
                  key={v.path}
                  type="button"
                  onClick={() => handleSelectVault(v.path)}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    background: v.is_active ? "var(--bg-hover)" : "var(--bg-card)",
                    borderColor: v.is_active ? "var(--border-accent)" : "var(--border-subtle)",
                    color: v.is_active ? "var(--accent)" : "var(--text-secondary)",
                  }}
                >
                  <Lock className="w-3 h-3" />
                  <span className="truncate max-w-[140px]">{v.name}</span>
                  {v.biometric_enabled && <Fingerprint className="w-3 h-3 opacity-80" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Biometric Unlock Fast Path */}
        {canUseBiometric && (
          <div className="mb-4">
            <button
              type="button"
              disabled={busy}
              onClick={handleBiometricUnlock}
              className="w-full cx-touch-target rounded-xl border font-semibold text-sm flex items-center justify-center gap-2 transition cursor-pointer hover:opacity-95"
              style={{
                borderColor: "var(--border-accent)",
                background: "var(--bg-hover)",
                color: "var(--accent)",
              }}
            >
              <Fingerprint className="w-5 h-5" />
              <span>Desbloquear con Biometría (Huella / Face ID)</span>
            </button>
            <div className="flex items-center gap-2 my-3 text-[10px] uppercase tracking-widest" style={{ color: "var(--text-muted)" }}>
              <span className="h-px flex-1" style={{ background: "var(--border-subtle)" }} />
              <span>o con Frase Maestra / Señuelo</span>
              <span className="h-px flex-1" style={{ background: "var(--border-subtle)" }} />
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "open-path" ? (
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                Ruta del archivo de otra bóveda (`.cxdb`)
              </label>
              <input
                type="text"
                value={externalPath}
                onChange={(e) => setExternalPath(e.target.value)}
                placeholder="/ruta/a/otra-boveda.cxdb"
                autoFocus
                className="w-full px-3.5 py-3 rounded-xl text-sm border outline-none"
                style={{
                  background: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
          ) : (
            <>
              {mode === "new-vault" && (
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                    Nombre de la Nueva Bóveda Independiente
                  </label>
                  <input
                    type="text"
                    value={newVaultName}
                    onChange={(e) => setNewVaultName(e.target.value)}
                    placeholder="Ej: Trabajo, Diario Privado, Finanzas..."
                    autoFocus
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm border outline-none"
                    style={{
                      background: "var(--bg-elevated)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                  {creatingMode
                    ? "Crear Frase Maestra de Bóveda"
                    : `Frase Maestra para "${activeVault?.name ?? "Bóveda Principal"}" (o Frase Señuelo)`}
                </label>
                <div className="relative">
                  <KeyRound
                    className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    type={showPw ? "text" : "password"}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder={creatingMode ? "Ej: Nebula-Cripto-2026-Fuerte!" : "Introduce tu frase maestra..."}
                    autoFocus={mode !== "new-vault"}
                    className="w-full pl-10 pr-11 py-3 rounded-xl text-sm border outline-none transition"
                    style={{
                      background: "var(--bg-elevated)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Mostrar frase"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded cursor-pointer"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {creatingMode && passphrase.length > 0 && (
                  <div className="mt-2 flex items-center gap-1.5">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="h-1 flex-1 rounded-full transition-all"
                        style={{
                          backgroundColor:
                            i < strengthScore
                              ? strengthScore >= 3
                                ? "var(--accent)"
                                : "var(--warning)"
                              : "var(--border-subtle)",
                        }}
                      />
                    ))}
                    <span className="text-[11px] ml-1" style={{ color: "var(--text-muted)" }}>
                      {strengthScore >= 3 ? "Fuerte" : strengthScore >= 2 ? "Media" : "Débil"}
                    </span>
                  </div>
                )}
              </div>

              {creatingMode && (
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                    Confirmar Frase Maestra
                  </label>
                  <input
                    type={showPw ? "text" : "password"}
                    value={confirmPass}
                    onChange={(e) => setConfirmPass(e.target.value)}
                    placeholder="Repite tu frase maestra..."
                    className="w-full px-3.5 py-3 rounded-xl text-sm border outline-none"
                    style={{
                      background: "var(--bg-elevated)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowHwPepper((v) => !v)}
                  className="text-xs flex items-center gap-1.5 cursor-pointer"
                  style={{ color: "var(--text-muted)" }}
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>{showHwPepper ? "Ocultar Pepper de Hardware" : "+ Pepper de Hardware (Keystore / Keychain)"}</span>
                </button>
                {showHwPepper && (
                  <input
                    type="password"
                    value={hwPepper}
                    onChange={(e) => setHwPepper(e.target.value)}
                    placeholder="Pepper opcional vinculado al dispositivo..."
                    className="mt-2 w-full px-3.5 py-2.5 rounded-xl text-xs border outline-none"
                    style={{
                      background: "var(--bg-elevated)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                )}
              </div>
            </>
          )}

          {error && (
            <div
              role="alert"
              className="text-xs px-3.5 py-2.5 rounded-xl border"
              style={{
                borderColor: "rgba(244, 63, 94, 0.45)",
                background: "rgba(244, 63, 94, 0.12)",
                color: "#fda4af",
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full cx-touch-target cx-accent-btn rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
          >
            {busy ? (
              <>
                <Sparkles className="w-4 h-4 animate-spin" />
                <span>Derivando llave Argon2id v19...</span>
              </>
            ) : mode === "open-path" ? (
              <>
                <FolderOpen className="w-4 h-4" />
                <span>Cargar Bóveda Externa</span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                <span>
                  {mode === "new-vault"
                    ? "Crear y Abrir Nueva Bóveda"
                    : isNew
                      ? "Inicializar Bóveda Cifrada"
                      : "Desbloquear Bóveda"}
                </span>
              </>
            )}
          </button>
        </form>

        {/* Mini In-App Logo Variant Switcher */}
        <div className="mt-5 pt-4 border-t" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center justify-between text-[11px] mb-2" style={{ color: "var(--text-muted)" }}>
            <span>Variante del Emblema</span>
            <span>Argon2id {status ? `${Math.round(status.kdf_m_kib / 1024)} MiB · t=${status.kdf_t}` : "128 MiB · t=5"}</span>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {LOGO_VARIANTS.map((v) => (
              <button
                key={v.id}
                type="button"
                title={v.name}
                onClick={() => updateSettings({ logo_variant: v.id })}
                className="flex items-center justify-center p-1 rounded-xl transition cursor-pointer"
                style={{
                  background: settings.logo_variant === v.id ? "var(--bg-hover)" : "transparent",
                  border:
                    settings.logo_variant === v.id
                      ? "1px solid var(--border-accent)"
                      : "1px solid transparent",
                }}
              >
                <LogoMark variant={v.id} size={28} />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom spacer for vertical centering */}
      <div className="h-1 shrink-0" />
    </div>
  );
};
