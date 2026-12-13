export interface NoteTemplate {
  id: string;
  name: string;
  description: string;
  icon: string;
  defaultTags: string[];
  coverBanner: string;
  buildContent: (dateIso: string) => { title: string; content_json: string; content_text: string };
}

export const NOTE_TEMPLATES: NoteTemplate[] = [
  {
    id: "critical-meeting",
    name: "Nota de Reunión Crítica",
    description: "Agenda, asistentes, acuerdos cifrados y seguimiento",
    icon: "users",
    defaultTags: ["reuniones/criticas"],
    coverBanner: "obsidian-mesh",
    buildContent: (dateIso) => ({
      title: `Reunión Crítica · ${dateIso}`,
      content_text: `Fecha: ${dateIso}\nParticipantes:\nObjetivo principal:\nAcuerdos y decisiones:\nAcciones de seguimiento:`,
      content_json: JSON.stringify({
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Resumen Ejecutivo" }] },
          {
            type: "callout",
            attrs: { variant: "secret" },
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Confidencial — Cifrado E2EE con DEK aleatoria de 256 bits." }],
              },
            ],
          },
          { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Decisiones Clave" }] },
          {
            type: "taskList",
            content: [
              {
                type: "taskItem",
                attrs: { checked: false },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Confirmar responsables y fechas límite" }] }],
              },
              {
                type: "taskItem",
                attrs: { checked: false },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Vincular al evento correspondiente en el Calendario Cifrado" }] }],
              },
            ],
          },
        ],
      }),
    }),
  },
  {
    id: "daily-journal",
    name: "Diario Diario",
    description: "Memoria personal cifrada, prioridades y gratitud",
    icon: "book-open",
    defaultTags: ["diario/2026"],
    coverBanner: "velvet-gold",
    buildContent: (dateIso) => ({
      title: `Diario · ${dateIso}`,
      content_text: `Diario personal del ${dateIso}\nLo más importante hoy:\nDecisiones tomadas:\nReflexión nocturna:`,
      content_json: JSON.stringify({
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: `Entrada del ${dateIso}` }] },
          {
            type: "callout",
            attrs: { variant: "info" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Foco principal del día y estado mental." }] }],
          },
          { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Eventos y Decisiones" }] },
          { type: "paragraph", content: [{ type: "text", text: "Escribe aquí tus notas del día o enlaza otra nota usando [[Nombre de Nota]]." }] },
        ],
      }),
    }),
  },
  {
    id: "incident-log",
    name: "Registro de Incidentes",
    description: "Bitácora forense, cronología, impacto y mitigación",
    icon: "shield-alert",
    defaultTags: ["seguridad/incidentes"],
    coverBanner: "amber-horizon",
    buildContent: (dateIso) => ({
      title: `Incidente · ${dateIso}`,
      content_text: `Incidente registrado el ${dateIso}\nSeveridad: ALTA\nCronología:\nCausa raíz:\nMitigación:`,
      content_json: JSON.stringify({
        type: "doc",
        content: [
          {
            type: "callout",
            attrs: { variant: "alert" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Severidad: Crítica | Estado: En investigación" }] }],
          },
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Cronología (UTC)" }] },
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: [
                  { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Hora" }] }] },
                  { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Evento observado" }] }] },
                  { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Acción" }] }] },
                ],
              },
              {
                type: "tableRow",
                content: [
                  { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "09:00" }] }] },
                  { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Detección inicial" }] }] },
                  { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Contención iniciada" }] }] },
                ],
              },
            ],
          },
        ],
      }),
    }),
  },
  {
    id: "technical-spec",
    name: "Nota Técnica",
    description: "Código, fórmulas LaTeX/KaTeX y diagramas Mermaid",
    icon: "cpu",
    defaultTags: ["arquitectura/specs"],
    coverBanner: "arctic-aurora",
    buildContent: (dateIso) => ({
      title: `Especificación Técnica · ${dateIso}`,
      content_text: `Especificación técnica ${dateIso}\nArquitectura, fórmulas y código fuente.`,
      content_json: JSON.stringify({
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Diseño de Protocolo" }] },
          {
            type: "mathBlock",
            attrs: { formula: "K = \\text{SHA3-512}(\\text{Argon2id}(pw) \\parallel \\text{ML-KEM-1024}(ss))" },
          },
          {
            type: "mermaidBlock",
            attrs: {
              diagram: "flowchart LR\n  A[Cliente RAM] -->|XChaCha20-Poly1305| B[vault.cxdb]\n  B -->|Ciphertext Only| C[Respaldo .cxnotes.pq]",
            },
          },
          {
            type: "codeBlock",
            attrs: { language: "rust" },
            content: [{ type: "text", text: "let dek = generate_random_key_256();\nlet ct = encrypt_xchacha20(&dek, plaintext, &aad)?;" }],
          },
        ],
      }),
    }),
  },
  {
    id: "travel-checklist",
    name: "Checklist de Viaje",
    description: "Preparación OPSEC, documentos y Modo Viaje",
    icon: "plane",
    defaultTags: ["viajes/opsec"],
    coverBanner: "cyber-pulse",
    buildContent: (dateIso) => ({
      title: `Checklist de Viaje · ${dateIso}`,
      content_text: `Checklist de viaje y seguridad ${dateIso}\nRespaldo Post-Cuántico verificado\nModo Coacción listo\nDocumentos esenciales`,
      content_json: JSON.stringify({
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Preparación de Viaje & OPSEC" }] },
          {
            type: "taskList",
            content: [
              {
                type: "taskItem",
                attrs: { checked: false },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Exportar y verificar respaldo .cxnotes.pq (Dry-Run Verifier)" }] }],
              },
              {
                type: "taskItem",
                attrs: { checked: false },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Comprobar frase alternativa de Bóveda Señuelo (Travel Mode)" }] }],
              },
              {
                type: "taskItem",
                attrs: { checked: false },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Pasaporte, reservas y copias cifradas en adjuntos" }] }],
              },
            ],
          },
        ],
      }),
    }),
  },
];
