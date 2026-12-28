import { create } from "zustand";
import {
  authenticateAndGetBiometricToken,
  clearBiometricToken,
  enrollBiometricToken,
} from "../lib/biometrics";
import { clearAllLocalReminders, syncLocalReminders, type ScheduledReminder } from "../lib/notifications";
import { vaultApi } from "../lib/vaultApi";
import type {
  CalendarEvent,
  DoubleLockSlot,
  EventPriority,
  LockedNoteStub,
  Note,
  Notebook,
  RecurrenceRule,
  Section,
  VaultDescriptor,
  VaultSettings,
  VaultStatus,
} from "../types/vault";

export type ActiveView = "today" | "notes" | "calendar";
export type NoteFilterMode = "all" | "pinned" | "favorites" | "trash" | "notebook" | "section" | "tag";

interface VaultStoreState {
  // Strictly RAM-only state (NEVER persisted to LocalStorage or IndexedDB)
  status: VaultStatus | null;
  vaults: VaultDescriptor[];
  settings: VaultSettings;
  notebooks: Notebook[];
  sections: Section[];
  notes: Note[];
  lockedNoteStubs: LockedNoteStub[];
  events: CalendarEvent[];
  doubleLocks: DoubleLockSlot[];
  tags: [string, number][];

  // UI Navigation & Layout state
  activeView: ActiveView;
  filterMode: NoteFilterMode;
  selectedNotebookId: string | null;
  selectedSectionId: string | null;
  selectedTag: string | null;
  selectedNoteId: string | null;
  selectedDateIso: string;
  focusZen: boolean;
  inspectorOpen: boolean;
  searchOpen: boolean;
  securityModalOpen: boolean;
  securityModalTab: "appearance" | "backup" | "opsec" | "sync";
  toast: { message: string; kind: "info" | "success" | "warning" | "error" } | null;
  activeReminder: ScheduledReminder | null;

  // Actions
  initStatus: () => Promise<void>;
  refreshVaultList: () => Promise<void>;
  selectVault: (vaultPath: string) => Promise<void>;
  createNamedVault: (name: string, passphrase: string, hwPepper?: string | null) => Promise<void>;
  enableBiometricUnlock: () => Promise<void>;
  unlockWithBiometric: () => Promise<void>;
  disableBiometricUnlock: () => Promise<void>;
  createVault: (passphrase: string, hwPepper?: string | null) => Promise<void>;
  unlockVault: (passphrase: string, hwPepper?: string | null) => Promise<void>;
  lockVault: () => Promise<void>;
  refreshAll: () => Promise<void>;
  updateSettings: (patch: Partial<VaultSettings>) => Promise<void>;

  setActiveView: (view: ActiveView) => void;
  setFilter: (mode: NoteFilterMode, idOrTag?: string | null) => void;
  selectNote: (noteId: string | null) => void;
  setSelectedDateIso: (dateIso: string) => void;
  setFocusZen: (v: boolean) => void;
  setInspectorOpen: (v: boolean) => void;
  setSearchOpen: (v: boolean) => void;
  openSecurityModal: (tab?: "appearance" | "backup" | "opsec" | "sync") => void;
  closeSecurityModal: () => void;
  showToast: (message: string, kind?: "info" | "success" | "warning" | "error") => void;
  dismissReminder: () => void;

  // Domain operations
  createNotebook: (name: string, icon: string, color: string, coverBanner?: string | null) => Promise<Notebook>;
  createSection: (notebookId: string, name: string, icon: string, color: string) => Promise<Section>;
  createNote: (params: {
    notebook_id?: string;
    section_id?: string | null;
    parent_note_id?: string | null;
    title: string;
    content_json?: string;
    content_text?: string;
    tags?: string[];
    daily_date?: string | null;
    template_kind?: string | null;
  }) => Promise<Note>;
  saveNote: (note: Note, createSnapshot?: boolean) => Promise<Note>;
  trashNote: (noteId: string) => Promise<void>;
  restoreNote: (noteId: string) => Promise<void>;
  zeroWipeNote: (noteId: string) => Promise<void>;
  openDailyNote: (dateIso: string) => Promise<Note>;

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
  }) => Promise<CalendarEvent>;
  updateEvent: (event: CalendarEvent) => Promise<void>;
  deleteEvent: (eventId: string) => Promise<void>;
  openOrCreateEventNote: (eventId: string) => Promise<Note>;

  copySecretWithAutoClear: (text: string) => Promise<void>;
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

let clipboardTimer: ReturnType<typeof setTimeout> | null = null;

function applyThemeToDom(settings: VaultSettings) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", settings.theme_id);
  document.documentElement.setAttribute("data-font", settings.font_family);
  document.documentElement.style.setProperty("--editor-font-size", `${settings.font_size_px}px`);
}

export const useVaultStore = create<VaultStoreState>((set, get) => ({
  status: null,
  vaults: [],
  settings: { ...DEFAULT_SETTINGS },
  notebooks: [],
  sections: [],
  notes: [],
  lockedNoteStubs: [],
  events: [],
  doubleLocks: [],
  tags: [],

  activeView: "notes",
  filterMode: "all",
  selectedNotebookId: null,
  selectedSectionId: null,
  selectedTag: null,
  selectedNoteId: null,
  selectedDateIso: new Date().toISOString().slice(0, 10),
  focusZen: false,
  inspectorOpen: true,
  searchOpen: false,
  securityModalOpen: false,
  securityModalTab: "appearance",
  toast: null,
  activeReminder: null,

  initStatus: async () => {
    const [status, vaults] = await Promise.all([vaultApi.status(), vaultApi.listVaults()]);
    set({ status, vaults });
    if (status.unlocked) {
      await get().refreshAll();
    } else {
      applyThemeToDom(get().settings);
    }
  },

  refreshVaultList: async () => {
    const vaults = await vaultApi.listVaults();
    set({ vaults });
  },

  selectVault: async (vaultPath) => {
    clearAllLocalReminders();
    const status = await vaultApi.selectVault(vaultPath);
    const vaults = await vaultApi.listVaults();
    set({
      status,
      vaults,
      notebooks: [],
      sections: [],
      notes: [],
      lockedNoteStubs: [],
      events: [],
      doubleLocks: [],
      tags: [],
      selectedNoteId: null,
    });
  },

  createNamedVault: async (name, passphrase, hwPepper) => {
    const status = await vaultApi.createNamedVault(name, passphrase, hwPepper);
    const vaults = await vaultApi.listVaults();
    set({ status, vaults });
    await get().refreshAll();
    get().showToast(`Bóveda "${name}" creada con sello Post-Cuántico ML-KEM-1024 + ML-DSA-87.`, "success");
  },

  enableBiometricUnlock: async () => {
    const active = get().vaults.find((v) => v.is_active);
    const vaultKey = active?.path ?? "vault.cxdb";
    const tokenB64 = await vaultApi.enableBiometric();
    await enrollBiometricToken(vaultKey, tokenB64);
    const [status, vaults] = await Promise.all([vaultApi.status(), vaultApi.listVaults()]);
    set({ status, vaults });
    get().showToast("Desbloqueo Biométrico (Huella / Face ID) activado en Key Slot #2.", "success");
  },

  unlockWithBiometric: async () => {
    const active = get().vaults.find((v) => v.is_active);
    const vaultKey = active?.path ?? "vault.cxdb";
    const tokenB64 = await authenticateAndGetBiometricToken(vaultKey);
    const status = await vaultApi.unlockBiometric(tokenB64);
    set({ status });
    await get().refreshAll();
    get().showToast("Bóveda desbloqueada con biometría.", "success");
  },

  disableBiometricUnlock: async () => {
    const active = get().vaults.find((v) => v.is_active);
    const vaultKey = active?.path ?? "vault.cxdb";
    await vaultApi.disableBiometric();
    clearBiometricToken(vaultKey);
    const [status, vaults] = await Promise.all([vaultApi.status(), vaultApi.listVaults()]);
    set({ status, vaults });
    get().showToast("Biometría desactivada y Key Slot #2 purgado con CSPRNG.", "info");
  },

  createVault: async (passphrase, hwPepper) => {
    const status = await vaultApi.createVault(passphrase, hwPepper);
    const vaults = await vaultApi.listVaults();
    set({ status, vaults });
    await get().refreshAll();
    get().showToast("Bóveda Post-Cuántica creada y cifrada en reposo.", "success");
  },

  unlockVault: async (passphrase, hwPepper) => {
    const status = await vaultApi.unlockVault(passphrase, hwPepper);
    set({ status });
    await get().refreshAll();
  },

  lockVault: async () => {
    clearAllLocalReminders();
    if (clipboardTimer) {
      clearTimeout(clipboardTimer);
      clipboardTimer = null;
    }
    const status = await vaultApi.lockVault();
    // Explicitly purge ALL decrypted vault data from frontend RAM
    set({
      status,
      notebooks: [],
      sections: [],
      notes: [],
      lockedNoteStubs: [],
      events: [],
      doubleLocks: [],
      tags: [],
      selectedNoteId: null,
      searchOpen: false,
      securityModalOpen: false,
      activeReminder: null,
    });
  },

  refreshAll: async () => {
    const [status, settings, notebooks, sections, notes, lockedNoteStubs, events, doubleLocks, tags] =
      await Promise.all([
        vaultApi.status(),
        vaultApi.getSettings(),
        vaultApi.listNotebooks(),
        vaultApi.listSections(null),
        vaultApi.listNotes(true),
        vaultApi.listLockedNoteStubs(),
        vaultApi.listEvents(),
        vaultApi.listDoubleLocks(),
        vaultApi.allTags(),
      ]);

    applyThemeToDom(settings);
    syncLocalReminders(events, (rem) => set({ activeReminder: rem }));

    const currentSelected = get().selectedNoteId;
    const activeNotes = notes.filter((n) => !n.is_trashed);
    const nextSelected =
      currentSelected && notes.some((n) => n.id === currentSelected)
        ? currentSelected
        : activeNotes[0]?.id ?? null;

    set({
      status,
      settings,
      notebooks,
      sections,
      notes,
      lockedNoteStubs,
      events,
      doubleLocks,
      tags,
      selectedNoteId: nextSelected,
    });
  },

  updateSettings: async (patch) => {
    const merged: VaultSettings = { ...get().settings, ...patch };
    applyThemeToDom(merged);
    set({ settings: merged });
    if (get().status?.unlocked) {
      await vaultApi.saveSettings(merged);
    }
  },

  setActiveView: (activeView) => set({ activeView }),

  setFilter: (filterMode, idOrTag = null) =>
    set({
      activeView: "notes",
      filterMode,
      selectedNotebookId: filterMode === "notebook" ? idOrTag : null,
      selectedSectionId: filterMode === "section" ? idOrTag : null,
      selectedTag: filterMode === "tag" ? idOrTag : null,
    }),

  selectNote: (selectedNoteId) => set({ selectedNoteId, activeView: "notes" }),
  setSelectedDateIso: (selectedDateIso) => set({ selectedDateIso }),
  setFocusZen: (focusZen) => set({ focusZen }),
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  openSecurityModal: (tab = "appearance") => set({ securityModalOpen: true, securityModalTab: tab }),
  closeSecurityModal: () => set({ securityModalOpen: false }),
  dismissReminder: () => set({ activeReminder: null }),

  showToast: (message, kind = "info") => {
    set({ toast: { message, kind } });
    setTimeout(() => {
      if (get().toast?.message === message) {
        set({ toast: null });
      }
    }, 3600);
  },

  createNotebook: async (name, icon, color, coverBanner = "obsidian-mesh") => {
    const nb = await vaultApi.createNotebook(name, icon, color, coverBanner);
    await get().refreshAll();
    get().showToast(`Cuaderno "${name}" cifrado y creado.`, "success");
    return nb;
  },

  createSection: async (notebookId, name, icon, color) => {
    const sec = await vaultApi.createSection(notebookId, name, icon, color);
    await get().refreshAll();
    return sec;
  },

  createNote: async (params) => {
    const state = get();
    const notebookId =
      params.notebook_id ??
      state.selectedNotebookId ??
      state.notebooks[0]?.id ??
      (await state.createNotebook("Bóveda Personal", "shield", "#10F5A0")).id;

    const note = await vaultApi.createNote({
      notebook_id: notebookId,
      section_id: params.section_id ?? state.selectedSectionId,
      parent_note_id: params.parent_note_id ?? null,
      title: params.title,
      content_json:
        params.content_json ??
        JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }),
      content_text: params.content_text ?? "",
      tags: params.tags ?? [],
      daily_date: params.daily_date ?? null,
      template_kind: params.template_kind ?? null,
    });
    await get().refreshAll();
    set({ selectedNoteId: note.id, activeView: "notes" });
    return note;
  },

  saveNote: async (note, createSnapshot = false) => {
    const updated = await vaultApi.updateNote(note, createSnapshot);
    const notes = get().notes.map((n) => (n.id === updated.id ? updated : n));
    const tags = await vaultApi.allTags();
    set({ notes, tags });
    return updated;
  },

  trashNote: async (noteId) => {
    await vaultApi.trashNote(noteId);
    await get().refreshAll();
    get().showToast("Nota movida a la papelera cifrada.", "info");
  },

  restoreNote: async (noteId) => {
    await vaultApi.restoreNote(noteId);
    await get().refreshAll();
    get().showToast("Nota restaurada.", "success");
  },

  zeroWipeNote: async (noteId) => {
    await vaultApi.zeroWipeNote(noteId);
    await get().refreshAll();
    get().showToast("Borrado seguro (Zero-Wipe) completado.", "warning");
  },

  openDailyNote: async (dateIso) => {
    const note = await vaultApi.getOrCreateDailyNote(dateIso);
    await get().refreshAll();
    set({ selectedNoteId: note.id, selectedDateIso: dateIso, activeView: "notes" });
    return note;
  },

  createEvent: async (params) => {
    const ev = await vaultApi.createEvent(params);
    await get().refreshAll();
    get().showToast(`Evento "${ev.title}" cifrado en calendario.`, "success");
    return ev;
  },

  updateEvent: async (event) => {
    await vaultApi.updateEvent(event);
    await get().refreshAll();
  },

  deleteEvent: async (eventId) => {
    await vaultApi.deleteEvent(eventId);
    await get().refreshAll();
    get().showToast("Evento eliminado con Zero-Wipe.", "info");
  },

  openOrCreateEventNote: async (eventId) => {
    const note = await vaultApi.openOrCreateEventNote(eventId);
    await get().refreshAll();
    set({ selectedNoteId: note.id, activeView: "notes" });
    return note;
  },

  copySecretWithAutoClear: async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      const secs = get().settings.clipboard_clear_seconds;
      get().showToast(`Copiado. El portapapeles se limpiará en ${secs}s.`, "info");
      if (clipboardTimer) clearTimeout(clipboardTimer);
      clipboardTimer = setTimeout(async () => {
        try {
          await navigator.clipboard.writeText("");
        } catch {
          // Ignore focus restrictions
        }
      }, secs * 1000);
    } catch {
      get().showToast("No se pudo acceder al portapapeles.", "error");
    }
  },
}));
