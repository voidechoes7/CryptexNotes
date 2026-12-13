import React, { useEffect, useState } from "react";
import { Calendar, FilePlus, History, Link2, Lock, RotateCcw, Shield, X } from "lucide-react";
import { vaultApi } from "../lib/vaultApi";
import { useVaultStore } from "../store/useVaultStore";
import type { BacklinkRef, Note, NoteVersion } from "../types/vault";

interface InspectorDrawerProps {
  note: Note;
}

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({ note }) => {
  const {
    notes,
    events,
    doubleLocks,
    selectNote,
    createNote,
    setActiveView,
    setInspectorOpen,
    refreshAll,
    showToast,
  } = useVaultStore();

  const [backlinks, setBacklinks] = useState<BacklinkRef[]>([]);
  const [versions, setVersions] = useState<NoteVersion[]>([]);

  const loadInspectorData = async () => {
    try {
      const [bl, vers] = await Promise.all([
        vaultApi.backlinksForNote(note.id),
        vaultApi.listNoteVersions(note.id),
      ]);
      setBacklinks(bl);
      setVersions(vers);
    } catch {
      setBacklinks([]);
      setVersions([]);
    }
  };

  useEffect(() => {
    loadInspectorData();
  }, [note.id, note.updated_at_ms]);

  const linkedEvents = events.filter(
    (e) => e.linked_note_id === note.id || note.linked_event_ids.includes(e.id)
  );
  const subpages = notes.filter((n) => !n.is_trashed && n.parent_note_id === note.id);

  const handleRestoreVersion = async (versionId: string) => {
    await vaultApi.restoreNoteVersion(note.id, versionId);
    await refreshAll();
    showToast("Versión histórica restaurada.", "success");
  };

  const handleCreateSubpage = async () => {
    await createNote({
      notebook_id: note.notebook_id,
      section_id: note.section_id,
      parent_note_id: note.id,
      title: `Subpágina de ${note.title}`,
      content_text: `Subpágina vinculada a [[${note.title}]].`,
      content_json: JSON.stringify({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: `Subpágina vinculada a [[${note.title}]].` }],
          },
        ],
      }),
    });
  };

  const handleApplyDoubleLock = async (doubleLockId: string) => {
    await vaultApi.applyDoubleLockToNote(note.id, doubleLockId);
    await refreshAll();
    showToast("Nota protegida con Doble Candado independiente.", "success");
  };

  return (
    <aside
      className="h-full w-72 shrink-0 cx-glass border-l flex flex-col overflow-y-auto p-3.5 space-y-5"
      style={{ borderColor: "var(--border-subtle)" }}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
          Inspector E2EE
        </span>
        <button
          type="button"
          onClick={() => setInspectorOpen(false)}
          className="p-1 rounded cursor-pointer"
          style={{ color: "var(--text-muted)" }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Crypto Metadata */}
      <div className="cx-card rounded-xl p-3 space-y-1.5 text-[11px]">
        <div className="flex items-center gap-1.5 font-semibold" style={{ color: "var(--accent)" }}>
          <Shield className="w-3.5 h-3.5" />
          Cifrado Individual AEAD
        </div>
        <div style={{ color: "var(--text-secondary)" }}>DEK 256-bit · XChaCha20-Poly1305</div>
        <div className="font-mono text-[10px] truncate" style={{ color: "var(--text-muted)" }}>
          UUID: {note.id}
        </div>
      </div>

      {/* Backlinks ([[WikiLinks]]) */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <Link2 className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
          Backlinks ({backlinks.length})
        </div>
        {backlinks.length === 0 ? (
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Otras notas que escriban <code>[[{note.title}]]</code> aparecerán aquí.
          </p>
        ) : (
          <div className="space-y-1.5">
            {backlinks.map((b) => (
              <button
                key={b.source_note_id}
                type="button"
                onClick={() => selectNote(b.source_note_id)}
                className="w-full text-left cx-card rounded-xl p-2.5 text-xs hover:opacity-90 cursor-pointer"
              >
                <div className="font-medium truncate" style={{ color: "var(--accent)" }}>
                  [[{b.source_title}]]
                </div>
                <div className="text-[10px] line-clamp-2 mt-0.5" style={{ color: "var(--text-muted)" }}>
                  {b.snippet}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Subpages */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold">Subpáginas ({subpages.length})</span>
          <button
            type="button"
            onClick={handleCreateSubpage}
            className="text-[11px] inline-flex items-center gap-1 cursor-pointer"
            style={{ color: "var(--accent)" }}
          >
            <FilePlus className="w-3 h-3" /> Añadir
          </button>
        </div>
        {subpages.map((sp) => (
          <button
            key={sp.id}
            type="button"
            onClick={() => selectNote(sp.id)}
            className="w-full text-left cx-card rounded-lg px-2.5 py-1.5 text-xs truncate cursor-pointer"
          >
            ↳ {sp.title}
          </button>
        ))}
      </div>

      {/* Linked Calendar Events */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <Calendar className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
          Eventos Vinculados ({linkedEvents.length})
        </div>
        {linkedEvents.length === 0 ? (
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Sin eventos enlazados todavía.
          </p>
        ) : (
          linkedEvents.map((ev) => (
            <button
              key={ev.id}
              type="button"
              onClick={() => setActiveView("calendar")}
              className="w-full text-left cx-card rounded-xl p-2.5 text-xs cursor-pointer"
            >
              <div className="font-semibold truncate">{ev.title}</div>
              <div className="text-[10px] mt-0.5" style={{ color: "var(--text-muted)" }}>
                {ev.date_iso} · Prioridad: {ev.priority}
              </div>
            </button>
          ))
        )}
      </div>

      {/* Encrypted Version History */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <History className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
          Historial Cifrado ({versions.length})
        </div>
        {versions.length === 0 ? (
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Guarda una instantánea desde el editor para crear versiones recuperables.
          </p>
        ) : (
          <div className="space-y-1.5">
            {versions.map((ver) => (
              <div key={ver.id} className="cx-card rounded-xl p-2.5 text-[11px] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold">v{ver.version_number}</div>
                  <div className="text-[10px] truncate" style={{ color: "var(--text-muted)" }}>
                    {new Date(ver.created_at_ms).toLocaleString()}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRestoreVersion(ver.id)}
                  className="px-2 py-1 rounded-lg border inline-flex items-center gap-1 text-[10px] cursor-pointer shrink-0"
                  style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                >
                  <RotateCcw className="w-3 h-3" /> Restaurar
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Double Lock assignment */}
      <div className="space-y-2 pt-2 border-t" style={{ borderColor: "var(--border-subtle)" }}>
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <Lock className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
          Doble Candado (Vault Lock)
        </div>
        {doubleLocks.length === 0 ? (
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Crea un compartimento de Doble Candado en Bóveda & OPSEC para proteger esta nota con una segunda contraseña.
          </p>
        ) : (
          <div className="space-y-1">
            {doubleLocks.map((dl) => {
              const assigned = note.double_lock_id === dl.id;
              return (
                <button
                  key={dl.id}
                  type="button"
                  disabled={assigned}
                  onClick={() => handleApplyDoubleLock(dl.id)}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg border text-xs flex items-center justify-between cursor-pointer disabled:opacity-70"
                  style={{
                    borderColor: assigned ? "var(--border-accent)" : "var(--border-subtle)",
                    color: assigned ? "var(--accent)" : "var(--text-secondary)",
                  }}
                >
                  <span className="truncate">{dl.label}</span>
                  <span className="text-[10px]">{assigned ? "Activo" : "Aplicar"}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
