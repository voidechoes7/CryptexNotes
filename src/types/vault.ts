export type EventPriority = "Critical" | "Important" | "Personal";
export type RecurrenceRule = "None" | "Daily" | "Weekly" | "Monthly" | "Yearly";
export type SearchHitKind = "Note" | "CalendarEvent";

export interface Notebook {
  id: string;
  name: string;
  icon: string;
  color: string;
  cover_banner: string | null;
  sort_order: number;
  double_lock_id: string | null;
  created_at_ms: number;
  updated_at_ms: number;
}

export interface Section {
  id: string;
  notebook_id: string;
  name: string;
  icon: string;
  color: string;
  sort_order: number;
  created_at_ms: number;
  updated_at_ms: number;
}

export interface SketchBlock {
  id: string;
  title: string;
  width: number;
  height: number;
  strokes_json: string;
  updated_at_ms: number;
}

export interface Note {
  id: string;
  notebook_id: string;
  section_id: string | null;
  parent_note_id: string | null;
  title: string;
  content_json: string;
  content_text: string;
  icon: string | null;
  cover_banner: string | null;
  tags: string[];
  wikilinks: string[];
  is_pinned: boolean;
  is_favorite: boolean;
  is_trashed: boolean;
  trashed_at_ms: number | null;
  daily_date: string | null;
  linked_event_ids: string[];
  sketches: SketchBlock[];
  attachment_ids: string[];
  double_lock_id: string | null;
  template_kind: string | null;
  created_at_ms: number;
  updated_at_ms: number;
}

export interface NoteVersion {
  id: string;
  note_id: string;
  version_number: number;
  title: string;
  content_json: string;
  content_text: string;
  summary: string;
  created_at_ms: number;
}

export interface CalendarEvent {
  id: string;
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
  completed: boolean;
  created_at_ms: number;
  updated_at_ms: number;
}

export interface AttachmentMeta {
  id: string;
  note_id: string;
  filename: string;
  mime_type: string;
  total_bytes: number;
  chunk_count: number;
  blake3_plaintext_hex: string;
  created_at_ms: number;
}

export interface DoubleLockSlot {
  id: string;
  label: string;
  kdf_m_kib: number;
  kdf_t: number;
  kdf_p: number;
  created_at_ms: number;
}

export interface LockedNoteStub {
  id: string;
  double_lock_id: string;
  created_at_ms: number;
}

export interface VaultSettings {
  theme_id: ThemeId;
  logo_variant: LogoVariantId;
  font_family: FontFamilyId;
  font_size_px: number;
  reading_width: ReadingWidthId;
  auto_lock_seconds: number;
  lock_on_background: boolean;
  clipboard_clear_seconds: number;
  private_notifications_default: boolean;
  sync_folder_path: string | null;
}

export interface VaultDescriptor {
  id: string;
  name: string;
  path: string;
  initialized: boolean;
  biometric_enabled: boolean;
  pq_live_verified: boolean;
  is_active: boolean;
  size_bytes: number;
}

export interface VaultStatus {
  initialized: boolean;
  unlocked: boolean;
  has_hardware_pepper: boolean;
  biometric_enabled: boolean;
  pq_live_verified: boolean;
  pq_fingerprint: string | null;
  kdf_m_kib: number;
  kdf_t: number;
  kdf_p: number;
  notebook_count: number;
  note_count: number;
  event_count: number;
  locked_note_count: number;
  pq_suite: string;
}

export interface SearchHit {
  id: string;
  kind: SearchHitKind;
  title: string;
  snippet: string;
  tags: string[];
  score: number;
  date_iso: string | null;
}

export interface BacklinkRef {
  source_note_id: string;
  source_title: string;
  snippet: string;
}

export interface BackupVerificationReport {
  format_version: number;
  cipher_suite: string;
  created_at_ms: number;
  ed25519_valid: boolean;
  ml_dsa_87_valid: boolean;
  ml_kem_1024_valid: boolean;
  aead_integrity_valid: boolean;
  kdf_m_kib: number;
  kdf_t: number;
  notebook_count: number;
  section_count: number;
  note_count: number;
  version_count: number;
  event_count: number;
  attachment_count: number;
  sha3_512_fingerprint: string;
}

export type ThemeId =
  | "liquid-obsidian"
  | "cyberpunk-neon"
  | "emerald-velvet"
  | "nord-frost"
  | "parchment-ivory"
  | "oled-pitch-black";

export type LogoVariantId =
  | "obsidian-emerald"
  | "cyberpunk-neon"
  | "emerald-velvet"
  | "nord-frost"
  | "parchment-editorial"
  | "stealth-monochrome";

export type FontFamilyId = "sans" | "serif" | "mono";
export type ReadingWidthId = "narrow" | "comfortable" | "full";
