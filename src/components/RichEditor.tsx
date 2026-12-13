import React, { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Underline from "@tiptap/extension-underline";
import Highlight from "@tiptap/extension-highlight";
import Typography from "@tiptap/extension-typography";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { common, createLowlight } from "lowlight";
import {
  Bold,
  CheckSquare,
  ChevronDown,
  Code2,
  Copy,
  Download,
  GitBranch,
  Hash,
  Heading2,
  History,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  Maximize2,
  Minimize2,
  PanelRight,
  PenTool,
  Pin,
  Quote,
  Shield,
  Sigma,
  Slash,
  Star,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
} from "lucide-react";
import {
  CalloutExtension,
  MathBlockExtension,
  MermaidBlockExtension,
  ToggleBlockExtension,
} from "./editor/CustomExtensions";
import { AttachmentsPanel } from "./AttachmentsPanel";
import { SketchCanvasModal, SketchPreviewCard } from "./SketchCanvasModal";
import { downloadBlobOffline, exportNoteToPrintPdf, noteToMarkdown, noteToStandaloneHtml } from "../lib/exporters";
import { COVER_BANNERS, READING_WIDTHS } from "../lib/themes";
import { useVaultStore } from "../store/useVaultStore";
import type { Note, SketchBlock } from "../types/vault";

const lowlight = createLowlight(common);

interface RichEditorProps {
  note: Note;
}

export const RichEditor: React.FC<RichEditorProps> = ({ note }) => {
  const {
    notes,
    settings,
    focusZen,
    inspectorOpen,
    setFocusZen,
    setInspectorOpen,
    saveNote,
    trashNote,
    selectNote,
    createNote,
    copySecretWithAutoClear,
    showToast,
  } = useVaultStore();

  const [title, setTitle] = useState(note.title);
  const [tagInput, setTagInput] = useState("");
  const [slashOpen, setSlashOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [sketchModal, setSketchModal] = useState<{ open: boolean; editing: SketchBlock | null }>({
    open: false,
    editing: null,
  });

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestNoteRef = useRef<Note>(note);
  latestNoteRef.current = note;

  const parsedInitialContent = useMemo(() => {
    try {
      return JSON.parse(note.content_json);
    } catch {
      return {
        type: "doc",
        content: [{ type: "paragraph", content: note.content_text ? [{ type: "text", text: note.content_text }] : [] }],
      };
    }
  }, [note.id]);

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ codeBlock: false }),
        CodeBlockLowlight.configure({ lowlight }),
        Placeholder.configure({
          placeholder: "Escribe tu nota cifrada... Usa '/' para insertar Callouts, LaTeX, Mermaid, tablas o toggles.",
        }),
        Underline,
        Highlight,
        Typography,
        TaskList,
        TaskItem.configure({ nested: true }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        CalloutExtension,
        ToggleBlockExtension,
        MathBlockExtension,
        MermaidBlockExtension,
      ],
      content: parsedInitialContent,
      editorProps: {
        attributes: {
          class: "cx-editor-prose min-h-[300px] pb-16",
        },
        handleKeyDown: (_view, event) => {
          if (event.key === "/") {
            setSlashOpen(true);
          } else if (event.key === "Escape") {
            setSlashOpen(false);
          }
          return false;
        },
      },
      onUpdate: ({ editor: ed }) => {
        const json = JSON.stringify(ed.getJSON());
        const text = ed.getText();
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
          const cur = latestNoteRef.current;
          saveNote({ ...cur, title, content_json: json, content_text: text }, false);
        }, 450);
      },
    },
    [note.id]
  );

  useEffect(() => {
    setTitle(note.title);
  }, [note.id, note.title]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const cur = latestNoteRef.current;
      saveNote(
        {
          ...cur,
          title: val,
          content_json: editor ? JSON.stringify(editor.getJSON()) : cur.content_json,
          content_text: editor ? editor.getText() : cur.content_text,
        },
        false
      );
    }, 350);
  };

  const handleManualSnapshot = async () => {
    const json = editor ? JSON.stringify(editor.getJSON()) : note.content_json;
    const text = editor ? editor.getText() : note.content_text;
    await saveNote({ ...note, title, content_json: json, content_text: text }, true);
    showToast("Snapshot cifrado guardado en el Historial de Versiones.", "success");
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = tagInput.trim().replace(/^#/, "");
    if (!clean) return;
    if (!note.tags.includes(clean)) {
      await saveNote({ ...note, title, tags: [...note.tags, clean] }, false);
    }
    setTagInput("");
  };

  const handleRemoveTag = async (tag: string) => {
    await saveNote({ ...note, title, tags: note.tags.filter((t) => t !== tag) }, false);
  };

  const handleSaveSketch = async (sketch: SketchBlock) => {
    const exists = note.sketches.some((s) => s.id === sketch.id);
    const updatedSketches = exists
      ? note.sketches.map((s) => (s.id === sketch.id ? sketch : s))
      : [...note.sketches, sketch];
    await saveNote({ ...note, title, sketches: updatedSketches }, false);
    setSketchModal({ open: false, editing: null });
    showToast("Boceto guardado cifrado dentro de la nota.", "success");
  };

  const handleDeleteSketch = async (sketchId: string) => {
    await saveNote(
      { ...note, title, sketches: note.sketches.filter((s) => s.id !== sketchId) },
      false
    );
  };

  const handleJumpWikiLink = async (targetTitle: string) => {
    const existing = notes.find(
      (n) => !n.is_trashed && n.title.toLowerCase() === targetTitle.toLowerCase()
    );
    if (existing) {
      selectNote(existing.id);
      return;
    }
    await createNote({
      notebook_id: note.notebook_id,
      title: targetTitle,
      content_text: `Nota creada desde [[${note.title}]].`,
      content_json: JSON.stringify({
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: `Nota creada desde [[${note.title}]].` }] }],
      }),
    });
  };

  const slashItems = [
    {
      label: "Encabezado H2",
      desc: "Título de sección",
      icon: Heading2,
      run: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: "Callout Secreto E2EE",
      desc: "Bloque destacado info / alerta / secreto",
      icon: Shield,
      run: () =>
        editor
          ?.chain()
          .focus()
          .insertContent({
            type: "callout",
            attrs: { variant: "secret" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Información confidencial..." }] }],
          })
          .run(),
    },
    {
      label: "Bloque Colapsable (Toggle)",
      desc: "Sección desplegable estilo Notion",
      icon: ChevronDown,
      run: () =>
        editor
          ?.chain()
          .focus()
          .insertContent({
            type: "toggleBlock",
            attrs: { summary: "Detalles ocultables" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Contenido interno cifrado..." }] }],
          })
          .run(),
    },
    {
      label: "Tabla Editable (3×3)",
      desc: "Matriz con encabezados editables",
      icon: TableIcon,
      run: () => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      label: "Fórmula LaTeX / KaTeX",
      desc: "Ecuación matemática renderizada offline",
      icon: Sigma,
      run: () =>
        editor
          ?.chain()
          .focus()
          .insertContent({
            type: "mathBlock",
            attrs: { formula: "C = \\text{XChaCha20-Poly1305}(K, N, P, \\text{AAD})" },
          })
          .run(),
    },
    {
      label: "Diagrama Mermaid",
      desc: "Flujos, secuencias o arquitectura offline",
      icon: GitBranch,
      run: () =>
        editor
          ?.chain()
          .focus()
          .insertContent({
            type: "mermaidBlock",
            attrs: { diagram: "flowchart LR\n  A[Idea] --> B[Cifrado E2EE]\n  B --> C[Bóveda Local]" },
          })
          .run(),
    },
    {
      label: "Bloque de Código",
      desc: "Resaltado de sintaxis multi-lenguaje",
      icon: Code2,
      run: () => editor?.chain().focus().toggleCodeBlock().run(),
    },
    {
      label: "Lista de Verificación",
      desc: "Checkboxes interactivos",
      icon: CheckSquare,
      run: () => editor?.chain().focus().toggleTaskList().run(),
    },
    {
      label: "Boceto a Mano Alzada",
      desc: "Lienzo de dibujo estilo OneNote",
      icon: PenTool,
      run: () => setSketchModal({ open: true, editing: null }),
    },
  ];

  const activeBanner = COVER_BANNERS.find((b) => b.id === note.cover_banner);
  const maxWidth =
    READING_WIDTHS.find((w) => w.id === settings.reading_width)?.maxWidth ?? "860px";

  return (
    <main className="flex-1 h-full flex flex-col min-w-0 overflow-hidden">
      {/* Top Action & Formatting Bar */}
      <div
        className="px-4 py-2.5 cx-glass border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        {/* Block & Inline Toolbar */}
        <div className="flex items-center gap-1 overflow-x-auto">
          {[
            { icon: Bold, label: "Negrita", action: () => editor?.chain().focus().toggleBold().run(), active: editor?.isActive("bold") },
            { icon: Italic, label: "Cursiva", action: () => editor?.chain().focus().toggleItalic().run(), active: editor?.isActive("italic") },
            { icon: UnderlineIcon, label: "Subrayado", action: () => editor?.chain().focus().toggleUnderline().run(), active: editor?.isActive("underline") },
            { icon: Heading2, label: "H2", action: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(), active: editor?.isActive("heading", { level: 2 }) },
            { icon: List, label: "Lista", action: () => editor?.chain().focus().toggleBulletList().run(), active: editor?.isActive("bulletList") },
            { icon: CheckSquare, label: "Checklist", action: () => editor?.chain().focus().toggleTaskList().run(), active: editor?.isActive("taskList") },
            { icon: Quote, label: "Cita", action: () => editor?.chain().focus().toggleBlockquote().run(), active: editor?.isActive("blockquote") },
            { icon: Code2, label: "Código", action: () => editor?.chain().focus().toggleCodeBlock().run(), active: editor?.isActive("codeBlock") },
          ].map(({ icon: Icon, label, action, active }) => (
            <button
              key={label}
              type="button"
              title={label}
              onClick={action}
              className="p-2 rounded-lg transition cursor-pointer"
              style={{
                background: active ? "var(--bg-hover)" : "transparent",
                color: active ? "var(--accent)" : "var(--text-secondary)",
              }}
            >
              <Icon className="w-4 h-4" />
            </button>
          ))}

          <div className="h-5 w-px mx-1" style={{ background: "var(--border-subtle)" }} />

          <button
            type="button"
            onClick={() => setSlashOpen((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg text-xs border inline-flex items-center gap-1 cursor-pointer"
            style={{
              borderColor: slashOpen ? "var(--border-accent)" : "var(--border-subtle)",
              color: "var(--accent)",
            }}
          >
            <Slash className="w-3.5 h-3.5" /> Bloques
          </button>

          <button
            type="button"
            onClick={() => setSketchModal({ open: true, editing: null })}
            className="px-2.5 py-1.5 rounded-lg text-xs border inline-flex items-center gap-1 cursor-pointer"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
          >
            <PenTool className="w-3.5 h-3.5" /> Dibujar
          </button>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 relative">
          <button
            type="button"
            title="Guardar Snapshot en Historial Cifrado"
            onClick={handleManualSnapshot}
            className="px-2.5 py-1.5 rounded-lg text-xs border inline-flex items-center gap-1 cursor-pointer"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
          >
            <History className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            <span className="hidden xl:inline">Snapshot</span>
          </button>

          <button
            type="button"
            title="Fijar nota"
            onClick={() => saveNote({ ...note, title, is_pinned: !note.is_pinned }, false)}
            className="p-2 rounded-lg cursor-pointer"
            style={{ color: note.is_pinned ? "var(--accent)" : "var(--text-muted)" }}
          >
            <Pin className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Favorito"
            onClick={() => saveNote({ ...note, title, is_favorite: !note.is_favorite }, false)}
            className="p-2 rounded-lg cursor-pointer"
            style={{ color: note.is_favorite ? "#F59E0B" : "var(--text-muted)" }}
          >
            <Star className={`w-4 h-4 ${note.is_favorite ? "fill-amber-400" : ""}`} />
          </button>

          <button
            type="button"
            title="Copiar texto con limpieza automática del portapapeles"
            onClick={() => copySecretWithAutoClear(editor?.getText() ?? note.content_text)}
            className="p-2 rounded-lg cursor-pointer"
            style={{ color: "var(--text-muted)" }}
          >
            <Copy className="w-4 h-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              title="Exportar Offline (MD / HTML / PDF)"
              onClick={() => setExportOpen((v) => !v)}
              className="p-2 rounded-lg cursor-pointer"
              style={{ color: "var(--text-muted)" }}
            >
              <Download className="w-4 h-4" />
            </button>
            {exportOpen && (
              <div
                className="absolute right-0 top-10 z-40 w-44 cx-glass border rounded-xl p-1.5 shadow-2xl space-y-1 text-xs"
                style={{ borderColor: "var(--border-accent)" }}
              >
                <button
                  type="button"
                  onClick={() => {
                    downloadBlobOffline(`${title || "nota"}.md`, noteToMarkdown({ ...note, title }), "text/markdown");
                    setExportOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/5 cursor-pointer"
                >
                  Exportar Markdown (.md)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadBlobOffline(`${title || "nota"}.html`, noteToStandaloneHtml({ ...note, title }), "text/html");
                    setExportOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/5 cursor-pointer"
                >
                  Exportar HTML Offline
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportNoteToPrintPdf({ ...note, title });
                    setExportOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/5 cursor-pointer"
                >
                  Exportar PDF Limpio
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            title={focusZen ? "Salir de Modo Focus Zen" : "Modo Focus Zen"}
            onClick={() => setFocusZen(!focusZen)}
            className="p-2 rounded-lg cursor-pointer"
            style={{ color: focusZen ? "var(--accent)" : "var(--text-muted)" }}
          >
            {focusZen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            title="Panel Inspector (Backlinks & Versiones)"
            onClick={() => setInspectorOpen(!inspectorOpen)}
            className="p-2 rounded-lg cursor-pointer hidden lg:inline-flex"
            style={{ color: inspectorOpen ? "var(--accent)" : "var(--text-muted)" }}
          >
            <PanelRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Mover a papelera cifrada"
            onClick={() => trashNote(note.id)}
            className="p-2 rounded-lg cursor-pointer"
            style={{ color: "var(--danger)" }}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Slash Menu Popover */}
      {slashOpen && (
        <div
          className="mx-4 mt-2 p-2 cx-glass border rounded-2xl shadow-2xl grid grid-cols-1 sm:grid-cols-3 gap-1.5 z-30"
          style={{ borderColor: "var(--border-accent)" }}
        >
          {slashItems.map(({ label, desc, icon: Icon, run }) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                run();
                setSlashOpen(false);
              }}
              className="flex items-start gap-2.5 p-2 rounded-xl text-left transition cursor-pointer hover:opacity-90"
              style={{ background: "var(--bg-card)" }}
            >
              <Icon className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--accent)" }} />
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{label}</div>
                <div className="text-[10px] truncate" style={{ color: "var(--text-muted)" }}>
                  {desc}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Main Scrollable Document Canvas */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-10 py-6">
        <div className="mx-auto transition-all" style={{ maxWidth }}>
          {/* Visual Cover Banner */}
          <div className="mb-5 relative group">
            {activeBanner ? (
              <div
                className="h-32 sm:h-40 rounded-2xl border relative overflow-hidden"
                style={{ background: activeBanner.gradient, borderColor: "var(--border-subtle)" }}
              >
                <button
                  type="button"
                  onClick={() => setCoverPickerOpen((v) => !v)}
                  className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-lg text-[11px] cx-glass border cursor-pointer"
                >
                  Cambiar portada
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setCoverPickerOpen((v) => !v)}
                className="text-xs inline-flex items-center gap-1.5 opacity-60 hover:opacity-100 cursor-pointer"
                style={{ color: "var(--text-muted)" }}
              >
                <ImageIcon className="w-3.5 h-3.5" /> Añadir portada visual
              </button>
            )}

            {coverPickerOpen && (
              <div className="mt-2 p-2.5 cx-card rounded-xl flex flex-wrap items-center gap-2">
                {COVER_BANNERS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={async () => {
                      await saveNote({ ...note, title, cover_banner: b.id }, false);
                      setCoverPickerOpen(false);
                    }}
                    className="h-9 w-24 rounded-lg border text-[10px] font-medium text-white cursor-pointer"
                    style={{ background: b.gradient, borderColor: "var(--border-accent)" }}
                  >
                    {b.label}
                  </button>
                ))}
                {activeBanner && (
                  <button
                    type="button"
                    onClick={async () => {
                      await saveNote({ ...note, title, cover_banner: null }, false);
                      setCoverPickerOpen(false);
                    }}
                    className="px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer"
                    style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
                  >
                    Quitar
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Note Title */}
          <input
            type="text"
            value={title}
            onChange={(e) => handleTitleChange(e.target.value)}
            placeholder="Título de la nota..."
            className="w-full bg-transparent text-2xl sm:text-3xl font-bold outline-none tracking-tight mb-3"
            style={{ color: "var(--text-primary)" }}
          />

          {/* Metadata, Nested Tags & WikiLink Chips */}
          <div className="flex flex-wrap items-center gap-2 pb-4 mb-5 border-b text-xs" style={{ borderColor: "var(--border-subtle)" }}>
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px]"
              style={{ borderColor: "var(--border-accent)", color: "var(--accent)", background: "var(--bg-hover)" }}
            >
              <Shield className="w-3 h-3" /> XChaCha20-Poly1305
            </span>

            {note.tags.map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border"
                style={{ borderColor: "var(--border-subtle)", background: "var(--bg-card)", color: "var(--text-secondary)" }}
              >
                <Hash className="w-3 h-3" style={{ color: "var(--accent)" }} />
                {t}
                <button
                  type="button"
                  onClick={() => handleRemoveTag(t)}
                  className="ml-0.5 opacity-60 hover:opacity-100 cursor-pointer"
                >
                  ×
                </button>
              </span>
            ))}

            <form onSubmit={handleAddTag} className="inline-flex items-center">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder="+ #etiqueta/sub"
                className="bg-transparent text-[11px] outline-none w-28 px-1.5 py-0.5 rounded border border-dashed"
                style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
              />
            </form>

            {note.wikilinks.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                {note.wikilinks.map((wl) => (
                  <button
                    key={wl}
                    type="button"
                    onClick={() => handleJumpWikiLink(wl)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border cursor-pointer"
                    style={{
                      borderColor: "var(--border-accent)",
                      color: "var(--accent)",
                      background: "var(--bg-hover)",
                    }}
                  >
                    <Link2 className="w-3 h-3" /> [[{wl}]]
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* TipTap Rich Block Editor */}
          <EditorContent editor={editor} />

          {/* Inline Encrypted Freehand Sketches (OneNote Style) */}
          {note.sketches.length > 0 && (
            <div className="mt-6 pt-5 border-t space-y-3" style={{ borderColor: "var(--border-subtle)" }}>
              <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                Bocetos Cifrados a Mano Alzada ({note.sketches.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {note.sketches.map((sk) => (
                  <SketchPreviewCard
                    key={sk.id}
                    sketch={sk}
                    onEdit={() => setSketchModal({ open: true, editing: sk })}
                    onDelete={() => handleDeleteSketch(sk.id)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Encrypted Streaming Attachments & Offline Voice Notes */}
          <div className="mt-6 pt-5 border-t" style={{ borderColor: "var(--border-subtle)" }}>
            <AttachmentsPanel noteId={note.id} />
          </div>
        </div>
      </div>

      {sketchModal.open && (
        <SketchCanvasModal
          initialSketch={sketchModal.editing}
          onSave={handleSaveSketch}
          onClose={() => setSketchModal({ open: false, editing: null })}
        />
      )}
    </main>
  );
};
