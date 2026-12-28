import React, { useEffect } from "react";
import { Bell, Lock, ShieldCheck } from "lucide-react";
import { CalendarView } from "./components/CalendarView";
import { InspectorDrawer } from "./components/InspectorDrawer";
import { LogoMark } from "./components/LogoMark";
import { MobileNav } from "./components/MobileNav";
import { NoteList } from "./components/NoteList";
import { RichEditor } from "./components/RichEditor";
import { SearchModal } from "./components/SearchModal";
import { Sidebar } from "./components/Sidebar";
import { TodayCommandCenter } from "./components/TodayCommandCenter";
import { VaultLockScreen } from "./components/VaultLockScreen";
import { VaultSecurityModal } from "./components/VaultSecurityModal";
import { useVaultStore } from "./store/useVaultStore";

export const App: React.FC = () => {
  const {
    status,
    settings,
    notes,
    selectedNoteId,
    activeView,
    focusZen,
    inspectorOpen,
    toast,
    activeReminder,
    initStatus,
    lockVault,
    setSearchOpen,
    dismissReminder,
  } = useVaultStore();

  useEffect(() => {
    initStatus();
  }, [initStatus]);

  // Global keyboard shortcuts (Ctrl+K In-RAM search, Ctrl+Shift+L instant Vault Lock)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (status?.unlocked) setSearchOpen(true);
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        if (status?.unlocked) lockVault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [status?.unlocked, setSearchOpen, lockVault]);

  // Auto-lock on inactivity and on app backgrounding (OPSEC)
  useEffect(() => {
    if (!status?.unlocked) return;

    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const resetIdle = () => {
      if (idleTimer) clearTimeout(idleTimer);
      if (settings.auto_lock_seconds > 0) {
        idleTimer = setTimeout(() => {
          lockVault();
        }, settings.auto_lock_seconds * 1000);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden && settings.lock_on_background) {
        lockVault();
      }
    };

    resetIdle();
    const events = ["pointerdown", "keydown", "mousemove", "touchstart"];
    events.forEach((ev) => window.addEventListener(ev, resetIdle, { passive: true }));
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      events.forEach((ev) => window.removeEventListener(ev, resetIdle));
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [status?.unlocked, settings.auto_lock_seconds, settings.lock_on_background, lockVault]);

  if (!status || !status.unlocked) {
    return <VaultLockScreen />;
  }

  const activeNote = notes.find((n) => n.id === selectedNoteId) ?? null;

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden">
      {/* Mobile Compact Header with status-bar safe-area */}
      <div
        className="md:hidden px-3.5 pb-2.5 pt-safe cx-glass border-b flex items-center justify-between gap-2 shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <LogoMark variant={settings.logo_variant} size={28} showWordmark />
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className="text-[10px] px-2 py-0.5 rounded-full border inline-flex items-center gap-1"
            style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
          >
            <ShieldCheck className="w-3 h-3" /> PQC
          </span>
          <button
            type="button"
            onClick={() => lockVault()}
            aria-label="Bloquear Bóveda"
            className="p-2 rounded-xl border cursor-pointer"
            style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
          >
            <Lock className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Responsive Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Desktop Sidebar */}
        {!focusZen && (
          <div className="hidden md:flex h-full">
            <Sidebar />
          </div>
        )}

        {/* Active View Content */}
        {activeView === "today" && <TodayCommandCenter />}
        {activeView === "calendar" && <CalendarView />}
        {activeView === "notes" && (
          <div className="flex-1 flex min-w-0 h-full overflow-hidden">
            {!focusZen && (
              <div className={`${activeNote ? "hidden md:flex" : "flex w-full md:w-auto"} h-full`}>
                <NoteList />
              </div>
            )}

            {activeNote ? (
              <div className="flex-1 flex min-w-0 h-full overflow-hidden">
                <RichEditor note={activeNote} />
                {!focusZen && inspectorOpen && (
                  <div className="hidden xl:flex h-full">
                    <InspectorDrawer note={activeNote} />
                  </div>
                )}
              </div>
            ) : (
              <div className="hidden md:flex flex-1 flex-col items-center justify-center p-8 text-center">
                <LogoMark variant={settings.logo_variant} size={64} className="mb-4 opacity-90" />
                <h2 className="text-lg font-bold">Selecciona o crea una nota cifrada</h2>
                <p className="text-xs mt-1 max-w-sm" style={{ color: "var(--text-muted)" }}>
                  Todas tus notas, bocetos y adjuntos se cifran en memoria antes de tocar el disco.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile Bottom Ergonomic Navigation (>=48px touch targets) */}
      <MobileNav />

      {/* Overlays */}
      <SearchModal />
      <VaultSecurityModal />

      {/* Local Offline Reminder Banner */}
      {activeReminder && (
        <div
          className="fixed top-4 right-4 z-50 max-w-sm cx-glass border rounded-2xl p-3.5 shadow-2xl flex items-start gap-3"
          style={{ borderColor: "var(--border-accent)" }}
        >
          <Bell className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "var(--accent)" }} />
          <div className="flex-1 min-w-0">
            <div className="text-xs font-bold">{activeReminder.title}</div>
            <div className="text-[11px] mt-0.5" style={{ color: "var(--text-secondary)" }}>
              {activeReminder.body}
            </div>
          </div>
          <button type="button" onClick={dismissReminder} className="text-xs underline cursor-pointer">
            OK
          </button>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-5 right-4 z-50 px-4 py-2.5 rounded-2xl cx-glass border text-xs font-medium shadow-2xl"
          style={{
            borderColor:
              toast.kind === "error"
                ? "var(--danger)"
                : toast.kind === "warning"
                  ? "var(--warning)"
                  : "var(--border-accent)",
            color: "var(--text-primary)",
          }}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
};

export default App;
