import React, { useEffect, useId, useState } from "react";
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import katex from "katex";
import { AlertTriangle, ChevronDown, ChevronRight, Info, Shield, Sigma, GitBranch } from "lucide-react";

// ---------------------------------------------------------------------------
// 1. Callout Block (info | alert | secret)
// ---------------------------------------------------------------------------
const CalloutView: React.FC<any> = ({ node, updateAttributes }) => {
  const variant: "info" | "alert" | "secret" = node.attrs.variant || "info";
  const Icon = variant === "alert" ? AlertTriangle : variant === "secret" ? Shield : Info;
  const labels = {
    info: "Nota Informativa",
    alert: "Alerta Crítica",
    secret: "Bloque Secreto E2EE",
  };

  const cycleVariant = () => {
    const order: ("info" | "alert" | "secret")[] = ["info", "alert", "secret"];
    const next = order[(order.indexOf(variant) + 1) % order.length];
    updateAttributes({ variant: next });
  };

  return (
    <NodeViewWrapper className="cx-callout" data-variant={variant}>
      <div className="flex items-center justify-between mb-1.5 select-none" contentEditable={false}>
        <button
          type="button"
          onClick={cycleVariant}
          className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider cursor-pointer"
          style={{
            color:
              variant === "alert"
                ? "var(--warning)"
                : variant === "secret"
                  ? "var(--accent)"
                  : "var(--info)",
          }}
          title="Clic para cambiar tipo de Callout"
        >
          <Icon className="w-3.5 h-3.5" />
          <span>{labels[variant]}</span>
        </button>
      </div>
      <NodeViewContent className="text-sm" />
    </NodeViewWrapper>
  );
};

export const CalloutExtension = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      variant: {
        default: "info",
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "callout", class: "cx-callout" }), 0];
  },
  addNodeView() {
    return ReactNodeViewRenderer(CalloutView);
  },
});

// ---------------------------------------------------------------------------
// 2. Collapsible Toggle Block
// ---------------------------------------------------------------------------
const ToggleView: React.FC<any> = ({ node, updateAttributes }) => {
  const [open, setOpen] = useState(true);

  return (
    <NodeViewWrapper
      className="my-3 rounded-xl border p-3"
      style={{ borderColor: "var(--border-subtle)", background: "var(--bg-card)" }}
    >
      <div className="flex items-center gap-2 select-none" contentEditable={false}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="p-1 rounded hover:opacity-80 cursor-pointer"
          style={{ color: "var(--accent)" }}
        >
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
        <input
          type="text"
          value={node.attrs.summary || "Bloque colapsable"}
          onChange={(e) => updateAttributes({ summary: e.target.value })}
          className="bg-transparent text-sm font-semibold outline-none flex-1"
          style={{ color: "var(--text-primary)" }}
        />
      </div>
      <div className={open ? "pl-7 pt-2" : "hidden"}>
        <NodeViewContent />
      </div>
    </NodeViewWrapper>
  );
};

export const ToggleBlockExtension = Node.create({
  name: "toggleBlock",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      summary: {
        default: "Detalles cifrados",
      },
    };
  },
  parseHTML() {
    return [{ tag: 'details[data-type="toggleBlock"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["details", mergeAttributes(HTMLAttributes, { "data-type": "toggleBlock" }), 0];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ToggleView);
  },
});

// ---------------------------------------------------------------------------
// 3. LaTeX / KaTeX Formula Block
// ---------------------------------------------------------------------------
const MathBlockView: React.FC<any> = ({ node, updateAttributes }) => {
  const [editing, setEditing] = useState(false);
  const formula: string = node.attrs.formula || "E = mc^2";

  let rendered = "";
  let parseErr = "";
  try {
    rendered = katex.renderToString(formula, {
      displayMode: true,
      throwOnError: false,
    });
  } catch (e: any) {
    parseErr = String(e?.message ?? e);
  }

  return (
    <NodeViewWrapper
      className="my-3 rounded-xl border p-3.5"
      style={{ borderColor: "var(--border-subtle)", background: "var(--bg-card)" }}
      contentEditable={false}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold" style={{ color: "var(--accent)" }}>
          <Sigma className="w-3.5 h-3.5" />
          LaTeX / KaTeX
        </span>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="text-xs px-2 py-0.5 rounded-md border cursor-pointer"
          style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
        >
          {editing ? "Ver fórmula" : "Editar LaTeX"}
        </button>
      </div>
      {editing ? (
        <textarea
          value={formula}
          onChange={(e) => updateAttributes({ formula: e.target.value })}
          rows={2}
          className="w-full p-2.5 rounded-lg font-mono text-xs border outline-none"
          style={{
            background: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        />
      ) : parseErr ? (
        <div className="text-xs text-rose-400">{parseErr}</div>
      ) : (
        <div
          className="overflow-x-auto py-1 text-center cursor-pointer"
          onClick={() => setEditing(true)}
          dangerouslySetInnerHTML={{ __html: rendered }}
        />
      )}
    </NodeViewWrapper>
  );
};

export const MathBlockExtension = Node.create({
  name: "mathBlock",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      formula: {
        default: "K = \\text{SHA3-512}(\\text{Argon2id}(pw) \\parallel \\text{ML-KEM-1024}(ss))",
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="mathBlock"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "mathBlock" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathBlockView);
  },
});

// ---------------------------------------------------------------------------
// 4. Mermaid Live Diagram Block
// ---------------------------------------------------------------------------
const MermaidBlockView: React.FC<any> = ({ node, updateAttributes }) => {
  const [editing, setEditing] = useState(false);
  const [svg, setSvg] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const reactId = useId().replace(/:/g, "");
  const diagram: string =
    node.attrs.diagram || "flowchart LR\n  A[RAM] -->|AEAD| B[vault.cxdb]";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          theme: "dark",
          securityLevel: "strict",
        });
        const { svg: outSvg } = await mermaid.render(`mmd_${reactId}_${Date.now()}`, diagram);
        if (!cancelled) {
          setSvg(outSvg);
          setErr(null);
        }
      } catch (e: any) {
        if (!cancelled) {
          setErr(String(e?.message ?? "Sintaxis Mermaid pendiente"));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [diagram, reactId]);

  return (
    <NodeViewWrapper
      className="my-3 rounded-xl border p-3.5"
      style={{ borderColor: "var(--border-subtle)", background: "var(--bg-card)" }}
      contentEditable={false}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold" style={{ color: "var(--accent)" }}>
          <GitBranch className="w-3.5 h-3.5" />
          Diagrama Mermaid (Offline)
        </span>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="text-xs px-2 py-0.5 rounded-md border cursor-pointer"
          style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
        >
          {editing ? "Ver diagrama" : "Editar código"}
        </button>
      </div>
      {editing ? (
        <textarea
          value={diagram}
          onChange={(e) => updateAttributes({ diagram: e.target.value })}
          rows={4}
          className="w-full p-2.5 rounded-lg font-mono text-xs border outline-none"
          style={{
            background: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        />
      ) : svg ? (
        <div
          className="overflow-x-auto flex justify-center py-2 cursor-pointer"
          onClick={() => setEditing(true)}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <pre className="text-xs font-mono opacity-80">{err ? `${err}\n\n${diagram}` : diagram}</pre>
      )}
    </NodeViewWrapper>
  );
};

export const MermaidBlockExtension = Node.create({
  name: "mermaidBlock",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      diagram: {
        default: "flowchart LR\n  A[Cliente Zero-Knowledge] -->|XChaCha20| B[Bóveda Local]",
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="mermaidBlock"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "mermaidBlock" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MermaidBlockView);
  },
});
