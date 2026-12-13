import React from "react";
import { BookOpen, Calendar, Plus, Search, Shield } from "lucide-react";
import { useVaultStore } from "../store/useVaultStore";

/**
 * Ergonomic Mobile Bottom Bar (Android & iOS) with 5 >=48px touch targets:
 * Notas · Calendario · + Nueva · Buscar RAM · Bóveda
 */
export const MobileNav: React.FC = () => {
  const { activeView, setActiveView, setSearchOpen, openSecurityModal, createNote } = useVaultStore();

  const handleQuickNew = async () => {
    await createNote({
      title: "Nueva Nota Móvil",
      content_text: "",
      content_json: JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }),
    });
  };

  return (
    <nav
      aria-label="Navegación móvil"
      className="md:hidden cx-glass border-t px-2 pt-1.5 pb-safe grid grid-cols-5 items-center shrink-0 z-30"
      style={{ borderColor: "var(--border-subtle)" }}
    >
      <button
        type="button"
        onClick={() => setActiveView("notes")}
        className="cx-touch-target flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
        style={{ color: activeView === "notes" ? "var(--accent)" : "var(--text-muted)" }}
      >
        <BookOpen className="w-5 h-5" />
        <span>Notas</span>
      </button>

      <button
        type="button"
        onClick={() => setActiveView("calendar")}
        className="cx-touch-target flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
        style={{ color: activeView === "calendar" || activeView === "today" ? "var(--accent)" : "var(--text-muted)" }}
      >
        <Calendar className="w-5 h-5" />
        <span>Calendario</span>
      </button>

      <div className="flex items-center justify-center">
        <button
          type="button"
          onClick={handleQuickNew}
          aria-label="Nueva Nota"
          className="cx-touch-target w-12 h-12 rounded-2xl cx-accent-btn flex items-center justify-center -mt-3 shadow-lg cursor-pointer"
        >
          <Plus className="w-6 h-6" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => setSearchOpen(true)}
        className="cx-touch-target flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
        style={{ color: "var(--text-muted)" }}
      >
        <Search className="w-5 h-5" />
        <span>Buscar</span>
      </button>

      <button
        type="button"
        onClick={() => openSecurityModal("opsec")}
        className="cx-touch-target flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
        style={{ color: "var(--text-muted)" }}
      >
        <Shield className="w-5 h-5" />
        <span>Bóveda</span>
      </button>
    </nav>
  );
};
