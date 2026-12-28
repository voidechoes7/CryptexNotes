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
import TextStyle from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import TextAlign from "@tiptap/extension-text-align";
import Link from "@tiptap/extension-link";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { common, createLowlight } from "lowlight";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  Bold,
  CheckSquare,
  ChevronDown,
  Code,
  Code2,
  Copy,
  Download,
  GitBranch,
  Hash,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  History,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  Link2,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Minus,
  Palette,
  PanelRight,
  PenTool,
  Pin,
  Quote,
  Redo2,
  Search,
  Shield,
  Sigma,
  Slash,
  Star,
  Strikethrough,
  Subscript as SubscriptIcon,
  Superscript as SuperscriptIcon,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  X,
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

const TEXT_COLORS = [
  { label: "Predeterminado", value: "" },
  { label: "Esmeralda", value: "#10F5A0" },
  { label: "Cian", value: "#38BDF8" },
  { label: "Ámbar", value: "#F59E0B" },
  { label: "Rosa", value: "#FB7185" },
  { label: "Violeta", value: "#C084FC" },
];

const HIGHLIGHT_COLORS = [
  { label: "Amarillo", value: "#FEF08A" },
  { label: "Menta", value: "#A7F3D0" },
  { label: "Cielo", value: "#BAE6FD" },
  { label: "Coral", value: "#FECDD3" },
  { label: "Lavanda", value: "#E9D5FF" },
];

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
  const [colorMenuOpen, setColorMenuOpen] = useState<"text" | "highlight" | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findTerm, setFindTerm] = useState("");
  const [replaceTerm, setReplaceTerm] = useState("");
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
          placeholder: "Escribe tu nota cifrada... Usa '/' para Callouts, LaTeX, Mermaid, tablas, toggles o bocetos.",
        }),
        Underline,
        TextStyle,
        Color,
        Highlight.configure({ multicolor: true }),
        Typography,
        TextAlign.configure({ types: ["heading", "paragraph"] }),
        Link.configure({ openOnClick: false, autolink: true }),
        Subscript,
        Superscript,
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
          class: "cx-editor-prose min-h-[280px] pb-16",
        },
        handleKeyDown: (_view, event) => {
          if (event.key === "/") {
            setSlashOpen(true);
          } else if (event.key === "Escape") {
            setSlashOpen(false);
            setColorMenuOpen(null);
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

  const plainStats = useMemo(() => {
    const txt = (editor?.getText() ?? note.content_text).trim();
    const words = txt ? txt.split(/\s+/).length : 0;
    const chars = txt.length;
    const readMin = Math.max(1, Math.ceil(words / 200));
    return { words, chars, readMin };
  }, [editor?.getText(), note.content_text]);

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

  const handleInsertLink = () => {
    if (!editor) return;
    const prev = editor.getAttributes("link").href ?? "";
    const url = window.prompt("URL del enlace (ej. https://...):", prev);
    if (url === null) return;
    if (url.trim() === "") {
      editor.chain().focus().unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: url.trim() }).run();
  };

  const handleReplaceAllInNote = () => {
    if (!editor || !findTerm) return;
    const html = editor.getHTML();
    const escaped = findTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "gi");
    const count = (html.match(regex) ?? []).length;
    if (count === 0) {
      showToast(`No se encontró "${findTerm}" en esta nota.`, "info");
      return;
    }
    editor.commands.setContent(html.replace(regex, replaceTerm));
    showToast(`Reemplazadas ${count} coincidencia(s).`, "success");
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
      label: "Encabezado H1",
      desc: "Título principal de documento",
      icon: Heading1,
      run: () => editor?.chain().focus().toggleHeading({ level: 1 }).run(),
    },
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
      desc: "Matriz estilo OneNote con encabezados",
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
    {
      label: "Divisor Horizontal",
      desc: "Separador visual limpio",
      icon: Minus,
      run: () => editor?.chain().focus().setHorizontalRule().run(),
    },
  ];

  const activeBanner = COVER_BANNERS.find((b) => b.id === note.cover_banner);
  const maxWidth =
    READING_WIDTHS.find((w) => w.id === settings.reading_width)?.maxWidth ?? "860px";
  const inTable = editor?.isActive("table") ?? false;

  return (
    <main className="flex-1 h-full flex flex-col min-w-0 overflow-hidden">
      {/* Row 1: Compact Navigation & Note Actions (Single clean row, never misaligned) */}
      <div
        className="px-3 sm:px-4 py-2 cx-glass border-b flex items-center justify-between gap-2 shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {/* Mobile Back to Note List */}
          <button
            type="button"
            onClick={() => selectNote(null)}
            className="md:hidden px-2.5 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
            style={{ borderColor: "var(--border-accent)", color: "var(--accent)", background: "var(--bg-hover)" }}
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Notas
          </button>

          <button
            type="button"
            onClick={() => setSlashOpen((v) => !v)}
            className="px-2.5 py-1.5 rounded-xl text-xs border inline-flex items-center gap-1 shrink-0 cursor-pointer"
            style={{
              borderColor: slashOpen ? "var(--border-accent)" : "var(--border-subtle)",
              color: "var(--accent)",
            }}
          >
            <Slash className="w-3.5 h-3.5" />
            <span>Insertar</span>
          </button>

          <button
            type="button"
            onClick={() => setSketchModal({ open: true, editing: null })}
            className="px-2.5 py-1.5 rounded-xl text-xs border inline-flex items-center gap-1 shrink-0 cursor-pointer"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Dibujar</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0 relative">
          <button
            type="button"
            title="Buscar y reemplazar en esta nota"
            onClick={() => setFindOpen((v) => !v)}
            className="p-2 rounded-lg cursor-pointer"
            style={{ color: findOpen ? "var(--accent)" : "var(--text-muted)" }}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Guardar Snapshot en Historial Cifrado"
            onClick={handleManualSnapshot}
            className="p-2 sm:px-2.5 sm:py-1.5 rounded-lg text-xs sm:border inline-flex items-center gap-1 cursor-pointer"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
          >
            <History className="w-4 h-4 sm:w-3.5 sm:h-3.5" style={{ color: "var(--accent)" }} />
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
            className="p-2 rounded-lg cursor-pointer hidden sm:inline-flex"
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
            className="p-2 rounded-lg cursor-pointer hidden md:inline-flex"
            style={{ color: focusZen ? "var(--accent)" : "var(--text-muted)" }}
          >
            {focusZen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            title="Panel Inspector (Backlinks & Versiones)"
            onClick={() => setInspectorOpen(!inspectorOpen)}
            className="p-2 rounded-lg cursor-pointer hidden xl:inline-flex"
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

      {/* Row 2: OneNote / Notesnook Rich-Text Formatting Ribbon (horizontally scrollable, zero wrapping glitch) */}
      <div
        className="px-3 sm:px-4 py-1.5 border-b flex items-center gap-0.5 overflow-x-auto no-scrollbar flex-nowrap shrink-0"
        style={{ borderColor: "var(--border-subtle)", background: "var(--bg-elevated)" }}
      >
        {[
          { icon: Undo2, label: "Deshacer", action: () => editor?.chain().focus().undo().run(), active: false },
          { icon: Redo2, label: "Rehacer", action: () => editor?.chain().focus().redo().run(), active: false },
          null,
          { icon: Heading1, label: "Título H1", action: () => editor?.chain().focus().toggleHeading({ level: 1 }).run(), active: editor?.isActive("heading", { level: 1 }) },
          { icon: Heading2, label: "Subtítulo H2", action: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(), active: editor?.isActive("heading", { level: 2 }) },
          { icon: Heading3, label: "Sección H3", action: () => editor?.chain().focus().toggleHeading({ level: 3 }).run(), active: editor?.isActive("heading", { level: 3 }) },
          null,
          { icon: Bold, label: "Negrita", action: () => editor?.chain().focus().toggleBold().run(), active: editor?.isActive("bold") },
          { icon: Italic, label: "Cursiva", action: () => editor?.chain().focus().toggleItalic().run(), active: editor?.isActive("italic") },
          { icon: UnderlineIcon, label: "Subrayado", action: () => editor?.chain().focus().toggleUnderline().run(), active: editor?.isActive("underline") },
          { icon: Strikethrough, label: "Tachado", action: () => editor?.chain().focus().toggleStrike().run(), active: editor?.isActive("strike") },
          { icon: Code, label: "Código en línea", action: () => editor?.chain().focus().toggleCode().run(), active: editor?.isActive("code") },
          { icon: SubscriptIcon, label: "Subíndice", action: () => editor?.chain().focus().toggleSubscript().run(), active: editor?.isActive("subscript") },
          { icon: SuperscriptIcon, label: "Superíndice", action: () => editor?.chain().focus().toggleSuperscript().run(), active: editor?.isActive("superscript") },
          null,
          { icon: Palette, label: "Color de texto", action: () => setColorMenuOpen(colorMenuOpen === "text" ? null : "text"), active: colorMenuOpen === "text" },
          { icon: Highlighter, label: "Resaltar", action: () => setColorMenuOpen(colorMenuOpen === "highlight" ? null : "highlight"), active: colorMenuOpen === "highlight" || editor?.isActive("highlight") },
          null,
          { icon: AlignLeft, label: "Alinear izquierda", action: () => editor?.chain().focus().setTextAlign("left").run(), active: editor?.isActive({ textAlign: "left" }) },
          { icon: AlignCenter, label: "Centrar", action: () => editor?.chain().focus().setTextAlign("center").run(), active: editor?.isActive({ textAlign: "center" }) },
          { icon: AlignRight, label: "Alinear derecha", action: () => editor?.chain().focus().setTextAlign("right").run(), active: editor?.isActive({ textAlign: "right" }) },
          { icon: AlignJustify, label: "Justificar", action: () => editor?.chain().focus().setTextAlign("justify").run(), active: editor?.isActive({ textAlign: "justify" }) },
          null,
          { icon: List, label: "Viñetas", action: () => editor?.chain().focus().toggleBulletList().run(), active: editor?.isActive("bulletList") },
          { icon: ListOrdered, label: "Lista numerada", action: () => editor?.chain().focus().toggleOrderedList().run(), active: editor?.isActive("orderedList") },
          { icon: CheckSquare, label: "Checklist", action: () => editor?.chain().focus().toggleTaskList().run(), active: editor?.isActive("taskList") },
          { icon: Quote, label: "Cita", action: () => editor?.chain().focus().toggleBlockquote().run(), active: editor?.isActive("blockquote") },
          { icon: Code2, label: "Bloque código", action: () => editor?.chain().focus().toggleCodeBlock().run(), active: editor?.isActive("codeBlock") },
          { icon: LinkIcon, label: "Enlace", action: handleInsertLink, active: editor?.isActive("link") },
          { icon: TableIcon, label: "Tabla 3×3", action: () => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), active: inTable },
          { icon: Minus, label: "Divisor", action: () => editor?.chain().focus().setHorizontalRule().run(), active: false },
        ].map((item, idx) =>
          item === null ? (
            <div key={`sep-${idx}`} className="h-4 w-px mx-1 shrink-0" style={{ background: "var(--border-subtle)" }} />
          ) : (
            <button
              key={item.label}
              type="button"
              title={item.label}
              aria-label={item.label}
              onClick={item.action}
              className="p-1.5 rounded-lg transition cursor-pointer shrink-0"
              style={{
                background: item.active ? "var(--bg-hover)" : "transparent",
                color: item.active ? "var(--accent)" : "var(--text-secondary)",
              }}
            >
              <item.icon className="w-3.5 h-3.5" />
            </button>
          )
        )}
      </div>

      {/* Color / Highlight Picker Strip */}
      {colorMenuOpen && (
        <div
          className="px-4 py-2 border-b flex flex-wrap items-center gap-2 text-xs shrink-0"
          style={{ borderColor: "var(--border-subtle)", background: "var(--bg-card)" }}
        >
          <span className="font-semibold" style={{ color: "var(--text-muted)" }}>
            {colorMenuOpen === "text" ? "Color de Texto:" : "Resaltador:"}
          </span>
          {(colorMenuOpen === "text" ? TEXT_COLORS : HIGHLIGHT_COLORS).map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => {
                if (colorMenuOpen === "text") {
                  if (!c.value) editor?.chain().focus().unsetColor().run();
                  else editor?.chain().focus().setColor(c.value).run();
                } else {
                  editor?.chain().focus().toggleHighlight({ color: c.value }).run();
                }
                setColorMenuOpen(null);
              }}
              className="px-2 py-1 rounded-lg border inline-flex items-center gap-1.5 cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
            >
              <span
                className="w-3 h-3 rounded-full border border-white/20"
                style={{ backgroundColor: c.value || "var(--text-primary)" }}
              />
              {c.label}
            </button>
          ))}
          {colorMenuOpen === "highlight" && (
            <button
              type="button"
              onClick={() => {
                editor?.chain().focus().unsetHighlight().run();
                setColorMenuOpen(null);
              }}
              className="px-2 py-1 rounded-lg border cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
            >
              Quitar resaltado
            </button>
          )}
        </div>
      )}

      {/* Contextual Table Controls Bar (OneNote style) */}
      {inTable && (
        <div
          className="px-4 py-1.5 border-b flex flex-wrap items-center gap-1.5 text-[11px] shrink-0"
          style={{ borderColor: "var(--border-accent)", background: "var(--bg-hover)" }}
        >
          <span className="font-semibold mr-1" style={{ color: "var(--accent)" }}>Tabla:</span>
          {[
            { label: "+ Fila", fn: () => editor?.chain().focus().addRowAfter().run() },
            { label: "+ Columna", fn: () => editor?.chain().focus().addColumnAfter().run() },
            { label: "- Fila", fn: () => editor?.chain().focus().deleteRow().run() },
            { label: "- Columna", fn: () => editor?.chain().focus().deleteColumn().run() },
            { label: "Borrar Tabla", fn: () => editor?.chain().focus().deleteTable().run() },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={btn.fn}
              className="px-2 py-0.5 rounded-md border cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", background: "var(--bg-card)", color: "var(--text-primary)" }}
            >
              {btn.label}
            </button>
          ))}
        </div>
      )}

      {/* In-Note Find & Replace Bar */}
      {findOpen && (
        <div
          className="px-4 py-2 border-b flex flex-wrap items-center gap-2 text-xs shrink-0"
          style={{ borderColor: "var(--border-subtle)", background: "var(--bg-card)" }}
        >
          <input
            type="text"
            value={findTerm}
            onChange={(e) => setFindTerm(e.target.value)}
            placeholder="Buscar en nota..."
            className="px-2.5 py-1.5 rounded-lg border outline-none text-xs"
            style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
          />
          <input
            type="text"
            value={replaceTerm}
            onChange={(e) => setReplaceTerm(e.target.value)}
            placeholder="Reemplazar con..."
            className="px-2.5 py-1.5 rounded-lg border outline-none text-xs"
            style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
          />
          <button
            type="button"
            onClick={handleReplaceAllInNote}
            className="cx-accent-btn px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
          >
            Reemplazar todo
          </button>
          <button type="button" onClick={() => setFindOpen(false)} className="p-1 ml-auto cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Slash Menu Popover */}
      {slashOpen && (
        <div
          className="mx-3 sm:mx-4 mt-2 p-2 cx-glass border rounded-2xl shadow-2xl grid grid-cols-1 sm:grid-cols-3 gap-1.5 z-30 max-h-64 overflow-y-auto shrink-0"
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
      <div className="flex-1 overflow-y-auto px-4 sm:px-10 py-5">
        <div className="mx-auto transition-all" style={{ maxWidth }}>
          {/* Visual Cover Banner */}
          <div className="mb-4 relative group">
            {activeBanner ? (
              <div
                className="h-28 sm:h-36 rounded-2xl border relative overflow-hidden"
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

      {/* Sleek Status Footer (Word count, Reading Time, E2EE indicator) */}
      <footer
        className="px-4 py-1.5 border-t flex items-center justify-between text-[11px] shrink-0"
        style={{ borderColor: "var(--border-subtle)", background: "var(--bg-elevated)", color: "var(--text-muted)" }}
      >
        <span>
          {plainStats.words} palabras · {plainStats.chars} caracteres · ~{plainStats.readMin} min lectura
        </span>
        <span className="hidden sm:inline" style={{ color: "var(--accent)" }}>
          DEK 256-bit · Guardado cifrado en RAM → SQLite opaco
        </span>
      </footer>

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
