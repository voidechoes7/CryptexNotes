use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Current schema version bound inside record AAD.
pub const CURRENT_SCHEMA_VERSION: u16 = 1;

/// Logical record types stored inside encrypted headers (NEVER stored in plaintext columns).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum RecordType {
    Notebook = 1,
    Section = 2,
    Note = 3,
    NoteVersion = 4,
    CalendarEvent = 5,
    AttachmentMeta = 6,
    DoubleLockSlot = 7,
    VaultSettings = 8,
    Tombstone = 9,
}

impl RecordType {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }
}

/// Identifies whether an unlocked vault session is the primary vault or the duress/decoy vault.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum VaultCompartmentKind {
    Real,
    Decoy,
}

/// Space / Notebook (OneNote top-level container).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Notebook {
    pub id: Uuid,
    pub name: String,
    pub icon: String,
    pub color: String,
    pub cover_banner: Option<String>,
    pub sort_order: i32,
    pub double_lock_id: Option<Uuid>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

/// Section within a Notebook (OneNote middle layer).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Section {
    pub id: Uuid,
    pub notebook_id: Uuid,
    pub name: String,
    pub icon: String,
    pub color: String,
    pub sort_order: i32,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

/// Encrypted Note (Page or Subpage, Daily Journal, or Event-linked Note).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Note {
    pub id: Uuid,
    pub notebook_id: Uuid,
    pub section_id: Option<Uuid>,
    pub parent_note_id: Option<Uuid>,
    pub title: String,
    /// Rich TipTap/ProseMirror JSON document or Markdown body.
    pub content_json: String,
    /// Plaintext projection kept ONLY inside the encrypted payload & RAM search index.
    pub content_text: String,
    pub icon: Option<String>,
    pub cover_banner: Option<String>,
    /// Nested tags such as `finanzas/2026`, `seguridad/claves`.
    pub tags: Vec<String>,
    /// Extracted `[[WikiLinks]]` targets (titles or UUIDs) for instant backlinks.
    pub wikilinks: Vec<String>,
    pub is_pinned: bool,
    pub is_favorite: bool,
    pub is_trashed: bool,
    pub trashed_at_ms: Option<i64>,
    /// If this note is a Daily Journal entry, stores ISO date `YYYY-MM-DD`.
    pub daily_date: Option<String>,
    /// Linked calendar event UUIDs (1-click Event <-> Note navigation).
    pub linked_event_ids: Vec<Uuid>,
    /// Embedded inline freehand sketch JSON (SVG paths/strokes) stored encrypted inside the note.
    pub sketches: Vec<SketchBlock>,
    /// Referenced E2EE attachment IDs.
    pub attachment_ids: Vec<Uuid>,
    /// Optional independent Double-Lock (Vault Lock) slot ID.
    pub double_lock_id: Option<Uuid>,
    pub template_kind: Option<String>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

/// Encrypted freehand sketch block embedded inside a note.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SketchBlock {
    pub id: Uuid,
    pub title: String,
    pub width: u32,
    pub height: u32,
    pub strokes_json: String,
    pub updated_at_ms: i64,
}

/// Encrypted immutable snapshot of a note for Version History recovery.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteVersion {
    pub id: Uuid,
    pub note_id: Uuid,
    pub version_number: u32,
    pub title: String,
    pub content_json: String,
    pub content_text: String,
    pub summary: String,
    pub created_at_ms: i64,
}

/// Priority levels for encrypted calendar events.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EventPriority {
    Critical,
    Important,
    Personal,
}

/// Recurrence rules for encrypted calendar events.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RecurrenceRule {
    None,
    Daily,
    Weekly,
    Monthly,
    Yearly,
}

/// Encrypted Calendar Event (Proton Calendar + TickTick inspired, note-centric).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CalendarEvent {
    pub id: Uuid,
    pub title: String,
    pub description: String,
    /// ISO date string `YYYY-MM-DD` for fast calendar grouping in RAM.
    pub date_iso: String,
    pub start_at_ms: i64,
    pub end_at_ms: i64,
    pub all_day: bool,
    pub priority: EventPriority,
    pub color: String,
    pub recurrence: RecurrenceRule,
    pub tags: Vec<String>,
    /// 1-click direct link to the preparation/minutes encrypted note.
    pub linked_note_id: Option<Uuid>,
    /// Local-only reminder offset in minutes before start (e.g. 15, 60).
    pub reminder_minutes_before: Option<u32>,
    /// When true, OS local notification shows generic `"Evento en CryptexNotes"` on lock screen.
    pub private_notification_mask: bool,
    pub completed: bool,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

/// Encrypted metadata for a streaming-encrypted binary attachment (image, PDF, voice note).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttachmentMeta {
    pub id: Uuid,
    pub note_id: Uuid,
    pub filename: String,
    pub mime_type: String,
    pub total_bytes: u64,
    pub chunk_count: u32,
    /// Per-attachment 256-bit DEK stored ONLY inside this encrypted record payload.
    pub file_dek: [u8; 32],
    pub blake3_plaintext_hex: String,
    pub created_at_ms: i64,
}

/// Metadata for an independent Double-Lock (Vault Lock) secondary passphrase compartment.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DoubleLockSlot {
    pub id: Uuid,
    pub label: String,
    pub salt: [u8; 32],
    pub kdf_m_kib: u32,
    pub kdf_t: u32,
    pub kdf_p: u32,
    /// 256-bit secondary vault key wrapped by Argon2id(secondary_passphrase) using XChaCha20-Poly1305.
    pub wrapped_lock_key: Vec<u8>,
    pub created_at_ms: i64,
}

/// Encrypted user preferences stored inside the vault (NEVER in LocalStorage/plaintext).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultSettings {
    pub theme_id: String,
    pub logo_variant: String,
    pub font_family: String,
    pub font_size_px: u16,
    pub reading_width: String,
    pub auto_lock_seconds: u32,
    pub lock_on_background: bool,
    pub clipboard_clear_seconds: u32,
    pub private_notifications_default: bool,
    pub sync_folder_path: Option<String>,
}

impl Default for VaultSettings {
    fn default() -> Self {
        Self {
            theme_id: "liquid-obsidian".to_string(),
            logo_variant: "obsidian-emerald".to_string(),
            font_family: "sans".to_string(),
            font_size_px: 16,
            reading_width: "comfortable".to_string(),
            auto_lock_seconds: 300,
            lock_on_background: true,
            clipboard_clear_seconds: 30,
            private_notifications_default: true,
            sync_folder_path: None,
        }
    }
}

/// Lightweight note summary for locked items (double-locked notes expose ONLY their ID & lock flag).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LockedNoteStub {
    pub id: Uuid,
    pub double_lock_id: Uuid,
    pub created_at_ms: i64,
}

/// Search hit returned by the 100% In-RAM search index.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub id: Uuid,
    pub kind: SearchHitKind,
    pub title: String,
    pub snippet: String,
    pub tags: Vec<String>,
    pub score: u32,
    pub date_iso: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SearchHitKind {
    Note,
    CalendarEvent,
}

/// Backlink reference resolved in RAM from `[[WikiLinks]]`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BacklinkRef {
    pub source_note_id: Uuid,
    pub source_title: String,
    pub snippet: String,
}

/// Verification report returned by the Dry-Run Post-Quantum Backup Verifier.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupVerificationReport {
    pub format_version: u16,
    pub cipher_suite: String,
    pub created_at_ms: i64,
    pub ed25519_valid: bool,
    pub ml_dsa_87_valid: bool,
    pub ml_kem_1024_valid: bool,
    pub aead_integrity_valid: bool,
    pub kdf_m_kib: u32,
    pub kdf_t: u32,
    pub notebook_count: usize,
    pub section_count: usize,
    pub note_count: usize,
    pub version_count: usize,
    pub event_count: usize,
    pub attachment_count: usize,
    pub sha3_512_fingerprint: String,
}

/// Ciphertext-only opaque record used for zero-knowledge folder/WebDAV/Syncthing sync.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpaqueSyncRecord {
    pub id: [u8; 16],
    pub routing_tag: [u8; 16],
    pub header_ct: Vec<u8>,
    pub payload_ct: Vec<u8>,
    pub cipher_hash: [u8; 32],
    pub sync_epoch: i64,
}

/// Ciphertext-only opaque attachment chunk for zero-knowledge sync.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpaqueSyncChunk {
    pub attachment_id: [u8; 16],
    pub chunk_index: u32,
    pub routing_tag: [u8; 16],
    pub chunk_ct: Vec<u8>,
}

/// Ciphertext-only sync bundle: contains ZERO plaintext strings, titles, dates, or tags.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CiphertextSyncBundle {
    pub format_version: u16,
    pub bundle_hash: [u8; 32],
    pub records: Vec<OpaqueSyncRecord>,
    pub chunks: Vec<OpaqueSyncChunk>,
}

/// Summary of an unlocked vault session (no secrets included).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultStatus {
    pub initialized: bool,
    pub unlocked: bool,
    pub has_hardware_pepper: bool,
    pub biometric_enabled: bool,
    pub pq_live_verified: bool,
    pub pq_fingerprint: Option<String>,
    pub kdf_m_kib: u32,
    pub kdf_t: u32,
    pub kdf_p: u32,
    pub notebook_count: usize,
    pub note_count: usize,
    pub event_count: usize,
    pub locked_note_count: usize,
    pub pq_suite: String,
}
