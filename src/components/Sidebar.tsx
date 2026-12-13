import React, { useState } from "react";
import {
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Hash,
  LayoutDashboard,
  Lock,
  Pin,
  Plus,
  Search,
  Settings,
  Shield,
  Star,
  Trash2,
} from "lucide-react";
import { useVaultStore } from "../store/useVaultStore";
import { LogoMark } from "./LogoMark";

const NOTEBOOK_COLORS = ["#10F5A0", "#38BDF8", "#F59E0B", "#FF2A85", "#A855F7", "#E5C158"];

export const Sidebar: React.FC = () => {
  const {
    settings,
    notebooks,
    sections,
    notes,
    events,
    tags,
    activeView,
    filterMode,
    selectedNotebookId,
    selectedSectionId,
    selectedTag,
    setActiveView,
    setFilter,
    setSearchOpen,
    openSecurityModal,
    lockVault,
    createNotebook,
    createSection,
  } = useVaultStore();

  const [expandedNb, setExpandedNb] = useState<Record<string, boolean>>({});
  const [newNbOpen, setNewNbOpen] = useState(false);
  const [newNbName, setNewNbName] = useState("");
  const [newNbColor, setNewNbColor] = useState(NOTEBOOK_COLORS[0]);
  const [newSecForNb, setNewSecForNb] = useState<string | null>(null);
  const [newSecName, setNewSecName] = useState("");

  const activeNotes = notes.filter((n) => !n.is_trashed);
  const trashedCount = notes.filter((n) => n.is_trashed).length;
  const pinnedCount = activeNotes.filter((n) => n.is_pinned).length;
  const favCount = activeNotes.filter((n) => n.is_favorite).length;
  const todayIso = new Date().toISOString().slice(0, 10);
  const todayEventsCount = events.filter((e) => e.date_iso === todayIso).length;

  const handleCreateNb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNbName.trim()) return;
    await createNotebook(newNbName.trim(), "book", newNbColor, "obsidian-mesh");
    setNewNbName("");
    setNewNbOpen(false);
  };

  const handleCreateSec = async (e: React.FormEvent, nbId: string) => {
    e.preventDefault();
    if (!newSecName.trim()) return;
    await createSection(nbId, newSecName.trim(), "folder", "#10F5A0");
    setNewSecName("");
    setNewSecForNb(null);
    setExpandedNb((prev) => ({ ...prev, [nbId]: true }));
  };

  return (
    <aside
      className="h-full w-64 shrink-0 cx-glass border-r flex flex-col select-none"
      style={{ borderColor: "var(--border-subtle)" }}
    >
      {/* Brand header */}
      <div className="px-4 py-3.5 flex items-center justify-between border-b" style={{ borderColor: "var(--border-subtle)" }}>
        <LogoMark variant={settings.logo_variant} size={34} showWordmark />
        <button
          type="button"
          onClick={() => lockVault()}
          title="Bloquear bóveda y purgar RAM (Zeroize)"
          className="p-2 rounded-xl border transition cursor-pointer hover:opacity-90"
          style={{
            borderColor: "var(--border-accent)",
            background: "var(--bg-hover)",
            color: "var(--accent)",
          }}
        >
          <Lock className="w-4 h-4" />
        </button>
      </div>

      {/* Quick In-RAM Search trigger */}
      <div className="px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="w-full px-3 py-2 rounded-xl border text-xs flex items-center justify-between transition cursor-pointer"
          style={{
            background: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-muted)",
          }}
        >
          <span className="inline-flex items-center gap-2">
            <Search className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            Buscar en RAM...
          </span>
          <kbd className="text-[10px] px-1.5 py-0.5 rounded border" style={{ borderColor: "var(--border-subtle)" }}>
            Ctrl+K
          </kbd>
        </button>
      </div>

      {/* Scrollable Navigation */}
      <div className="flex-1 overflow-y-auto px-2.5 py-1 space-y-4">
        {/* Primary Views */}
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => setActiveView("today")}
            className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between transition cursor-pointer"
            style={{
              background: activeView === "today" ? "var(--bg-hover)" : "transparent",
              color: activeView === "today" ? "var(--accent)" : "var(--text-primary)",
              border: activeView === "today" ? "1px solid var(--border-accent)" : "1px solid transparent",
            }}
          >
            <span className="inline-flex items-center gap-2.5">
              <LayoutDashboard className="w-4 h-4" />
              Hoy · Command Center
            </span>
            {todayEventsCount > 0 && (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold"
                style={{ background: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                {todayEventsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveView("calendar")}
            className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between transition cursor-pointer"
            style={{
              background: activeView === "calendar" ? "var(--bg-hover)" : "transparent",
              color: activeView === "calendar" ? "var(--accent)" : "var(--text-primary)",
              border: activeView === "calendar" ? "1px solid var(--border-accent)" : "1px solid transparent",
            }}
          >
            <span className="inline-flex items-center gap-2.5">
              <Calendar className="w-4 h-4" />
              Calendario Cifrado
            </span>
            <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
              {events.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFilter("all")}
            className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between transition cursor-pointer"
            style={{
              background: activeView === "notes" && filterMode === "all" ? "var(--bg-hover)" : "transparent",
              color: activeView === "notes" && filterMode === "all" ? "var(--accent)" : "var(--text-primary)",
              border:
                activeView === "notes" && filterMode === "all"
                  ? "1px solid var(--border-accent)"
                  : "1px solid transparent",
            }}
          >
            <span className="inline-flex items-center gap-2.5">
              <BookOpen className="w-4 h-4" />
              Todas las Notas
            </span>
            <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
              {activeNotes.length}
            </span>
          </button>
        </div>

        {/* Smart Filters */}
        <div className="space-y-0.5">
          <div className="px-3 text-[10px] font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--text-muted)" }}>
            Accesos Rápidos
          </div>
          {[
            { id: "pinned" as const, label: "Fijadas", count: pinnedCount, Icon: Pin },
            { id: "favorites" as const, label: "Favoritos", count: favCount, Icon: Star },
            { id: "trash" as const, label: "Papelera (Zero-Wipe)", count: trashedCount, Icon: Trash2 },
          ].map(({ id, label, count, Icon }) => {
            const active = activeView === "notes" && filterMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className="w-full px-3 py-1.5 rounded-lg text-xs flex items-center justify-between transition cursor-pointer"
                style={{
                  background: active ? "var(--bg-hover)" : "transparent",
                  color: active ? "var(--accent)" : "var(--text-secondary)",
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </span>
                <span className="text-[10px] opacity-70">{count}</span>
              </button>
            );
          })}
        </div>

        {/* Spaces / Notebooks -> Sections (OneNote Hierarchy) */}
        <div>
          <div className="px-3 flex items-center justify-between mb-1">
            <span className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: "var(--text-muted)" }}>
              Cuadernos & Secciones
            </span>
            <button
              type="button"
              onClick={() => setNewNbOpen((v) => !v)}
              title="Nuevo Cuaderno"
              className="p-1 rounded hover:opacity-80 cursor-pointer"
              style={{ color: "var(--accent)" }}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {newNbOpen && (
            <form onSubmit={handleCreateNb} className="mx-2 mb-2 p-2.5 rounded-xl cx-card space-y-2">
              <input
                type="text"
                value={newNbName}
                onChange={(e) => setNewNbName(e.target.value)}
                placeholder="Nombre del cuaderno..."
                autoFocus
                className="w-full px-2.5 py-1.5 rounded-lg text-xs border outline-none"
                style={{
                  background: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  {NOTEBOOK_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewNbColor(c)}
                      className="w-4 h-4 rounded-full cursor-pointer"
                      style={{
                        backgroundColor: c,
                        outline: newNbColor === c ? "2px solid var(--text-primary)" : "none",
                      }}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  className="cx-accent-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                >
                  Crear
                </button>
              </div>
            </form>
          )}

          <div className="space-y-0.5">
            {notebooks.map((nb) => {
              const nbSections = sections.filter((s) => s.notebook_id === nb.id);
              const nbCount = activeNotes.filter((n) => n.notebook_id === nb.id).length;
              const expanded = expandedNb[nb.id] ?? true;
              const isSelected = activeView === "notes" && filterMode === "notebook" && selectedNotebookId === nb.id;

              return (
                <div key={nb.id}>
                  <div
                    className="group flex items-center justify-between px-2 py-1.5 rounded-lg text-xs transition"
                    style={{
                      background: isSelected ? "var(--bg-hover)" : "transparent",
                      color: isSelected ? "var(--accent)" : "var(--text-primary)",
                    }}
                  >
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setExpandedNb((p) => ({ ...p, [nb.id]: !expanded }))}
                        className="p-0.5 cursor-pointer opacity-70"
                      >
                        {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilter("notebook", nb.id)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: nb.color }} />
                        <span className="truncate font-medium">{nb.name}</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Nueva Sección"
                        onClick={() => setNewSecForNb(newSecForNb === nb.id ? null : nb.id)}
                        className="opacity-0 group-hover:opacity-100 p-0.5 cursor-pointer"
                        style={{ color: "var(--accent)" }}
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[10px] opacity-60 pr-1">{nbCount}</span>
                    </div>
                  </div>

                  {newSecForNb === nb.id && (
                    <form onSubmit={(e) => handleCreateSec(e, nb.id)} className="ml-6 mr-2 my-1 flex gap-1">
                      <input
                        type="text"
                        value={newSecName}
                        onChange={(e) => setNewSecName(e.target.value)}
                        placeholder="Sección..."
                        autoFocus
                        className="flex-1 px-2 py-1 rounded text-[11px] border outline-none"
                        style={{
                          background: "var(--bg-elevated)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }}
                      />
                      <button type="submit" className="cx-accent-btn px-2 rounded text-[11px] cursor-pointer">
                        +
                      </button>
                    </form>
                  )}

                  {expanded && nbSections.length > 0 && (
                    <div className="ml-6 pl-2 border-l space-y-0.5 mt-0.5" style={{ borderColor: "var(--border-subtle)" }}>
                      {nbSections.map((sec) => {
                        const secActive =
                          activeView === "notes" && filterMode === "section" && selectedSectionId === sec.id;
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => setFilter("section", sec.id)}
                            className="w-full px-2 py-1 rounded-md text-[11px] flex items-center justify-between cursor-pointer"
                            style={{
                              background: secActive ? "var(--bg-hover)" : "transparent",
                              color: secActive ? "var(--accent)" : "var(--text-secondary)",
                            }}
                          >
                            <span className="truncate">{sec.name}</span>
                            <span className="text-[10px] opacity-60">
                              {activeNotes.filter((n) => n.section_id === sec.id).length}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Nested Tags (#finanzas/2026) */}
        {tags.length > 0 && (
          <div>
            <div className="px-3 text-[10px] font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--text-muted)" }}>
              Etiquetas Anidadas
            </div>
            <div className="space-y-0.5">
              {tags.map(([tag, count]) => {
                const active = activeView === "notes" && filterMode === "tag" && selectedTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setFilter("tag", tag)}
                    className="w-full px-3 py-1 rounded-lg text-[11px] flex items-center justify-between cursor-pointer"
                    style={{
                      background: active ? "var(--bg-hover)" : "transparent",
                      color: active ? "var(--accent)" : "var(--text-secondary)",
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Hash className="w-3 h-3 opacity-70" />
                      <span className="truncate">{tag}</span>
                    </span>
                    <span className="text-[10px] opacity-60">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Security & Settings Bar */}
      <div className="p-3 border-t space-y-2" style={{ borderColor: "var(--border-subtle)" }}>
        <button
          type="button"
          onClick={() => openSecurityModal("backup")}
          className="w-full px-3 py-2 rounded-xl border text-xs flex items-center justify-between transition cursor-pointer"
          style={{
            borderColor: "var(--border-accent)",
            background: "var(--bg-hover)",
            color: "var(--accent)",
          }}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Shield className="w-3.5 h-3.5" />
            Bóveda PQ & OPSEC
          </span>
          <Settings className="w-3.5 h-3.5 opacity-80" />
        </button>
      </div>
    </aside>
  );
};
