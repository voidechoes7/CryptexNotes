import React, { useMemo, useRef, useState } from "react";
import {
  FilePlus2,
  FileUp,
  Lock,
  Paperclip,
  PenTool,
  Pin,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { parseMarkdownImport } from "../lib/exporters";
import { NOTE_TEMPLATES } from "../lib/templates";
import { useVaultStore } from "../store/useVaultStore";

export const NoteList: React.FC = () => {
  const {
    notes,
    notebooks,
    sections,
    lockedNoteStubs,
    filterMode,
    selectedNotebookId,
    selectedSectionId,
    selectedTag,
    selectedNoteId,
    selectNote,
    createNote,
    restoreNote,
    zeroWipeNote,
    openSecurityModal,
    showToast,
  } = useVaultStore();

  const [quickFilter, setQuickFilter] = useState("");
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const mdInputRef = useRef<HTMLInputElement | null>(null);

  const headingLabel = useMemo(() => {
    switch (filterMode) {
      case "pinned":
        return "Notas Fijadas";
      case "favorites":
        return "Favoritos";
      case "trash":
        return "Papelera Cifrada";
      case "notebook":
        return notebooks.find((n) => n.id === selectedNotebookId)?.name ?? "Cuaderno";
      case "section":
        return sections.find((s) => s.id === selectedSectionId)?.name ?? "Sección";
      case "tag":
        return `#${selectedTag ?? ""}`;
      default:
        return "Todas las Notas";
    }
  }, [filterMode, notebooks, sections, selectedNotebookId, selectedSectionId, selectedTag]);

  const filteredNotes = useMemo(() => {
    let list = notes.filter((n) => (filterMode === "trash" ? n.is_trashed : !n.is_trashed));
    if (filterMode === "pinned") list = list.filter((n) => n.is_pinned);
    if (filterMode === "favorites") list = list.filter((n) => n.is_favorite);
    if (filterMode === "notebook" && selectedNotebookId) {
      list = list.filter((n) => n.notebook_id === selectedNotebookId);
    }
    if (filterMode === "section" && selectedSectionId) {
      list = list.filter((n) => n.section_id === selectedSectionId);
    }
    if (filterMode === "tag" && selectedTag) {
      list = list.filter((n) =>
        n.tags.some((t) => t === selectedTag || t.startsWith(`${selectedTag}/`))
      );
    }
    if (quickFilter.trim()) {
      const q = quickFilter.trim().toLowerCase();
      list = list.filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.content_text.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
      );
    }
    return list;
  }, [notes, filterMode, selectedNotebookId, selectedSectionId, selectedTag, quickFilter]);

  const handleCreateBlank = async () => {
    await createNote({
      title: "Nueva Nota Cifrada",
      content_json: JSON.stringify({
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "" }] }],
      }),
      content_text: "",
      tags: selectedTag ? [selectedTag] : [],
    });
  };

  const handleCreateFromTemplate = async (templateId: string) => {
    const tpl = NOTE_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const today = new Date().toISOString().slice(0, 10);
    const built = tpl.buildContent(today);
    const created = await createNote({
      title: built.title,
      content_json: built.content_json,
      content_text: built.content_text,
      tags: tpl.defaultTags,
      daily_date: templateId === "daily-journal" ? today : null,
      template_kind: tpl.id,
    });
    if (tpl.coverBanner) {
      await useVaultStore.getState().saveNote({ ...created, cover_banner: tpl.coverBanner }, false);
    }
    setTemplateMenuOpen(false);
  };

  const handleImportMarkdown = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseMarkdownImport(file.name, text);
      await createNote({
        title: parsed.title,
        content_json: parsed.content_json,
        content_text: parsed.content_text,
        tags: parsed.tags,
      });
      showToast(`Markdown "${file.name}" importado y cifrado.`, "success");
    } catch {
      showToast("Error al importar archivo Markdown.", "error");
    } finally {
      if (mdInputRef.current) mdInputRef.current.value = "";
    }
  };

  return (
    <section
      className="h-full w-full md:w-80 shrink-0 cx-glass border-r flex flex-col"
      style={{ borderColor: "var(--border-subtle)" }}
    >
      {/* Header */}
      <div className="p-3.5 border-b space-y-2.5" style={{ borderColor: "var(--border-subtle)" }}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-sm truncate">{headingLabel}</h2>
          <div className="flex items-center gap-1.5 relative">
            <input ref={mdInputRef} type="file" accept=".md,.txt" onChange={handleImportMarkdown} className="hidden" />
            <button
              type="button"
              onClick={() => mdInputRef.current?.click()}
              title="Importar Markdown (.md)"
              className="p-2 rounded-xl border cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            >
              <FileUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTemplateMenuOpen((v) => !v)}
              title="Crear desde Plantilla"
              className="p-2 rounded-xl border cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", color: "var(--accent)" }}
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCreateBlank}
              className="cx-accent-btn px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" /> Nueva
            </button>

            {templateMenuOpen && (
              <div
                className="absolute right-0 top-11 z-40 w-64 cx-glass border rounded-2xl p-2 shadow-2xl space-y-1"
                style={{ borderColor: "var(--border-accent)" }}
              >
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                  Plantillas Personalizadas
                </div>
                {NOTE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleCreateFromTemplate(tpl.id)}
                    className="w-full text-left px-2.5 py-2 rounded-xl transition cursor-pointer hover:opacity-90"
                    style={{ background: "var(--bg-card)" }}
                  >
                    <div className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
                      {tpl.name}
                    </div>
                    <div className="text-[10px] mt-0.5" style={{ color: "var(--text-muted)" }}>
                      {tpl.description}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <input
          type="text"
          value={quickFilter}
          onChange={(e) => setQuickFilter(e.target.value)}
          placeholder="Filtrar lista..."
          className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
          style={{
            background: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        />
      </div>

      {/* Note Cards List */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
        {/* Double-locked note indicator banner */}
        {lockedNoteStubs.length > 0 && filterMode !== "trash" && (
          <button
            type="button"
            onClick={() => openSecurityModal("opsec")}
            className="w-full cx-card rounded-xl p-2.5 text-left flex items-center justify-between gap-2 cursor-pointer"
            style={{ borderColor: "var(--border-accent)" }}
          >
            <div className="flex items-center gap-2 text-xs">
              <Lock className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
              <div>
                <div className="font-semibold">
                  {lockedNoteStubs.length} nota(s) con Doble Candado
                </div>
                <div className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                  Toca para abrir su compartimento independiente
                </div>
              </div>
            </div>
          </button>
        )}

        {filteredNotes.length === 0 && (
          <div className="text-center py-12 px-4">
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              No hay notas en esta vista todavía.
            </p>
          </div>
        )}

        {filteredNotes.map((note) => {
          const isSelected = note.id === selectedNoteId;
          const isSubpage = Boolean(note.parent_note_id);
          return (
            <div
              key={note.id}
              onClick={() => selectNote(note.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && selectNote(note.id)}
              className={`rounded-2xl p-3 transition cursor-pointer border ${isSubpage ? "ml-4" : ""}`}
              style={{
                background: isSelected ? "var(--bg-hover)" : "var(--bg-card)",
                borderColor: isSelected ? "var(--border-accent)" : "var(--border-subtle)",
                boxShadow: isSelected ? "0 0 18px var(--accent-glow)" : "none",
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-xs font-semibold leading-snug line-clamp-1">
                  {isSubpage && <span className="opacity-50 mr-1">↳</span>}
                  {note.title || "Sin título"}
                </h3>
                <div className="flex items-center gap-1 shrink-0">
                  {note.double_lock_id && <Lock className="w-3 h-3" style={{ color: "var(--accent)" }} />}
                  {note.is_pinned && <Pin className="w-3 h-3" style={{ color: "var(--accent)" }} />}
                  {note.is_favorite && <Star className="w-3 h-3 fill-amber-400 text-amber-400" />}
                </div>
              </div>

              <p className="text-[11px] mt-1 line-clamp-2" style={{ color: "var(--text-secondary)" }}>
                {note.content_text || "Nota cifrada vacía..."}
              </p>

              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 min-w-0">
                  {note.tags.slice(0, 2).map((t) => (
                    <span
                      key={t}
                      className="text-[10px] px-1.5 py-0.5 rounded-md truncate max-w-[110px]"
                      style={{ background: "var(--bg-elevated)", color: "var(--accent)" }}
                    >
                      #{t}
                    </span>
                  ))}
                  {note.attachment_ids.length > 0 && (
                    <span className="text-[10px] inline-flex items-center gap-0.5" style={{ color: "var(--text-muted)" }}>
                      <Paperclip className="w-3 h-3" /> {note.attachment_ids.length}
                    </span>
                  )}
                  {note.sketches.length > 0 && (
                    <span className="text-[10px] inline-flex items-center gap-0.5" style={{ color: "var(--text-muted)" }}>
                      <PenTool className="w-3 h-3" /> {note.sketches.length}
                    </span>
                  )}
                </div>

                <span className="text-[10px] shrink-0" style={{ color: "var(--text-muted)" }}>
                  {new Date(note.updated_at_ms).toLocaleDateString()}
                </span>
              </div>

              {note.is_trashed && (
                <div className="mt-2 pt-2 border-t flex items-center gap-2" style={{ borderColor: "var(--border-subtle)" }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      restoreNote(note.id);
                    }}
                    className="flex-1 py-1 rounded-lg text-[11px] border inline-flex items-center justify-center gap-1 cursor-pointer"
                    style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                  >
                    <RotateCcw className="w-3 h-3" /> Restaurar
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      zeroWipeNote(note.id);
                    }}
                    className="flex-1 py-1 rounded-lg text-[11px] border inline-flex items-center justify-center gap-1 cursor-pointer"
                    style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                  >
                    <Trash2 className="w-3 h-3" /> Zero-Wipe
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
