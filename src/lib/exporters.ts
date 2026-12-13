import type { Note } from "../types/vault";

/** Converts a CryptexNotes Note into clean Markdown (100% offline). */
export function noteToMarkdown(note: Note): string {
  const frontmatter = [
    "---",
    `title: "${note.title.replace(/"/g, '\\"')}"`,
    `tags: [${note.tags.map((t) => `"${t}"`).join(", ")}]`,
    note.daily_date ? `date: "${note.daily_date}"` : null,
    `updated: "${new Date(note.updated_at_ms).toISOString()}"`,
    "---",
    "",
  ]
    .filter(Boolean)
    .join("\n");

  let body = note.content_text;
  try {
    const doc = JSON.parse(note.content_json);
    if (doc && doc.type === "doc" && Array.isArray(doc.content)) {
      body = prosemirrorNodesToMarkdown(doc.content).trim();
    }
  } catch {
    // Fallback to plain text
  }

  return `${frontmatter}# ${note.title}\n\n${body}\n`;
}

function prosemirrorNodesToMarkdown(nodes: any[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "heading": {
          const level = node.attrs?.level ?? 2;
          return `${"#".repeat(level)} ${inlineToMd(node.content)}\n\n`;
        }
        case "paragraph":
          return `${inlineToMd(node.content)}\n\n`;
        case "blockquote":
          return (
            prosemirrorNodesToMarkdown(node.content ?? [])
              .trim()
              .split("\n")
              .map((l) => `> ${l}`)
              .join("\n") + "\n\n"
          );
        case "callout": {
          const v = (node.attrs?.variant ?? "info").toUpperCase();
          return `> [!${v}]\n> ${prosemirrorNodesToMarkdown(node.content ?? []).trim().replace(/\n/g, "\n> ")}\n\n`;
        }
        case "toggleBlock": {
          const summary = node.attrs?.summary ?? "Detalles";
          return `<details>\n<summary>${summary}</summary>\n\n${prosemirrorNodesToMarkdown(node.content ?? []).trim()}\n</details>\n\n`;
        }
        case "codeBlock": {
          const lang = node.attrs?.language ?? "";
          return `\`\`\`${lang}\n${inlineToMd(node.content)}\n\`\`\`\n\n`;
        }
        case "mathBlock":
          return `$$\n${node.attrs?.formula ?? ""}\n$$\n\n`;
        case "mermaidBlock":
          return `\`\`\`mermaid\n${node.attrs?.diagram ?? ""}\n\`\`\`\n\n`;
        case "bulletList":
          return (
            (node.content ?? [])
              .map((li: any) => `- ${prosemirrorNodesToMarkdown(li.content ?? []).trim()}`)
              .join("\n") + "\n\n"
          );
        case "orderedList":
          return (
            (node.content ?? [])
              .map((li: any, idx: number) => `${idx + 1}. ${prosemirrorNodesToMarkdown(li.content ?? []).trim()}`)
              .join("\n") + "\n\n"
          );
        case "taskList":
          return (
            (node.content ?? [])
              .map((ti: any) => {
                const mark = ti.attrs?.checked ? "x" : " ";
                return `- [${mark}] ${prosemirrorNodesToMarkdown(ti.content ?? []).trim()}`;
              })
              .join("\n") + "\n\n"
          );
        case "table": {
          const rows = node.content ?? [];
          if (!rows.length) return "";
          return (
            rows
              .map((row: any, rIdx: number) => {
                const cells = (row.content ?? []).map((c: any) =>
                  prosemirrorNodesToMarkdown(c.content ?? []).trim().replace(/\n/g, " ")
                );
                const line = `| ${cells.join(" | ")} |`;
                if (rIdx === 0) {
                  return `${line}\n| ${cells.map(() => "---").join(" | ")} |`;
                }
                return line;
              })
              .join("\n") + "\n\n"
          );
        }
        default:
          return inlineToMd(node.content) + "\n";
      }
    })
    .join("");
}

function inlineToMd(content?: any[]): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((n) => {
      if (n.type === "hardBreak") return "\n";
      let t = n.text ?? "";
      for (const mark of n.marks ?? []) {
        if (mark.type === "bold") t = `**${t}**`;
        if (mark.type === "italic") t = `*${t}*`;
        if (mark.type === "code") t = `\`${t}\``;
        if (mark.type === "strike") t = `~~${t}~~`;
      }
      return t;
    })
    .join("");
}

/** Converts a Note into a self-contained offline printable HTML document (for HTML & PDF export). */
export function noteToStandaloneHtml(note: Note): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const md = noteToMarkdown(note);
  const paragraphs = md
    .split(/\n{2,}/)
    .map((block) => `<p>${esc(block).replace(/\n/g, "<br/>")}</p>`)
    .join("\n");

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>${esc(note.title)} — CryptexNotes</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 820px; margin: 48px auto; padding: 0 24px; color: #111827; line-height: 1.65; }
  h1 { border-bottom: 2px solid #10b981; padding-bottom: 8px; }
  .meta { font-size: 12px; color: #6b7280; margin-bottom: 24px; }
  pre, code { background: #f3f4f6; padding: 2px 6px; border-radius: 4px; font-family: ui-monospace, monospace; }
  @media print { body { margin: 12mm; } }
</style>
</head>
<body>
  <h1>${esc(note.title)}</h1>
  <div class="meta">Exportado offline desde CryptexNotes · Etiquetas: ${esc(note.tags.join(", ") || "Ninguna")} · Actualizado: ${new Date(note.updated_at_ms).toLocaleString()}</div>
  ${paragraphs}
</body>
</html>`;
}

/** Imports a Markdown (.md) file into title, tags, TipTap JSON, and plain text. */
export function parseMarkdownImport(
  filename: string,
  markdown: string
): { title: string; tags: string[]; content_json: string; content_text: string } {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let title = filename.replace(/\.md$/i, "");
  const tags: string[] = [];
  const blocks: any[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("# ") && title === filename.replace(/\.md$/i, "")) {
      title = trimmed.slice(2).trim();
      continue;
    }
    const tagMatches = trimmed.match(/#([a-zA-Z0-9_\-/]+)/g);
    if (tagMatches) {
      for (const m of tagMatches) {
        const clean = m.slice(1);
        if (!tags.includes(clean)) tags.push(clean);
      }
    }
    if (trimmed.startsWith("## ")) {
      blocks.push({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: trimmed.slice(3) }] });
    } else if (trimmed.startsWith("### ")) {
      blocks.push({ type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: trimmed.slice(4) }] });
    } else if (trimmed.length > 0) {
      blocks.push({ type: "paragraph", content: [{ type: "text", text: trimmed }] });
    }
  }

  return {
    title,
    tags,
    content_json: JSON.stringify({
      type: "doc",
      content: blocks.length ? blocks : [{ type: "paragraph" }],
    }),
    content_text: markdown,
  };
}

/** Triggers a clean local file download in RAM without touching any server. */
export function downloadBlobOffline(filename: string, content: BlobPart, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens a clean offline print window for PDF generation. */
export function exportNoteToPrintPdf(note: Note) {
  const html = noteToStandaloneHtml(note);
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) {
    downloadBlobOffline(`${note.title || "nota"}.html`, html, "text/html;charset=utf-8");
    return;
  }
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}
