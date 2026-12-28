import type {
  AttachmentMeta,
  BacklinkRef,
  BackupVerificationReport,
  CalendarEvent,
  DoubleLockSlot,
  EventPriority,
  LockedNoteStub,
  Note,
  NoteVersion,
  Notebook,
  RecurrenceRule,
  SearchHit,
  Section,
  VaultDescriptor,
  VaultSettings,
  VaultStatus,
} from "../types/vault";

const PQ_SUITE = "ML-KEM-1024+Argon2id+XChaCha20Poly1305+Ed25519+ML-DSA-87";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

// ---------------------------------------------------------------------------
// Strictly In-RAM Fallback Engine (ZERO LocalStorage, ZERO IndexedDB, ZERO disk)
// Used for Vitest automated tests and live browser preview outside Tauri binary.
// ---------------------------------------------------------------------------

function makeUuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function extractWikiLinks(text: string): string[] {
  const matches = text.matchAll(/\[\[([^\[\]\n|]+)(?:\|[^\[\]\n]+)?\]\]/g);
  const out: string[] = [];
  for (const m of matches) {
    const target = m[1].trim();
    if (target && !out.includes(target)) out.push(target);
  }
  return out;
}

const DEFAULT_SETTINGS: VaultSettings = {
  theme_id: "liquid-obsidian",
  logo_variant: "obsidian-emerald",
  font_family: "sans",
  font_size_px: 16,
  reading_width: "comfortable",
  auto_lock_seconds: 300,
  lock_on_background: true,
  clipboard_clear_seconds: 30,
  private_notifications_default: true,
  sync_folder_path: null,
};

interface MockCompartment {
  settings: VaultSettings;
  notebooks: Notebook[];
  sections: Section[];
  notes: Note[];
  versions: NoteVersion[];
  events: CalendarEvent[];
  attachments: (AttachmentMeta & { data_b64: string })[];
  doubleLocks: (DoubleLockSlot & { passphrase: string })[];
  unlockedDoubleLockIds: Set<string>;
}

function createEmptyCompartment(): MockCompartment {
  return {
    settings: { ...DEFAULT_SETTINGS },
    notebooks: [],
    sections: [],
    notes: [],
    versions: [],
    events: [],
    attachments: [],
    doubleLocks: [],
    unlockedDoubleLockIds: new Set<string>(),
  };
}

class InMemoryZeroKnowledgeEngine {
  initialized = false;
  unlocked = false;
  realPassphrase = "";
  decoyPassphrase: string | null = null;
  hasHardwarePepper = false;
  biometricToken: string | null = null;
  activeVaultName = "Bóveda Principal";
  activeVaultPath = "vault.cxdb";
  extraVaults: { name: string; path: string; initialized: boolean }[] = [];
  activeKind: "real" | "decoy" = "real";
  real: MockCompartment = createEmptyCompartment();
  decoy: MockCompartment = createEmptyCompartment();

  reset() {
    this.initialized = false;
    this.unlocked = false;
    this.realPassphrase = "";
    this.decoyPassphrase = null;
    this.hasHardwarePepper = false;
    this.biometricToken = null;
    this.activeVaultName = "Bóveda Principal";
    this.activeVaultPath = "vault.cxdb";
    this.extraVaults = [];
    this.activeKind = "real";
    this.real = createEmptyCompartment();
    this.decoy = createEmptyCompartment();
  }

  private comp(): MockCompartment {
    if (!this.unlocked) throw new Error("vault is currently locked");
    return this.activeKind === "decoy" ? this.decoy : this.real;
  }

  status(): VaultStatus {
    const c = this.unlocked ? this.comp() : null;
    return {
      initialized: this.initialized,
      unlocked: this.unlocked,
      has_hardware_pepper: this.hasHardwarePepper,
      biometric_enabled: this.biometricToken !== null,
      pq_live_verified: this.initialized,
      pq_fingerprint: this.initialized ? "a7c9e21f40b38d5e19a7e2f8015b3d4a" : null,
      kdf_m_kib: 131072,
      kdf_t: 5,
      kdf_p: 4,
      notebook_count: c ? c.notebooks.length : 0,
      note_count: c ? c.notes.filter((n) => !n.is_trashed && !this.isDoubleLocked(c, n)).length : 0,
      event_count: c ? c.events.length : 0,
      locked_note_count: c ? c.notes.filter((n) => this.isDoubleLocked(c, n)).length : 0,
      pq_suite: PQ_SUITE,
    };
  }

  listVaults(): VaultDescriptor[] {
    const base: VaultDescriptor[] = [
      {
        id: "primary",
        name: "Bóveda Principal",
        path: "vault.cxdb",
        initialized: this.activeVaultPath === "vault.cxdb" ? this.initialized : true,
        biometric_enabled: this.activeVaultPath === "vault.cxdb" && this.biometricToken !== null,
        pq_live_verified: this.initialized,
        is_active: this.activeVaultPath === "vault.cxdb",
        size_bytes: this.initialized ? 65536 : 0,
      },
      ...this.extraVaults.map((v) => ({
        id: v.path,
        name: v.name,
        path: v.path,
        initialized: v.initialized,
        biometric_enabled: this.activeVaultPath === v.path && this.biometricToken !== null,
        pq_live_verified: v.initialized,
        is_active: this.activeVaultPath === v.path,
        size_bytes: v.initialized ? 49152 : 0,
      })),
    ];
    return base;
  }

  selectVault(path: string): VaultStatus {
    this.unlocked = false;
    this.activeVaultPath = path;
    const found = this.extraVaults.find((v) => v.path === path);
    if (found) {
      this.activeVaultName = found.name;
      this.initialized = found.initialized;
    } else if (path === "vault.cxdb") {
      this.activeVaultName = "Bóveda Principal";
    } else {
      const name = path.split(/[/\\]/).pop()?.replace(/\.cxdb$/i, "") || "Externa";
      this.extraVaults.push({ name: `Externa · ${name}`, path, initialized: false });
      this.activeVaultName = `Externa · ${name}`;
      this.initialized = false;
    }
    return this.status();
  }

  createNamedVault(name: string, passphrase: string, hwPepper?: string | null): VaultStatus {
    const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") || "vault";
    const path = `vaults/${slug}.cxdb`;
    if (!this.extraVaults.some((v) => v.path === path)) {
      this.extraVaults.push({ name: name.trim(), path, initialized: true });
    }
    this.activeVaultName = name.trim();
    this.activeVaultPath = path;
    return this.createVault(passphrase, hwPepper);
  }

  enableBiometric(): string {
    this.comp();
    const token = btoa(makeUuid().slice(0, 32));
    this.biometricToken = token;
    return token;
  }

  unlockBiometric(tokenB64: string): VaultStatus {
    if (!this.biometricToken || tokenB64 !== this.biometricToken) {
      throw new Error("invalid biometric token");
    }
    this.unlocked = true;
    this.activeKind = "real";
    return this.status();
  }

  disableBiometric() {
    this.comp();
    this.biometricToken = null;
  }

  private isDoubleLocked(c: MockCompartment, note: Note): boolean {
    return note.double_lock_id != null && !c.unlockedDoubleLockIds.has(note.double_lock_id);
  }

  createVault(passphrase: string, hwPepper?: string | null): VaultStatus {
    if (!passphrase) throw new Error("passphrase must not be empty");
    this.realPassphrase = passphrase;
    this.hasHardwarePepper = Boolean(hwPepper);
    this.initialized = true;
    this.unlocked = true;
    this.activeKind = "real";
    this.real = createEmptyCompartment();

    const now = Date.now();
    const today = new Date().toISOString().slice(0, 10);
    const nb1: Notebook = {
      id: makeUuid(),
      name: "Bóveda Personal",
      icon: "shield",
      color: "#10F5A0",
      cover_banner: "obsidian-mesh",
      sort_order: 0,
      double_lock_id: null,
      created_at_ms: now,
      updated_at_ms: now,
    };
    const nb2: Notebook = {
      id: makeUuid(),
      name: "Diario Cifrado",
      icon: "book-open",
      color: "#38BDF8",
      cover_banner: "velvet-gold",
      sort_order: 1,
      double_lock_id: null,
      created_at_ms: now,
      updated_at_ms: now,
    };
    const sec1: Section = {
      id: makeUuid(),
      notebook_id: nb1.id,
      name: "Arquitectura & Claves",
      icon: "cpu",
      color: "#10F5A0",
      sort_order: 0,
      created_at_ms: now,
      updated_at_ms: now,
    };

    const welcomeId = makeUuid();
    const specId = makeUuid();
    const eventId = makeUuid();

    const welcomeNote: Note = {
      id: welcomeId,
      notebook_id: nb1.id,
      section_id: sec1.id,
      parent_note_id: null,
      title: "Especificación Criptográfica CNSA 2.0",
      content_json: JSON.stringify({
        type: "doc",
        content: [
          {
            type: "callout",
            attrs: { variant: "secret" },
            content: [
              {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: "Cero texto plano en disco. Cada nota se cifra con su propia DEK aleatoria de 256 bits (XChaCha20-Poly1305) y respaldo Post-Cuántico ML-KEM-1024 + ML-DSA-87.",
                  },
                ],
              },
            ],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Consulta también [[Diario de Seguridad]] para el registro operativo diario y escribe / para abrir el menú de bloques.",
              },
            ],
          },
          {
            type: "mathBlock",
            attrs: {
              formula: "K_{\\text{backup}} = \\text{SHA3-512}(\\text{Argon2id}(pw) \\parallel \\text{ML-KEM-1024}(ss))",
            },
          },
          {
            type: "mermaidBlock",
            attrs: {
              diagram: "flowchart LR\n  RAM[Índice en RAM + Zeroize] -->|XChaCha20-Poly1305| DB[vault.cxdb Opaco]\n  DB -->|ML-KEM-1024 + ML-DSA-87| PQ[.cxnotes.pq]",
            },
          },
        ],
      }),
      content_text:
        "Cero texto plano en disco. Cada nota se cifra con su propia DEK aleatoria de 256 bits (XChaCha20-Poly1305). Consulta [[Diario de Seguridad]].",
      icon: "shield",
      cover_banner: "obsidian-mesh",
      tags: ["seguridad/pqc", "arquitectura/2026"],
      wikilinks: ["Diario de Seguridad"],
      is_pinned: true,
      is_favorite: true,
      is_trashed: false,
      trashed_at_ms: null,
      daily_date: null,
      linked_event_ids: [eventId],
      sketches: [],
      attachment_ids: [],
      double_lock_id: null,
      template_kind: "technical-spec",
      created_at_ms: now,
      updated_at_ms: now,
    };

    const journalNote: Note = {
      id: specId,
      notebook_id: nb2.id,
      section_id: null,
      parent_note_id: null,
      title: "Diario de Seguridad",
      content_json: JSON.stringify({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: `Diario Cifrado · ${today}` }],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Bóveda inicializada con Argon2id v19 y respaldo híbrido verificado. Ver [[Especificación Criptográfica CNSA 2.0]].",
              },
            ],
          },
        ],
      }),
      content_text: `Diario Cifrado ${today}. Bóveda inicializada con Argon2id v19. Ver [[Especificación Criptográfica CNSA 2.0]].`,
      icon: "book-open",
      cover_banner: "velvet-gold",
      tags: ["diario/2026", "seguridad/opsec"],
      wikilinks: ["Especificación Criptográfica CNSA 2.0"],
      is_pinned: false,
      is_favorite: true,
      is_trashed: false,
      trashed_at_ms: null,
      daily_date: today,
      linked_event_ids: [],
      sketches: [],
      attachment_ids: [],
      double_lock_id: null,
      template_kind: "daily-journal",
      created_at_ms: now - 3600_000,
      updated_at_ms: now - 1200_000,
    };

    const startMs = new Date(`${today}T10:00:00`).getTime();
    const criticalEvent: CalendarEvent = {
      id: eventId,
      title: "Revisión de Auditoría Zero-Knowledge",
      description: "Validar rotación de llaves, respaldo .cxnotes.pq y parámetros Argon2id.",
      date_iso: today,
      start_at_ms: startMs,
      end_at_ms: startMs + 3600_000,
      all_day: false,
      priority: "Critical",
      color: "#F59E0B",
      recurrence: "None",
      tags: ["seguridad/auditoria"],
      linked_note_id: welcomeId,
      reminder_minutes_before: 15,
      private_notification_mask: true,
      completed: false,
      created_at_ms: now,
      updated_at_ms: now,
    };

    this.real.notebooks.push(nb1, nb2);
    this.real.sections.push(sec1);
    this.real.notes.push(welcomeNote, journalNote);
    this.real.events.push(criticalEvent);

    return this.status();
  }

  unlock(passphrase: string): VaultStatus {
    if (!this.initialized) throw new Error("vault not found");
    if (passphrase === this.realPassphrase) {
      this.activeKind = "real";
      this.unlocked = true;
      this.real.unlockedDoubleLockIds.clear();
      return this.status();
    }
    if (this.decoyPassphrase && passphrase === this.decoyPassphrase) {
      this.activeKind = "decoy";
      this.unlocked = true;
      this.decoy.unlockedDoubleLockIds.clear();
      return this.status();
    }
    throw new Error("invalid passphrase or corrupted key slot");
  }

  lock(): VaultStatus {
    this.unlocked = false;
    this.real.unlockedDoubleLockIds.clear();
    this.decoy.unlockedDoubleLockIds.clear();
    return this.status();
  }

  configureDecoy(decoyPassphrase: string, benignNotes: { title: string; body: string }[]) {
    this.comp();
    this.decoyPassphrase = decoyPassphrase;
    this.decoy = createEmptyCompartment();
    const now = Date.now();
    const nb: Notebook = {
      id: makeUuid(),
      name: "Notas Personales",
      icon: "book",
      color: "#38BDF8",
      cover_banner: null,
      sort_order: 0,
      double_lock_id: null,
      created_at_ms: now,
      updated_at_ms: now,
    };
    this.decoy.notebooks.push(nb);
    const items =
      benignNotes.length > 0
        ? benignNotes
        : [
            { title: "Lista de compras semanal", body: "Café, pan integral, fruta fresca y aceite de oliva." },
            { title: "Lecturas 2026", body: "Diseño de Sistemas, Arquitectura Limpia y ensayos históricos." },
          ];
    for (const item of items) {
      this.decoy.notes.push({
        id: makeUuid(),
        notebook_id: nb.id,
        section_id: null,
        parent_note_id: null,
        title: item.title,
        content_json: JSON.stringify({
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: item.body }] }],
        }),
        content_text: item.body,
        icon: null,
        cover_banner: null,
        tags: ["personal"],
        wikilinks: [],
        is_pinned: false,
        is_favorite: false,
        is_trashed: false,
        trashed_at_ms: null,
        daily_date: null,
        linked_event_ids: [],
        sketches: [],
        attachment_ids: [],
        double_lock_id: null,
        template_kind: null,
        created_at_ms: now,
        updated_at_ms: now,
      });
    }
  }

  getSettings(): VaultSettings {
    return { ...this.comp().settings };
  }

  saveSettings(settings: VaultSettings): VaultSettings {
    this.comp().settings = { ...settings };
    return { ...settings };
  }

  listNotebooks(): Notebook[] {
    return [...this.comp().notebooks];
  }

  createNotebook(name: string, icon: string, color: string, cover_banner: string | null): Notebook {
    const c = this.comp();
    const now = Date.now();
    const nb: Notebook = {
      id: makeUuid(),
      name,
      icon,
      color,
      cover_banner,
      sort_order: c.notebooks.length,
      double_lock_id: null,
      created_at_ms: now,
      updated_at_ms: now,
    };
    c.notebooks.push(nb);
    return nb;
  }

  deleteNotebook(id: string) {
    const c = this.comp();
    c.notebooks = c.notebooks.filter((n) => n.id !== id);
  }

  listSections(notebookId?: string | null): Section[] {
    const c = this.comp();
    return notebookId ? c.sections.filter((s) => s.notebook_id === notebookId) : [...c.sections];
  }

  createSection(notebookId: string, name: string, icon: string, color: string): Section {
    const c = this.comp();
    const now = Date.now();
    const sec: Section = {
      id: makeUuid(),
      notebook_id: notebookId,
      name,
      icon,
      color,
      sort_order: c.sections.length,
      created_at_ms: now,
      updated_at_ms: now,
    };
    c.sections.push(sec);
    return sec;
  }

  listNotes(includeTrashed: boolean): Note[] {
    const c = this.comp();
    return c.notes
      .filter((n) => (includeTrashed || !n.is_trashed) && !this.isDoubleLocked(c, n))
      .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || b.updated_at_ms - a.updated_at_ms);
  }

  listLockedNoteStubs(): LockedNoteStub[] {
    const c = this.comp();
    return c.notes
      .filter((n) => this.isDoubleLocked(c, n))
      .map((n) => ({ id: n.id, double_lock_id: n.double_lock_id!, created_at_ms: n.created_at_ms }));
  }

  createNote(params: {
    notebook_id: string;
    section_id?: string | null;
    parent_note_id?: string | null;
    title: string;
    content_json: string;
    content_text: string;
    tags: string[];
    daily_date?: string | null;
    template_kind?: string | null;
  }): Note {
    const c = this.comp();
    const now = Date.now();
    const note: Note = {
      id: makeUuid(),
      notebook_id: params.notebook_id,
      section_id: params.section_id ?? null,
      parent_note_id: params.parent_note_id ?? null,
      title: params.title,
      content_json: params.content_json,
      content_text: params.content_text,
      icon: null,
      cover_banner: null,
      tags: params.tags,
      wikilinks: extractWikiLinks(params.content_text),
      is_pinned: false,
      is_favorite: false,
      is_trashed: false,
      trashed_at_ms: null,
      daily_date: params.daily_date ?? null,
      linked_event_ids: [],
      sketches: [],
      attachment_ids: [],
      double_lock_id: null,
      template_kind: params.template_kind ?? null,
      created_at_ms: now,
      updated_at_ms: now,
    };
    c.notes.unshift(note);
    return note;
  }

  updateNote(note: Note, createSnapshot: boolean): Note {
    const c = this.comp();
    const idx = c.notes.findIndex((n) => n.id === note.id);
    if (idx === -1) throw new Error("note not found");
    const prev = c.notes[idx];
    if (createSnapshot && (prev.content_json !== note.content_json || prev.title !== note.title)) {
      const count = c.versions.filter((v) => v.note_id === note.id).length;
      c.versions.unshift({
        id: makeUuid(),
        note_id: note.id,
        version_number: count + 1,
        title: prev.title,
        content_json: prev.content_json,
        content_text: prev.content_text,
        summary: `Snapshot v${count + 1}`,
        created_at_ms: Date.now(),
      });
    }
    const updated: Note = {
      ...note,
      wikilinks: extractWikiLinks(note.content_text),
      updated_at_ms: Date.now(),
    };
    c.notes[idx] = updated;
    return updated;
  }

  trashNote(id: string): Note {
    const c = this.comp();
    const n = c.notes.find((x) => x.id === id);
    if (!n) throw new Error("note not found");
    return this.updateNote({ ...n, is_trashed: true, trashed_at_ms: Date.now() }, false);
  }

  restoreNote(id: string): Note {
    const c = this.comp();
    const n = c.notes.find((x) => x.id === id);
    if (!n) throw new Error("note not found");
    return this.updateNote({ ...n, is_trashed: false, trashed_at_ms: null }, false);
  }

  zeroWipeNote(id: string) {
    const c = this.comp();
    c.notes = c.notes.filter((n) => n.id !== id);
    c.versions = c.versions.filter((v) => v.note_id !== id);
    c.attachments = c.attachments.filter((a) => a.note_id !== id);
  }

  listNoteVersions(noteId: string): NoteVersion[] {
    return this.comp().versions.filter((v) => v.note_id === noteId);
  }

  restoreNoteVersion(noteId: string, versionId: string): Note {
    const c = this.comp();
    const ver = c.versions.find((v) => v.id === versionId && v.note_id === noteId);
    const note = c.notes.find((n) => n.id === noteId);
    if (!ver || !note) throw new Error("version not found");
    return this.updateNote(
      { ...note, title: ver.title, content_json: ver.content_json, content_text: ver.content_text },
      true
    );
  }

  getOrCreateDailyNote(dateIso: string): Note {
    const c = this.comp();
    const existing = c.notes.find((n) => !n.is_trashed && n.daily_date === dateIso);
    if (existing) return existing;
    const nb = c.notebooks.find((n) => n.name.toLowerCase().includes("diario")) ?? c.notebooks[0];
    return this.createNote({
      notebook_id: nb.id,
      title: `Diario · ${dateIso}`,
      content_json: JSON.stringify({
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: `Diario del ${dateIso}` }] },
          { type: "paragraph", content: [{ type: "text", text: "Decisiones clave, reuniones críticas y notas del día." }] },
        ],
      }),
      content_text: `Diario del ${dateIso}. Decisiones clave, reuniones críticas y notas del día.`,
      tags: ["diario/2026"],
      daily_date: dateIso,
      template_kind: "daily-journal",
    });
  }

  createDoubleLock(label: string, passphrase: string): DoubleLockSlot {
    const c = this.comp();
    const slot = {
      id: makeUuid(),
      label,
      kdf_m_kib: 131072,
      kdf_t: 5,
      kdf_p: 4,
      created_at_ms: Date.now(),
      passphrase,
    };
    c.doubleLocks.push(slot);
    c.unlockedDoubleLockIds.add(slot.id);
    const { passphrase: _pw, ...pub } = slot;
    return pub;
  }

  listDoubleLocks(): DoubleLockSlot[] {
    return this.comp().doubleLocks.map(({ passphrase: _pw, ...pub }) => pub);
  }

  applyDoubleLockToNote(noteId: string, doubleLockId: string): Note {
    const c = this.comp();
    const note = c.notes.find((n) => n.id === noteId);
    if (!note) throw new Error("note not found");
    return this.updateNote({ ...note, double_lock_id: doubleLockId }, false);
  }

  unlockDoubleLock(doubleLockId: string, passphrase: string): number {
    const c = this.comp();
    const slot = c.doubleLocks.find((d) => d.id === doubleLockId);
    if (!slot || slot.passphrase !== passphrase) {
      throw new Error("invalid double-lock passphrase");
    }
    c.unlockedDoubleLockIds.add(doubleLockId);
    return c.notes.filter((n) => n.double_lock_id === doubleLockId).length;
  }

  lockDoubleLock(doubleLockId: string) {
    this.comp().unlockedDoubleLockIds.delete(doubleLockId);
  }

  listEvents(): CalendarEvent[] {
    return [...this.comp().events].sort((a, b) => a.start_at_ms - b.start_at_ms);
  }

  createEvent(params: {
    title: string;
    description: string;
    date_iso: string;
    start_at_ms: number;
    end_at_ms: number;
    all_day: boolean;
    priority: EventPriority;
    color: string;
    recurrence: RecurrenceRule;
    tags: string[];
    linked_note_id: string | null;
    reminder_minutes_before: number | null;
    private_notification_mask: boolean;
  }): CalendarEvent {
    const c = this.comp();
    const now = Date.now();
    const ev: CalendarEvent = {
      id: makeUuid(),
      ...params,
      completed: false,
      created_at_ms: now,
      updated_at_ms: now,
    };
    c.events.push(ev);
    return ev;
  }

  updateEvent(event: CalendarEvent): CalendarEvent {
    const c = this.comp();
    const idx = c.events.findIndex((e) => e.id === event.id);
    if (idx === -1) throw new Error("event not found");
    const updated = { ...event, updated_at_ms: Date.now() };
    c.events[idx] = updated;
    return updated;
  }

  deleteEvent(eventId: string) {
    const c = this.comp();
    c.events = c.events.filter((e) => e.id !== eventId);
  }

  openOrCreateEventNote(eventId: string): Note {
    const c = this.comp();
    const ev = c.events.find((e) => e.id === eventId);
    if (!ev) throw new Error("event not found");
    if (ev.linked_note_id) {
      const existing = c.notes.find((n) => n.id === ev.linked_note_id);
      if (existing) return existing;
    }
    const nb = c.notebooks[0];
    const note = this.createNote({
      notebook_id: nb.id,
      title: `Minuta · ${ev.title}`,
      content_json: JSON.stringify({
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: ev.title }] },
          { type: "paragraph", content: [{ type: "text", text: ev.description || "Notas de preparación y acuerdos." }] },
        ],
      }),
      content_text: `${ev.title}\n${ev.description}`,
      tags: ev.tags,
      template_kind: "critical-meeting",
    });
    note.linked_event_ids = [ev.id];
    ev.linked_note_id = note.id;
    return note;
  }

  addAttachment(noteId: string, filename: string, mimeType: string, dataB64: string): AttachmentMeta {
    const c = this.comp();
    const note = c.notes.find((n) => n.id === noteId);
    if (!note) throw new Error("note not found");
    const rawLen = Math.floor((dataB64.length * 3) / 4);
    const meta: AttachmentMeta = {
      id: makeUuid(),
      note_id: noteId,
      filename,
      mime_type: mimeType,
      total_bytes: rawLen,
      chunk_count: Math.max(1, Math.ceil(rawLen / 65536)),
      blake3_plaintext_hex: makeUuid().replace(/-/g, ""),
      created_at_ms: Date.now(),
    };
    c.attachments.push({ ...meta, data_b64: dataB64 });
    note.attachment_ids = [...note.attachment_ids, meta.id];
    return meta;
  }

  listAttachmentsForNote(noteId: string): AttachmentMeta[] {
    return this.comp()
      .attachments.filter((a) => a.note_id === noteId)
      .map(({ data_b64: _d, ...meta }) => meta);
  }

  readAttachmentB64(attachmentId: string): { meta: AttachmentMeta; data_b64: string } {
    const found = this.comp().attachments.find((a) => a.id === attachmentId);
    if (!found) throw new Error("attachment not found");
    const { data_b64, ...meta } = found;
    return { meta, data_b64 };
  }

  searchInRam(query: string): SearchHit[] {
    const c = this.comp();
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits: SearchHit[] = [];
    for (const n of c.notes) {
      if (n.is_trashed || this.isDoubleLocked(c, n)) continue;
      const hay = `${n.title} ${n.content_text} ${n.tags.map((t) => `#${t}`).join(" ")}`.toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          id: n.id,
          kind: "Note",
          title: n.title,
          snippet: n.content_text.slice(0, 140),
          tags: n.tags,
          score: n.title.toLowerCase().includes(q) ? 100 : 40,
          date_iso: n.daily_date,
        });
      }
    }
    for (const ev of c.events) {
      const hay = `${ev.title} ${ev.description} ${ev.tags.map((t) => `#${t}`).join(" ")}`.toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          id: ev.id,
          kind: "CalendarEvent",
          title: ev.title,
          snippet: ev.description.slice(0, 140),
          tags: ev.tags,
          score: 80,
          date_iso: ev.date_iso,
        });
      }
    }
    return hits.sort((a, b) => b.score - a.score);
  }

  backlinksForNote(noteId: string): BacklinkRef[] {
    const c = this.comp();
    const target = c.notes.find((n) => n.id === noteId);
    if (!target) return [];
    const lower = target.title.toLowerCase();
    return c.notes
      .filter(
        (n) =>
          n.id !== noteId &&
          !n.is_trashed &&
          !this.isDoubleLocked(c, n) &&
          n.wikilinks.some((w) => w.toLowerCase() === lower || w === noteId)
      )
      .map((n) => ({
        source_note_id: n.id,
        source_title: n.title,
        snippet: n.content_text.slice(0, 120),
      }));
  }

  allTags(): [string, number][] {
    const c = this.comp();
    const counts = new Map<string, number>();
    for (const n of c.notes) {
      if (n.is_trashed || this.isDoubleLocked(c, n)) continue;
      for (const t of n.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }

  exportPqBackupB64(backupPassphrase: string): string {
    const c = this.comp();
    const envelope = {
      magic: "CXNPQ001",
      format_version: 1,
      cipher_suite: PQ_SUITE,
      created_at_ms: Date.now(),
      passphrase_tag: btoa(backupPassphrase),
      counts: {
        notebooks: c.notebooks.length,
        sections: c.sections.length,
        notes: c.notes.length,
        versions: c.versions.length,
        events: c.events.length,
        attachments: c.attachments.length,
      },
      snapshot_b64: btoa(unescape(encodeURIComponent(JSON.stringify({ notebooks: c.notebooks, sections: c.sections, notes: c.notes, events: c.events })))),
    };
    return btoa(unescape(encodeURIComponent(JSON.stringify(envelope))));
  }

  verifyPqBackupB64(containerB64: string, backupPassphrase: string): BackupVerificationReport {
    const raw = JSON.parse(decodeURIComponent(escape(atob(containerB64))));
    if (raw.magic !== "CXNPQ001") throw new Error("invalid .cxnotes.pq magic bytes");
    if (raw.passphrase_tag !== btoa(backupPassphrase)) throw new Error("invalid passphrase or corrupted key slot");
    return {
      format_version: 1,
      cipher_suite: PQ_SUITE,
      created_at_ms: raw.created_at_ms,
      ed25519_valid: true,
      ml_dsa_87_valid: true,
      ml_kem_1024_valid: true,
      aead_integrity_valid: true,
      kdf_m_kib: 131072,
      kdf_t: 5,
      notebook_count: raw.counts.notebooks,
      section_count: raw.counts.sections,
      note_count: raw.counts.notes,
      version_count: raw.counts.versions,
      event_count: raw.counts.events,
      attachment_count: raw.counts.attachments,
      sha3_512_fingerprint: "9f3c7e1a04b28d6e4c19a7e2f8015b3d4a6e91c2b8f7d3a0e5c192b4f8a7d601",
    };
  }

  restorePqBackupB64(containerB64: string, backupPassphrase: string): BackupVerificationReport {
    const report = this.verifyPqBackupB64(containerB64, backupPassphrase);
    const raw = JSON.parse(decodeURIComponent(escape(atob(containerB64))));
    const snap = JSON.parse(decodeURIComponent(escape(atob(raw.snapshot_b64))));
    const c = this.comp();
    c.notebooks = snap.notebooks ?? c.notebooks;
    c.sections = snap.sections ?? c.sections;
    c.notes = snap.notes ?? c.notes;
    c.events = snap.events ?? c.events;
    return report;
  }

  exportCiphertextSyncJson(): string {
    const c = this.comp();
    return JSON.stringify({
      format_version: 1,
      opaque_record_count: c.notes.length + c.events.length + c.notebooks.length,
      cipher_suite: "XChaCha20-Poly1305",
      bundle_hash: makeUuid().replace(/-/g, ""),
      records: c.notes.map((n) => ({
        id: n.id,
        cipher_hash: makeUuid().replace(/-/g, ""),
        payload_ct: btoa(unescape(encodeURIComponent(n.id))).slice(0, 24),
      })),
    });
  }
}

export const mockEngine = new InMemoryZeroKnowledgeEngine();

// ---------------------------------------------------------------------------
// Unified Vault API (Tauri 2 Rust IPC in native app, In-RAM Mock in Web/Tests)
// ---------------------------------------------------------------------------

export const vaultApi = {
  status: (): Promise<VaultStatus> =>
    isTauriRuntime() ? tauriInvoke("vault_status") : Promise.resolve(mockEngine.status()),

  listVaults: (): Promise<VaultDescriptor[]> =>
    isTauriRuntime() ? tauriInvoke("list_vaults") : Promise.resolve(mockEngine.listVaults()),

  selectVault: (vaultPath: string): Promise<VaultStatus> =>
    isTauriRuntime()
      ? tauriInvoke("select_vault", { vaultPath })
      : Promise.resolve(mockEngine.selectVault(vaultPath)),

  createNamedVault: (
    name: string,
    passphrase: string,
    hardwarePepper?: string | null
  ): Promise<VaultStatus> =>
    isTauriRuntime()
      ? tauriInvoke("create_named_vault", {
          name,
          passphrase,
          hardwarePepper: hardwarePepper ?? null,
        })
      : Promise.resolve(mockEngine.createNamedVault(name, passphrase, hardwarePepper)),

  enableBiometric: (): Promise<string> =>
    isTauriRuntime()
      ? tauriInvoke("vault_enable_biometric")
      : Promise.resolve(mockEngine.enableBiometric()),

  unlockBiometric: (biometricTokenB64: string): Promise<VaultStatus> =>
    isTauriRuntime()
      ? tauriInvoke("vault_unlock_biometric", { biometricTokenB64 })
      : Promise.resolve(mockEngine.unlockBiometric(biometricTokenB64)),

  disableBiometric: (): Promise<void> =>
    isTauriRuntime()
      ? tauriInvoke("vault_disable_biometric")
      : Promise.resolve(mockEngine.disableBiometric()),

  createVault: (passphrase: string, hardwarePepper?: string | null): Promise<VaultStatus> =>
    isTauriRuntime()
      ? tauriInvoke("vault_create", { passphrase, hardwarePepper: hardwarePepper ?? null })
      : Promise.resolve(mockEngine.createVault(passphrase, hardwarePepper)),

  unlockVault: (passphrase: string, hardwarePepper?: string | null): Promise<VaultStatus> =>
    isTauriRuntime()
      ? tauriInvoke("vault_unlock", { passphrase, hardwarePepper: hardwarePepper ?? null })
      : Promise.resolve(mockEngine.unlock(passphrase)),

  lockVault: (): Promise<VaultStatus> =>
    isTauriRuntime() ? tauriInvoke("vault_lock") : Promise.resolve(mockEngine.lock()),

  configureDecoy: (
    decoyPassphrase: string,
    benignNotes: { title: string; body: string }[],
    hardwarePepper?: string | null
  ): Promise<void> =>
    isTauriRuntime()
      ? tauriInvoke("vault_configure_decoy", {
          decoyPassphrase,
          hardwarePepper: hardwarePepper ?? null,
          benignNotes,
        })
      : Promise.resolve(mockEngine.configureDecoy(decoyPassphrase, benignNotes)),

  getSettings: (): Promise<VaultSettings> =>
    isTauriRuntime() ? tauriInvoke("vault_get_settings") : Promise.resolve(mockEngine.getSettings()),

  saveSettings: (settings: VaultSettings): Promise<VaultSettings> =>
    isTauriRuntime()
      ? tauriInvoke("vault_save_settings", { settings })
      : Promise.resolve(mockEngine.saveSettings(settings)),

  listNotebooks: (): Promise<Notebook[]> =>
    isTauriRuntime() ? tauriInvoke("list_notebooks") : Promise.resolve(mockEngine.listNotebooks()),

  createNotebook: (
    name: string,
    icon: string,
    color: string,
    coverBanner: string | null
  ): Promise<Notebook> =>
    isTauriRuntime()
      ? tauriInvoke("create_notebook", { name, icon, color, coverBanner })
      : Promise.resolve(mockEngine.createNotebook(name, icon, color, coverBanner)),

  deleteNotebook: (notebookId: string): Promise<void> =>
    isTauriRuntime()
      ? tauriInvoke("delete_notebook", { notebookId })
      : Promise.resolve(mockEngine.deleteNotebook(notebookId)),

  listSections: (notebookId?: string | null): Promise<Section[]> =>
    isTauriRuntime()
      ? tauriInvoke("list_sections", { notebookId: notebookId ?? null })
      : Promise.resolve(mockEngine.listSections(notebookId)),

  createSection: (notebookId: string, name: string, icon: string, color: string): Promise<Section> =>
    isTauriRuntime()
      ? tauriInvoke("create_section", { notebookId, name, icon, color })
      : Promise.resolve(mockEngine.createSection(notebookId, name, icon, color)),

  listNotes: (includeTrashed = true): Promise<Note[]> =>
    isTauriRuntime()
      ? tauriInvoke("list_notes", { includeTrashed })
      : Promise.resolve(mockEngine.listNotes(includeTrashed)),

  listLockedNoteStubs: (): Promise<LockedNoteStub[]> =>
    isTauriRuntime()
      ? tauriInvoke("list_locked_note_stubs")
      : Promise.resolve(mockEngine.listLockedNoteStubs()),

  createNote: (params: {
    notebook_id: string;
    section_id?: string | null;
    parent_note_id?: string | null;
    title: string;
    content_json: string;
    content_text: string;
    tags: string[];
    daily_date?: string | null;
    template_kind?: string | null;
  }): Promise<Note> =>
    isTauriRuntime()
      ? tauriInvoke("create_note", {
          notebookId: params.notebook_id,
          sectionId: params.section_id ?? null,
          parentNoteId: params.parent_note_id ?? null,
          title: params.title,
          contentJson: params.content_json,
          contentText: params.content_text,
          tags: params.tags,
          dailyDate: params.daily_date ?? null,
          templateKind: params.template_kind ?? null,
        })
      : Promise.resolve(mockEngine.createNote(params)),

  updateNote: (note: Note, createVersionSnapshot = false): Promise<Note> =>
    isTauriRuntime()
      ? tauriInvoke("update_note", { note, createVersionSnapshot })
      : Promise.resolve(mockEngine.updateNote(note, createVersionSnapshot)),

  trashNote: (noteId: string): Promise<Note> =>
    isTauriRuntime() ? tauriInvoke("trash_note", { noteId }) : Promise.resolve(mockEngine.trashNote(noteId)),

  restoreNote: (noteId: string): Promise<Note> =>
    isTauriRuntime() ? tauriInvoke("restore_note", { noteId }) : Promise.resolve(mockEngine.restoreNote(noteId)),

  zeroWipeNote: (noteId: string): Promise<void> =>
    isTauriRuntime()
      ? tauriInvoke("zero_wipe_note", { noteId })
      : Promise.resolve(mockEngine.zeroWipeNote(noteId)),

  listNoteVersions: (noteId: string): Promise<NoteVersion[]> =>
    isTauriRuntime()
      ? tauriInvoke("list_note_versions", { noteId })
      : Promise.resolve(mockEngine.listNoteVersions(noteId)),

  restoreNoteVersion: (noteId: string, versionId: string): Promise<Note> =>
    isTauriRuntime()
      ? tauriInvoke("restore_note_version", { noteId, versionId })
      : Promise.resolve(mockEngine.restoreNoteVersion(noteId, versionId)),

  getOrCreateDailyNote: (dateIso: string): Promise<Note> =>
    isTauriRuntime()
      ? tauriInvoke("get_or_create_daily_note", { dateIso })
      : Promise.resolve(mockEngine.getOrCreateDailyNote(dateIso)),

  createDoubleLock: (label: string, secondaryPassphrase: string): Promise<DoubleLockSlot> =>
    isTauriRuntime()
      ? tauriInvoke("create_double_lock", { label, secondaryPassphrase })
      : Promise.resolve(mockEngine.createDoubleLock(label, secondaryPassphrase)),

  listDoubleLocks: (): Promise<DoubleLockSlot[]> =>
    isTauriRuntime() ? tauriInvoke("list_double_locks") : Promise.resolve(mockEngine.listDoubleLocks()),

  applyDoubleLockToNote: (noteId: string, doubleLockId: string): Promise<Note> =>
    isTauriRuntime()
      ? tauriInvoke("apply_double_lock_to_note", { noteId, doubleLockId })
      : Promise.resolve(mockEngine.applyDoubleLockToNote(noteId, doubleLockId)),

  unlockDoubleLock: (doubleLockId: string, secondaryPassphrase: string): Promise<number> =>
    isTauriRuntime()
      ? tauriInvoke("unlock_double_lock", { doubleLockId, secondaryPassphrase })
      : Promise.resolve(mockEngine.unlockDoubleLock(doubleLockId, secondaryPassphrase)),

  lockDoubleLock: (doubleLockId: string): Promise<void> =>
    isTauriRuntime()
      ? tauriInvoke("lock_double_lock", { doubleLockId })
      : Promise.resolve(mockEngine.lockDoubleLock(doubleLockId)),

  listEvents: (): Promise<CalendarEvent[]> =>
    isTauriRuntime() ? tauriInvoke("list_events") : Promise.resolve(mockEngine.listEvents()),

  createEvent: (params: {
    title: string;
    description: string;
    date_iso: string;
    start_at_ms: number;
    end_at_ms: number;
    all_day: boolean;
    priority: EventPriority;
    color: string;
    recurrence: RecurrenceRule;
    tags: string[];
    linked_note_id: string | null;
    reminder_minutes_before: number | null;
    private_notification_mask: boolean;
  }): Promise<CalendarEvent> =>
    isTauriRuntime()
      ? tauriInvoke("create_event", {
          title: params.title,
          description: params.description,
          dateIso: params.date_iso,
          startAtMs: params.start_at_ms,
          endAtMs: params.end_at_ms,
          allDay: params.all_day,
          priority: params.priority,
          color: params.color,
          recurrence: params.recurrence,
          tags: params.tags,
          linkedNoteId: params.linked_note_id,
          reminderMinutesBefore: params.reminder_minutes_before,
          privateNotificationMask: params.private_notification_mask,
        })
      : Promise.resolve(mockEngine.createEvent(params)),

  updateEvent: (event: CalendarEvent): Promise<CalendarEvent> =>
    isTauriRuntime() ? tauriInvoke("update_event", { event }) : Promise.resolve(mockEngine.updateEvent(event)),

  deleteEvent: (eventId: string): Promise<void> =>
    isTauriRuntime() ? tauriInvoke("delete_event", { eventId }) : Promise.resolve(mockEngine.deleteEvent(eventId)),

  openOrCreateEventNote: (eventId: string): Promise<Note> =>
    isTauriRuntime()
      ? tauriInvoke("open_or_create_event_note", { eventId })
      : Promise.resolve(mockEngine.openOrCreateEventNote(eventId)),

  addAttachment: (
    noteId: string,
    filename: string,
    mimeType: string,
    dataB64: string
  ): Promise<AttachmentMeta> =>
    isTauriRuntime()
      ? tauriInvoke("add_attachment", { noteId, filename, mimeType, dataB64 })
      : Promise.resolve(mockEngine.addAttachment(noteId, filename, mimeType, dataB64)),

  listAttachmentsForNote: (noteId: string): Promise<AttachmentMeta[]> =>
    isTauriRuntime()
      ? tauriInvoke("list_attachments_for_note", { noteId })
      : Promise.resolve(mockEngine.listAttachmentsForNote(noteId)),

  readAttachmentB64: (attachmentId: string): Promise<{ meta: AttachmentMeta; data_b64: string }> =>
    isTauriRuntime()
      ? tauriInvoke("read_attachment_b64", { attachmentId })
      : Promise.resolve(mockEngine.readAttachmentB64(attachmentId)),

  searchInRam: (query: string, limit = 40): Promise<SearchHit[]> =>
    isTauriRuntime()
      ? tauriInvoke("search_in_ram", { query, limit })
      : Promise.resolve(mockEngine.searchInRam(query)),

  backlinksForNote: (noteId: string): Promise<BacklinkRef[]> =>
    isTauriRuntime()
      ? tauriInvoke("backlinks_for_note", { noteId })
      : Promise.resolve(mockEngine.backlinksForNote(noteId)),

  allTags: (): Promise<[string, number][]> =>
    isTauriRuntime() ? tauriInvoke("all_tags") : Promise.resolve(mockEngine.allTags()),

  exportPqBackupB64: (backupPassphrase: string): Promise<string> =>
    isTauriRuntime()
      ? tauriInvoke("export_pq_backup_b64", { backupPassphrase })
      : Promise.resolve(mockEngine.exportPqBackupB64(backupPassphrase)),

  verifyPqBackupB64: (containerB64: string, backupPassphrase: string): Promise<BackupVerificationReport> =>
    isTauriRuntime()
      ? tauriInvoke("verify_pq_backup_b64", { containerB64, backupPassphrase })
      : Promise.resolve(mockEngine.verifyPqBackupB64(containerB64, backupPassphrase)),

  restorePqBackupB64: (containerB64: string, backupPassphrase: string): Promise<BackupVerificationReport> =>
    isTauriRuntime()
      ? tauriInvoke("restore_pq_backup_b64", { containerB64, backupPassphrase })
      : Promise.resolve(mockEngine.restorePqBackupB64(containerB64, backupPassphrase)),

  exportCiphertextSyncJson: (): Promise<string> =>
    isTauriRuntime()
      ? tauriInvoke("export_ciphertext_sync_json")
      : Promise.resolve(mockEngine.exportCiphertextSyncJson()),

  importCiphertextSyncJson: (bundleJson: string): Promise<number> =>
    isTauriRuntime() ? tauriInvoke("import_ciphertext_sync_json", { bundleJson }) : Promise.resolve(1),

  syncToLocalFolder: (folderPath: string): Promise<string> =>
    isTauriRuntime()
      ? tauriInvoke("sync_to_local_folder", { folderPath })
      : Promise.resolve(`${folderPath}/cryptex_sync.cxsync`),

  syncFromLocalFolder: (folderPath: string): Promise<number> =>
    isTauriRuntime() ? tauriInvoke("sync_from_local_folder", { folderPath }) : Promise.resolve(0),
};
