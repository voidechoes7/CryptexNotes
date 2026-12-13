import React, { useState } from "react";
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, Sparkles, Cpu } from "lucide-react";
import { useVaultStore } from "../store/useVaultStore";
import { CURATED_THEMES, LOGO_VARIANTS } from "../lib/themes";
import { LogoMark } from "./LogoMark";

export const VaultLockScreen: React.FC = () => {
  const { status, settings, createVault, unlockVault, updateSettings } = useVaultStore();
  const isNew = !status?.initialized;

  const [passphrase, setPassphrase] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [hwPepper, setHwPepper] = useState("");
  const [showHwPepper, setShowHwPepper] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    if (!passphrase.trim()) {
      setError("Introduce tu frase maestra.");
      return;
    }
    if (isNew && passphrase !== confirmPass) {
      setError("Las frases maestras no coinciden.");
      return;
    }
    if (isNew && passphrase.length < 8) {
      setError("Usa al menos 8 caracteres (recomendado 14+) para proteger tu bóveda.");
      return;
    }
    setBusy(true);
    try {
      if (isNew) {
        await createVault(passphrase, hwPepper.trim() || null);
      } else {
        await unlockVault(passphrase, hwPepper.trim() || null);
      }
      setPassphrase("");
      setConfirmPass("");
    } catch (err: any) {
      setError(String(err?.message ?? err ?? "Error al desbloquear bóveda"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full w-full flex flex-col items-center justify-center p-4 overflow-y-auto relative">
      {/* Subtle top-right quick theme & logo selector */}
      <div className="fixed top-4 right-4 flex items-center gap-2 z-20">
        <div className="cx-glass border rounded-full px-3 py-1.5 flex items-center gap-1.5">
          {CURATED_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.name}
              onClick={() => updateSettings({ theme_id: t.id, logo_variant: t.recommendedLogo })}
              className="w-5 h-5 rounded-full transition-transform hover:scale-110 cursor-pointer"
              style={{
                background: `linear-gradient(135deg, ${t.swatches[0]} 45%, ${t.swatches[2]} 100%)`,
                outline: settings.theme_id === t.id ? "2px solid var(--accent)" : "1px solid var(--border-subtle)",
                outlineOffset: "2px",
              }}
            />
          ))}
        </div>
      </div>

      <div className="w-full max-w-md cx-glass border rounded-3xl p-7 shadow-2xl relative overflow-hidden">
        {/* Top ambient accent hairline */}
        <div
          className="absolute inset-x-0 top-0 h-[2px]"
          style={{
            background: "linear-gradient(90deg, transparent, var(--accent), transparent)",
          }}
        />

        <div className="flex flex-col items-center text-center mb-6">
          <LogoMark variant={settings.logo_variant} size={74} className="mb-3" />
          <h1 className="text-2xl font-bold tracking-[0.14em]">
            CRYPTEX<span style={{ color: "var(--accent)" }}>NOTES</span>
          </h1>
          <p className="text-xs tracking-[0.22em] uppercase mt-1" style={{ color: "var(--text-muted)" }}>
            Zero-Knowledge · Post-Quantum Vault
          </p>

          <div
            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border"
            style={{
              borderColor: "var(--border-accent)",
              background: "var(--bg-hover)",
              color: "var(--accent)",
            }}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>ML-KEM-1024 · ML-DSA-87 · XChaCha20-Poly1305</span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
              {isNew ? "Crear Frase Maestra de Bóveda" : "Frase Maestra (o Frase Señuelo)"}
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
                placeholder={isNew ? "Ej: Nebula-Cripto-2026-Fuerte!" : "Introduce tu frase maestra..."}
                autoFocus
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

            {isNew && passphrase.length > 0 && (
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

          {isNew && (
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

          {/* Optional Hardware Pepper toggle */}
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
            ) : (
              <>
                <Lock className="w-4 h-4" />
                <span>{isNew ? "Inicializar Bóveda Cifrada" : "Desbloquear Bóveda"}</span>
              </>
            )}
          </button>
        </form>

        {/* Mini In-App Logo Variant Switcher */}
        <div className="mt-6 pt-4 border-t" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center justify-between text-[11px] mb-2" style={{ color: "var(--text-muted)" }}>
            <span>Variante del Emblema</span>
            <span>Argon2id {status ? `${Math.round(status.kdf_m_kib / 1024)} MiB · t=${status.kdf_t}` : "128 MiB · t=5"}</span>
          </div>
          <div className="grid grid-cols-6 gap-2">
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
                <LogoMark variant={v.id} size={30} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
